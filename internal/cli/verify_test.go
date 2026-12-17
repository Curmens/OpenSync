package cli

import (
	"encoding/json"
	"strings"
	"testing"
)

func (e *env) setupVerification(suites map[string]any) {
	e.writeGlobal(map[string]any{"verification": map[string]any{"ttl_seconds": 30, "suites": suites}})
}

func pyCheck(code string) []any { return []any{python(), "-c", code} }

func TestVerifyNoSuites(t *testing.T) {
	e := setup(t)
	code, _, errS := e.cli(nil, "verify")
	if code != 2 || !strings.Contains(errS, "no verification suites configured") {
		t.Fatalf("code %d\n%s", code, errS)
	}
}

func TestVerifyPassAndFail(t *testing.T) {
	e := setup(t)
	e.setupVerification(map[string]any{
		"ok":  []any{pyCheck("print('fine')")},
		"bad": []any{pyCheck("import sys; print('broken test'); sys.exit(1)"), pyCheck("print('after')")},
	})
	code, out, errS := e.cli(nil, "verify", "ok")
	if code != 0 || !strings.Contains(out, "PASS  [ok]") || !strings.Contains(out, "verification PASSED: 1 of 1") {
		t.Fatalf("code %d\n%s\n%s", code, out, errS)
	}
	if !strings.Contains(errS, "verify [ok]") {
		t.Fatal(errS)
	}
	code, out, errS = e.cli(nil, "verify")
	if code != ExitVerifyFailed || !strings.Contains(out, "FAIL  [bad]") || !strings.Contains(out, "broken test") ||
		!strings.Contains(out, "verification FAILED: 2 of 3") {
		t.Fatalf("code %d\n%s\n%s", code, out, errS)
	}
}

func TestVerifyJSON(t *testing.T) {
	e := setup(t)
	e.setupVerification(map[string]any{"bad": []any{pyCheck("import sys; sys.exit(4)")}})
	code, out, errS := e.cli(nil, "verify", "--json")
	if code != ExitVerifyFailed {
		t.Fatalf("code %d\n%s\n%s", code, out, errS)
	}
	var rep map[string]any
	if err := json.Unmarshal([]byte(out), &rep); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	checks := rep["checks"].([]any)
	if rep["passed"] != false || len(checks) != 1 || checks[0].(map[string]any)["exit"] != float64(4) {
		t.Fatal(out)
	}
	if _, ok := rep["changed"].([]any); !ok {
		t.Fatal(out)
	}
}

func TestVerifyUnknownSuiteAndBadConfig(t *testing.T) {
	e := setup(t)
	e.setupVerification(map[string]any{"ok": []any{"exit 0"}})
	code, _, errS := e.cli(nil, "verify", "nope")
	if code != 2 || !strings.Contains(errS, "unknown verification suite 'nope' (known: ok)") {
		t.Fatalf("code %d\n%s", code, errS)
	}
	e.setupVerification(map[string]any{"empty": []any{}})
	code, _, errS = e.cli(nil, "verify")
	if code != 2 || !strings.Contains(errS, "non-empty list") {
		t.Fatalf("code %d\n%s", code, errS)
	}
}

func TestVerifyTTLFlag(t *testing.T) {
	e := setup(t)
	e.setupVerification(map[string]any{"slow": []any{pyCheck("import time; time.sleep(30)")}})
	code, out, _ := e.cli(nil, "verify", "--ttl", "1")
	if code != ExitVerifyFailed || !strings.Contains(out, "time limit reached") {
		t.Fatalf("code %d\n%s", code, out)
	}
}

func TestDoctorMentionsVerification(t *testing.T) {
	e := setup(t)
	e.setupVerification(map[string]any{"code": []any{"exit 0"}})
	_, out, _ := e.cli(nil, "doctor")
	if !strings.Contains(out, "verification suites: code") {
		t.Fatal(out)
	}
}
