package chat

import (
	"errors"
	"fmt"

	"openrouting/internal/accounts"
	"openrouting/internal/ojson"
	"openrouting/internal/runner"
)

func SupportsChat(cli *accounts.CLI) bool {
	return cli != nil && (cli.Name == "claude" || cli.Name == "codex")
}

func ResolveTarget(cfg *ojson.Object, account string) (Target, error) {
	a, ok := accounts.Find(accounts.List(cfg), account)
	if !ok {
		return Target{}, fmt.Errorf("unknown chat account %q", account)
	}
	if !SupportsChat(a.CLI) {
		return Target{}, errors.New("chats support Claude Code and Codex accounts only")
	}
	home := a.Dir
	if home == "" {
		home = a.CLI.DefaultDir
	}
	target := Target{CLI: a.CLI.Name, Bin: a.CLI.Exe, Home: runner.ExpandHome(home)}
	env := cfg.Obj("backends").Obj(a.Name).Obj("env")
	for _, key := range env.Keys() {
		target.Env = append(target.Env, key+"="+runner.ExpandHome(ojson.Str(env.Val(key))))
	}
	return target, nil
}
