package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

type workspaceSettings struct {
	Root string `json:"root"`
}

func workspaceSettingsPath() (string, error) {
	configDir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(configDir, "md-pocket", "workspace.json"), nil
}

// CurrentWorkspace returns an empty path until the user chooses a root folder.
func (a *App) CurrentWorkspace() (string, error) {
	path, err := workspaceSettingsPath()
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	var settings workspaceSettings
	if err := json.Unmarshal(data, &settings); err != nil {
		return "", fmt.Errorf("cannot read saved workspace: %w", err)
	}
	root, err := cleanRoot(settings.Root)
	if err != nil {
		return "", fmt.Errorf("saved workspace is unavailable: %w", err)
	}
	return root, nil
}

func (a *App) SetWorkspace(folder string) (string, error) {
	root, err := cleanRoot(folder)
	if err != nil {
		return "", err
	}
	if _, err := os.ReadDir(root); err != nil {
		return "", err
	}
	path, err := workspaceSettingsPath()
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return "", err
	}
	data, err := json.Marshal(workspaceSettings{Root: root})
	if err != nil {
		return "", err
	}
	temp, err := os.CreateTemp(filepath.Dir(path), ".workspace-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(temp.Name())
	if _, err := temp.Write(data); err != nil {
		temp.Close()
		return "", err
	}
	if err := temp.Close(); err != nil {
		return "", err
	}
	if err := os.Rename(temp.Name(), path); err != nil {
		return "", err
	}
	return root, nil
}
