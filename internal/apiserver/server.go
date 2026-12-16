package apiserver

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"openrouting/internal/apikey"
	"openrouting/internal/chat"
)

type Model struct{ ID, Account, CLI, Model string }

type Config struct {
	Verify        func(token string) (apikey.Key, bool)
	Touch         func(name string)
	Models        func() ([]Model, error)
	Target        func(account string) (chat.Target, error)
	Start         func(chat.Spec, string) (chat.Runner, error)
	Dir           string
	MaxConcurrent int
}

type server struct {
	Config
	slots chan struct{}
}

func New(c Config) http.Handler {
	if c.MaxConcurrent <= 0 {
		c.MaxConcurrent = 4
	}
	return &server{Config: c, slots: make(chan struct{}, c.MaxConcurrent)}
}

type errorBody struct {
	Message string `json:"message"`
	Type    string `json:"type"`
	Code    string `json:"code"`
}

type errorResponse struct {
	Error errorBody `json:"error"`
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, message, typ, code string) {
	writeJSON(w, status, errorResponse{errorBody{message, typ, code}})
}

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	auth := strings.Fields(r.Header.Get("Authorization"))
	if len(auth) == 2 && strings.EqualFold(auth[0], "Bearer") && s.Verify != nil {
		if key, ok := s.Verify(auth[1]); ok {
			if s.Touch != nil {
				s.Touch(key.Name)
			}
			s.route(w, r)
			return
		}
	}
	writeError(w, http.StatusUnauthorized, "Invalid API key", "invalid_request_error", "invalid_api_key")
}

func (s *server) route(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/v1/models":
		if r.Method == http.MethodGet {
			s.listModels(w)
			return
		}
		w.Header().Set("Allow", http.MethodGet)
	case "/v1/chat/completions":
		if r.Method == http.MethodPost {
			s.complete(w, r)
			return
		}
		w.Header().Set("Allow", http.MethodPost)
	default:
		writeError(w, http.StatusNotFound, "Unknown route", "invalid_request_error", "not_found")
		return
	}
	writeError(w, http.StatusMethodNotAllowed, "Method not allowed", "invalid_request_error", "method_not_allowed")
}

func (s *server) listModels(w http.ResponseWriter) {
	models, err := s.Models()
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error(), "api_error", "")
		return
	}
	type entry struct {
		ID      string `json:"id"`
		Object  string `json:"object"`
		Created int    `json:"created"`
		OwnedBy string `json:"owned_by"`
	}
	data := make([]entry, 0, len(models))
	for _, m := range models {
		data = append(data, entry{ID: m.ID, Object: "model", OwnedBy: m.Account})
	}
	writeJSON(w, http.StatusOK, struct {
		Object string  `json:"object"`
		Data   []entry `json:"data"`
	}{"list", data})
}

type message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type completionRequest struct {
	Model    string `json:"model"`
	Messages []struct {
		Role    string          `json:"role"`
		Content json.RawMessage `json:"content"`
	} `json:"messages"`
	Stream        bool `json:"stream"`
	StreamOptions struct {
		IncludeUsage bool `json:"include_usage"`
	} `json:"stream_options"`
}

func contentText(raw json.RawMessage) (string, error) {
	if len(raw) > 0 {
		switch raw[0] {
		case '"':
			var text string
			err := json.Unmarshal(raw, &text)
			return text, err
		case '[':
			var parts []struct {
				Type string  `json:"type"`
				Text *string `json:"text"`
			}
			if err := json.Unmarshal(raw, &parts); err != nil {
				return "", err
			}
			var text strings.Builder
			for _, p := range parts {
				if p.Type != "text" || p.Text == nil {
					return "", errors.New("only text content parts are supported")
				}
				text.WriteString(*p.Text)
			}
			return text.String(), nil
		}
	}
	return "", errors.New("message content must be a string or an array of text parts")
}

func (req completionRequest) prompt() (string, error) {
	if req.Model == "" || len(req.Messages) == 0 {
		return "", errors.New("model and messages are required")
	}
	var instructions []string
	var turns []message
	for _, m := range req.Messages {
		text, err := contentText(m.Content)
		if err != nil {
			return "", err
		}
		switch m.Role {
		case "system", "developer":
			instructions = append(instructions, text)
		case "user", "assistant":
			turns = append(turns, message{m.Role, text})
		default:
			return "", errors.New("unsupported message role")
		}
	}
	var prompt strings.Builder
	if len(instructions) > 0 {
		prompt.WriteString(strings.Join(instructions, "\n\n"))
		prompt.WriteString("\n\n")
	}
	if len(turns) == 1 && turns[0].Role == "user" {
		prompt.WriteString(turns[0].Content)
	} else {
		for _, turn := range turns {
			if turn.Role == "user" {
				prompt.WriteString("User: ")
			} else {
				prompt.WriteString("Assistant: ")
			}
			prompt.WriteString(turn.Content)
			prompt.WriteString("\n\n")
		}
		prompt.WriteString("Assistant:")
	}
	return prompt.String(), nil
}

