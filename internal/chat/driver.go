package chat

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"sync/atomic"
	"time"

	"openrouting/internal/runproc"
)

var ErrCannotSteer = errors.New("this chat backend does not support steering")

type Spec struct {
	Backend    string // "claude" or "codex"
	Bin        string
	Env        []string // Extra KEY=VAL entries appended to os.Environ().
	Dir        string
	Model      string
	Mode       string // "read" or "edit"
	SessionID  string
	Resume     bool
	BudgetLeft int64 // Nonpositive means no limit.
}

// Args returns the CLI arguments, excluding the executable.
func Args(s Spec) []string {
	switch s.Backend {
	case "claude":
		args := []string{"-p", "--output-format", "stream-json", "--input-format", "stream-json", "--verbose", "--include-partial-messages"}
		if s.Model != "" {
			args = append(args, "--model", s.Model)
		}
		if s.Mode == "edit" {
			args = append(args, "--permission-mode", "acceptEdits", "--allowedTools", "Read,Grep,Glob,Edit,Write,Bash")
		} else {
			args = append(args, "--allowedTools", "Read,Grep,Glob", "--disallowedTools", "Edit,Write,NotebookEdit,Bash")
		}
		if s.Resume {
			args = append(args, "--resume", s.SessionID)
		} else if s.SessionID != "" {
			args = append(args, "--session-id", s.SessionID)
		}
		return args
	case "codex":
		args := []string{"exec"}
		if s.Resume {
			args = append(args, "resume")
		}
		args = append(args, "--json", "--skip-git-repo-check")
		if s.Model != "" {
			args = append(args, "-m", s.Model)
		}
		sandbox := "read-only"
		if s.Mode == "edit" {
			sandbox = "workspace-write"
		}
		if s.Resume {
			return append(args, "-c", `sandbox_mode="`+sandbox+`"`, "-c", `approval_policy="never"`, s.SessionID, "-")
		}
		return append(args, "--sandbox", sandbox, "-c", `approval_policy="never"`, "-")
	default:
		return nil
	}
}

// Run is one running CLI chat turn.
type Run struct {
	proc   *runproc.Proc
	stdin  io.WriteCloser
	events chan Event
	used   atomic.Int64
}

func StartTurn(s Spec, prompt string) (*Run, error) {
	cmd := exec.Command(s.Bin, Args(s)...)
	cmd.Dir = s.Dir
	cmd.Env = append(os.Environ(), s.Env...)
	runproc.OwnGroup(cmd) // Stop must reach the tools the CLI started too
	r := &Run{events: make(chan Event, 32)}
	var parser Parser
	var err error
	switch s.Backend {
	case "claude":
		parser = NewClaudeParser()
		r.proc, r.stdin, err = runproc.StartLines(cmd)
		if err == nil {
			err = r.Steer(prompt)
			if err != nil {
				_ = r.stdin.Close()
				r.Stop()
			}
		}
	case "codex":
		parser = NewCodexParser()
		r.proc, err = runproc.Start(cmd, prompt)
	default:
		return nil, fmt.Errorf("unknown chat backend %q", s.Backend)
	}
	if err != nil {
		return nil, err
	}
	go r.stream(parser, s.BudgetLeft)
	return r, nil
}

func (r *Run) Events() <-chan Event { return r.events }

func (r *Run) Steer(text string) error {
	if r.stdin == nil {
		return ErrCannotSteer
	}
	line, err := json.Marshal(map[string]any{
		"type": "user",
		"message": map[string]any{
			"role":    "user",
			"content": []map[string]string{{"type": "text", "text": text}},
		},
	})
	if err != nil {
		return err
	}
	_, err = r.stdin.Write(append(line, '\n'))
	return err
}

func (r *Run) Stop()         { r.proc.Stop(3 * time.Second) }
func (r *Run) Stopped() bool { return r.proc.Cancelled() }
func (r *Run) Used() int64   { return r.used.Load() }

func (r *Run) stream(parser Parser, budget int64) {
	defer close(r.events)
	ticker := time.NewTicker(50 * time.Millisecond)
	defer ticker.Stop()
	var stderr [20]string
	var nextStderr int
	terminal, budgetReached := false, false
	emit := func(event Event) {
		if !terminal && (event.Kind == KindDone || event.Kind == KindError) {
			terminal = true
			if r.stdin != nil {
				_ = r.stdin.Close()
			}
		}
		r.events <- event
	}
	for {
		lines, exited := r.proc.Take()
		for _, line := range lines {
			if line.Stderr {
				stderr[nextStderr] = line.Text
				nextStderr = (nextStderr + 1) % len(stderr)
				continue
			}
			for _, event := range parser.Parse(line.Text) {
				var used int64
				if event.Kind == KindUsage {
					used = r.used.Add(event.Usage.Total())
				}
				emit(event)
				if budget > 0 && used >= budget && !budgetReached {
					budgetReached = true
					emit(Event{Kind: KindError, Error: "token budget reached"})
					r.Stop()
				}
			}
		}
		if exited {
			if code, _ := r.proc.Result(); code != 0 && !terminal && !r.proc.Cancelled() {
				text := stderr[(nextStderr+len(stderr)-1)%len(stderr)]
				if text == "" {
					text = fmt.Sprintf("exit code %d", code)
				}
				emit(Event{Kind: KindError, Error: text})
			}
			return
		}
		select {
		case <-ticker.C:
		case <-r.proc.Done():
		}
	}
}
