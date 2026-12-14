package chat

import (
	"os"
	"path/filepath"
	"testing"
)

func TestCodexSessionInfo(t *testing.T) {
	home := t.TempDir()
	dir := filepath.Join(home, "sessions", "2026", "12", "14")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	log := `{"type":"session_meta","payload":{"id":"abc"}}
{"type":"turn_context","payload":{"model":"gpt-x"}}
not json
{"type":"event_msg","payload":{"type":"token_count","info":null}}
{"type":"event_msg","payload":{"type":"token_count","info":{"model_context_window":258400}}}
`
	if err := os.WriteFile(filepath.Join(dir, "rollout-2026-12-14T14-38-52-abc.jsonl"), []byte(log), 0o600); err != nil {
		t.Fatal(err)
	}
	if w, m := CodexSessionInfo(home, "abc"); w != 258400 || m != "gpt-x" {
		t.Fatalf("got %d %q", w, m)
	}
	for _, id := range []string{"", "missing", "*", "../abc"} {
		if w, m := CodexSessionInfo(home, id); w != 0 || m != "" {
			t.Fatalf("%q: got %d %q", id, w, m)
		}
	}
}

func TestCodexUsageCacheWrite(t *testing.T) {
	events := NewCodexParser().Parse(`{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":40,"cache_write_input_tokens":10,"output_tokens":7}}`)
	if len(events) != 2 || events[0].Usage != (Usage{Input: 50, CacheWrite: 10, CacheRead: 40, Output: 7}) {
		t.Fatalf("got %+v", events)
	}
}
