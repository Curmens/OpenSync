package main

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"openrouting/internal/chat"
	"openrouting/internal/usage"
)

func TestPromptQueryNormalized(t *testing.T) {
	for _, tc := range []struct{ days, limit, wantDays, wantLimit int }{
		{0, 0, 30, 200},
		{-1, -1, 1, 1},
		{366, 1001, 365, 1000},
		{3, 8, 3, 8},
	} {
		q := PromptQuery{Text: "hello", Project: "app", Account: "work", Days: tc.days, Limit: tc.limit}
		want := q
		want.Days, want.Limit = tc.wantDays, tc.wantLimit
		if got := q.normalized(); got != want {
			t.Errorf("%+v normalized to %+v, want %+v", q, got, want)
		}
	}
}

func TestPromptQueryMatch(t *testing.T) {
	item := PromptItem{Text: "Hello Cockpit", Project: "app", Account: "work"}
	for _, tc := range []struct {
		q    PromptQuery
		want bool
	}{
		{PromptQuery{}, true},
		{PromptQuery{Text: "LO COCK", Project: "app", Account: "work"}, true},
		{PromptQuery{Text: "missing"}, false},
		{PromptQuery{Project: "App"}, false},
		{PromptQuery{Account: "Work"}, false},
	} {
		if got := tc.q.match(item); got != tc.want {
			t.Errorf("%+v match = %v, want %v", tc.q, got, tc.want)
		}
	}
}

func TestSortAndLimitPrompts(t *testing.T) {
	first := PromptItem{Unix: 2, Text: "first"}
	second := PromptItem{Unix: 2, Text: "second"}
	if got := sortAndLimit([]PromptItem{{Unix: 1}, first, second}, 2); !slices.Equal(got, []PromptItem{first, second}) {
		t.Fatalf("sortAndLimit = %+v", got)
	}
}

func newCockpitUsageFixture(t *testing.T, log string) *UsageService {
	t.Helper()
	dir := t.TempDir()
	project := filepath.Join(dir, "projects", "x")
	if err := os.MkdirAll(project, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(project, "s.jsonl"), []byte(log), 0o600); err != nil {
		t.Fatal(err)
	}
	return &UsageService{
		cachePath: filepath.Join(dir, "cache.json"),
		sources:   func() []usage.Source { return []usage.Source{{Tool: "claude", Account: "work", Dir: dir}} },
		now:       func() time.Time { return cockpitFixtureTime },
	}
}

var cockpitFixtureTime = time.Date(2026, time.January, 10, 12, 0, 0, 0, time.UTC)

func TestUsageServiceSessions(t *testing.T) {
	now := cockpitFixtureTime
	row := func(at time.Time, session, id, cwd, model string) string {
		return fmt.Sprintf(`{"type":"assistant","timestamp":%q,"sessionId":%q,"cwd":%q,"requestId":%q,"message":{"id":%q,"model":%q,"usage":{"input_tokens":2,"output_tokens":3}}}`+"\n",
			at.Format(time.RFC3339), session, cwd, id, id, model)
	}
	cutoff := now.AddDate(0, 0, -14)
	s := newCockpitUsageFixture(t,
		row(now, "s1", "r1", "/w/app", "latest")+
			row(cutoff, "s1", "r2", "/w/old", "earliest")+
			row(now.Add(-time.Hour), "s2", "r3", "/w/other", "other")+
			row(cutoff.Add(-time.Second), "s1", "r4", "/w/stale", "stale"))
	got, err := s.Sessions(0)
	want := []SessionInfo{
		{Session: "s1", Account: "work", Tool: "claude", Model: "latest", Project: "app", First: cutoff.Unix(), Last: now.Unix(), Tokens: 10, Records: 2},
		{Session: "s2", Account: "work", Tool: "claude", Model: "other", Project: "other", First: now.Add(-time.Hour).Unix(), Last: now.Add(-time.Hour).Unix(), Tokens: 5, Records: 1},
	}
	if err != nil || !slices.Equal(got, want) {
		t.Fatalf("Sessions(0) = %+v, %v; want %+v", got, err, want)
	}
}

func TestUsageServicePrompts(t *testing.T) {
	at := cockpitFixtureTime.Add(-time.Hour)
	s := newCockpitUsageFixture(t, fmt.Sprintf(`{"type":"user","timestamp":%q,"sessionId":"s1","cwd":"/w/app","message":{"content":"hello cockpit"}}`+"\n", at.Format(time.RFC3339)))
	q := PromptQuery{Text: "COCKPIT", Project: "app", Account: "work"}
	got, err := s.Prompts(q)
	want := []PromptItem{{Unix: at.Unix(), Source: "claude", Account: "work", Project: "app", Session: "s1", Text: "hello cockpit"}}
	if err != nil || !slices.Equal(got, want) {
		t.Fatalf("Prompts(%+v) = %+v, %v; want %+v", q, got, err, want)
	}
	for _, q := range []PromptQuery{{Text: "missing", Account: "work"}, {Text: "cockpit", Account: "personal"}} {
		if got, err := s.Prompts(q); err != nil || len(got) != 0 {
			t.Errorf("Prompts(%+v) = %+v, %v; want no matches", q, got, err)
		}
	}
}

func TestChatServicePrompts(t *testing.T) {
	t.Setenv("OPENROUTING_HOME", t.TempDir())
	root := chatTestProject(t)
	svc := NewChatService()
	now := time.Now()
	c := &chat.Chat{ID: "chat1", Project: root, Account: "codex", SessionID: "session1", Turns: []chat.Turn{
		{Started: now.Add(-2 * time.Hour), Prompt: "older prompt"},
		{Started: now.Add(-time.Hour), Prompt: "latest prompt"},
		{Started: now, Prompt: ""},
		{Started: now.AddDate(0, 0, -2), Prompt: "stale prompt"},
	}}
	if err := svc.manager.Store.Save(c); err != nil {
		t.Fatal(err)
	}
	latest := PromptItem{Unix: c.Turns[1].Started.Unix(), Source: "app", Account: c.Account, Project: filepath.Base(root), Session: c.SessionID, ChatID: c.ID, Text: c.Turns[1].Prompt}
	older := latest
	older.Unix, older.Text = c.Turns[0].Started.Unix(), c.Turns[0].Prompt
	if got, err := svc.Prompts(PromptQuery{Days: 1}); err != nil || !slices.Equal(got, []PromptItem{latest, older}) {
		t.Fatalf("recent chat prompts = %+v, %v; want %+v, %+v", got, err, latest, older)
	}
	q := PromptQuery{Text: "PROMPT", Project: filepath.Base(root), Account: c.Account, Days: 1, Limit: 1}
	if got, err := svc.Prompts(q); err != nil || !slices.Equal(got, []PromptItem{latest}) {
		t.Fatalf("Prompts(%+v) = %+v, %v; want %+v", q, got, err, latest)
	}
}
