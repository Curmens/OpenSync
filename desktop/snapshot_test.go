package main

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func readTestFile(t *testing.T, root, path string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(root, path))
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestTurnSnapshotsReviewAndReject(t *testing.T) {
	root := t.TempDir()
	filesTestGit(t, root, "init", "-q")
	filesTestWrite(t, root, ".gitignore", []byte("*.log\n"))
	filesTestWrite(t, root, "keep.go", []byte("package a\n"))
	filesTestWrite(t, root, "edit.go", []byte("one\ntwo\n"))
	filesTestWrite(t, root, "gone.go", []byte("bye\n"))
	filesTestCommit(t, root)
	filesTestWrite(t, root, "mine.go", []byte("the user's uncommitted work\n"))
	status := func() string {
		out, err := filesGit(root, "", "status", "--porcelain")
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	statusBefore := status()

	before, err := takeSnapshot(root)
	if err != nil || before == "" {
		t.Fatalf("takeSnapshot = %q, %v", before, err)
	}
	// The turn: edit a file, create one, delete one, write an ignored log.
	filesTestWrite(t, root, "edit.go", []byte("one\n2\nthree\n"))
	filesTestWrite(t, root, "new.go", []byte("hello\n"))
	if err := os.Remove(filepath.Join(root, "gone.go")); err != nil {
		t.Fatal(err)
	}
	filesTestWrite(t, root, "debug.log", []byte("noise\n"))
	after, err := takeSnapshot(root)
	if err != nil || after == "" || after == before {
		t.Fatalf("after snapshot = %q, %v", after, err)
	}
	if got := status(); got == statusBefore {
		t.Fatal("test setup: the turn changed nothing")
	}

	changes, err := turnChanges(root, before, after)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]TurnChange{
		"edit.go": {Path: "edit.go", Status: "M", Added: 2, Removed: 1},
		"gone.go": {Path: "gone.go", Status: "D", Removed: 1},
		"new.go":  {Path: "new.go", Status: "A", Added: 1},
	}
	if len(changes) != len(want) {
		t.Fatalf("changes = %+v", changes)
	}
	for _, change := range changes {
		if change != want[change.Path] {
			t.Fatalf("change = %+v, want %+v", change, want[change.Path])
		}
	}

	diff, err := turnDiff(root, before, after, "edit.go")
	if err != nil {
		t.Fatal(err)
	}
	added, removed := 0, 0
	for _, line := range diff.Lines {
		switch line.Kind {
		case "add":
			added++
		case "del":
			removed++
		}
	}
	if added != 2 || removed != 1 {
		t.Fatalf("diff lines = %+v", diff.Lines)
	}

	// A file edited again after the turn is not touched.
	filesTestWrite(t, root, "edit.go", []byte("the user kept going\n"))
	if err := rejectFile(root, before, after, "edit.go"); !errors.Is(err, errChangedSinceTurn) {
		t.Fatalf("reject after a later edit = %v", err)
	}
	if got := readTestFile(t, root, "edit.go"); got != "the user kept going\n" {
		t.Fatalf("later edit lost: %q", got)
	}
	filesTestWrite(t, root, "edit.go", []byte("one\n2\nthree\n"))

	for _, path := range []string{"edit.go", "new.go", "gone.go"} {
		if err := rejectFile(root, before, after, path); err != nil {
			t.Fatalf("reject %s: %v", path, err)
		}
	}
	if got := readTestFile(t, root, "edit.go"); got != "one\ntwo\n" {
		t.Fatalf("edit.go = %q", got)
	}
	if got := readTestFile(t, root, "gone.go"); got != "bye\n" {
		t.Fatalf("gone.go = %q", got)
	}
	if _, err := os.Stat(filepath.Join(root, "new.go")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("new.go still there: %v", err)
	}
	if got := readTestFile(t, root, "mine.go"); got != "the user's uncommitted work\n" {
		t.Fatalf("mine.go = %q", got)
	}
	// The user's index is untouched: nothing was staged by the snapshots.
	if out, _ := filesGit(root, "", "diff", "--cached", "--name-only"); out != "" {
		t.Fatalf("snapshots staged files: %q", out)
	}
	if err := rejectFile(root, before, after, "../outside"); !errors.Is(err, errOutsideProject) {
		t.Fatalf("reject outside the project = %v", err)
	}
}

func TestTakeSnapshotOutsideGit(t *testing.T) {
	tree, err := takeSnapshot(t.TempDir())
	if tree != "" || err != nil {
		t.Fatalf("takeSnapshot outside git = %q, %v", tree, err)
	}
}

func TestTakeSnapshotInFreshRepository(t *testing.T) {
	root := t.TempDir()
	filesTestGit(t, root, "init", "-q")
	filesTestWrite(t, root, "a.txt", []byte("a\n"))
	tree, err := takeSnapshot(root)
	if err != nil || tree == "" {
		t.Fatalf("takeSnapshot in a repository with no commits = %q, %v", tree, err)
	}
}
