package apiserver

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"

	"openrouting/internal/apikey"
	"openrouting/internal/chat"
)

type fakeRunner struct {
	events chan chat.Event
	stop   chan struct{}
}

func (r *fakeRunner) Events() <-chan chat.Event { return r.events }
func (r *fakeRunner) Steer(string) error        { return nil }
func (r *fakeRunner) Stop()                     { close(r.stop) }
func (r *fakeRunner) Stopped() bool {
	select {
	case <-r.stop:
		return true
	default:
		return false
	}
}

func finishedRun(events ...chat.Event) *fakeRunner {
	r := &fakeRunner{make(chan chat.Event, len(events)), make(chan struct{})}
	for _, event := range events {
		r.events <- event
	}
	close(r.events)
	return r
}

func testConfig(t *testing.T) Config {
	t.Helper()
	return Config{
		Verify: func(token string) (apikey.Key, bool) { return apikey.Key{Name: "test-key"}, token == "valid" },
		Models: func() ([]Model, error) {
			return []Model{{ID: "acct/demo", Account: "acct", CLI: "claude", Model: "demo"}}, nil
		},
		Target: func(account string) (chat.Target, error) {
			if account != "acct" {
				t.Errorf("target account = %q", account)
			}
			return chat.Target{CLI: "codex", Bin: "test-bin", Env: []string{"TEST=1"}}, nil
		},
		Start: func(chat.Spec, string) (chat.Runner, error) {
			t.Error("unexpected run")
			return finishedRun(), nil
		},
		Dir: "test-dir",
	}
}

const completionPath = "/v1/chat/completions"
const simpleBody = `{"model":"acct/demo","messages":[{"role":"user","content":"Hello"}]}`

func request(method, path, body string) *http.Request {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Authorization", "Bearer valid")
	return r
}

func post(c Config, body string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	New(c).ServeHTTP(w, request(http.MethodPost, completionPath, body))
	return w
}

func decode[T any](t *testing.T, data string) T {
	t.Helper()
	var value T
	if err := json.Unmarshal([]byte(data), &value); err != nil {
		t.Fatalf("invalid JSON %q: %v", data, err)
	}
	return value
}

func assertError(t *testing.T, w *httptest.ResponseRecorder, status int, code, typ string) errorBody {
	t.Helper()
	if w.Code != status {
		t.Fatalf("status = %d, want %d: %s", w.Code, status, w.Body)
	}
	e := decode[errorResponse](t, w.Body.String()).Error
	if e.Message == "" || e.Code != code || e.Type != typ {
		t.Fatalf("error = %+v, want nonempty message, code %q, type %q", e, code, typ)
	}
	return e
}

func TestAuth(t *testing.T) {
	c := testConfig(t)
	c.Touch = func(string) { t.Error("touched an unauthorized key") }
	for _, auth := range []string{"", "Bearer bad"} {
		for _, endpoint := range [][2]string{{http.MethodGet, "/v1/models"}, {http.MethodPost, completionPath}} {
			r := request(endpoint[0], endpoint[1], simpleBody)
			r.Header.Del("Authorization")
			if auth != "" {
				r.Header.Set("Authorization", auth)
			}
			w := httptest.NewRecorder()
			New(c).ServeHTTP(w, r)
			assertError(t, w, http.StatusUnauthorized, "invalid_api_key", "invalid_request_error")
		}
	}
}

func TestListModels(t *testing.T) {
	c := testConfig(t)
	var touched string
	c.Touch = func(name string) { touched = name }
	w := httptest.NewRecorder()
	New(c).ServeHTTP(w, request(http.MethodGet, "/v1/models", ""))
	want := `{"object":"list","data":[{"id":"acct/demo","object":"model","created":0,"owned_by":"acct"}]}`
	if w.Code != http.StatusOK || !reflect.DeepEqual(decode[any](t, w.Body.String()), decode[any](t, want)) || touched != "test-key" {
		t.Fatalf("status = %d, body = %s, touched = %q", w.Code, w.Body, touched)
	}
}

