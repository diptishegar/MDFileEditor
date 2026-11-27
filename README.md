# MDFileEditor (MD Pocket)

A local macOS Markdown editor built with Go, Wails v2, and React. Notes stay in ordinary files; there is no database or cloud service.

## Prerequisites

- macOS with Xcode Command Line Tools (`xcode-select --install`)
- Go 1.26 or newer
- Node.js 20.19+ or 22.12+ and npm
- `make`
- Internet access on the first build to download Go and npm dependencies

## Run from a fresh clone

From the cloned repository directory:

```bash
make dev
```

`make dev` installs the locked frontend dependencies and the Wails v2.17.1 CLI if needed, then starts the desktop app with live reload.

## Build the macOS app

```bash
make build
```

```bash
open build/bin/md-pocket.app
```

The build is local to macOS. Generated dependencies, frontend output, and the app bundle are ignored by Git.

## Choose a workspace

On first launch, click **Choose Workspace** and select an existing folder or create a new folder in the picker. MD Pocket saves that choice in your macOS user config directory. It never creates a workspace in a fixed location. Use **Change Workspace** to choose a different root later.

**Attach Folder** adds an external directory as a symlink inside the selected root, without copying its files. **Open File** attaches the file's parent directory if it is outside the root. Folder rows expand and collapse; **Reset view** returns to the selected root. New notes save in the selected folder, or the root when no subfolder is selected.

Saving an existing note writes to its original location. Changing the first `# Heading` and saving renames the file. Dragging a note onto a folder physically moves it. Delete mode permanently deletes selected real Markdown files after confirmation, including files in attached folders. The small × only hides a file from the current view. Temporary notes remain in memory until saved.

**Keep backups of important notes.** Symlinks are pointers, but editing, moving, or deleting files inside a linked folder changes the original files.
