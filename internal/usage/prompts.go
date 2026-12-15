package usage

import (
	"bytes"
	"encoding/json"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

// Prompt is a user message extracted from a session log.
type Prompt struct {
	Unix                                       int64
	Tool, Account, Project, Cwd, Session, Text string
}

type promptBlock struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

// ScanClaudePrompts extracts user prompts from a Claude Code session log.
func ScanClaudePrompts(path string) ([]Prompt, error) {
	var prompts []Prompt
	err := readLines(path, func(line []byte) {
		if !bytes.Contains(line, []byte(`"user"`)) {
			return
		}
		var entry struct {
			Type        string `json:"type"`
			Timestamp   string `json:"timestamp"`
			Session     string `json:"sessionId"`
			Cwd         string `json:"cwd"`
			IsMeta      bool   `json:"isMeta"`
			IsSidechain bool   `json:"isSidechain"`
			IsSummary   bool   `json:"isCompactSummary"`
			Message     struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		}
		if json.Unmarshal(line, &entry) != nil || entry.Type != "user" || entry.IsMeta || entry.IsSidechain || entry.IsSummary {
			return
		}
		var text string
		if json.Unmarshal(entry.Message.Content, &text) != nil {
			var blocks []promptBlock
			if json.Unmarshal(entry.Message.Content, &blocks) != nil {
				return
			}
			var parts []string
			for _, block := range blocks {
				switch block.Type {
				case "tool_result":
					return
				case "text":
					parts = append(parts, block.Text)
				}
			}
			text = strings.Join(parts, "\n")
		}
		text = strings.TrimSpace(text)
		// "[Request interrupted by user]" is a note Claude Code writes, not a prompt.
		if text == "" || strings.HasPrefix(text, "<") || strings.HasPrefix(text, "[Request interrupted") {
			return
		}
		ts, err := time.Parse(time.RFC3339Nano, entry.Timestamp)
		if err == nil {
			prompts = append(prompts, Prompt{Unix: ts.Unix(), Tool: "claude", Project: projectName(entry.Cwd), Cwd: entry.Cwd, Session: entry.Session, Text: capPromptText(text)})
		}
	})
	return prompts, err
}

// ScanCodexPrompts extracts user prompts from a Codex session log.
func ScanCodexPrompts(path string) ([]Prompt, error) {
	var prompts []Prompt
	var session, cwd string
	seen := make(map[string][]time.Time)
	err := readLines(path, func(line []byte) {
		var entry struct {
			Type      string `json:"type"`
			Timestamp string `json:"timestamp"`
			Payload   struct {
				Type    string        `json:"type"`
				ID      string        `json:"id"`
				Cwd     string        `json:"cwd"`
				Role    string        `json:"role"`
				Message string        `json:"message"`
				Content []promptBlock `json:"content"`
			} `json:"payload"`
		}
		if json.Unmarshal(line, &entry) != nil {
			return
		}
		p := entry.Payload
		var text string
		switch entry.Type {
		case "session_meta":
			session, cwd = p.ID, p.Cwd
			return
		case "turn_context":
			cwd = p.Cwd
			return
		case "event_msg":
			if p.Type != "user_message" {
				return
			}
			text = p.Message
		case "response_item":
			if p.Type != "message" || p.Role != "user" {
				return
			}
			var parts []string
			for _, block := range p.Content {
				if block.Type == "input_text" {
					parts = append(parts, block.Text)
				}
			}
			text = strings.Join(parts, "\n")
		default:
			return
		}
		text = strings.TrimSpace(text)
		if text == "" || strings.HasPrefix(text, "<") || strings.HasPrefix(text, "# AGENTS.md") {
			return
		}
		ts, err := time.Parse(time.RFC3339Nano, entry.Timestamp)
		if err != nil {
			return
		}
		for _, previous := range seen[text] {
			if delta := ts.Sub(previous); delta >= -5*time.Second && delta <= 5*time.Second {
				return
			}
		}
		seen[text] = append(seen[text], ts)
		prompts = append(prompts, Prompt{Unix: ts.Unix(), Tool: "codex", Project: projectName(cwd), Cwd: cwd, Session: session, Text: capPromptText(text)})
	})
	return prompts, err
}

func capPromptText(text string) string {
	const limit = 4000
	var count, end int
	for i := range text {
		if count == limit {
			return text[:end] + "\u2026"
		}
		end = i
		count++
	}
	return text
}

type cached struct {
	size    int64
	mod     time.Time
	prompts []Prompt
}

// PromptIndex caches parsed prompts in memory by log path.
type PromptIndex struct {
	mu    sync.Mutex
	files map[string]cached
}

// NewPromptIndex creates an empty prompt cache.
func NewPromptIndex() *PromptIndex {
	return &PromptIndex{files: make(map[string]cached)}
}

// Prompts returns prompts at or after since, newest first.
func (x *PromptIndex) Prompts(sources []Source, since time.Time) []Prompt {
	x.mu.Lock()
	defer x.mu.Unlock()
	var prompts []Prompt
	for _, source := range sources {
		var scan func(string) ([]Prompt, error)
		switch source.Tool {
		case "claude":
			scan = ScanClaudePrompts
		case "codex":
			scan = ScanCodexPrompts
		default:
			continue
		}
		for _, path := range source.Files() {
			info, err := os.Stat(path)
			if err != nil || info.ModTime().Before(since) {
				continue
			}
			entry, ok := x.files[path]
			if !ok || entry.size != info.Size() || !entry.mod.Equal(info.ModTime()) {
				parsed, err := scan(path)
				if err != nil {
					continue
				}
				entry = cached{size: info.Size(), mod: info.ModTime(), prompts: parsed}
				x.files[path] = entry
			}
			for _, prompt := range entry.prompts {
				if prompt.Unix >= since.Unix() {
					prompt.Account = source.Account
					prompts = append(prompts, prompt)
				}
			}
		}
	}
	sort.SliceStable(prompts, func(i, j int) bool { return prompts[i].Unix > prompts[j].Unix })
	return prompts
}
