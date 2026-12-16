package chat

import (
	"reflect"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"openrouting/internal/confidence"
	"openrouting/internal/ojson"
)

type fakeManagerRunner struct {
	events  chan Event
	closed  sync.Once
	stopped atomic.Bool
	steer   func(string) error
}

func newFakeManagerRunner(events []Event, finish bool) *fakeManagerRunner {
	r := &fakeManagerRunner{events: make(chan Event, len(events))}
	for _, e := range events {
		r.events <- e
	}
	if finish {
		r.closed.Do(func() { close(r.events) })
	}
	return r
}

func (r *fakeManagerRunner) Events() <-chan Event { return r.events }
func (r *fakeManagerRunner) Steer(text string) error {
	if r.steer != nil {
		return r.steer(text)
	}
	return ErrCannotSteer
}
func (r *fakeManagerRunner) Stopped() bool { return r.stopped.Load() }
func (r *fakeManagerRunner) Stop() {
	r.stopped.Store(true)
	r.closed.Do(func() { close(r.events) })
}

func testChatManager(t *testing.T, backend string, cfg *ojson.Object) (*Manager, <-chan *Chat) {
	t.Helper()
	finished := make(chan *Chat, 1)
	m := &Manager{
		Store:    Store{Dir: t.TempDir()},
		Settings: func(string) Settings { return SettingsFrom(cfg) },
		Resolve: func(project, account string) (Target, error) {
			return Target{CLI: backend, Bin: "/test/" + account, Env: []string{"TEST=1"}}, nil
		},
		OnChange: func(c *Chat) {
			if !c.Turns[len(c.Turns)-1].Ended.IsZero() {
				finished <- c
			}
		},
	}
	return m, finished
}

func waitManagerTurn(t *testing.T, m *Manager, finished <-chan *Chat) ChatState {
	t.Helper()
	select {
	case c := <-finished:
		s, err := m.State(c.ID)
		if err != nil || s.Running || !reflect.DeepEqual(s.Chat, c) {
			t.Fatalf("final state = %+v, %v; callback chat = %+v", s, err, c)
		}
		return s
	case <-time.After(5 * time.Second):
		t.Fatal("turn did not finish")
		return ChatState{}
	}
}

func managerTierConfig(backend, model string) *ojson.Object {
	base, high := ojson.NewObject(), ojson.NewObject()
	base.Set("model", model)
	base.Set("min_score", 0)
	base.Set("label", "Base")
	high.Set("model", "premium")
	high.Set("min_score", 95)
	high.Set("label", "Premium")
	tiers := ojson.NewObject()
	tiers.Set(backend, []any{base, high})
	chat := ojson.NewObject()
	chat.Set("tiers", tiers)
	cfg := ojson.NewObject()
	cfg.Set("chat", chat)
	return cfg
}

func TestManagerSetModel(t *testing.T) {
	m, _ := testChatManager(t, "claude", managerTierConfig("claude", "base"))
	c, err := m.New("/project", "account", "read", 0)
	if err != nil {
		t.Fatal(err)
	}
	c.Model = "previous"
	if err := m.Store.Save(c); err != nil {
		t.Fatal(err)
	}
	var changes []*Chat
	m.OnChange = func(c *Chat) { changes = append(changes, c) }
	state, err := m.State(c.ID)
	if err != nil {
		t.Fatal(err)
	}
	locked := state.Tiers[1]
	if locked.Unlocked || locked.Reason == "" {
		t.Fatalf("expected a locked tier with a reason, got %+v", locked)
	}
	if err := m.SetModel(c.ID, locked.Tier.Model); err == nil || err.Error() != locked.Reason {
		t.Fatalf("locked model error = %v, want %q", err, locked.Reason)
	}
	if err := m.SetModel(c.ID, "missing"); err == nil || err.Error() != `unknown model "missing"` {
		t.Fatalf("unknown model error = %v", err)
	}
	saved, err := m.Store.Load(c.ID)
	if err != nil || saved.Model != "previous" || len(changes) != 0 {
		t.Fatalf("after rejected selections: saved = %+v, err = %v, changes = %v", saved, err, changes)
	}
	if err := m.SetModel(c.ID, "base"); err != nil {
		t.Fatal(err)
	}
	saved, err = m.Store.Load(c.ID)
	if err != nil || saved.Model != "base" || len(changes) != 1 || changes[0].Model != "base" {
		t.Fatalf("after accepted selection: saved = %+v, err = %v, changes = %v", saved, err, changes)
	}
}

