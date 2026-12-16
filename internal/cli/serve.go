package cli

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"text/tabwriter"
	"time"

	"github.com/spf13/cobra"

	"openrouting/internal/accounts"
	"openrouting/internal/apikey"
	"openrouting/internal/apiserver"
	"openrouting/internal/chat"
	"openrouting/internal/config"
	"openrouting/internal/ojson"
	"openrouting/internal/projects"
)

func (a *app) keyCommand() *cobra.Command {
	cmd := &cobra.Command{Use: "key", Short: "manage API keys"}
	cmd.AddCommand(
		&cobra.Command{
			Use:   "create NAME",
			Short: "create an API key",
			Args:  exactArgs(1, "NAME"),
			RunE: func(cmd *cobra.Command, args []string) error {
				return a.do(func() (int, error) { return cmdKeyCreate(args[0]) })
			},
		},
		&cobra.Command{
			Use:     "list",
			Aliases: []string{"ls"},
			Short:   "list API keys",
			Args:    noArgs,
			RunE: func(cmd *cobra.Command, args []string) error {
				return a.do(cmdKeyList)
			},
		},
		&cobra.Command{
			Use:     "revoke NAME",
			Aliases: []string{"rm"},
			Short:   "revoke an API key",
			Args:    exactArgs(1, "NAME"),
			RunE: func(cmd *cobra.Command, args []string) error {
				return a.do(func() (int, error) { return cmdKeyRevoke(args[0]) })
			},
		},
	)
	return cmd
}

func cmdKeyCreate(name string) (int, error) {
	token, _, err := apikey.DefaultStore().Create(name)
	if err != nil {
		return 1, err
	}
	if _, err := fmt.Fprintf(Stdout, "%s\nSave this key now: it is not shown again.\n", token); err != nil {
		return 1, err
	}
	return 0, nil
}

func cmdKeyList() (int, error) {
	keys, err := apikey.DefaultStore().List()
	if err != nil {
		return 1, err
	}
	w := tabwriter.NewWriter(Stdout, 0, 0, 2, ' ', 0)
	fmt.Fprintln(w, "NAME\tPREFIX\tCREATED\tLAST USED")
	for _, key := range keys {
		lastUsed := "never"
		if !key.LastUsed.IsZero() {
			lastUsed = key.LastUsed.UTC().Format(time.RFC3339)
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\n", key.Name, key.Prefix, key.Created.UTC().Format(time.RFC3339), lastUsed)
	}
	if err := w.Flush(); err != nil {
		return 1, err
	}
	return 0, nil
}

func cmdKeyRevoke(name string) (int, error) {
	if err := apikey.DefaultStore().Revoke(name); err != nil {
		return 1, err
	}
	return 0, nil
}

func (a *app) serveCommand() *cobra.Command {
	var dir string
	var maxConcurrent int
	cmd := &cobra.Command{
		Use:   "serve",
		Short: "serve the API on localhost",
		Args:  noArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return a.do(func() (int, error) { return cmdServe(a.cwd(), dir, a.v.GetInt("port"), maxConcurrent) })
		},
	}
	f := cmd.Flags()
	f.Int("port", 8787, "loopback port (env OPENROUTE_PORT)")
	a.bind("port", f.Lookup("port"))
	f.StringVar(&dir, "dir", filepath.Join(config.Home(), "api-workdir"), "API working directory")
	f.IntVar(&maxConcurrent, "max-concurrent", 4, "maximum concurrent requests")
	return cmd
}

func modelsFor(cfg *ojson.Object) []apiserver.Model {
	tiers := chat.SettingsFrom(cfg).Tiers
	var models []apiserver.Model
	for _, account := range accounts.List(cfg) {
		if !chat.SupportsChat(account.CLI) {
			continue
		}
		name, cli := account.Name, account.CLI.Name
		models = append(models, apiserver.Model{ID: name, Account: name, CLI: cli})
		for _, tier := range tiers[cli] {
			models = append(models, apiserver.Model{ID: name + "/" + tier.Model, Account: name, CLI: cli, Model: tier.Model})
		}
	}
	return models
}

func cmdServe(root, dir string, port, maxConcurrent int) (int, error) {
	load := func() (*ojson.Object, error) {
		project, err := projects.Resolve(root, false)
		if err != nil {
			return nil, err
		}
		return config.Load(project.ConfigPath())
	}
	store := apikey.DefaultStore()
	api := apiserver.Config{
		Verify: store.Verify,
		Touch:  func(name string) { _ = store.Touch(name, time.Now().UTC()) },
		Models: func() ([]apiserver.Model, error) {
			cfg, err := load()
			if err != nil {
				return nil, err
			}
			return modelsFor(cfg), nil
		},
		Target: func(account string) (chat.Target, error) {
			cfg, err := load()
			if err != nil {
				return chat.Target{}, err
			}
			return chat.ResolveTarget(cfg, account)
		},
		Start: func(spec chat.Spec, prompt string) (chat.Runner, error) {
			run, err := chat.StartTurn(spec, prompt)
			if err != nil {
				return nil, err
			}
			return run, nil
		},
		Dir:           dir,
		MaxConcurrent: maxConcurrent,
	}
	models, err := api.Models()
	if err != nil {
		return 1, err
	}
	keys, err := store.List()
	if err != nil {
		return 1, err
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return 1, err
	}
	listener, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		return 1, err
	}
	defer listener.Close()
	// Track requests so shutdown can wait for their CLIs to be stopped.
	var inflight sync.WaitGroup
	handler := apiserver.New(api)
	server := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			inflight.Add(1)
			defer inflight.Done()
			handler.ServeHTTP(w, r)
		}),
		ReadHeaderTimeout: 10 * time.Second,
	}
	// runner.HandleSignals exits at once on these signals, which would leave
	// running CLIs behind; serve shuts down itself instead.
	signals := []os.Signal{os.Interrupt, syscall.SIGTERM, syscall.SIGHUP}
	signal.Reset(signals...)
	ctx, stop := signal.NotifyContext(context.Background(), signals...)
	defer stop()

	fmt.Fprintf(Stdout, "openroute API on http://%s/v1\n", listener.Addr())
	fmt.Fprintln(Stdout, "Models:")
	for _, model := range models {
		fmt.Fprintln(Stdout, "  "+model.ID)
	}
	if len(keys) == 0 {
		fmt.Fprintln(Stdout, "No API keys yet: create one with `openroute key create NAME`")
	}

	served := make(chan error, 1)
	go func() { served <- server.Serve(listener) }()
	select {
	case err := <-served:
		if !errors.Is(err, http.ErrServerClosed) {
			return 1, err
		}
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			_ = server.Close()
		}
		done := make(chan struct{})
		go func() { inflight.Wait(); close(done) }()
		select {
		case <-done:
		case <-time.After(10 * time.Second):
		}
	}
	return 0, nil
}
