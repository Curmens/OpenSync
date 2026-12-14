//go:build !windows

package runproc

import (
	"os/exec"
	"testing"
	"time"
)

// A shell waiting on a child ignores SIGINT until the child exits, and the
// child keeps the output pipes open; OwnGroup lets Stop end both at once.
func TestStopOwnGroupEndsChildren(t *testing.T) {
	cmd := exec.Command("sh", "-c", "echo started; sleep 30; echo late")
	OwnGroup(cmd)
	p, err := Start(cmd, "")
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(200 * time.Millisecond)
	begin := time.Now()
	p.Stop(time.Second)
	select {
	case <-p.Done():
	case <-time.After(5 * time.Second):
		t.Fatal("process group still running")
	}
	if took := time.Since(begin); took > 3*time.Second {
		t.Fatalf("stop took %s", took)
	}
	if !p.Cancelled() {
		t.Fatal("not marked cancelled")
	}
	lines, _ := p.Take()
	for _, l := range lines {
		if l.Text == "late" {
			t.Fatal("child kept running")
		}
	}
}
