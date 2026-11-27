package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type App struct{ ctx context.Context }

type MarkdownFile struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Rel  string `json:"rel"`
}

type FolderInfo struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Rel  string `json:"rel"`
}

func NewApp() *App                         { return &App{} }
func (a *App) startup(ctx context.Context) { a.ctx = ctx }

func (a *App) SelectFolder() (string, error) {
	if a.ctx == nil {
		return "", errors.New("app not ready")
	}
	return runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Choose a Markdown workspace", CanCreateDirectories: true,
	})
}

func (a *App) SelectMarkdownFile() (string, error) {
	if a.ctx == nil {
		return "", errors.New("app not ready")
	}
	return runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title:           "Open Markdown file",
		Filters:         []runtime.FileFilter{{DisplayName: "Markdown (*.md;*.markdown)", Pattern: "*.md;*.markdown"}},
		ResolvesAliases: true,
	})
}

func markdownExt(path string) bool {
	ext := strings.ToLower(filepath.Ext(path))
	return ext == ".md" || ext == ".markdown"
}

func cleanRoot(root string) (string, error) {
	if strings.TrimSpace(root) == "" {
		return "", errors.New("empty folder path")
	}
	abs, err := filepath.Abs(root)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(abs)
	if err != nil {
		return "", err
	}
	if !info.IsDir() {
		return "", errors.New("path is not a folder")
	}
	return abs, nil
}

// walkWorkspace includes ordinary directories and first-level external folder symlinks.
// Symlinks nested within a linked folder are intentionally not traversed (cycle safety).
func walkWorkspace(root string, fn func(path string, d os.DirEntry) error) error {
	visited := map[string]bool{}
	walk := func(base string) error {
		real, err := filepath.EvalSymlinks(base)
		if err != nil {
			return err
		}
		real, err = filepath.Abs(real)
		if err != nil {
			return err
		}
		if visited[real] {
			return nil
		}
		visited[real] = true
		return filepath.WalkDir(real, func(path string, d os.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if path != real && d.IsDir() && (d.Name() == ".git" || d.Name() == "node_modules" || strings.HasPrefix(d.Name(), ".")) {
				return filepath.SkipDir
			}
			if d.Type()&os.ModeSymlink != 0 {
				return nil
			}
			rel, err := filepath.Rel(real, path)
			if err != nil {
				return err
			}
			aliasPath := filepath.Join(base, rel)
			return fn(aliasPath, d)
		})
	}
	if err := walk(root); err != nil {
		return err
	}
	entries, err := os.ReadDir(root)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.Type()&os.ModeSymlink == 0 {
			continue
		}
		link := filepath.Join(root, entry.Name())
		info, err := os.Stat(link)
		if err != nil || !info.IsDir() {
			continue
		}
		if err := walk(link); err != nil {
			return err
		}
	}
	return nil
}

func (a *App) AttachExternalFolder(root, source string) (FolderInfo, error) {
	root, err := cleanRoot(root)
	if err != nil {
		return FolderInfo{}, err
	}
	source, err = cleanRoot(source)
	if err != nil {
		return FolderInfo{}, err
	}
	rootReal, err := filepath.EvalSymlinks(root)
	if err != nil {
		return FolderInfo{}, err
	}
	sourceReal, err := filepath.EvalSymlinks(source)
	if err != nil {
		return FolderInfo{}, err
	}
	if sourceReal == rootReal {
		return FolderInfo{Name: filepath.Base(root), Path: root, Rel: "."}, nil
	}
	rel, err := filepath.Rel(rootReal, sourceReal)
	if err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return FolderInfo{Name: filepath.Base(sourceReal), Path: sourceReal, Rel: rel}, nil
	}
	entries, err := os.ReadDir(root)
	if err != nil {
		return FolderInfo{}, err
	}
	for _, entry := range entries {
		if entry.Type()&os.ModeSymlink == 0 {
			continue
		}
		alias := filepath.Join(root, entry.Name())
		resolved, err := filepath.EvalSymlinks(alias)
		if err == nil && resolved == sourceReal {
			return FolderInfo{Name: entry.Name(), Path: alias, Rel: entry.Name()}, nil
		}
	}
	stem := filepath.Base(sourceReal)
	if strings.HasPrefix(stem, ".") || stem == "" {
		stem = "linked-folder"
	}
	alias := filepath.Join(root, stem)
	for i := 2; ; i++ {
		_, err := os.Lstat(alias)
		if os.IsNotExist(err) {
			break
		}
		alias = filepath.Join(root, fmt.Sprintf("%s-%d", stem, i))
	}
	if err := os.Symlink(sourceReal, alias); err != nil {
		return FolderInfo{}, err
	}
	return FolderInfo{Name: filepath.Base(alias), Path: alias, Rel: filepath.Base(alias)}, nil
}

