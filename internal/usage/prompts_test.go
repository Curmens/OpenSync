package usage

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestScanClaudePrompts(t *testing.T) {
	const prefix = `{"type":"user","timestamp":"2025-01-01T00:00:00.123456789Z","sessionId":"claude-1","cwd":"/work/app",`
	const msg = `"message":{"content":`
	path := filepath.Join(t.TempDir(), "claude.jsonl")
	writePromptLog(t, path, strings.Join([]string{
		prefix + msg + `"  Fix the tests.  "}}`,
		prefix + `"isMeta":true,` + msg + `"meta"}}`,
		prefix + `"isSidechain":true,` + msg + `"sidechain"}}`,
		prefix + `"isCompactSummary":true,` + msg + `"This session is being continued from a previous conversation."}}`,
		prefix + msg + `"[Request interrupted by user]"}}`,
		prefix + msg + `[{"type":"text","text":"not a prompt"},{"type":"tool_result"}]}}`,
		prefix + msg + `"  <command-name>/test</command-name>"}}`,
		prefix + msg + `" \n "}}`,
		prefix + msg + `[{"type":"text","text":"first"},{"type":"image"},{"type":"text","text":"second"}]}}`,
		prefix + msg + `"` + strings.Repeat("\u754c", 4001) + `"}}`,
	}, "\n"))

	got, err := ScanClaudePrompts(path)
	if err != nil || len(got) != 3 {
		t.Fatalf("ScanClaudePrompts returned %d prompts, error %v; want 3 prompts", len(got), err)
	}
	want := Prompt{Unix: 1735689600, Tool: "claude", Project: "app", Cwd: "/work/app", Session: "claude-1", Text: "Fix the tests."}
	if got[0] != want {
		t.Errorf("first prompt = %+v; want %+v", got[0], want)
	}
	if got[1].Text != "first\nsecond" {
		t.Errorf("block prompt = %q; want joined text blocks", got[1].Text)
	}
	if got[2].Text != strings.Repeat("\u754c", 3999)+"\u2026" {
		t.Error("long prompt was not capped at 4000 runes including the ellipsis")
	}
}

func TestScanCodexPrompts(t *testing.T) {
	path := filepath.Join(t.TempDir(), "codex.jsonl")
	writePromptLog(t, path, `{"timestamp":"2025-01-01T00:00:00Z","type":"session_meta","payload":{"id":"codex-1","cwd":"/work/initial"}}
{"timestamp":"2025-01-01T00:00:01Z","type":"event_msg","payload":{"type":"user_message","message":"Start here"}}
{"timestamp":"2025-01-01T00:00:02Z","type":"turn_context","payload":{"cwd":"/work/current"}}
{"timestamp":"2025-01-01T00:00:03Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":" <environment_context>"}]}}
{"timestamp":"2025-01-01T00:00:04Z","type":"event_msg","payload":{"type":"user_message","message":" # AGENTS.md\nInstructions"}}
{"timestamp":"2025-01-01T00:00:05Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":" first"},{"type":"input_image"},{"type":"input_text","text":"second "}]}}
{"timestamp":"2025-01-01T00:00:06.5Z","type":"event_msg","payload":{"type":"user_message","message":"Run the build"}}
{"timestamp":"2025-01-01T00:00:11.5Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Run the build"}]}}
{"timestamp":"2025-01-01T00:00:11.6Z","type":"event_msg","payload":{"type":"user_message","message":"Run the build"}}
`)

	got, err := ScanCodexPrompts(path)
	want := []Prompt{
		{Unix: 1735689601, Tool: "codex", Project: "initial", Cwd: "/work/initial", Session: "codex-1", Text: "Start here"},
		{Unix: 1735689605, Tool: "codex", Project: "current", Cwd: "/work/current", Session: "codex-1", Text: "first\nsecond"},
		{Unix: 1735689606, Tool: "codex", Project: "current", Cwd: "/work/current", Session: "codex-1", Text: "Run the build"},
		{Unix: 1735689611, Tool: "codex", Project: "current", Cwd: "/work/current", Session: "codex-1", Text: "Run the build"},
	}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("ScanCodexPrompts = %+v, %v; want %+v", got, err, want)
	}
}

func TestPromptIndex(t *testing.T) {
	sources := []Source{{Tool: "claude", Account: "work", Dir: t.TempDir()}}
	dir := filepath.Join(sources[0].Dir, "projects")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "active.jsonl")
	const log = `{"type":"user","timestamp":"2025-01-01T00:00:01Z","message":{"content":"older"}}
{"type":"user","timestamp":"2025-01-01T00:00:03Z","message":{"content":"newer"}}
{"type":"user","timestamp":"2025-01-01T00:00:02Z","message":{"content":"middle"}}
{"type":"user","timestamp":"2025-01-01T00:00:03Z","message":{"content":"equal"}}
`
	writePromptLog(t, path, log)
	since := time.Unix(1735689602, 0)
	mod := since.Add(time.Minute)
	if err := os.Chtimes(path, mod, mod); err != nil {
		t.Fatal(err)
	}
	stale := filepath.Join(dir, "stale.jsonl")
	writePromptLog(t, stale, log)
	if err := os.Chtimes(stale, since, since.Add(-time.Second)); err != nil {
		t.Fatal(err)
	}

	index := NewPromptIndex()
	want := []Prompt{
		{Unix: 1735689603, Tool: "claude", Account: "work", Text: "newer"},
		{Unix: 1735689603, Tool: "claude", Account: "work", Text: "equal"},
		{Unix: 1735689602, Tool: "claude", Account: "work", Text: "middle"},
	}
	if got := index.Prompts(sources, since); !reflect.DeepEqual(got, want) {
		t.Fatalf("Prompts = %+v; want %+v", got, want)
	}

	writePromptLog(t, path, strings.Replace(log, "newer", "other", 1))
	if err := os.Chtimes(path, mod, mod); err != nil {
		t.Fatal(err)
	}
	if got := index.Prompts(sources, since); !reflect.DeepEqual(got, want) {
		t.Fatalf("cached Prompts = %+v; want %+v", got, want)
	}

	mod = mod.Add(time.Second)
	if err := os.Chtimes(path, mod, mod); err != nil {
		t.Fatal(err)
	}
	want[0].Text = "other"
	if got := index.Prompts(sources, since); !reflect.DeepEqual(got, want) {
		t.Errorf("Prompts after mtime change = %+v; want %+v", got, want)
	}
}

func writePromptLog(t *testing.T, path, contents string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(contents), 0600); err != nil {
		t.Fatal(err)
	}
}
