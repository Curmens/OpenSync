package main

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// Turn snapshots. Before and after each turn of a chat that can edit files,
// the chat records the project's files as a git tree: every file git would
// add (tracked and untracked, not ignored), written to a temporary index so
// the user's own index and working tree are never touched. Comparing the two
// trees gives exactly what the turn changed, and rejecting a file restores
// its version from the first tree.

// TurnChange is one file a turn changed.
type TurnChange struct {
	Path    string `json:"path"`
	Status  string `json:"status"` // A, M or D
	Added   int    `json:"added"`
	Removed int    `json:"removed"`
	Binary  bool   `json:"binary"`
	Review  string `json:"review"` // "", "accepted" or "rejected"
}

var literal = []string{"GIT_LITERAL_PATHSPECS=1"}

// takeSnapshot returns the id of a git tree holding the project's files as
// they are now, or "" when the folder is not in a git repository.
func takeSnapshot(root string) (string, error) {
	root, err := resolveInRoot(root, ".")
	if err != nil {
		return "", err
	}
	indexPath, err := filesGit(root, "", "rev-parse", "--path-format=absolute", "--git-path", "index")
	if filesGitNotRepo(err) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	tmp, err := os.CreateTemp("", "openroute-index-*")
	if err != nil {
		return "", err
	}
	tmpPath := tmp.Name()
	defer os.Remove(tmpPath)
	// Start from the real index so git can reuse its cached file hashes.
	if data, err := os.ReadFile(strings.TrimSpace(indexPath)); err == nil {
		_, err = tmp.Write(data)
		if err != nil {
			tmp.Close()
			return "", err
		}
	}
	if err := tmp.Close(); err != nil {
		return "", err
	}
	if fi, _ := os.Stat(tmpPath); fi != nil && fi.Size() == 0 {
		os.Remove(tmpPath) // git rejects an empty index file; a missing one is a fresh index.
	}
	env := []string{"GIT_INDEX_FILE=" + tmpPath}
	if _, err := filesGitEnv(root, "", env, "add", "--all", "--", ":/"); err != nil {
		return "", err
	}
	tree, err := filesGitEnv(root, "", env, "write-tree")
	return strings.TrimSpace(tree), err
}

// turnChanges lists the files under root that differ between two snapshots.
func turnChanges(root, before, after string) ([]TurnChange, error) {
	root, err := resolveInRoot(root, ".")
	if err != nil {
		return nil, err
	}
	names, err := filesGit(root, "", "diff", "--no-renames", "--relative", "--name-status", "-z", before, after)
	if err != nil {
		return nil, err
	}
	stats, err := filesGit(root, "", "diff", "--no-renames", "--relative", "--numstat", "-z", before, after)
	if err != nil {
		return nil, err
	}
	changes := []TurnChange{}
	index := map[string]int{}
	fields := strings.Split(strings.TrimSuffix(names, "\x00"), "\x00")
	for i := 0; i+1 < len(fields); i += 2 {
		status := fields[i][:1]
		if status != "A" && status != "D" {
			status = "M"
		}
		index[fields[i+1]] = len(changes)
		changes = append(changes, TurnChange{Path: fields[i+1], Status: status})
	}
	for record := range strings.SplitSeq(strings.TrimSuffix(stats, "\x00"), "\x00") {
		parts := strings.SplitN(record, "\t", 3)
		if len(parts) != 3 {
			continue
		}
		i, ok := index[parts[2]]
		if !ok {
			continue
		}
		if parts[0] == "-" {
			changes[i].Binary = true
			continue
		}
		changes[i].Added, _ = strconv.Atoi(parts[0])
		changes[i].Removed, _ = strconv.Atoi(parts[1])
	}
	return changes, nil
}

// turnDiff is one file's change between two snapshots.
func turnDiff(root, before, after, path string) (FileDiff, error) {
	result := FileDiff{Path: filepath.ToSlash(filepath.Clean(path)), Lines: []DiffLine{}}
	if _, err := resolveInRoot(root, path); err != nil {
		return result, err
	}
	root, err := resolveInRoot(root, ".")
	if err != nil {
		return result, err
	}
	text, err := filesGit(root, "", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--relative", before, after, "--", result.Path)
	if err == nil {
		result.Lines, result.Binary = parseUnifiedDiff(text)
	}
	return result, err
}

type treeEntry struct {
	mode, id string
}

// treeFile looks a path up in a snapshot; ok is false when it is not there.
func treeFile(root, tree, path string) (entry treeEntry, ok bool, err error) {
	out, err := filesGitEnv(root, "", literal, "ls-tree", "-z", tree, "--", path)
	if err != nil || out == "" {
		return entry, false, err
	}
	// "<mode> <type> <id>\t<path>\x00"
	meta, _, found := strings.Cut(strings.TrimSuffix(out, "\x00"), "\t")
	parts := strings.Fields(meta)
	if !found || len(parts) != 3 || parts[1] != "blob" {
		return entry, false, fmt.Errorf("%s is not a file in the snapshot", path)
	}
	return treeEntry{parts[0], parts[2]}, true, nil
}

var errChangedSinceTurn = errors.New("this file changed after the turn ended, so rejecting it could lose those edits; review it in the files panel instead")

// rejectFile puts a file back the way it was before the turn: its earlier
// content, or gone if the turn created it. It refuses unless the file is still
// exactly as the turn left it, so later edits are never overwritten.
func rejectFile(root, before, after, path string) error {
	full, err := resolveInRoot(root, path)
	if err != nil {
		return err
	}
	root, err = resolveInRoot(root, ".")
	if err != nil {
		return err
	}
	path = filepath.ToSlash(filepath.Clean(path))
	was, existed, err := treeFile(root, before, path)
	if err != nil {
		return err
	}
	left, kept, err := treeFile(root, after, path)
	if err != nil {
		return err
	}
	info, statErr := os.Lstat(full)
	switch {
	case statErr != nil && !errors.Is(statErr, fs.ErrNotExist):
		return statErr
	case !kept:
		if statErr == nil {
			return errChangedSinceTurn
		}
	case statErr != nil || !info.Mode().IsRegular():
		return errChangedSinceTurn
	default:
		now, err := filesGitEnv(root, "", literal, "hash-object", "--", path)
		if err != nil {
			return err
		}
		if strings.TrimSpace(now) != left.id {
			return errChangedSinceTurn
		}
	}
	if !existed {
		if statErr != nil {
			return nil
		}
		return os.Remove(full)
	}
	if was.mode != "100644" && was.mode != "100755" {
		return fmt.Errorf("%s was not a regular file before the turn; restore it with git", path)
	}
	content, err := filesGit(root, "", "cat-file", "blob", was.id)
	if err != nil {
		return err
	}
	perm := os.FileMode(0o644)
	if was.mode == "100755" {
		perm = 0o755
	}
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(full, []byte(content), perm); err != nil {
		return err
	}
	return os.Chmod(full, perm)
}