func (a *App) ListMarkdownFiles(root string) ([]MarkdownFile, error) {
	root, err := cleanRoot(root)
	if err != nil {
		return nil, err
	}
	files := []MarkdownFile{}
	err = walkWorkspace(root, func(path string, d os.DirEntry) error {
		if d.IsDir() || !markdownExt(path) {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		files = append(files, MarkdownFile{Name: d.Name(), Path: path, Rel: rel})
		return nil
	})
	sort.Slice(files, func(i, j int) bool { return strings.ToLower(files[i].Rel) < strings.ToLower(files[j].Rel) })
	return files, err
}

func (a *App) ListFolders(root string) ([]FolderInfo, error) {
	root, err := cleanRoot(root)
	if err != nil {
		return nil, err
	}
	folders := []FolderInfo{{Name: filepath.Base(root), Path: root, Rel: "."}}
	seen := map[string]bool{root: true}
	err = walkWorkspace(root, func(path string, d os.DirEntry) error {
		if !d.IsDir() || path == root || seen[path] {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		seen[path] = true
		folders = append(folders, FolderInfo{Name: d.Name(), Path: path, Rel: rel})
		return nil
	})
	// Add the linked directory itself, including empty ones.
	entries, readErr := os.ReadDir(root)
	if readErr != nil {
		return nil, readErr
	}
	for _, entry := range entries {
		if entry.Type()&os.ModeSymlink == 0 {
			continue
		}
		path := filepath.Join(root, entry.Name())
		info, err := os.Stat(path)
		if err == nil && info.IsDir() && !seen[path] {
			folders = append(folders, FolderInfo{Name: entry.Name(), Path: path, Rel: entry.Name()})
			seen[path] = true
		}
	}
	sort.Slice(folders[1:], func(i, j int) bool { return strings.ToLower(folders[i+1].Rel) < strings.ToLower(folders[j+1].Rel) })
	return folders, err
}

func (a *App) ReadMarkdownFile(path string) (string, error) {
	if strings.TrimSpace(path) == "" {
		return "", errors.New("empty file path")
	}
	if !markdownExt(path) {
		return "", errors.New("only Markdown files are supported")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	if len(data) > 4*1024*1024 {
		return "", errors.New("Markdown file is larger than 4 MB")
	}
	return string(data), nil
}

var unsafeName = regexp.MustCompile(`[^A-Za-z0-9._ -]+`)

func fileNameFromHeading(content string) string {
	for _, line := range strings.Split(content, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "# ") {
			title := strings.TrimSpace(strings.TrimPrefix(trimmed, "# "))
			title = unsafeName.ReplaceAllString(title, "")
			title = strings.Trim(strings.Join(strings.Fields(title), " "), ". ")
			if len(title) > 80 {
				title = strings.TrimSpace(title[:80])
			}
			if title != "" {
				return title + ".md"
			}
			break
		}
	}
	return ""
}

func uniqueDestinationExcept(dir, base, except string) string {
	target := filepath.Join(dir, base)
	targetAbs, _ := filepath.Abs(target)
	exceptAbs, _ := filepath.Abs(except)
	if targetAbs == exceptAbs {
		return target
	}
	if _, err := os.Stat(target); os.IsNotExist(err) {
		return target
	}
	ext := filepath.Ext(base)
	stem := strings.TrimSuffix(base, ext)
	for n := 2; ; n++ {
		candidate := filepath.Join(dir, fmt.Sprintf("%s-%d%s", stem, n, ext))
		candidateAbs, _ := filepath.Abs(candidate)
		if candidateAbs == exceptAbs {
			return candidate
		}
		if _, err := os.Stat(candidate); os.IsNotExist(err) {
			return candidate
		}
	}
}

func (a *App) SaveMarkdownFile(path, destination, content string, renameFromHeading bool) (MarkdownFile, error) {
	var dir, target string
	if strings.TrimSpace(path) == "" {
		var err error
		dir, err = cleanRoot(destination)
		if err != nil {
			return MarkdownFile{}, err
		}
		name := fileNameFromHeading(content)
		if name == "" {
			name = "Untitled.md"
		}
		target = uniqueDestinationExcept(dir, name, "")
	} else {
		if !markdownExt(path) {
			return MarkdownFile{}, errors.New("only Markdown files are supported")
		}
		abs, err := filepath.Abs(path)
		if err != nil {
			return MarkdownFile{}, err
		}
		if _, err := os.Stat(abs); err != nil {
			return MarkdownFile{}, err
		}
		dir = filepath.Dir(abs)
		target = abs
		if renameFromHeading {
			if name := fileNameFromHeading(content); name != "" {
				target = uniqueDestinationExcept(dir, name, abs)
				if target != abs {
					if err := os.Rename(abs, target); err != nil {
						return MarkdownFile{}, err
					}
				}
			}
		}
	}
	if err := os.WriteFile(target, []byte(content), 0o644); err != nil {
		return MarkdownFile{}, err
	}
	return MarkdownFile{Name: filepath.Base(target), Path: target, Rel: filepath.Base(target)}, nil
}

func (a *App) CreateFolder(root, name string) (FolderInfo, error) {
	root, err := cleanRoot(root)
	if err != nil {
		return FolderInfo{}, err
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return FolderInfo{}, errors.New("folder name cannot be empty")
	}
	if name == "." || name == ".." || strings.ContainsAny(name, `/\\`) {
		return FolderInfo{}, errors.New("use a simple folder name without / or \\")
	}
	path := filepath.Join(root, name)
	if err := os.Mkdir(path, 0o755); err != nil {
		if os.IsExist(err) {
			return FolderInfo{}, fmt.Errorf("folder %q already exists", name)
		}
		return FolderInfo{}, err
	}
	return FolderInfo{Name: name, Path: path, Rel: name}, nil
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	ok := false
	defer func() {
		out.Close()
		if !ok {
			_ = os.Remove(dst)
		}
	}()
	if _, err = io.Copy(out, in); err != nil {
		return err
	}
	if err = out.Sync(); err != nil {
		return err
	}
	ok = true
	return nil
}

func moveFile(src, dst string) error {
	srcAbs, _ := filepath.Abs(src)
	dstAbs, _ := filepath.Abs(dst)
	if srcAbs == dstAbs {
		return nil
	}
	if err := os.Rename(srcAbs, dstAbs); err == nil {
		return nil
	}
	if err := copyFile(srcAbs, dstAbs); err != nil {
		return err
	}
	return os.Remove(srcAbs)
}

func (a *App) MoveMarkdownFiles(paths []string, destination string) ([]MarkdownFile, error) {
	destination, err := cleanRoot(destination)
	if err != nil {
		return nil, err
	}
	moved := make([]MarkdownFile, 0)
	for _, src := range paths {
		if !markdownExt(src) {
			continue
		}
		info, statErr := os.Stat(src)
		if statErr != nil || info.IsDir() {
			continue
		}
		dst := uniqueDestinationExcept(destination, filepath.Base(src), src)
		if err := moveFile(src, dst); err != nil {
			return moved, err
		}
		moved = append(moved, MarkdownFile{Name: filepath.Base(dst), Path: dst, Rel: filepath.Base(dst)})
	}
	if len(moved) == 0 {
		return moved, errors.New("no .md or .markdown files were moved")
	}
	return moved, nil
}

func (a *App) DeleteMarkdownFiles(paths []string) (int, error) {
	valid := make([]string, 0, len(paths))
	for _, path := range paths {
		if markdownExt(path) {
			if info, err := os.Stat(path); err == nil && !info.IsDir() {
				valid = append(valid, path)
			}
		}
	}
	if len(valid) == 0 {
		return 0, errors.New("no real Markdown files selected")
	}
	if a.ctx != nil {
		choice, err := runtime.MessageDialog(a.ctx, runtime.MessageDialogOptions{
			Type: runtime.QuestionDialog, Title: "Delete from disk?",
			Message: fmt.Sprintf("Permanently delete %d selected Markdown file(s) from their original location?", len(valid)),
			Buttons: []string{"Cancel", "Delete permanently"}, DefaultButton: "Cancel", CancelButton: "Cancel",
		})
		if err != nil {
			return 0, err
		}
		if choice != "Delete permanently" {
			return 0, nil
		}
	}
	deleted := 0
	for _, path := range valid {
		if err := os.Remove(path); err != nil {
			return deleted, err
		}
		deleted++
	}
	return deleted, nil
}
