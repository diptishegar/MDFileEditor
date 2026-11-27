import React from 'react'
import ReactDOM from 'react-dom/client'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import './styles.css'
import {
  CurrentWorkspace,
  SetWorkspace,
  SelectFolder,
  SelectMarkdownFile,
  AttachExternalFolder,
  ListMarkdownFiles,
  ListFolders,
  ReadMarkdownFile,
  SaveMarkdownFile,
  CreateFolder,
  MoveMarkdownFiles,
  DeleteMarkdownFiles,
} from '../wailsjs/go/main/App'
import { OnFileDrop, OnFileDropOff } from '../wailsjs/runtime/runtime'

const Icon = ({name}) => {
  const common = {width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round'}
  if (name === 'folder') return <svg {...common}><path d="M3 6h6l2 2h10v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v6M9 14h6"/></svg>
  if (name === 'trash') return <svg {...common}><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>
  if (name === 'file') return <svg {...common}><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M12 11v6M9 14h6"/></svg>
  if (name === 'refresh') return <svg {...common}><path d="M20 6v5h-5M4 18v-5h5"/><path d="M6.1 9a7 7 0 0 1 11.7-2L20 11M4 13l2.2 4a7 7 0 0 0 11.7-2"/></svg>
  if (name === 'open') return <svg {...common}><path d="M4 5h6l2 2h8v12H4z"/><path d="M8 12h8M12 9l4 3-4 3"/></svg>
  return null
}

function CopyCode({children}) {
  const text = React.Children.toArray(children).map((child) => React.isValidElement(child) ? String(child.props.children ?? '') : String(child)).join('').replace(/\n$/, '')
  const [copied, setCopied] = React.useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1200)
  }
  return <div className="code-wrap"><button className="copy-code" onClick={copy}>{copied ? 'copied ✓' : 'copy'}</button><pre>{children}</pre></div>
}

const parentDir = (path) => path?.split('/').slice(0, -1).join('/') || ''
const baseName = (path) => path?.split('/').filter(Boolean).pop() || path || ''

