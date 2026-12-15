package main

import (
	"errors"
	"fmt"
	"path/filepath"
	"time"

	"openrouting/internal/accounts"
	"openrouting/internal/chat"
	"openrouting/internal/confidence"
	"openrouting/internal/config"
	"openrouting/internal/ojson"
	"openrouting/internal/runner"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type ChatEvent struct {
	ID    string
	Event chat.Event
}

type ChatAccount struct {
	Name, CLI, Location string
	Tiers               []confidence.Tier
}

type ChatSummary struct {
	ID, Title, Project, Account, Backend, Model string
	Updated                                     time.Time
	Used, Budget                                int64
	Score                                       int
	Running                                     bool
	Turns                                       int
}

type ChatService struct {
	manager *chat.Manager
	emit    func(name string, data any)
}

func init() {
	application.RegisterEvent[ChatEvent]("chat:event")
	application.RegisterEvent[chat.ChatState]("chat:state")
}

func NewChatService() *ChatService {
	s := &ChatService{
		emit: func(name string, data any) { application.Get().Event.Emit(name, data) },
	}
	s.manager = &chat.Manager{
		Store: chat.Store{Dir: filepath.Join(config.Home(), "chats")},
		Settings: func(project string) chat.Settings {
			cfg, err := loadRunConfig(project)
			if err != nil {
				cfg = ojson.NewObject()
			}
			return chat.SettingsFrom(cfg)
		},
		Resolve: resolveChatTarget,
		OnEvent: func(id string, e chat.Event) {
			s.emit("chat:event", ChatEvent{ID: id, Event: e})
		},
		OnChange: func(c *chat.Chat) {
			state, err := s.manager.State(c.ID)
			if err != nil {
				state = chat.ChatState{Chat: c, Score: c.Score(), Used: c.Used(), BudgetState: c.BudgetState()}
			}
			s.emit("chat:state", state)
		},
	}
	_ = s.manager.Recover() // best effort: a broken chat file only keeps its stale state
	return s
}

func supportsChat(cli *accounts.CLI) bool {
	return cli != nil && (cli.Name == "claude" || cli.Name == "codex")
}

func resolveChatTarget(project, account string) (chat.Target, error) {
	cfg, err := loadRunConfig(project)
	if err != nil {
		return chat.Target{}, err
	}
	a, ok := accounts.Find(accounts.List(cfg), account)
	if !ok {
		return chat.Target{}, fmt.Errorf("unknown chat account %q", account)
	}
	if !supportsChat(a.CLI) {
		return chat.Target{}, errors.New("chats support Claude Code and Codex accounts only")
	}
	home := a.Dir
	if home == "" {
		home = a.CLI.DefaultDir
	}
	target := chat.Target{CLI: a.CLI.Name, Bin: a.CLI.Exe, Home: runner.ExpandHome(home)}
	env := cfg.Obj("backends").Obj(a.Name).Obj("env")
	for _, key := range env.Keys() {
		target.Env = append(target.Env, key+"="+runner.ExpandHome(ojson.Str(env.Val(key))))
	}
	return target, nil
}

func (s *ChatService) Accounts(root string) ([]ChatAccount, error) {
	cfg, err := loadRunConfig(root)
	if err != nil {
		return nil, err
	}
	settings := chat.SettingsFrom(cfg)
	result := []ChatAccount{}
	for _, a := range accounts.List(cfg) {
		if supportsChat(a.CLI) {
			result = append(result, ChatAccount{
				Name: a.Name, CLI: a.CLI.Name, Location: a.Location(), Tiers: settings.Tiers[a.CLI.Name],
			})
		}
	}
	return result, nil
}

func (s *ChatService) New(root, account, mode string, budget int64) (chat.ChatState, error) {
	if mode != "read" && mode != "edit" {
		return chat.ChatState{}, errors.New("chat mode must be read or edit")
	}
	c, err := s.manager.New(root, account, mode, budget)
	if err != nil {
		return chat.ChatState{}, err
	}
	return s.manager.State(c.ID)
}

func (s *ChatService) List(root string) ([]ChatSummary, error) {
	chats, err := s.manager.List()
	if err != nil {
		return nil, err
	}
	running := make(map[string]bool)
	for _, id := range s.manager.Running() {
		running[id] = true
	}
	result := []ChatSummary{}
	for _, c := range chats {
		if root != "" && c.Project != root {
			continue
		}
		result = append(result, ChatSummary{
			ID: c.ID, Title: c.Title, Project: c.Project, Account: c.Account, Backend: c.Backend, Model: c.Model,
			Updated: c.Updated, Used: c.Used(), Budget: c.Budget, Score: c.Score().Value, Running: running[c.ID], Turns: len(c.Turns),
		})
	}
	return result, nil
}

func (s *ChatService) State(id string) (chat.ChatState, error) { return s.manager.State(id) }

func (s *ChatService) SetModel(id, model string) error { return s.manager.SetModel(id, model) }

func (s *ChatService) Suggest(id string) (chat.Suggestion, error) {
	state, err := s.State(id)
	if err != nil {
		return chat.Suggestion{}, err
	}
	return chat.Suggest(state.Chat, state.Tiers), nil
}

func (s *ChatService) Send(id, prompt, model string) error { return s.manager.Send(id, prompt, model) }

func (s *ChatService) Steer(id, text string) error { return s.manager.Steer(id, text) }

func (s *ChatService) Stop(id string) error { return s.manager.Stop(id) }

func (s *ChatService) SetBudget(id string, budget int64) error {
	return s.manager.SetBudget(id, budget)
}

func (s *ChatService) Fresh(id string) error { return s.manager.FreshFromSummary(id) }

func (s *ChatService) Delete(id string) error { return s.manager.Delete(id) }

func (s *ChatService) ServiceShutdown() error {
	for _, id := range s.manager.Running() {
		_ = s.manager.Stop(id) // A turn may already have finished.
	}
	return nil
}
