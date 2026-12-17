package cli

import (
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"openrouting/internal/config"
	"openrouting/internal/graph"
	"openrouting/internal/ledger"
	"openrouting/internal/ojson"
	"openrouting/internal/preflight"
	"openrouting/internal/projects"
	"openrouting/internal/sh"
)

func (a *app) preflightCommand() *cobra.Command {
	var asJSON bool
	cmd := &cobra.Command{
		Use:   "preflight KIND [BRIEF]",
		Short: "size a brief before running it: complexity, risk, model tier and checks",
		Long: "Estimate a brief's complexity and risk from local evidence only: the brief, the files it\n" +
			"names, the working tree's diff, nearby tests, the kind's verification suites and the\n" +
			"project's run history. No model is called and nothing is changed. The brief is the BRIEF\n" +
			"argument (text, or a file path), or stdin when it is missing or \"-\".",
		Args: func(cmd *cobra.Command, args []string) error {
			if len(args) == 0 {
				return fmt.Errorf("the following arguments are required: kind")
			}
			if len(args) > 2 {
				return fmt.Errorf("unrecognized arguments: %s", strings.Join(args[2:], " "))
			}
			return nil
		},
		RunE: func(cmd *cobra.Command, args []string) error {
			briefArg, given := "", false
			if len(args) == 2 {
				briefArg, given = args[1], true
			}
			return a.do(func() (int, error) { return cmdPreflight(a.cwd(), args[0], briefArg, given, asJSON) })
		},
	}
	cmd.Flags().BoolVar(&asJSON, "json", false, "print the result as JSON")
	return cmd
}

// preflightFor runs preflight for a kind and brief in the project at cwd.
func preflightFor(project *projects.Project, cfg *ojson.Object, cwd, kind, text string) preflight.Result {
	root := project.Root
	if root == "" {
		root = cwd
	}
	gcfg := cfg.Obj("graph")
	useGraph := ojson.Truthy(cfg.Obj("kinds").Obj(kind).Val("graph")) && gcfg != nil && ojson.Truthy(gcfg.Val("enabled"))
	if top := gitTop(root); top != "" {
		root = top
	}
	return preflight.Assess(preflight.Input{Cfg: cfg, Kind: kind, Brief: text, Root: root, UseGraph: useGraph,
		Runs: ledger.Load([]string{project.RunsPath()})})
}

func cmdPreflight(cwd, kind, briefArg string, given, asJSON bool) (int, error) {
	if abs, err := filepath.Abs(cwd); err == nil {
		cwd = abs
	}
	project, cfg, err := projectAndConfig(cwd, false)
	if err != nil {
		var ce *config.Error
		if errors.As(err, &ce) {
			errf("%s", ce.Msg)
			return 2, nil
		}
		return 1, err
	}
	if !cfg.Obj("kinds").Has(kind) {
		errf("unknown kind '%s' (known: %s)", kind, strings.Join(cfg.Obj("kinds").Keys(), ", "))
		return 2, nil
	}
	text, err := readBrief(briefArg, given)
	if err != nil {
		return 1, err
	}
	r := preflightFor(project, cfg, cwd, kind, text)
	if asJSON {
		b, _ := json.MarshalIndent(r, "", "  ")
		out("%s", b)
		return 0, nil
	}
	printPreflight(r)
	return 0, nil
}

// gitTop is the repo's top folder for dir, or "".
func gitTop(dir string) string {
	res, err := sh.Run([]string{"git", "rev-parse", "--show-toplevel"}, dir, nil, 30*time.Second)
	if err != nil || res.RC != 0 {
		return ""
	}
	return filepath.FromSlash(strings.TrimSpace(res.Stdout))
}

func printPreflight(r preflight.Result) {
	model := r.RecommendedModel
	if model == "" {
		model = "its default model"
	}
	out("%s: complexity %s, risk %s -> %s tier: %s (%s), confidence %.2f", r.Kind, r.Complexity, r.Risk, r.Tier,
		r.RecommendedBackend, model, r.Confidence)
	out("estimated tokens: about %d", r.EstimatedTokens)
	if len(r.Verification) > 0 {
		out("verification: %s", strings.Join(r.Verification, ", "))
	} else {
		out("verification: none configured for this kind")
	}
	s := r.Signals
	out("signals: %d named files (%d missing), %d packages, diff %d files / %d lines, tests nearby: %v, history: %d runs, %.0f%% not done",
		len(s.ReferencedFiles), len(s.MissingFiles), len(s.Packages), s.DiffFiles, s.DiffLines, s.TestsNearby, s.HistoryRuns, 100*s.HistoryFailRate)
	if g := s.Graph; g != nil {
		out("graph: %d seeds, %d files, %d packages, %d relationships, depth %d, %d communities (%s)",
			g.Seeds, g.Files, g.Packages, g.Relationships, g.MaxDepth, g.Communities, strings.Trim(graph.ProvenanceLine(*g), "_"))
	}
	if len(r.Reasons) == 0 {
		out("reasons: none; a small, low-risk task")
		return
	}
	out("reasons:")
	for _, reason := range r.Reasons {
		out("  - %s", reason)
	}
}
