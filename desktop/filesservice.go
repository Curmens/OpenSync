package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const fileReadLimit = 512 * 1024

var errOutsideProject = errors.New("path is outside the project")

type FilesService struct{}

type FileEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Dir  bool   `json:"dir"`
	Size int64  `json:"size"`
}

type FileContent struct {
	Path     string `json:"path"`
	Text     string `json:"text"`
	Binary   bool   `json:"binary"`
	TooLarge bool   `json:"tooLarge"`
	Size     int64  `json:"size"`
}

type Change struct {
	Path   string `json:"path"`
	Status string `json:"status"`
	Staged bool   `json:"staged"`
}

type ChangesResult struct {
	Repo    bool     `json:"repo"`
	Changes []Change `json:"changes"`
	Message string   `json:"message"`
}

type DiffLine struct {
	Kind string `json:"kind"`
	Text string `json:"text"`
	Old  int    `json:"old"`
	New  int    `json:"new"`
}

type FileDiff struct {
	Path   string     `json:"path"`
	Binary bool       `json:"binary"`
	Lines  []DiffLine `json:"lines"`
}

func resolveInRoot(root, rel string) (string, error) {
	if !filepath.IsAbs(root) || filepath.IsAbs(rel) || filepath.VolumeName(rel) != "" {
		return "", errOutsideProject
	}
	rel = filepath.Clean(rel)
	if rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", errOutsideProject
	}
	root, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", err
	}
	target := filepath.Join(root, rel)
	within := func(path string) bool {
		rel, err := filepath.Rel(root, path)
		return err == nil && !strings.HasPrefix(rel, "..")
	}
	// For a deleted file, validate the nearest existing ancestor as well as the join.
	for path := target; ; path = filepath.Dir(path) {
		resolved, err := filepath.EvalSymlinks(path)
		if err == nil {
			if !within(resolved) || !within(target) {
				return "", errOutsideProject
			}
			if path == target {
				return resolved, nil
			}
			return target, nil
		}
		if !os.IsNotExist(err) || path == root {
			return "", err
		}
		if info, err := os.Lstat(path); err == nil && info.Mode()&os.ModeSymlink != 0 {
			return "", errOutsideProject
		}
	}
}

// Open relative to a root handle so a symlink swap cannot redirect file reads.
func openProjectPath(root, rel string) (*os.Root, string, error) {
	root, err := resolveInRoot(root, ".")
	if err != nil {
		return nil, "", err
	}
	target, err := resolveInRoot(root, rel)
	if err != nil {
		return nil, "", err
	}
	name, err := filepath.Rel(root, target)
	if err != nil {
		return nil, "", err
	}
	scope, err := os.OpenRoot(root)
	return scope, name, err
}

func (*FilesService) Tree(root, dir string) ([]FileEntry, error) {
	scope, name, err := openProjectPath(root, dir)
	if err != nil {
		return nil, err
	}
	defer scope.Close()
	items, err := fs.ReadDir(scope.FS(), filepath.ToSlash(name))
	if err != nil {
		return nil, err
	}
	entries := make([]FileEntry, 0, len(items))
	var candidates strings.Builder
	for _, item := range items {
		if strings.EqualFold(item.Name(), ".git") {
			continue
		}
		info, err := scope.Lstat(filepath.Join(name, item.Name()))
		if err != nil {
			return nil, err
		}
		path := filepath.ToSlash(filepath.Join(dir, item.Name()))
		entries = append(entries, FileEntry{item.Name(), path, item.IsDir(), info.Size()})
		candidates.WriteString("./" + filepath.ToSlash(filepath.Join(name, item.Name())))
		candidates.WriteByte(0)
	}
	if len(entries) > 0 {
		out, err := filesGit(scope.Name(), candidates.String(), "check-ignore", "--stdin", "-z")
		if err != nil && !filesGitExit(err, 1) && !filesGitNotRepo(err) {
			return nil, err
		}
		if err == nil {
			ignored := make(map[string]bool)
			for path := range strings.SplitSeq(out, "\x00") {
				ignored[path] = true
			}
			kept := entries[:0]
			for _, entry := range entries {
				if !ignored["./"+filepath.ToSlash(filepath.Join(name, entry.Name))] {
					kept = append(kept, entry)
				}
			}
			entries = kept
		}
	}
	sort.SliceStable(entries, func(i, j int) bool {
		if entries[i].Dir != entries[j].Dir {
			return entries[i].Dir
		}
		return strings.ToLower(entries[i].Name) < strings.ToLower(entries[j].Name)
	})
	return entries, nil
}