func (s *server) complete(w http.ResponseWriter, r *http.Request) {
	var req completionRequest
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&req); err != nil || dec.Decode(new(json.RawMessage)) != io.EOF {
		writeError(w, http.StatusBadRequest, "Invalid JSON request body", "invalid_request_error", "")
		return
	}
	prompt, err := req.prompt()
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error(), "invalid_request_error", "")
		return
	}
	models, err := s.Models()
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error(), "api_error", "")
		return
	}
	for _, m := range models {
		if m.ID == req.Model {
			s.run(w, r.Context(), req, m, prompt)
			return
		}
	}
	writeError(w, http.StatusNotFound, "Unknown model: "+req.Model, "invalid_request_error", "model_not_found")
}

func (s *server) run(w http.ResponseWriter, ctx context.Context, req completionRequest, m Model, prompt string) {
	select {
	case s.slots <- struct{}{}:
		defer func() { <-s.slots }()
	case <-ctx.Done():
		return
	}
	if ctx.Err() != nil {
		return
	}
	t, err := s.Target(m.Account)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error(), "api_error", "")
		return
	}
	if ctx.Err() != nil {
		return
	}
	runner, err := s.Start(chat.Spec{Backend: t.CLI, Bin: t.Bin, Env: t.Env, Dir: s.Dir, Model: m.Model, Mode: "read"}, prompt)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error(), "api_error", "")
		return
	}
	serveRun(w, ctx, runner, req)
}

type completionMeta struct {
	ID      string `json:"id"`
	Object  string `json:"object"`
	Created int64  `json:"created"`
	Model   string `json:"model"`
}

type tokenUsage struct {
	Prompt     int64 `json:"prompt_tokens"`
	Completion int64 `json:"completion_tokens"`
	Total      int64 `json:"total_tokens"`
}

type choice struct {
	Index        int     `json:"index"`
	Message      message `json:"message"`
	FinishReason string  `json:"finish_reason"`
}

type streamChoice struct {
	Index        int               `json:"index"`
	Delta        map[string]string `json:"delta"`
	FinishReason *string           `json:"finish_reason"`
}

func serveRun(w http.ResponseWriter, ctx context.Context, runner chat.Runner, req completionRequest) {
	events := runner.Events()
	closed := false
	defer func() {
		if !closed {
			runner.Stop()
			for range events {
			}
		}
	}()
	if ctx.Err() != nil {
		return
	}
	var random [16]byte
	_, _ = rand.Read(random[:])
	meta := completionMeta{"chatcmpl-" + hex.EncodeToString(random[:]), "chat.completion", time.Now().Unix(), req.Model}
	var usage tokenUsage
	flush := http.NewResponseController(w).Flush
	send := func(value any) bool {
		var data []byte
		if value == nil {
			data = []byte("[DONE]")
		} else {
			var err error
			data, err = json.Marshal(value)
			if err != nil {
				return false
			}
		}
		_, err := io.WriteString(w, "data: "+string(data)+"\n\n")
		return err == nil && flush() == nil
	}
	chunk := func(choices []streamChoice, usage *tokenUsage) bool {
		return send(struct {
			completionMeta
			Choices []streamChoice `json:"choices"`
			Usage   *tokenUsage    `json:"usage,omitempty"`
		}{meta, choices, usage})
	}
	if req.Stream {
		meta.Object = "chat.completion.chunk"
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		if !chunk([]streamChoice{{Delta: map[string]string{"role": "assistant"}}}, nil) {
			return
		}
	}
	var text strings.Builder
	var failed bool
	for !closed {
		select {
		case <-ctx.Done():
			return
		case event, ok := <-events:
			if ctx.Err() != nil {
				return
			}
			closed = !ok
			if closed || failed {
				continue
			}
			switch event.Kind {
			case chat.KindText:
				if req.Stream {
					if !chunk([]streamChoice{{Delta: map[string]string{"content": event.Text}}}, nil) {
						return
					}
				} else {
					text.WriteString(event.Text)
				}
			case chat.KindUsage:
				usage.Prompt += event.Usage.ContextTokens()
				usage.Completion += event.Usage.Output
			case chat.KindError:
				if req.Stream {
					failed = true
					if !send(errorResponse{errorBody{event.Error, "api_error", ""}}) || !send(nil) {
						return
					}
				} else {
					// A CLI error fails the request even after some text,
					// e.g. Claude Code's "Not logged in" reply.
					failed = true
					writeError(w, http.StatusBadGateway, event.Error, "api_error", "")
				}
			}
		}
	}
	if failed {
		return
	}
	usage.Total = usage.Prompt + usage.Completion
	stop := "stop"
	if req.Stream {
		if !chunk([]streamChoice{{Delta: map[string]string{}, FinishReason: &stop}}, nil) {
			return
		}
		if req.StreamOptions.IncludeUsage && !chunk([]streamChoice{}, &usage) {
			return
		}
		send(nil)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		completionMeta
		Choices []choice   `json:"choices"`
		Usage   tokenUsage `json:"usage"`
	}{meta, []choice{{Message: message{"assistant", text.String()}, FinishReason: stop}}, usage})
}
