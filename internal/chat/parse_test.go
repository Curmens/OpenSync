package chat

import (
	"bufio"
	"os"
	"slices"
	"strings"
	"testing"
)

func TestReplay(t *testing.T) {
	for _, tc := range []struct {
		fixture string
		parser  Parser
		want    []Event
	}{
		{
			fixture: "testdata/claude.jsonl",
			parser:  NewClaudeParser(),
			want: []Event{
				{Kind: KindSession, SessionID: "S", Model: "M"},
				{Kind: KindText, Text: "Hel"},
				{Kind: KindText, Text: "lo"},
				{Kind: KindTool, Tool: "Bash: ls"},
				{Kind: KindUsage, Usage: Usage{Input: 1, CacheWrite: 2, CacheRead: 3, Output: 4}},
				{Kind: KindTool, Tool: "Read: README.md"},
				{Kind: KindText, Text: "All set."},
				{Kind: KindUsage, Usage: Usage{Input: 5, Output: 6}},
				{Kind: KindDone, SessionID: "S", ContextWindow: 200000},
			},
		},
		{
			fixture: "testdata/codex.jsonl",
			parser:  NewCodexParser(),
			want: []Event{
				{Kind: KindSession, SessionID: "T"},
				{Kind: KindTool, Tool: "run: ls"},
				{Kind: KindTool, Tool: "edit: p, q"},
				{Kind: KindTool, Tool: "docs.read"},
				{Kind: KindTool, Tool: "search: Go docs"},
				{Kind: KindText, Text: "X"},
				{Kind: KindUsage, Usage: Usage{Input: 60, CacheRead: 40, Output: 7}},
				{Kind: KindDone},
			},
		},
	} {
		t.Run(tc.fixture, func(t *testing.T) {
			f, err := os.Open(tc.fixture)
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			var got []Event
			scanner := bufio.NewScanner(f)
			for scanner.Scan() {
				got = append(got, tc.parser.Parse(scanner.Text())...)
			}
			if err := scanner.Err(); err != nil {
				t.Fatal(err)
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("events = %+v\nwant     %+v", got, tc.want)
			}
		})
	}
}

func TestParseLine(t *testing.T) {
	wide := strings.Repeat("\u754c", 81)
	for _, tc := range []struct {
		name   string
		parser Parser
		line   string
		want   []Event
	}{
		{"Claude error text", NewClaudeParser(), `{"type":"result","subtype":"success","is_error":true,"result":"failed"}`, []Event{{Kind: KindError, Error: "failed"}}},
		{"Claude error subtype", NewClaudeParser(), `{"type":"result","subtype":"error_max_turns"}`, []Event{{Kind: KindError, Error: "error_max_turns"}}},
		{"Codex failed turn", NewCodexParser(), `{"type":"turn.failed","error":{"message":"failed"}}`, []Event{{Kind: KindError, Error: "failed"}}},
		{"Codex reconnect notice", NewCodexParser(), `{"type":"error","message":"Reconnecting... 1/5 (unexpected status 401 Unauthorized)"}`, nil},
		{"Codex error", NewCodexParser(), `{"type":"error","message":"boom"}`, []Event{{Kind: KindError, Error: "boom"}}},
		{"Codex input floor", NewCodexParser(), `{"type":"turn.completed","usage":{"input_tokens":2,"cached_input_tokens":3}}`, []Event{{Kind: KindUsage, Usage: Usage{CacheRead: 3}}, {Kind: KindDone}}},
		{"ANSI and carriage return", NewCodexParser(), " \x1b[32m" + `{"type":"thread.started","thread_id":"T"}` + "\x1b[0m\r", []Event{{Kind: KindSession, SessionID: "T"}}},
		{"Claude tool truncation", NewClaudeParser(), `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"` + wide + `"}}]}}`, []Event{{Kind: KindTool, Tool: "Bash: " + strings.Repeat("\u754c", 74)}}},
		{"Codex tool truncation", NewCodexParser(), `{"type":"item.started","item":{"type":"command_execution","command":"` + wide + `"}}`, []Event{{Kind: KindTool, Tool: "run: " + strings.Repeat("\u754c", 75)}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.parser.Parse(tc.line); !slices.Equal(got, tc.want) {
				t.Fatalf("events = %+v; want %+v", got, tc.want)
			}
		})
	}
}

func TestIgnoredLines(t *testing.T) {
	for _, parser := range []Parser{NewClaudeParser(), NewCodexParser()} {
		for _, line := range []string{"", " \r", "not JSON", `{"type":`, `{"type":"unknown"}`, `[]`, `null`} {
			if got := parser.Parse(line); got != nil {
				t.Errorf("%T.Parse(%q) = %+v; want nil", parser, line, got)
			}
		}
	}
}

func TestUsage(t *testing.T) {
	u := Usage{Input: 1, CacheWrite: 2, CacheRead: 3, Output: 4}
	if total, context := u.Total(), u.ContextTokens(); total != 10 || context != 6 {
		t.Fatalf("Total() = %d, ContextTokens() = %d; want 10, 6", total, context)
	}
}
