import { useEffect, useRef, useState } from 'react'
import { Events } from '@wailsio/runtime'
import * as $events from '../bindings/events'
import { FilesService } from '../bindings/openrouting/desktop'
import { Icon } from './Icon'
import { diffStats, splitPath, statusTone } from './diff'
import { useProjectRoot } from './project'

const MIN_WIDTH = 260
const MAX_WIDTH = 640

export function clampPanelWidth(width: number) {
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width))
}

function usePanelRequest<T>(request: (root: string, path: string) => PromiseLike<T>,
  root: string | null | undefined, path = '', refresh = 0) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!root) return
    let active = true
    setError('')
    async function load(projectRoot: string) {
      try {
        const result = await request(projectRoot, path)
        if (active) setData(result)
      } catch (cause) {
        if (active) setError(String(cause))
      }
    }
    void load(root)
    return () => { active = false }
  }, [request, root, path, refresh])
  return { data, error }
}

function Note({ children, error = false }: { children: string; error?: boolean }) {
  return <p className="right-panel-note" data-error={error} role={error ? 'alert' : undefined}>{children}</p>
}

type TreeProps = { root: string; level: number; selected: string | null; onSelect: (path: string) => void }

function Folder({ root, path, level, selected, onSelect }: TreeProps & { path: string }) {
  const { data, error } = usePanelRequest(FilesService.Tree, root, path)
  if (error) return <Note error>{error}</Note>
  if (data === undefined) return <Note>Loading files...</Note>
  if (!data?.length) return <Note>No files.</Note>
  return <div>{data.map((entry) => entry.dir
    ? <FolderRow key={entry.path} root={root} path={entry.path} name={entry.name}
        level={level} selected={selected} onSelect={onSelect} />
    : <button key={entry.path} type="button" className="right-panel-row" title={entry.path}
        style={{ paddingInlineStart: 24 + level * 12 }} aria-pressed={selected === entry.path}
        onClick={() => onSelect(entry.path)}><span className="right-panel-label">{entry.name}</span></button>
  )}</div>
}

function FolderRow({ name, ...props }: TreeProps & { name: string; path: string }) {
  const [state, setState] = useState<'unopened' | 'open' | 'closed'>('unopened')
  const open = state === 'open'
  return <div>
    <button type="button" className="right-panel-row" aria-expanded={open} title={props.path}
      style={{ paddingInlineStart: 8 + props.level * 12 }} onClick={() => setState(open ? 'closed' : 'open')}>
      <Icon name={open ? 'chevronDown' : 'chevronRight'} /><Icon name="folder" />
      <span className="right-panel-label">{name}</span>
    </button>
    {state !== 'unopened' && <div hidden={!open}><Folder {...props} level={props.level + 1} /></div>}
  </div>
}

function FilePreview({ root, path }: { root: string; path: string }) {
  const { data, error } = usePanelRequest(FilesService.Read, root, path)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  async function copyPath() {
    try {
      await navigator.clipboard.writeText(path)
      setCopied(true)
      setCopyError('')
    } catch (cause) {
      setCopied(false)
      setCopyError(`Could not copy path: ${cause}`)
    }
  }
  return <section className="right-panel-preview" aria-label="File preview">
    <div className="right-panel-heading">
      <span className="right-panel-label" title={path}>{path}</span>
      <button type="button" className="shell-icon-button" aria-label={copied ? 'Path copied' : 'Copy path'}
        title={copied ? 'Path copied' : 'Copy path'} onClick={copyPath}><Icon name={copied ? 'check' : 'copy'} /></button>
    </div>
    <div className="right-panel-scroll">
      {copyError && <Note error>{copyError}</Note>}
      {error ? <Note error>{error}</Note> : !data ? <Note>Loading preview...</Note>
        : data.binary ? <Note>Binary file, not shown.</Note>
        : data.tooLarge ? <Note>{`File is too large to preview (${Math.ceil(data.size / 1024)} KB).`}</Note>
        : <div className="right-panel-code">{data.text.split(/\r?\n/).map((line, i) =>
          <div className="right-panel-code-row" key={i}>
            <span className="right-panel-gutter" aria-hidden="true">{i + 1}</span><span>{line}</span>
          </div>
        )}</div>}
    </div>
  </section>
}