function App() {
  const [root, setRoot] = React.useState('')
  const [folderLabel, setFolderLabel] = React.useState('')
  const [expanded, setExpanded] = React.useState(new Set(['.']))
  const [files, setFiles] = React.useState([])
  const [folders, setFolders] = React.useState([])
  const [dropFolder, setDropFolder] = React.useState(null)
  const [active, setActive] = React.useState(null)
  const [content, setContent] = React.useState('# MD Pocket\n\nOpen a Markdown file, open a folder, or create a new note.')
  const [query, setQuery] = React.useState('')
  const [error, setError] = React.useState('')
  const [hidden, setHidden] = React.useState(new Set())
  const [deleteMode, setDeleteMode] = React.useState(false)
  const [selected, setSelected] = React.useState(new Set())
  const [editing, setEditing] = React.useState(false)
  const [dirty, setDirty] = React.useState(false)
  const scratchCounter = React.useRef(1)

  const fileKey = (f) => f?.path || f?.id || f?.rel || ''

  const openFileObject = React.useCallback(async (file) => {
    if (!file) return
    setActive(file)
    setEditing(false)
    setDirty(false)
    try {
      setError('')
      setContent(file.temp ? (file.content || '') : await ReadMarkdownFile(file.path))
    } catch (e) {
      setError(`Could not open ${file.rel || file.name}: ${String(e)}`)
    }
  }, [])

  const loadWorkspace = React.useCallback(async (folder, preferredPath = '', reset = false) => {
    if (!folder) return
    try {
      setError('')
      const [found, foundFolders] = await Promise.all([ListMarkdownFiles(folder), ListFolders(folder)])
      setRoot(folder)
      setFolderLabel(baseName(folder))
      if (reset) {
        setExpanded(new Set(['.']))
        setHidden(new Set())
        setDeleteMode(false)
        setSelected(new Set())
        setDropFolder((foundFolders || [])[0] || null)
        setActive(null)
        setEditing(false)
        setDirty(false)
        setContent('# MD Pocket\n\nOpen a Markdown file, attach a folder, or create a new note.')
      } else {
        setDropFolder(old => (foundFolders || []).find(f => f.path === old?.path) || (foundFolders || [])[0] || null)
      }
      setFiles(prev => reset ? (found || []) : [...prev.filter(f => f.temp), ...(found || [])])
      setFolders(foundFolders || [])
      if (preferredPath) {
        const preferred = (found || []).find(f => f.path === preferredPath)
        if (preferred) await openFileObject(preferred)
      }
    } catch (e) { setError(String(e)) }
  }, [openFileObject])

  const refresh = React.useCallback(async () => {
    if (root) await loadWorkspace(root)
  }, [root, loadWorkspace])

  React.useEffect(() => {
    ;(async () => {
      try {
        const saved = await CurrentWorkspace()
        if (saved) await loadWorkspace(saved, '', true)
      }
      catch (e) { setError(String(e)) }
    })()
  }, [loadWorkspace])

  const chooseWorkspace = async () => {
    if (dirty && !window.confirm('Switch workspace and discard unsaved changes?')) return
    try {
      const path = await SelectFolder()
      if (!path) return
      const saved = await SetWorkspace(path)
      await loadWorkspace(saved, '', true)
    } catch (e) { setError(String(e)) }
  }

  const openFolder = async () => {
    try {
      const path = await SelectFolder()
      if (!path) return
      const linked = await AttachExternalFolder(root, path)
      await refresh()
      setExpanded(prev => new Set([...prev, '.', linked.rel]))
      setDropFolder(linked)
    } catch (e) { setError(String(e)) }
  }

  const openSingleFile = async () => {
    try {
      setError('')
      const path = await SelectMarkdownFile()
      if (!path) return
      const linked = await AttachExternalFolder(root, parentDir(path))
      const aliasPath = linked.rel === '.' ? `${root}/${baseName(path)}` : `${linked.path}/${baseName(path)}`
      await refresh()
      if (linked.rel !== '.') setExpanded(prev => new Set([...prev, '.', linked.rel]))
      else setExpanded(prev => new Set([...prev, '.']))
      setDropFolder(linked)
      await openFileObject({name:baseName(path), path:aliasPath, rel:linked.rel === '.' ? baseName(path) : `${linked.rel}/${baseName(path)}`})
    } catch (e) { setError(String(e)) }
  }

  const createTemp = () => {
    const n = scratchCounter.current++
    const temp = {
      id: `temp-${Date.now()}-${n}`,
      name: `Untitled ${n}.md`,
      rel: `Untitled ${n}.md`,
      temp: true,
      content: `# Untitled ${n}\n\nWrite your Markdown here.\n\n- [ ] task\n`,
    }
    setFiles(prev => [temp, ...prev])
    setActive(temp)
    setContent(temp.content)
    setEditing(true)
    setDirty(true)
  }

  const createFolder = async () => {
    if (!root) return
    const name = window.prompt('New folder name')
    if (!name) return
    try {
      const made = await CreateFolder(dropFolder?.path || root, name)
      await refresh()
      setDropFolder(made)
      const rel = made.path.startsWith(root + '/') ? made.path.slice(root.length + 1) : made.rel
      setExpanded(prev => new Set([...prev, '.', ...rel.split('/').map((_, i, parts) => parts.slice(0, i+1).join('/'))]))
    } catch (e) { setError(String(e)) }
  }

  const hideFile = (file, event) => {
    event.stopPropagation()
    const key = fileKey(file)
    setHidden(prev => new Set([...prev, key]))
    if (fileKey(active) === key) {
      setActive(null)
      setEditing(false)
      setContent('# Removed from view\n\nThe file still exists on disk. Refresh or reopen the folder to show it again.')
    }
  }

  const toggleSelected = (file) => {
    if (!file?.path) return
    const key = fileKey(file)
    setSelected(prev => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }

  const trashClick = async () => {
    if (!deleteMode) {
      setDeleteMode(true)
      setSelected(new Set())
      return
    }
    if (!selected.size) {
      setDeleteMode(false)
      return
    }
    try {
      const paths = files.filter(f => selected.has(fileKey(f)) && f.path).map(f => f.path)
      const deleted = await DeleteMarkdownFiles(paths)
      if (deleted > 0) {
        if (active?.path && paths.includes(active.path)) {
          setActive(null)
          setEditing(false)
          setContent('# File deleted\n\nThe selected file was removed from its original location.')
        }
        setSelected(new Set())
        setDeleteMode(false)
        await refresh()
      }
    } catch (e) { setError(String(e)) }
  }

  const movePathsToFolder = React.useCallback(async (paths, destination) => {
    if (!destination || !paths?.length) return
    try {
      setError('')
      const moved = await MoveMarkdownFiles(paths, destination)
      await refresh()
      if (moved?.length === 1) {
        const movedPath = moved[0].path
        const found = {name: baseName(movedPath), path: movedPath, rel: baseName(movedPath)}
        await openFileObject(found)
      }
    } catch (e) { setError(String(e)) }
  }, [refresh, openFileObject])

  React.useEffect(() => {
    OnFileDrop((x, y, paths) => {
      const el = document.elementFromPoint(x, y)
      const folderEl = el?.closest?.('[data-drop-folder]')
      const destination = folderEl?.dataset?.dropFolder || dropFolder?.path || root
      movePathsToFolder(paths, destination)
    }, true)
    return () => OnFileDropOff()
  }, [dropFolder?.path, root, movePathsToFolder])

  const save = async () => {
    if (!active) return
    try {
      setError('')
      const destination = dropFolder?.path || root
      const saved = await SaveMarkdownFile(active.path || '', destination, content, true)
      const oldKey = fileKey(active)
      setFiles(prev => prev.filter(f => fileKey(f) !== oldKey))
      await loadWorkspace(root || parentDir(saved.path), saved.path)
      const normalized = {...saved, rel: saved.path.startsWith((root || parentDir(saved.path)) + '/') ? saved.path.slice((root || parentDir(saved.path)).length + 1) : saved.name}
      setActive(normalized)
      setDirty(false)
      setEditing(false)
      setContent(await ReadMarkdownFile(saved.path))
    } catch (e) { setError(String(e)) }
  }

  const toggleTaskByIndex = async (taskIndex, checked) => {
    const matcher = /^(\s*[-*+]\s+)\[([ xX])\]/gm
    const matches = [...content.matchAll(matcher)]
    const match = matches[taskIndex]
    if (!match) return
    const start = match.index
    const end = start + match[0].length
    const next = content.slice(0, start) + `${match[1]}[${checked ? 'x' : ' '}]` + content.slice(end)
    setContent(next)
    setDirty(true)
    if (active?.temp) {
      setFiles(prev => prev.map(f => fileKey(f) === fileKey(active) ? {...f, content: next} : f))
      setActive(prev => prev ? {...prev, content: next} : prev)
    } else if (active?.path) {
      try {
        await SaveMarkdownFile(active.path, '', next, false)
        setDirty(false)
      } catch (e) { setError(String(e)) }
    }
  }

  const internalDragStart = (event, file) => {
    if (!file?.path) return
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('application/x-md-pocket-path', file.path)
    event.dataTransfer.setData('text/plain', file.path)
  }

  const internalDrop = async (event, folder) => {
    event.preventDefault()
    event.stopPropagation()
    const path = event.dataTransfer.getData('application/x-md-pocket-path')
    if (path) await movePathsToFolder([path], folder.path)
  }

  const visibleFiles = files.filter(f => !hidden.has(fileKey(f)) && (f.rel || f.name || '').toLowerCase().includes(query.toLowerCase()))
  let taskRenderIndex = 0
  const markdownComponents = {
    pre: ({children}) => <CopyCode>{children}</CopyCode>,
    input: ({node, ...props}) => {
      if (props.type !== 'checkbox') return <input {...props} />
      const thisTask = taskRenderIndex++
      return <input {...props} disabled={false} onChange={(e) => toggleTaskByIndex(thisTask, e.target.checked)} />
    },
    a: ({node, ...props}) => <a {...props} target="_blank" rel="noreferrer" />,
  }

  return (
    <main className="app-shell">
      <section className="topbar">
        <div className="brand-block"><span className="brand-mark">M↓</span><div><strong>MD Pocket</strong><span>tiny local markdown desk</span></div></div>
        <div className="top-actions">
          {root && <button className="soft-button" onClick={createTemp}>+ New File</button>}
          {root && <button className="soft-button" onClick={openSingleFile}>Open File</button>}
          {root && <button className="soft-button" title="Collapse folders and return to workspace root" onClick={() => {setExpanded(new Set(['.'])); setDropFolder(folders[0] || null); setActive(null); refresh()}}>Reset view</button>}
          {root && <button className="soft-button workspace-switch" onClick={chooseWorkspace}>Change Workspace</button>}
          {root && <button className="pixel-button mint" onClick={openFolder}>Attach Folder</button>}
        </div>
      </section>

      {!root ? <section className="workspace-setup">
        <h1>Choose your Markdown workspace</h1>
        <p>Pick an existing folder or create one in the folder chooser. This becomes your root folder on this Mac. You can change it later.</p>
        <button className="pixel-button mint" onClick={chooseWorkspace}>Choose Workspace</button>
        {error && <div className="error-box">{error}</div>}
      </section> : <section className="workspace">
        <aside className="sidebar">
          <div className="folder-card"><span>WORKSPACE</span><strong title={root}>{folderLabel}</strong><small>{root}</small></div>

          <div className="sidebar-tools">
            <button className="icon-button" title="New temporary Markdown file" onClick={createTemp}><Icon name="file" /></button>
            <button className="icon-button" title="Open one Markdown file" onClick={openSingleFile}><Icon name="open" /></button>
            <button className="icon-button" title="Create real folder in workspace" onClick={createFolder} disabled={!root}><Icon name="folder" /></button>
            <button className={`icon-button danger ${deleteMode ? 'armed' : ''}`} title={deleteMode ? (selected.size ? `Delete ${selected.size} selected file(s) from disk` : 'Exit delete mode') : 'Select files to permanently delete'} onClick={trashClick}><Icon name="trash" /><span className="tool-badge">{deleteMode && selected.size ? selected.size : ''}</span></button>
          </div>

          <div className="folder-list">
            {folders.filter(folder => folder.rel === '.' || folder.rel.split('/').slice(0,-1).join('/') === '' || expanded.has(folder.rel.split('/').slice(0,-1).join('/'))).map(folder => {
              const depth = folder.rel === '.' ? 0 : folder.rel.split('/').length
              const open = expanded.has(folder.rel)
              return <button
                key={folder.path}
                className={`folder-row ${dropFolder?.path === folder.path ? 'active-folder' : ''}`}
                style={{paddingLeft: 8 + depth * 12}}
                data-drop-folder={folder.path}
                data-wails-drop-target="true"
                onClick={() => {setDropFolder(folder); setExpanded(prev => { const next = new Set(prev); if (next.has(folder.rel)) next.delete(folder.rel); else next.add(folder.rel); return next })}}
                onDragOver={(e) => {e.preventDefault(); e.dataTransfer.dropEffect = 'move'}}
                onDrop={(e) => internalDrop(e, folder)}
                title={`Click to expand/collapse. Drop file to move into ${folder.path}`}
              ><span>{open ? '▾' : '▸'}</span>{folder.name}{folder.rel !== '.' && folder.path.split('/').length === root.split('/').length + 1 ? <span className="link-mark">↗</span> : null}</button>
            })}
          </div>

          <div className="drop-zone" data-drop-folder={dropFolder?.path || root} data-wails-drop-target="true">
            drop Finder `.md` here → moves into <strong>{dropFolder?.rel === '.' ? 'root' : (dropFolder?.rel || 'workspace')}</strong>
          </div>

          <input className="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="filter notes..." />
          {deleteMode && <div className="delete-hint">delete mode: files are muted → click files to unmute/select → click trash again to delete originals</div>}

          <div className={`file-list ${deleteMode ? 'delete-mode' : ''}`}>
            {visibleFiles.filter(file => {
              if (file.temp) return true
              const parent = parentDir(file.rel).replace(/\\/g, '/') || '.'
              return expanded.has(parent)
            }).map(file => {
              const key = fileKey(file)
              const isSelected = selected.has(key)
              const isActive = fileKey(active) === key
              const depth = file.temp ? 0 : file.rel.split('/').length - 1
              return <button
                key={key}
                draggable={!!file.path && !deleteMode}
                onDragStart={(e) => internalDragStart(e, file)}
                className={`file-item ${isActive ? 'active' : ''} ${isSelected ? 'selected-delete' : ''} ${file.temp ? 'temporary' : ''}`}
                style={{paddingLeft: 8 + depth * 12}}
                onClick={() => deleteMode ? toggleSelected(file) : openFileObject(file)}
              >
                <span className="file-dot">◆</span><span className="file-name">{file.name}</span>{file.temp && <span className="temp-tag">temp</span>}
                <span className="hide-file" role="button" title="Hide from MD Pocket only" onClick={(e) => hideFile(file, e)}>×</span>
              </button>
            })}
          </div>
          <div className="sidebar-footer">drag a file card onto a folder to move it physically</div>
        </aside>

        <article className="viewer-window">
          <header className="window-titlebar">
            <div className="window-buttons"><i></i><i></i><i></i></div>
            <span>{active?.rel || active?.name || 'no file selected'}{active?.temp ? ' · temporary' : ''}</span>
            <div className="viewer-actions">
              {active && <button onClick={() => setEditing(v => !v)}>{editing ? 'preview' : 'edit'}</button>}
              {editing && active && <button className={dirty ? 'save-dirty' : ''} onClick={save}>save</button>}
            </div>
          </header>
          {error && <div className="error-box"><span>{error}</span><button onClick={() => setError('')}>×</button></div>}
          {editing && <div className="save-hint">Save writes to the same file. For a new note it saves into the selected folder. Change the first <strong># Heading</strong> to rename the actual `.md` file on Save.</div>}
          {editing ? <textarea className="source-editor" value={content} onChange={(e) => {setContent(e.target.value); setDirty(true)}} spellCheck="false" /> :
            <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{content}</ReactMarkdown></div>}
        </article>
      </section>}
    </main>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />)