func (*FilesService) Read(root, path string) (FileContent, error) {
	result := FileContent{Path: filepath.ToSlash(filepath.Clean(path))}
	scope, name, err := openProjectPath(root, path)
	if err != nil {
		return result, err
	}
	defer scope.Close()
	info, err := scope.Stat(name)
	if err != nil {
		return result, err
	}
	if !info.Mode().IsRegular() {
		return result, fmt.Errorf("not a regular file: %s", result.Path)
	}
	result.Size = info.Size()
	if result.Size > fileReadLimit {
		result.TooLarge = true
		return result, nil
	}
	file, err := scope.Open(name)
	if err != nil {
		return result, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, fileReadLimit+1))
	if err != nil {
		return result, err
	}
	if len(data) > fileReadLimit {
		result.TooLarge = true
		return result, nil
	}
	result.Size = int64(len(data))
	prefix := data[:min(8000, len(data))]
	result.Binary = bytes.IndexByte(prefix, 0) >= 0 || !utf8.Valid(prefix)
	if !result.Binary {
		result.Text = string(data)
	}
	return result, nil
}

func (*FilesService) Changes(root string) (ChangesResult, error) {
	result := ChangesResult{Changes: []Change{}}
	root, err := resolveInRoot(root, ".")
	if err != nil {
		return result, err
	}
	out, err := filesGit(root, "", "status", "--porcelain=v1", "-z", "--untracked-files=all")
	if filesGitNotRepo(err) {
		result.Message = "This folder is not a git repository."
		return result, nil
	}
	if err != nil {
		return result, err
	}
	result.Repo = true
	fields := strings.Split(strings.TrimSuffix(out, "\x00"), "\x00")
	for i := 0; i < len(fields) && fields[i] != ""; i++ {
		field := fields[i]
		if len(field) < 4 || field[2] != ' ' {
			return result, errors.New("invalid git status record")
		}
		x, y := field[0], field[1]
		status := x
		if status == ' ' {
			status = y
		}
		result.Changes = append(result.Changes, Change{field[3:], string(status), x != ' ' && x != '?'})
		if strings.ContainsAny(field[:2], "RC") {
			i++ // Porcelain -z lists the old path in a separate field.
		}
	}
	return result, nil
}

func (s *FilesService) Diff(root, path string) (FileDiff, error) {
	result := FileDiff{Path: filepath.ToSlash(filepath.Clean(path)), Lines: []DiffLine{}}
	scope, name, err := openProjectPath(root, path)
	if err != nil {
		return result, err
	}
	defer scope.Close()
	root = scope.Name()
	if info, err := scope.Stat(name); err == nil && info.IsDir() {
		return result, fmt.Errorf("not a file: %s", result.Path)
	}
	changes, err := s.Changes(root)
	if err != nil || !changes.Repo {
		return result, err
	}
	for _, change := range changes.Changes {
		if change.Path != result.Path || change.Status != "?" {
			continue
		}
		content, err := s.Read(root, path)
		result.Binary = content.Binary
		if err != nil || content.TooLarge || content.Binary || content.Text == "" {
			return result, err
		}
		for text := range strings.SplitSeq(strings.TrimSuffix(content.Text, "\n"), "\n") {
			result.Lines = append(result.Lines, DiffLine{Kind: "add", Text: text, New: len(result.Lines) + 1})
		}
		return result, nil
	}
	args := []string{"diff", "--no-color", "--no-ext-diff", "--no-textconv"}
	_, err = filesGit(root, "", "rev-parse", "--verify", "--quiet", "HEAD")
	var text string
	if filesGitExit(err, 1) {
		text, err = filesGit(root, "", append(args, "--cached", "--", result.Path)...)
		if err == nil {
			var worktree string
			worktree, err = filesGit(root, "", append(args, "--", result.Path)...)
			text += "\n" + worktree
		}
	} else if err == nil {
		text, err = filesGit(root, "", append(args, "HEAD", "--", result.Path)...)
	}
	if err == nil {
		result.Lines, result.Binary = parseUnifiedDiff(text)
	}
	return result, err
}

var diffHunk = regexp.MustCompile(`^@@ -([0-9]+)(?:,([0-9]+))? \+([0-9]+)(?:,([0-9]+))? @@`)

func parseUnifiedDiff(text string) (lines []DiffLine, binary bool) {
	lines = []DiffLine{}
	var old, newLine, oldLeft, newLeft int
	for text := range strings.SplitSeq(text, "\n") {
		if match := diffHunk.FindStringSubmatch(text); match != nil {
			old, _ = strconv.Atoi(match[1])
			newLine, _ = strconv.Atoi(match[3])
			oldLeft, newLeft = 1, 1
			if match[2] != "" {
				oldLeft, _ = strconv.Atoi(match[2])
			}
			if match[4] != "" {
				newLeft, _ = strconv.Atoi(match[4])
			}
			lines = append(lines, DiffLine{Kind: "hunk", Text: text})
			continue
		}
		if strings.HasPrefix(text, "Binary files ") {
			binary = true
		}
		if text == "" || oldLeft <= 0 && newLeft <= 0 {
			continue
		}
		switch text[0] {
		case ' ':
			lines = append(lines, DiffLine{"context", text[1:], old, newLine})
			old++
			newLine++
			oldLeft--
			newLeft--
		case '-':
			lines = append(lines, DiffLine{"del", text[1:], old, 0})
			old++
			oldLeft--
		case '+':
			lines = append(lines, DiffLine{"add", text[1:], 0, newLine})
			newLine++
			newLeft--
		}
	}
	return lines, binary
}