func TestManagerNewDefaults(t *testing.T) {
	m, _ := testChatManager(t, "claude", nil)
	c, err := m.New("/project", "account", "read", 0)
	if err != nil {
		t.Fatal(err)
	}
	if c.ID == "" || c.Project != "/project" || c.Account != "account" || c.Mode != "read" || c.Backend != "claude" ||
		c.Budget != 300000 || c.ContextWindow != 200000 || c.Model != "" || c.Created.IsZero() {
		t.Fatalf("new chat = %+v", c)
	}
	listed, err := m.List()
	if err != nil || len(listed) != 1 || !reflect.DeepEqual(listed[0], c) {
		t.Fatalf("listed = %v, %v", listed, err)
	}
}

func TestManagerSendAndResume(t *testing.T) {
	for _, tc := range []struct{ backend, model, tool string }{
		{"claude", "haiku", "Read"},
		{"codex", "gpt-5.6-luna", "command_execution"},
	} {
		t.Run(tc.backend, func(t *testing.T) {
			m, finished := testChatManager(t, tc.backend, managerTierConfig(tc.backend, tc.model))
			c, err := m.New("/project", "account", "read", 45)
			if err != nil {
				t.Fatal(err)
			}
			if c.Model != tc.model || c.Budget != 45 {
				t.Fatalf("model and budget = %q, %d", c.Model, c.Budget)
			}
			events := []Event{
				{Kind: KindSession, SessionID: "saved-session"},
				{Kind: KindSession},
				{Kind: KindText, Text: "hello "},
				{Kind: KindTool, Tool: tc.tool},
				{Kind: KindUsage, Usage: Usage{Input: 3, CacheWrite: 7, Output: 5}},
				{Kind: KindText, Text: "world"},
				{Kind: KindUsage, Usage: Usage{Input: 8, CacheRead: 12, Output: 4}},
				{Kind: KindDone, ContextWindow: 32768},
			}
			var seen []Event
			var updates []Event
			var snapshots []*Chat
			m.OnEvent = func(_ string, e Event) { seen = append(seen, e) }
			finish := m.OnChange
			m.OnChange = func(c *Chat) {
				if len(seen) > 0 && c.Turns[len(c.Turns)-1].Ended.IsZero() {
					updates = append(updates, seen[len(seen)-1])
					snapshots = append(snapshots, c)
				}
				finish(c)
			}
			var specs []Spec
			m.Start = func(s Spec, prompt string) (Runner, error) {
				specs = append(specs, s)
				if prompt == "first" {
					return newFakeManagerRunner(events, true), nil
				}
				return newFakeManagerRunner([]Event{{Kind: KindUsage, Usage: Usage{Output: 6}}}, true), nil
			}
			if err := m.Send(c.ID, "first", ""); err != nil {
				t.Fatal(err)
			}
			s := waitManagerTurn(t, m, finished)
			want := Spec{Backend: tc.backend, Bin: "/test/account", Env: []string{"TEST=1"}, Dir: "/project", Model: tc.model, Mode: "read", BudgetLeft: 45}
			if tc.backend == "claude" {
				want.SessionID = specs[0].SessionID
				if !regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`).MatchString(want.SessionID) {
					t.Fatalf("Claude session ID is not UUIDv4: %q", want.SessionID)
				}
			}
			if !reflect.DeepEqual(specs[0], want) {
				t.Fatalf("first spec = %+v, want %+v", specs[0], want)
			}
			turn := s.Chat.Turns[0]
			if turn.Prompt != "first" || turn.Model != tc.model || turn.Reply != "hello world" || !reflect.DeepEqual(turn.Tools, []string{tc.tool}) ||
				turn.Usage != (Usage{Input: 11, CacheWrite: 7, CacheRead: 12, Output: 9}) || turn.ContextTokens != 20 ||
				turn.Outcome != confidence.Completed || turn.Started.IsZero() || turn.Ended.Before(turn.Started) {
				t.Fatalf("folded turn = %+v", turn)
			}
			if s.Chat.SessionID != "saved-session" || s.Chat.ContextWindow != 32768 || s.Used != 39 || s.BudgetState != "warn" {
				t.Fatalf("folded state = %+v, chat = %+v", s, s.Chat)
			}
			if !reflect.DeepEqual(seen, events) || !reflect.DeepEqual(updates, []Event{events[4], events[6], events[7]}) || snapshots[0].Turns[0].Reply != "hello " {
				t.Fatalf("event callbacks = %v; change callbacks = %v", seen, updates)
			}
			if err := m.Send(c.ID, "second", ""); err != nil {
				t.Fatal(err)
			}
			s = waitManagerTurn(t, m, finished)
			want.SessionID, want.Resume, want.BudgetLeft = "saved-session", true, 6
			if !reflect.DeepEqual(specs[1], want) || len(s.Chat.Turns) != 2 {
				t.Fatalf("second spec = %+v, want %+v; turns = %v", specs[1], want, s.Chat.Turns)
			}
			if err := m.Send(c.ID, "third", ""); err == nil || err.Error() != "token budget used up; raise it or start fresh" {
				t.Fatalf("budget refusal = %v", err)
			}
		})
	}
}

func TestManagerRefusalsAndStop(t *testing.T) {
	m, finished := testChatManager(t, "claude", managerTierConfig("claude", "haiku"))
	c, err := m.New("/project", "account", "read", 0)
	if err != nil {
		t.Fatal(err)
	}
	s, err := m.State(c.ID)
	if err != nil || len(s.Tiers) != 2 || !s.Tiers[0].Unlocked || s.Tiers[1].Unlocked || !strings.Contains(s.Tiers[1].Reason, "Premium needs confidence 95") {
		t.Fatalf("tiers = %+v, %v", s.Tiers, err)
	}
	if err := m.Send(c.ID, "locked", "premium"); err == nil || err.Error() != s.Tiers[1].Reason {
		t.Fatalf("model refusal = %v", err)
	}
	if err := m.Send(c.ID, " \t", ""); err == nil || err.Error() != "empty prompt" {
		t.Fatalf("empty prompt refusal = %v", err)
	}
	r := newFakeManagerRunner(nil, false)
	t.Cleanup(r.Stop)
	m.Start = func(Spec, string) (Runner, error) { return r, nil }
	if err := m.Send(c.ID, "first", ""); err != nil {
		t.Fatal(err)
	}
	if s, err := m.State(c.ID); err != nil || !s.Running || s.Chat.SessionID == "" {
		t.Fatalf("active state = %+v, %v", s, err)
	}
	if err := m.Send(c.ID, "second", ""); err == nil || err.Error() != "turn already running" {
		t.Fatalf("running refusal = %v", err)
	}
	if err := m.Stop(c.ID); err != nil {
		t.Fatal(err)
	}
	if turn := waitManagerTurn(t, m, finished).Chat.Turns[0]; turn.Outcome != confidence.Stopped {
		t.Fatalf("stopped turn = %+v", turn)
	}
}

func TestManagerErrorOutcome(t *testing.T) {
	for _, tc := range []struct {
		message string
		stopped bool
	}{
		{"driver failed", false},
		{"token budget reached", true},
	} {
		t.Run(tc.message, func(t *testing.T) {
			m, finished := testChatManager(t, "codex", nil)
			c, err := m.New("/project", "account", "read", 0)
			if err != nil {
				t.Fatal(err)
			}
			r := newFakeManagerRunner([]Event{{Kind: KindError, Error: tc.message}}, true)
			r.stopped.Store(tc.stopped)
			m.Start = func(Spec, string) (Runner, error) { return r, nil }
			if err := m.Send(c.ID, "first", ""); err != nil {
				t.Fatal(err)
			}
			if turn := waitManagerTurn(t, m, finished).Chat.Turns[0]; turn.Outcome != confidence.Failed || turn.Error != tc.message {
				t.Fatalf("failed turn = %+v", turn)
			}
		})
	}
}

func receiveManager[T any](t *testing.T, ch <-chan T) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for manager callback")
		var zero T
		return zero
	}
}

func TestManagerLiveStateAndClaudeSteer(t *testing.T) {
	m, finished := testChatManager(t, "claude", nil)
	c, err := m.New("/project", "account", "read", 100)
	if err != nil {
		t.Fatal(err)
	}
	other, err := m.New("/project", "account", "read", 100)
	if err != nil {
		t.Fatal(err)
	}
	r := newFakeManagerRunner([]Event{{Kind: KindTool, Tool: "Read"}, {Kind: KindText, Text: "streamed"}}, false)
	otherRunner := newFakeManagerRunner(nil, false)
	t.Cleanup(r.Stop)
	t.Cleanup(otherRunner.Stop)
	var steered string
	r.steer = func(text string) error { steered = text; return nil }
	streamed := make(chan struct{}, 1)
	m.OnEvent = func(_ string, e Event) {
		if e.Kind == KindText {
			streamed <- struct{}{}
		}
	}
	m.Start = func(_ Spec, prompt string) (Runner, error) {
		if prompt == "other" {
			return otherRunner, nil
		}
		return r, nil
	}
	if err := m.Steer(c.ID, "not yet"); err == nil || err.Error() != "no turn running" {
		t.Fatalf("idle steer = %v", err)
	}
	if err := m.FreshFromSummary(c.ID); err == nil {
		t.Fatal("summary accepted without turns")
	}
	if err := m.Send(c.ID, "first", ""); err != nil {
		t.Fatal(err)
	}
	if err := m.Send(other.ID, "other", ""); err != nil {
		t.Fatal(err)
	}
	ids := []string{c.ID, other.ID}
	slices.Sort(ids)
	if got := m.Running(); !slices.Equal(got, ids) {
		t.Fatalf("Running() = %v, want %v", got, ids)
	}
	if err := m.FreshFromSummary(c.ID); err == nil || err.Error() != "turn already running" {
		t.Fatalf("running summary refusal = %v", err)
	}
	if err := m.Steer(c.ID, " \t"); err == nil {
		t.Fatal("empty steer accepted")
	}
	if err := m.Steer(c.ID, "try this"); err != nil || steered != "try this" {
		t.Fatalf("steer = %q, %v", steered, err)
	}
	receiveManager(t, streamed)
	s, err := m.State(c.ID)
	if err != nil || !s.Running {
		t.Fatalf("live state = %+v, %v", s, err)
	}
	turn := &s.Chat.Turns[0]
	if turn.Reply != "streamed" || !slices.Equal(turn.Tools, []string{"Read"}) || !slices.Equal(turn.Steers, []string{"try this"}) {
		t.Fatalf("live turn = %+v", turn)
	}
	turn.Reply, turn.Tools[0], turn.Steers[0] = "mutated", "mutated", "mutated"
	r.closed.Do(func() { close(r.events) })
	if turn := waitManagerTurn(t, m, finished).Chat.Turns[0]; turn.Outcome != confidence.Steered || turn.Reply != "streamed" || turn.Tools[0] != "Read" || turn.Steers[0] != "try this" {
		t.Fatalf("finished turn = %+v", turn)
	}
	if err := m.Stop(other.ID); err != nil {
		t.Fatal(err)
	}
	waitManagerTurn(t, m, finished)
	if got := m.Running(); len(got) != 0 {
		t.Fatalf("Running() after completion = %v", got)
	}
}

func TestManagerCodexSteerRedirect(t *testing.T) {
	m, finished := testChatManager(t, "codex", nil)
	c, err := m.New("/project", "account", "read", 100)
	if err != nil {
		t.Fatal(err)
	}
	r := newFakeManagerRunner([]Event{{Kind: KindSession, SessionID: "saved-session"}}, false)
	t.Cleanup(r.Stop)
	type start struct {
		Spec
		prompt string
	}
	redirected := make(chan start, 1)
	m.Start = func(spec Spec, prompt string) (Runner, error) {
		if prompt == "first" {
			return r, nil
		}
		redirected <- start{spec, prompt}
		return newFakeManagerRunner(nil, true), nil
	}
	if err := m.Send(c.ID, "first", ""); err != nil {
		t.Fatal(err)
	}
	if err := m.Steer(c.ID, "try this"); err != nil || !r.Stopped() {
		t.Fatalf("redirect steer stopped = %v, err = %v", r.Stopped(), err)
	}
	first := receiveManager(t, finished).Turns[0]
	if first.Outcome != confidence.Steered || !slices.Equal(first.Steers, []string{"try this"}) {
		t.Fatalf("redirected turn = %+v", first)
	}
	if got := receiveManager(t, redirected); got.prompt != "Change of direction from the user: try this" || !got.Resume || got.SessionID != "saved-session" {
		t.Fatalf("redirect start = %+v", got)
	}
	if s := waitManagerTurn(t, m, finished); len(s.Chat.Turns) != 2 || s.Chat.Turns[1].Outcome != confidence.Completed {
		t.Fatalf("redirect state = %+v", s.Chat)
	}
}

func TestManagerSetBudget(t *testing.T) {
	m, _ := testChatManager(t, "claude", nil)
	c, err := m.New("/project", "account", "read", 100)
	if err != nil {
		t.Fatal(err)
	}
	changes := make(chan *Chat, 1)
	m.OnChange = func(c *Chat) { changes <- c }
	if err := m.SetBudget(c.ID, 0); err == nil {
		t.Fatal("zero budget accepted")
	}
	if err := m.SetBudget(c.ID, 200); err != nil {
		t.Fatal(err)
	}
	if got, err := m.Store.Load(c.ID); err != nil || got.Budget != 200 || receiveManager(t, changes).Budget != 200 {
		t.Fatalf("stored budget chat = %+v, %v", got, err)
	}
	r := newFakeManagerRunner(nil, false)
	t.Cleanup(r.Stop)
	m.Start = func(Spec, string) (Runner, error) { return r, nil }
	if err := m.Send(c.ID, "first", ""); err != nil {
		t.Fatal(err)
	}
	receiveManager(t, changes) // the update sent when the turn starts
	if err := m.SetBudget(c.ID, 300); err != nil {
		t.Fatal(err)
	}
	if s, err := m.State(c.ID); err != nil || !s.Running || s.Chat.Budget != 300 || receiveManager(t, changes).Budget != 300 {
		t.Fatalf("live budget state = %+v, %v", s, err)
	}
	if err := m.Stop(c.ID); err != nil {
		t.Fatal(err)
	}
	if s := waitManagerTurn(t, m, changes); s.Chat.Budget != 300 {
		t.Fatalf("final budget = %d", s.Chat.Budget)
	}
}

func TestManagerSeedFirstTurnOnly(t *testing.T) {
	m, finished := testChatManager(t, "claude", nil)
	c, err := m.New("/project", "account", "read", 100)
	if err != nil {
		t.Fatal(err)
	}
	c.Seed = "earlier summary"
	if err := m.Store.Save(c); err != nil {
		t.Fatal(err)
	}
	var runnerPrompt string
	m.Start = func(_ Spec, prompt string) (Runner, error) {
		runnerPrompt = prompt
		return newFakeManagerRunner(nil, true), nil
	}
	for i, tc := range []struct{ user, runner string }{
		{"first", "Summary of an earlier chat, for context:\nearlier summary\n\nfirst"},
		{"second", "second"},
	} {
		if err := m.Send(c.ID, tc.user, ""); err != nil {
			t.Fatal(err)
		}
		state := waitManagerTurn(t, m, finished)
		if runnerPrompt != tc.runner || state.Chat.Turns[i].Prompt != tc.user {
			t.Fatalf("runner prompt = %q, stored prompt = %q", runnerPrompt, state.Chat.Turns[i].Prompt)
		}
	}
}

func TestManagerFreshFromSummary(t *testing.T) {
	for _, tc := range []struct {
		name  string
		event Event
		kind  string
		text  string
	}{
		{"success", Event{Kind: KindText, Text: "the summary"}, KindFresh, ""},
		{"failure", Event{Kind: KindError, Error: "driver failed"}, KindError, "summary failed: driver failed"},
		{"empty", Event{Kind: KindDone}, KindError, "summary failed: empty reply"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m, _ := testChatManager(t, "claude", managerTierConfig("claude", "haiku"))
			c, err := m.New("/project", "account", "read", 100)
			if err != nil {
				t.Fatal(err)
			}
			c.Model, c.SessionID = "premium", "old-session"
			c.Turns = []Turn{{Prompt: strings.Repeat("\u00e9", 60), Outcome: confidence.Completed}}
			if err := m.Store.Save(c); err != nil {
				t.Fatal(err)
			}
			fresh := make(chan *Chat, 1)
			m.OnChange = func(chat *Chat) {
				if chat.ID != c.ID {
					fresh <- chat
				}
			}
			type chatEvent struct {
				id string
				Event
			}
			events := make(chan chatEvent, 1)
			m.OnEvent = func(id string, e Event) {
				if e.Kind == KindFresh || strings.HasPrefix(e.Error, "summary failed: ") {
					events <- chatEvent{id, e}
				}
			}
			var spec Spec
			var prompt string
			m.Start = func(s Spec, p string) (Runner, error) {
				spec, prompt = s, p
				return newFakeManagerRunner([]Event{tc.event}, true), nil
			}
			if err := m.FreshFromSummary(c.ID); err != nil {
				t.Fatal(err)
			}
			if spec.Model != "haiku" || !spec.Resume || spec.SessionID != c.SessionID || prompt != "Summarize this conversation so a new session can continue it: the goal, decisions made, files touched, and open items. Under 300 words. Reply with the summary only." {
				t.Fatalf("summary start = %+v; prompt = %q", spec, prompt)
			}
			event := receiveManager(t, events)
			if event.id != c.ID || event.Kind != tc.kind || event.Error != tc.text {
				t.Fatalf("summary event = %+v", event)
			}
			if tc.kind != KindFresh {
				if chats, err := m.List(); err != nil || len(chats) != 1 {
					t.Fatalf("chats after failed summary = %v, %v", chats, err)
				}
				return
			}
			child := receiveManager(t, fresh)
			if child.ID != event.Text || child.SeededFrom != c.ID || child.Seed != tc.event.Text || child.Title != "Fresh: "+strings.Repeat("\u00e9", 53) || child.Budget != c.Budget || child.Project != c.Project || child.Account != c.Account || child.Mode != c.Mode || child.SessionID != "" || len(child.Turns) != 0 {
				t.Fatalf("fresh chat = %+v", child)
			}
			if stored, err := m.Store.Load(child.ID); err != nil || !reflect.DeepEqual(stored, child) {
				t.Fatalf("stored fresh chat = %+v, %v", stored, err)
			}
		})
	}
}

func TestManagerRecover(t *testing.T) {
	m, _ := testChatManager(t, "codex", nil)
	c, err := m.New("/project", "account", "read", 100)
	if err != nil {
		t.Fatal(err)
	}
	c.Turns = []Turn{{Prompt: "done", Outcome: confidence.Completed}, {Prompt: "cut off"}}
	if err := m.Store.Save(c); err != nil {
		t.Fatal(err)
	}
	if err := m.Recover(); err != nil {
		t.Fatal(err)
	}
	got, err := m.Store.Load(c.ID)
	if err != nil {
		t.Fatal(err)
	}
	last := got.Turns[1]
	if last.Outcome != confidence.Stopped || last.Error == "" || last.Ended.IsZero() || got.Turns[0].Outcome != confidence.Completed {
		t.Fatalf("turns = %+v", got.Turns)
	}
}

func TestManagerSnapshotsEditTurnsAndRecordsReviews(t *testing.T) {
	m, finished := testChatManager(t, "claude", nil)
	var calls []string
	var mu sync.Mutex
	m.Snapshot = func(dir string) string {
		mu.Lock()
		defer mu.Unlock()
		calls = append(calls, dir)
		return []string{"tree-before", "tree-after"}[len(calls)-1]
	}
	release := make(chan struct{})
	r := newFakeManagerRunner([]Event{{Kind: KindTool, Tool: "Edit: /project/a.go"}}, false)
	m.Start = func(Spec, string) (Runner, error) {
		go func() { <-release; r.Stop() }()
		return r, nil
	}
	c, err := m.New("/project", "account", "edit", 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := m.Send(c.ID, "change a.go", ""); err != nil {
		t.Fatal(err)
	}
	if err := m.SetReview(c.ID, 0, "a.go", "accepted"); err == nil || !strings.Contains(err.Error(), "wait") {
		t.Fatalf("SetReview during a turn = %v, want a wait error", err)
	}
	close(release)
	s := waitManagerTurn(t, m, finished)
	turn := s.Chat.Turns[0]
	if turn.Before != "tree-before" || turn.After != "tree-after" || !slices.Equal(calls, []string{"/project", "/project"}) {
		t.Fatalf("turn snapshots = %q, %q; calls %v", turn.Before, turn.After, calls)
	}

	if err := m.SetReview(c.ID, 0, "a.go", "rejected"); err != nil {
		t.Fatal(err)
	}
	if err := m.SetReview(c.ID, 0, "a.go", "maybe"); err == nil {
		t.Fatal("unknown decision accepted")
	}
	if err := m.SetReview(c.ID, 3, "a.go", "accepted"); err == nil {
		t.Fatal("missing turn accepted")
	}
	s, err = m.State(c.ID)
	if err != nil || s.Chat.Turns[0].Reviews["a.go"] != "rejected" {
		t.Fatalf("reviews = %v, %v", s.Chat.Turns[0].Reviews, err)
	}
}

func TestManagerDoesNotSnapshotReadOnlyChats(t *testing.T) {
	m, finished := testChatManager(t, "claude", nil)
	m.Snapshot = func(string) string { t.Error("read-only chat took a snapshot"); return "x" }
	m.Start = func(Spec, string) (Runner, error) { return newFakeManagerRunner(nil, true), nil }
	c, err := m.New("/project", "account", "read", 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := m.Send(c.ID, "look", ""); err != nil {
		t.Fatal(err)
	}
	if turn := waitManagerTurn(t, m, finished).Chat.Turns[0]; turn.Before != "" || turn.After != "" {
		t.Fatalf("read-only turn has snapshots %q %q", turn.Before, turn.After)
	}
}
