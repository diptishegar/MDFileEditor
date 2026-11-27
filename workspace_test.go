package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWorkspaceSelectionIsPerUserAndRecoverable(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	app := NewApp()

	got, err := app.CurrentWorkspace()
	if err != nil || got != "" {
		t.Fatalf("first launch should have no selected workspace: %q, %v", got, err)
	}
	entries, err := os.ReadDir(home)
	if err != nil || len(entries) != 0 {
		t.Fatalf("first launch wrote into the user's home: %v, %v", entries, err)
	}

	root := filepath.Join(t.TempDir(), "notes")
	if err := os.Mkdir(root, 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := app.SetWorkspace(root); err != nil {
		t.Fatal(err)
	}
	got, err = NewApp().CurrentWorkspace()
	if err != nil || got != root {
		t.Fatalf("saved workspace was not restored: %q, %v", got, err)
	}

	if _, err := app.SetWorkspace(filepath.Join(root, "missing")); err == nil {
		t.Fatal("missing folder should be rejected")
	}
	got, err = app.CurrentWorkspace()
	if err != nil || got != root {
		t.Fatalf("invalid selection changed saved workspace: %q, %v", got, err)
	}

	if err := os.Remove(root); err != nil {
		t.Fatal(err)
	}
	if got, err := app.CurrentWorkspace(); err == nil || got != "" {
		t.Fatalf("unavailable saved workspace should prompt re-selection: %q, %v", got, err)
	}
}