function DiffPreview({ root, path, refresh }: { root: string; path: string; refresh: number }) {
  const { data, error } = usePanelRequest(FilesService.Diff, root, path, refresh)
  const { added, removed } = diffStats(data?.lines ?? null)
  return <section className="right-panel-preview" aria-label="Diff preview">
    <div className="right-panel-heading">
      <span className="right-panel-label" title={path}>{path}</span>
      {data && !error && <span className="right-panel-stats"><span>+{added}</span> <span>&minus;{removed}</span></span>}
    </div>
    <div className="right-panel-scroll">
      {error ? <Note error>{error}</Note> : !data ? <Note>Loading diff...</Note>
        : data.binary ? <Note>Binary file changed.</Note>
        : !data.lines?.length ? <Note>No diff to show.</Note>
        : <div className="right-panel-code right-panel-diff">{data.lines.map((line, i) =>
          <div className="right-panel-code-row" data-kind={line.kind} key={i}>
            <span className="right-panel-gutter" aria-hidden="true">{line.old > 0 ? line.old : ''}</span>
            <span className="right-panel-gutter" aria-hidden="true">{line.new > 0 ? line.new : ''}</span>
            <span aria-hidden="true">{line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ''}</span>
            <span>{line.text}</span>
          </div>
        )}</div>}
    </div>
  </section>
}

const tabs = ['Files', 'Changes'] as const

export default function RightPanel({ projectID, width, onWidth, onClose }: {
  projectID: string; width: number; onWidth: (width: number) => void; onClose: () => void
}) {
  const { root, error } = useProjectRoot(projectID)
  const [tab, setTab] = useState<(typeof tabs)[number]>('Files')
  const [file, setFile] = useState<string | null>(null)
  const [change, setChange] = useState<string | null>(null)
  const [refresh, setRefresh] = useState(0)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const changes = usePanelRequest(FilesService.Changes, root, '', refresh)

  useEffect(() => {
    if (!root) return
    return Events.On($events.ChatState, ({ data }) => {
      if (data.Running === false) setRefresh((value) => value + 1)
    })
  }, [root])

  return <aside className="right-panel" aria-label="Project files and changes">
    <div className="right-panel-resize" role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label="Resize files panel" aria-valuemin={MIN_WIDTH} aria-valuemax={MAX_WIDTH} aria-valuenow={width}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return
        drag.current = { x: event.clientX, width }
        event.currentTarget.setPointerCapture(event.pointerId)
      }} onPointerMove={(event) => {
        if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
          onWidth(clampPanelWidth(drag.current.width + drag.current.x - event.clientX))
        }
      }} onLostPointerCapture={() => { drag.current = null }}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        onWidth(clampPanelWidth(width + (event.key === 'ArrowLeft' ? 12 : -12)))
      }} />
    <div className="right-panel-heading">
      <div className="right-panel-tabs" role="tablist" aria-label="Project browser">
        {tabs.map((name) => <button key={name} type="button" role="tab" id={`right-panel-tab-${name}`}
          aria-controls={root ? `right-panel-view-${name}` : undefined} aria-selected={tab === name}
          tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)} onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            const next = name === 'Files' ? 'Changes' : 'Files'
            setTab(next)
            document.getElementById(`right-panel-tab-${next}`)?.focus()
          }}>{name === 'Changes' ? `Changes (${changes.data?.changes?.length ?? 0})` : name}</button>)}
      </div>
      <button type="button" className="shell-icon-button" aria-label="Close files panel" onClick={onClose}><Icon name="x" /></button>
    </div>
    {error ? <Note error>{error}</Note> : !projectID ? <Note>Pick a project to browse its files.</Note>
      : root === undefined ? <Note>Loading project...</Note> : !root ? <Note>Project folder is unavailable.</Note>
      : <>
        <div className="right-panel-view" hidden={tab !== 'Files'} role="tabpanel" id="right-panel-view-Files" aria-labelledby="right-panel-tab-Files">
          <div className="right-panel-list"><Folder root={root} path="" level={0} selected={file} onSelect={setFile} /></div>
          {file !== null && <FilePreview key={file} root={root} path={file} />}
        </div>
        <div className="right-panel-view" hidden={tab !== 'Changes'} role="tabpanel" id="right-panel-view-Changes" aria-labelledby="right-panel-tab-Changes">
          <div className="right-panel-list">
            {changes.error ? <Note error>{changes.error}</Note> : !changes.data ? <Note>Loading changes...</Note>
              : !changes.data.repo ? <Note>{changes.data.message}</Note>
              : !changes.data.changes?.length ? <Note>No changes.</Note>
              : changes.data.changes.map(({ path, status, staged }, i) => {
                const { dir, name } = splitPath(path)
                return <button key={i} type="button" className="right-panel-row" title={path}
                  aria-pressed={change === path} onClick={() => setChange(path)}>
                  <span className="right-panel-status" data-tone={statusTone(status)} title={staged ? 'Staged' : undefined}>{status}</span>
                  <span className="right-panel-label">{dir && <span className="right-panel-dir">{dir}/</span>}{name}</span>
                </button>
              })}
          </div>
          {change !== null && <DiffPreview key={change} root={root} path={change} refresh={refresh} />}
        </div>
      </>}
  </aside>
}
