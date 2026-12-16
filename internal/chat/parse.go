package chat

import (
	"encoding/json"
	"regexp"
	"strings"
)

// Strip terminal escapes (CSI, OSC, and simple ESC sequences) before decoding.
var ansiEscape = regexp.MustCompile(`\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[@-Z\\-_])`)

func decodeLine(line string, dst any) bool {
	return json.Unmarshal([]byte(strings.TrimSpace(ansiEscape.ReplaceAllString(line, ""))), dst) == nil
}

func toolEvent(summary string) Event {
	n := 0
	for i := range summary {
		if n == 80 {
			summary = summary[:i]
			break
		}
		n++
	}
	return Event{Kind: KindTool, Tool: summary}
}

type claudeParser struct {
	sawDelta  bool
	seenUsage map[string]bool
}

func NewClaudeParser() Parser {
	return &claudeParser{seenUsage: make(map[string]bool)}
}

func (p *claudeParser) Parse(line string) []Event {
	var msg struct {
		Type      string `json:"type"`
		Subtype   string `json:"subtype"`
		SessionID string `json:"session_id"`
		Model     string `json:"model"`
		Event     struct {
			Type  string `json:"type"`
			Delta struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"delta"`
		} `json:"event"`
		Message *struct {
			ID      string `json:"id"`
			Content []struct {
				Type  string `json:"type"`
				Text  string `json:"text"`
				Name  string `json:"name"`
				Input struct {
					Command  string `json:"command"`
					FilePath string `json:"file_path"`
					Pattern  string `json:"pattern"`
					URL      string `json:"url"`
				} `json:"input"`
			} `json:"content"`
			Usage *struct {
				Input      int64 `json:"input_tokens"`
				CacheWrite int64 `json:"cache_creation_input_tokens"`
				CacheRead  int64 `json:"cache_read_input_tokens"`
				Output     int64 `json:"output_tokens"`
			} `json:"usage"`
		} `json:"message"`
		IsError    bool   `json:"is_error"`
		Result     string `json:"result"`
		ModelUsage map[string]struct {
			ContextWindow int64 `json:"contextWindow"`
		} `json:"modelUsage"`
	}
	if !decodeLine(line, &msg) {
		return nil
	}

	switch msg.Type {
	case "system":
		if msg.Subtype == "init" {
			return []Event{{Kind: KindSession, SessionID: msg.SessionID, Model: msg.Model}}
		}
	case "stream_event":
		if msg.Event.Type == "content_block_delta" && msg.Event.Delta.Type == "text_delta" {
			p.sawDelta = true
			return []Event{{Kind: KindText, Text: msg.Event.Delta.Text}}
		}
	case "assistant":
		m := msg.Message
		if m == nil {
			return nil
		}
		var events []Event
		for _, block := range m.Content {
			switch block.Type {
			case "text":
				if !p.sawDelta {
					events = append(events, Event{Kind: KindText, Text: block.Text})
				}
			case "tool_use":
				summary := block.Name
				for _, detail := range []string{block.Input.Command, block.Input.FilePath, block.Input.Pattern, block.Input.URL} {
					if detail != "" {
						summary += ": " + detail
						break
					}
				}
				events = append(events, toolEvent(summary))
			}
		}
		p.sawDelta = false
		if u := m.Usage; u != nil && !p.seenUsage[m.ID] {
			if m.ID != "" {
				p.seenUsage[m.ID] = true
			}
			events = append(events, Event{Kind: KindUsage, Usage: Usage{
				Input: u.Input, CacheWrite: u.CacheWrite, CacheRead: u.CacheRead, Output: u.Output,
			}})
		}
		return events
	case "result":
		if msg.IsError || msg.Subtype != "success" {
			text := msg.Result
			if text == "" {
				text = msg.Subtype
			}
			return []Event{{Kind: KindError, Error: text}}
		}
		done := Event{Kind: KindDone, SessionID: msg.SessionID}
		for _, usage := range msg.ModelUsage {
			done.ContextWindow = max(done.ContextWindow, usage.ContextWindow)
		}
		return []Event{done}
	}
	return nil
}

type codexParser struct{}

func NewCodexParser() Parser { return codexParser{} }

func (codexParser) Parse(line string) []Event {
	var msg struct {
		Type     string `json:"type"`
		ThreadID string `json:"thread_id"`
		Item     struct {
			Type    string `json:"type"`
			Text    string `json:"text"`
			Command string `json:"command"`
			Changes []struct {
				Path string `json:"path"`
			} `json:"changes"`
			Server string `json:"server"`
			Tool   string `json:"tool"`
			Query  string `json:"query"`
		} `json:"item"`
		Usage struct {
			Input  int64 `json:"input_tokens"`
			Cached int64 `json:"cached_input_tokens"`
			Write  int64 `json:"cache_write_input_tokens"`
			Output int64 `json:"output_tokens"`
		} `json:"usage"`
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
		Message string `json:"message"`
	}
	if !decodeLine(line, &msg) {
		return nil
	}

	switch msg.Type {
	case "thread.started":
		return []Event{{Kind: KindSession, SessionID: msg.ThreadID}}
	case "item.started":
		if msg.Item.Type == "command_execution" {
			return []Event{toolEvent("run: " + msg.Item.Command)}
		}
	case "item.completed":
		item := msg.Item
		switch item.Type {
		case "agent_message":
			return []Event{{Kind: KindText, Text: item.Text}}
		case "file_change":
			paths := make([]string, 0, len(item.Changes))
			for _, change := range item.Changes {
				paths = append(paths, change.Path)
			}
			return []Event{toolEvent("edit: " + strings.Join(paths, ", "))}
		case "mcp_tool_call":
			return []Event{toolEvent(item.Server + "." + item.Tool)}
		case "web_search":
			return []Event{toolEvent("search: " + item.Query)}
		}
	case "turn.completed":
		u := msg.Usage
		return []Event{
			{Kind: KindUsage, Usage: Usage{Input: max(0, u.Input-u.Cached-u.Write), CacheWrite: u.Write, CacheRead: u.Cached, Output: u.Output}},
			{Kind: KindDone},
		}
	case "turn.failed":
		return []Event{{Kind: KindError, Error: msg.Error.Message}}
	case "error":
		if strings.HasPrefix(strings.TrimSpace(msg.Message), "Reconnecting...") {
			return nil
		}
		return []Event{{Kind: KindError, Error: msg.Message}}
	}
	return nil
}
