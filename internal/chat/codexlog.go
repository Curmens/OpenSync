package chat

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

// CodexSessionInfo reads the model and context window of a Codex thread from its
// session log under codexHome, since `codex exec --json` does not print them.
// It returns zeros when the log or the fields are missing.
func CodexSessionInfo(codexHome, threadID string) (window int64, model string) {
	if threadID == "" || strings.ContainsAny(threadID, `/\*?[`) {
		return 0, ""
	}
	matches, _ := filepath.Glob(filepath.Join(codexHome, "sessions", "*", "*", "*", "rollout-*-"+threadID+".jsonl"))
	if len(matches) == 0 {
		return 0, ""
	}
	f, err := os.Open(matches[len(matches)-1])
	if err != nil {
		return 0, ""
	}
	defer f.Close()
	br := bufio.NewReaderSize(f, 64*1024)
	for {
		line, err := br.ReadString('\n')
		if strings.Contains(line, `"model_context_window"`) || strings.Contains(line, `"turn_context"`) {
			var rec struct {
				Type    string `json:"type"`
				Payload struct {
					Type  string `json:"type"`
					Model string `json:"model"`
					Info  *struct {
						Window int64 `json:"model_context_window"`
					} `json:"info"`
				} `json:"payload"`
			}
			if json.Unmarshal([]byte(line), &rec) == nil {
				if rec.Type == "turn_context" && rec.Payload.Model != "" {
					model = rec.Payload.Model
				}
				if rec.Payload.Info != nil && rec.Payload.Info.Window > 0 {
					window = rec.Payload.Info.Window
				}
			}
		}
		if err != nil {
			return window, model
		}
	}
}
