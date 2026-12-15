import { useEffect, useState } from 'react'
import { Events } from '@wailsio/runtime'
import * as $events from '../bindings/events'
import { ChatService, ProjectsService } from '../bindings/openrouting/desktop'
import type { ChatSummary, ProjectInfo } from '../bindings/openrouting/desktop/models'
import type { Page } from './App'
import { chatTitle } from './chat'
import { errorText, timeAgo } from './format'
import { Icon } from './Icon'
import UsageWidget from './UsageWidget'

type SidebarProps = {
  page: Page
  onPage: (page: Page) => void
  projectID: string
  onProject: (projectID: string) => void
  chatID: string
  onChat: (chatID: string) => void
  onCollapse: () => void
}

const workspace = {
  sessions: 'Sessions',
  usage: 'Usage',
  history: 'History',
  run: 'Run brief',
  accounts: 'Accounts',
  routes: 'Routes',
}
const addProject = '__add_project__'

export default function Sidebar({ page, onPage, projectID, onProject, chatID, onChat, onCollapse }: SidebarProps) {
  const [projects, setProjects] = useState<ProjectInfo[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const project = projects.find(({ ID }) => ID === projectID)

  useEffect(() => {
    let active = true
    ProjectsService.List()
      .then((list) => { if (active) setProjects(list ?? []) })
      .catch((cause: unknown) => { if (active) setError(`Could not load projects: ${cause}`) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [])

  async function openFolder() {
    setBusy(true)
    setError('')
    try {
      const project = await ProjectsService.OpenFolder()
      if (project) {
        setProjects(await ProjectsService.List() ?? [])
        onProject(project.ID)
      }
    } catch (cause) {
      setError(`Could not open folder: ${cause}`)
    } finally {
      setBusy(false)
    }
  }

  function selectChat(id: string) {
    onPage('chat')
    onChat(id)
  }

  return <aside className="sidebar">
    <header className="sidebar-header">
      <strong>openroute</strong>
      <button type="button" className="shell-icon-button" aria-label="Hide sidebar" onClick={onCollapse}>
        <Icon name="sidebar" />
      </button>
    </header>
    <button type="button" className="sidebar-row sidebar-new" onClick={() => selectChat('')}>
      <Icon name="plus" /> New chat
    </button>
    <div className="sidebar-row sidebar-field">
      <Icon name="folder" />
      <select aria-label="Project" value={project?.ID ?? ''} disabled={busy} onChange={event => {
        const id = event.target.value
        if (id === addProject) void openFolder()
        else onProject(id)
      }}>
        <option value="">All projects</option>
        {projects.map(({ ID, Name, Root }) => <option key={ID} value={ID} title={Root}>{Name}</option>)}
        <option value={addProject}>Add project…</option>
      </select>
      <Icon name="chevronDown" size={12} />
    </div>
    {error && <p className="sidebar-muted" role="status">{error}</p>}
    <label className="sidebar-row sidebar-field">
      <Icon name="search" />
      <input type="search" aria-label="Search chats" placeholder="Search chats…" value={search}
        onChange={event => setSearch(event.target.value)} />
    </label>
    <h2 className="sidebar-label" id="sidebar-recents">Recents</h2>
    <nav className="sidebar-recents" aria-labelledby="sidebar-recents">
      {project ? <RecentChats key={project.ID} root={project.Root} search={search}
        chatID={page === 'chat' ? chatID : ''} onChat={selectChat} /> :
        !busy && <p className="sidebar-muted">Pick a project to see its chats.</p>}
    </nav>
    <h2 className="sidebar-label" id="sidebar-workspace">Workspace</h2>
    <nav className="sidebar-nav" aria-labelledby="sidebar-workspace">
      {(Object.keys(workspace) as (keyof typeof workspace)[]).map(name => (
        <button key={name} type="button" className="sidebar-row" aria-current={page === name ? 'page' : undefined}
          onClick={() => onPage(name)}><Icon name={name} /> {workspace[name]}</button>
      ))}
    </nav>
    <div className="sidebar-footer">
      <UsageWidget chatID={page === 'chat' ? chatID : ''} onPage={onPage} />
    </div>
  </aside>
}

function RecentChats({ root, search, chatID, onChat }: {
  root: string
  search: string
  chatID: string
  onChat: (id: string) => void
}) {
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let request = 0
    async function reload() {
      const current = ++request
      try {
        const list = await ChatService.List(root)
        if (current !== request) return
        setChats((list ?? []).sort((a, b) => Date.parse(b.Updated) - Date.parse(a.Updated)))
        setError('')
      } catch (cause) {
        if (current === request) setError(errorText(cause))
      }
    }
    const unsubscribe = Events.On($events.ChatState, reload)
    void reload()
    return () => {
      ++request
      unsubscribe()
    }
  }, [root])

  const query = search.trim().toLowerCase()
  return <>
    {error && <p className="sidebar-muted" role="status">{error}</p>}
    {chats.map(chat => {
      const title = chatTitle({ title: chat.Title })
      if (!title.toLowerCase().includes(query)) return null
      const updated = timeAgo(chat.Updated)
      return <button key={chat.ID} type="button" className="sidebar-row sidebar-chat"
        aria-current={chatID === chat.ID ? 'true' : undefined} onClick={() => onChat(chat.ID)}>
        <span className="sidebar-chat-copy">
          <span className="sidebar-chat-title" title={title}>{title}</span>
          <span className="sidebar-muted">Score {chat.Score}{updated && ` · ${updated}`}</span>
        </span>
        {chat.Running && <span className="sidebar-running" role="img" aria-label="Running" />}
      </button>
    })}
  </>
}