func filesGit(root, stdin string, args ...string) (string, error) {
	return filesGitEnv(root, stdin, nil, args...)
}

// filesGitEnv is filesGit with extra environment, such as GIT_INDEX_FILE.
func filesGitEnv(root, stdin string, env []string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", root, "--no-pager", "-c", "core.fsmonitor=false", "-c", "submodule.recurse=false"}, args...)...)
	for _, env := range os.Environ() {
		if !strings.HasPrefix(env, "GIT_") && !strings.HasPrefix(env, "LC_ALL=") {
			cmd.Env = append(cmd.Env, env)
		}
	}
	cmd.Env = append(cmd.Env, "LC_ALL=C", "GIT_OPTIONAL_LOCKS=0", "GIT_NO_LAZY_FETCH=1", "GIT_CEILING_DIRECTORIES="+filepath.Dir(root))
	if args[0] == "diff" {
		cmd.Env = append(cmd.Env, "GIT_LITERAL_PATHSPECS=1")
	}
	cmd.Env = append(cmd.Env, env...)
	cmd.Stdin = strings.NewReader(stdin)
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if err != nil {
		return "", fmt.Errorf("git %s: %w: %s", args[0], err, strings.TrimSpace(stderr.String()))
	}
	return string(out), nil
}

func filesGitExit(err error, code int) bool {
	var exit *exec.ExitError
	return errors.As(err, &exit) && exit.ExitCode() == code
}

func filesGitNotRepo(err error) bool {
	return filesGitExit(err, 128) && strings.Contains(err.Error(), "not a git repository")
}

const fileSearchScanLimit = 50000

// Search lists project files whose path contains every word of query, for
// attaching files to a chat prompt. In a git repository it lists tracked and
// untracked files that are not ignored; elsewhere it walks the folder and
// skips hidden folders and node_modules. Matches on the file name rank first.
func (*FilesService) Search(root, query string, limit int) ([]string, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	root, err := resolveInRoot(root, ".")
	if err != nil {
		return nil, err
	}
	paths, err := projectFiles(root)
	if err != nil {
		return nil, err
	}
	return rankPaths(paths, query, limit), nil
}

func projectFiles(root string) ([]string, error) {
	out, err := filesGit(root, "", "ls-files", "-z", "--cached", "--others", "--exclude-standard")
	if err == nil {
		var paths []string
		for path := range strings.SplitSeq(strings.TrimSuffix(out, "\x00"), "\x00") {
			if path != "" && len(paths) < fileSearchScanLimit {
				paths = append(paths, path)
			}
		}
		return paths, nil
	}
	if !filesGitNotRepo(err) {
		return nil, err
	}
	var paths []string
	err = filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return nil // Skip what cannot be read; the rest is still useful.
		}
		name := entry.Name()
		if entry.IsDir() {
			if path != root && (strings.HasPrefix(name, ".") || name == "node_modules") {
				return filepath.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return nil
		}
		paths = append(paths, filepath.ToSlash(rel))
		if len(paths) >= fileSearchScanLimit {
			return filepath.SkipAll
		}
		return nil
	})
	return paths, err
}

func rankPaths(paths []string, query string, limit int) []string {
	words := strings.Fields(strings.ToLower(query))
	type match struct {
		path string
		rank int
	}
	var matches []match
	for _, path := range paths {
		lower := strings.ToLower(path)
		ok := true
		for _, word := range words {
			if !strings.Contains(lower, word) {
				ok = false
				break
			}
		}
		if !ok {
			continue
		}
		rank := 2
		if len(words) > 0 {
			base := lower[strings.LastIndexByte(lower, '/')+1:]
			if strings.HasPrefix(base, words[0]) {
				rank = 0
			} else if strings.Contains(base, words[0]) {
				rank = 1
			}
		}
		matches = append(matches, match{path, rank})
	}
	sort.SliceStable(matches, func(i, j int) bool {
		if matches[i].rank != matches[j].rank {
			return matches[i].rank < matches[j].rank
		}
		if len(matches[i].path) != len(matches[j].path) {
			return len(matches[i].path) < len(matches[j].path)
		}
		return matches[i].path < matches[j].path
	})
	result := make([]string, 0, min(limit, len(matches)))
	for _, m := range matches[:min(limit, len(matches))] {
		result = append(result, m.path)
	}
	return result
}
