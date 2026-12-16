package cli

import (
	"bytes"
	"slices"
	"strings"
	"testing"
	"time"

	"openrouting/internal/apikey"
	"openrouting/internal/apiserver"
	"openrouting/internal/config"
	"openrouting/internal/ojson"
)

func TestModelsFor(t *testing.T) {
	layer, err := ojson.Decode([]byte(`{"backends":{"claude-2":{"extends":"claude"}}}`))
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := config.Build(layer.(*ojson.Object))
	if err != nil {
		t.Fatal(err)
	}
	models := modelsFor(cfg)
	for _, want := range []apiserver.Model{
		{ID: "claude", Account: "claude", CLI: "claude"},
		{ID: "claude-2", Account: "claude-2", CLI: "claude"},
		{ID: "claude-2/sonnet", Account: "claude-2", CLI: "claude", Model: "sonnet"},
	} {
		if !slices.Contains(models, want) {
			t.Errorf("missing model %+v", want)
		}
	}
	for _, model := range models {
		if model.CLI != "claude" && model.CLI != "codex" {
			t.Errorf("non-chat backend model: %+v", model)
		}
	}
}

func TestAPIKeyCommands(t *testing.T) {
	t.Setenv("OPENROUTING_HOME", t.TempDir())
	var out bytes.Buffer
	previous := Stdout
	Stdout = &out
	t.Cleanup(func() { Stdout = previous })

	if code, err := cmdKeyCreate("test-key"); code != 0 || err != nil {
		t.Fatalf("create: code %d, err %v", code, err)
	}
	token, notice, ok := strings.Cut(out.String(), "\n")
	if !ok || token == "" || notice != "Save this key now: it is not shown again.\n" {
		t.Fatal("create did not print a token and the one-time notice")
	}
	store := apikey.DefaultStore()
	key, ok := store.Verify(token)
	if !ok || key.Name != "test-key" {
		t.Fatal("created token did not verify for test-key")
	}

	out.Reset()
	if code, err := cmdKeyList(); code != 0 || err != nil {
		t.Fatalf("list: code %d, err %v", code, err)
	}
	header := []string{"NAME", "PREFIX", "CREATED", "LAST", "USED"}
	want := append(slices.Clone(header), key.Name, key.Prefix, key.Created.UTC().Format(time.RFC3339), "never")
	if !slices.Equal(strings.Fields(out.String()), want) {
		t.Fatal("list did not print the expected header and key metadata")
	}

	if code, err := cmdKeyRevoke("test-key"); code != 0 || err != nil {
		t.Fatalf("revoke: code %d, err %v", code, err)
	}
	if _, ok := store.Verify(token); ok {
		t.Fatal("revoked token still verifies")
	}
	out.Reset()
	if code, err := cmdKeyList(); code != 0 || err != nil {
		t.Fatalf("list after revoke: code %d, err %v", code, err)
	}
	if !slices.Equal(strings.Fields(out.String()), header) {
		t.Fatal("list after revoke should only print the header")
	}
}
