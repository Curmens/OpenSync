package cli

import (
	"errors"
	"io/fs"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"

	"openrouting/internal/evalset"
	"openrouting/internal/projects"
)

func (a *app) evalCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "eval",
		Short: "check and score the routing evaluation dataset",
		Long: "The routing evaluation dataset is a JSON Lines file of real, anonymized briefs labelled\n" +
			"with kind, complexity, risk, model tier, verification suites and outcome. Every routing\n" +
			"change is scored against it. By default it is " + evalset.FileName + " in the project's\n" +
			"knowledge folder (`openroute project path`).",
	}
	check := &cobra.Command{
		Use:   "check [FILE]",
		Short: "validate the dataset and count its labels",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(c *cobra.Command, args []string) error {
			file := ""
			if len(args) == 1 {
				file = args[0]
			}
			return a.do(func() (int, error) { return cmdEvalCheck(a.cwd(), file) })
		},
	}
	cmd.AddCommand(check)
	return cmd
}

// evalPath is the dataset file: the given one, or the project's default.
func evalPath(cwd, file string) (string, error) {
	if file != "" {
		if filepath.IsAbs(file) {
			return file, nil
		}
		return filepath.Join(cwd, file), nil
	}
	p, err := projects.Resolve(cwd, false)
	if err != nil {
		return "", err
	}
	return filepath.Join(p.Dir, evalset.FileName), nil
}

func loadEval(cwd, file string) ([]evalset.Case, string, int) {
	path, err := evalPath(cwd, file)
	if err != nil {
		errf("%v", err)
		return nil, "", 1
	}
	cases, err := evalset.Load(path)
	if errors.Is(err, fs.ErrNotExist) {
		errf("no routing dataset at %s; write one (see `openroute eval --help`)", path)
		return nil, path, 2
	}
	if err != nil {
		errf("%s:\n%s", path, indent(err.Error()))
		return nil, path, 2
	}
	if len(cases) == 0 {
		errf("%s has no cases", path)
		return nil, path, 2
	}
	return cases, path, 0
}

func indent(s string) string {
	return "  " + strings.ReplaceAll(s, "\n", "\n  ")
}

func cmdEvalCheck(cwd, file string) (int, error) {
	cases, path, code := loadEval(cwd, file)
	if code != 0 {
		return code, nil
	}
	s := evalset.Summarize(cases)
	out("%s: %d cases", path, s.Cases)
	out("  kinds:      %s", evalset.Line(s.Kinds, nil))
	out("  complexity: %s", evalset.Line(s.Complexity, evalset.Levels))
	out("  risk:       %s", evalset.Line(s.Risk, evalset.Levels))
	out("  tier:       %s", evalset.Line(s.Tier, evalset.Tiers))
	out("  outcome:    %s", evalset.Line(s.Outcome, evalset.Outcomes))
	if len(s.Unlabelled) > 0 {
		out("  unlabelled: %s", evalset.Line(s.Unlabelled, []string{"complexity", "risk", "tier", "verification", "outcome"}))
	}
	return 0, nil
}