func TestCompletion(t *testing.T) {
	c := testConfig(t)
	c.Start = func(spec chat.Spec, prompt string) (chat.Runner, error) {
		want := chat.Spec{Backend: "codex", Bin: "test-bin", Env: []string{"TEST=1"}, Dir: "test-dir", Model: "demo", Mode: "read"}
		if !reflect.DeepEqual(spec, want) || prompt != "Hello" {
			t.Errorf("spec = %+v, prompt = %q", spec, prompt)
		}
		return finishedRun(
			chat.Event{Kind: chat.KindText, Text: "Hi"},
			chat.Event{Kind: chat.KindUsage, Usage: chat.Usage{Input: 2, CacheWrite: 3, CacheRead: 4, Output: 5}},
			chat.Event{Kind: chat.KindText, Text: " there"},
			chat.Event{Kind: chat.KindUsage, Usage: chat.Usage{Input: 1, Output: 2}},
			chat.Event{Kind: chat.KindDone},
		), nil
	}
	w := post(c, simpleBody)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", w.Code, w.Body)
	}
	got := decode[struct {
		completionMeta
		Choices []choice
		Usage   tokenUsage
	}](t, w.Body.String())
	if !regexp.MustCompile(`^chatcmpl-[0-9a-f]+$`).MatchString(got.ID) || got.Created <= 0 || got.Object != "chat.completion" || got.Model != "acct/demo" {
		t.Errorf("metadata = %+v", got.completionMeta)
	}
	if !reflect.DeepEqual(got.Choices, []choice{{0, message{"assistant", "Hi there"}, "stop"}}) || got.Usage != (tokenUsage{10, 7, 17}) {
		t.Fatalf("choices = %+v, usage = %+v", got.Choices, got.Usage)
	}
}

func TestStream(t *testing.T) {
	c := testConfig(t)
	c.Start = func(chat.Spec, string) (chat.Runner, error) {
		return finishedRun(
			chat.Event{Kind: chat.KindText, Text: "Hi"},
			chat.Event{Kind: chat.KindText, Text: "\nthere"},
			chat.Event{Kind: chat.KindUsage, Usage: chat.Usage{CacheRead: 3, Output: 2}},
			chat.Event{Kind: chat.KindDone},
		), nil
	}
	body := strings.TrimSuffix(simpleBody, "}") + `,"stream":true,"stream_options":{"include_usage":true}}`
	w := post(c, body)
	if w.Code != http.StatusOK || w.Header().Get("Content-Type") != "text/event-stream" || !w.Flushed {
		t.Fatalf("status = %d, headers = %v, flushed = %v", w.Code, w.Header(), w.Flushed)
	}
	frames := strings.Split(w.Body.String(), "\n\n")
	if len(frames) != 7 || frames[5] != "data: [DONE]" || frames[6] != "" {
		t.Fatalf("unexpected frames: %q", frames)
	}
	want := []string{
		`{"choices":[{"index":0,"delta":{"role":"assistant"},"finish_reason":null}]}`,
		`{"choices":[{"index":0,"delta":{"content":"Hi"},"finish_reason":null}]}`,
		`{"choices":[{"index":0,"delta":{"content":"\nthere"},"finish_reason":null}]}`,
		`{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`,
		`{"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}`,
	}
	var first completionMeta
	for i, frame := range frames[:5] {
		data, ok := strings.CutPrefix(frame, "data: ")
		if !ok {
			t.Fatalf("frame %d lacks data prefix: %q", i, frame)
		}
		meta := decode[completionMeta](t, data)
		if i == 0 {
			first = meta
		}
		if meta.Object != "chat.completion.chunk" || meta.Model != "acct/demo" || meta.ID == "" || meta.Created <= 0 || meta != first {
			t.Fatalf("frame %d metadata = %+v", i, meta)
		}
		got := decode[map[string]any](t, data)
		for _, field := range []string{"id", "model", "object", "created"} {
			delete(got, field)
		}
		if !reflect.DeepEqual(got, decode[map[string]any](t, want[i])) {
			t.Fatalf("frame %d = %s, want payload %s", i, data, want[i])
		}
	}
}

func TestCompletionErrors(t *testing.T) {
	t.Run("unknown model", func(t *testing.T) {
		body := strings.Replace(simpleBody, "acct/demo", "missing", 1)
		assertError(t, post(testConfig(t), body), http.StatusNotFound, "model_not_found", "invalid_request_error")
	})
	t.Run("non-text part", func(t *testing.T) {
		body := strings.Replace(simpleBody, `"Hello"`, `[{"type":"image_url"}]`, 1)
		assertError(t, post(testConfig(t), body), http.StatusBadRequest, "", "invalid_request_error")
	})
	t.Run("run error", func(t *testing.T) {
		c := testConfig(t)
		c.Start = func(chat.Spec, string) (chat.Runner, error) {
			return finishedRun(chat.Event{Kind: chat.KindError, Error: "driver failed"}), nil
		}
		e := assertError(t, post(c, simpleBody), http.StatusBadGateway, "", "api_error")
		if e.Message != "driver failed" {
			t.Errorf("error message = %q", e.Message)
		}
	})
	t.Run("error after text", func(t *testing.T) {
		c := testConfig(t)
		c.Start = func(chat.Spec, string) (chat.Runner, error) {
			return finishedRun(
				chat.Event{Kind: chat.KindText, Text: "Not logged in"},
				chat.Event{Kind: chat.KindError, Error: "Not logged in · Please run /login"},
			), nil
		}
		e := assertError(t, post(c, simpleBody), http.StatusBadGateway, "", "api_error")
		if e.Message != "Not logged in · Please run /login" {
			t.Errorf("error message = %q", e.Message)
		}
	})
}

func TestTranscript(t *testing.T) {
	c := testConfig(t)
	c.Start = func(_ chat.Spec, prompt string) (chat.Runner, error) {
		want := "System rules\n\nDeveloper rules\n\nUser: First question\n\nAssistant: First answer\n\nUser: Follow-up\n\nAssistant:"
		if prompt != want {
			t.Errorf("prompt = %q, want %q", prompt, want)
		}
		return finishedRun(), nil
	}
	w := post(c, `{"model":"acct/demo","ignored":true,"messages":[
		{"role":"system","content":"System rules"},
		{"role":"user","content":[{"type":"text","text":"First "},{"type":"text","text":"question"}]},
		{"role":"assistant","content":"First answer"},
		{"role":"developer","content":"Developer rules"},
		{"role":"user","content":"Follow-up"}]}`)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", w.Code, w.Body)
	}
}

func TestCancelStopsAndDrains(t *testing.T) {
	c := testConfig(t)
	runner := &fakeRunner{make(chan chat.Event), make(chan struct{})}
	started := make(chan struct{})
	c.Start = func(chat.Spec, string) (chat.Runner, error) {
		close(started)
		return runner, nil
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	eventsClosed := false
	defer func() {
		if !eventsClosed {
			close(runner.events)
		}
	}()
	done := make(chan struct{})
	go func() {
		defer close(done)
		New(c).ServeHTTP(httptest.NewRecorder(), request(http.MethodPost, completionPath, simpleBody).WithContext(ctx))
	}()
	deadline := time.After(5 * time.Second)
	select {
	case <-started:
	case <-deadline:
		t.Fatal("run did not start")
	}
	cancel()
	select {
	case <-runner.stop:
	case <-deadline:
		t.Fatal("cancel did not call Stop")
	}
	select {
	case runner.events <- chat.Event{Kind: chat.KindDone}:
	case <-deadline:
		t.Fatal("handler did not drain events")
	}
	close(runner.events)
	eventsClosed = true
	select {
	case <-done:
	case <-deadline:
		t.Fatal("handler did not exit after draining")
	}
}
