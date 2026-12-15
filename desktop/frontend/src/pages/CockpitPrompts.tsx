import { useEffect, useState } from 'react'
import { ChatService, UsageService } from '../../bindings/openrouting/desktop'
import { groupByDay, mergePrompts, sourceLabel, type PromptItem } from '../cockpit'
import { errorText } from '../format'
import type { OpenChat } from './SessionsPage'

const limit = 200
const sources = ['app', 'claude', 'codex']
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

export function CockpitPrompts({ onOpenChat }: { onOpenChat: OpenChat }) {
  const [search, setSearch] = useState('')
  const [text, setText] = useState('')
  const [source, setSource] = useState('')
  const [project, setProject] = useState('')
  const [account, setAccount] = useState('')
  const [days, setDays] = useState(30)
  const [items, setItems] = useState<PromptItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => setText(search), 250)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    const query = { Text: text, Project: project, Account: account, Days: days, Limit: limit + 1 }
    Promise.all([ChatService.Prompts(query), UsageService.Prompts(query)]).then(([app, cli]) => {
      if (active) setItems(mergePrompts(app ?? [], cli ?? []))
    }).catch(cause => {
      if (active) setError(errorText(cause))
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [text, project, account, days])

  const projects = distinctOptions(items.map(item => item.Project), project)
  const accounts = distinctOptions(items.map(item => item.Account), account)
  const filtered = source ? items.filter(item => item.Source === source) : items
  const groups = groupByDay(filtered.slice(0, limit))
  const match = text ? new RegExp(`(${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi') : undefined

  return <div className="cockpit-history">
    <div className="cockpit-row cockpit-filters">
      <input type="search" aria-label="Search prompts" placeholder="Search prompts…" value={search}
        onChange={event => setSearch(event.target.value)} />
      <label>Source <select value={source} onChange={event => setSource(event.target.value)}>
        <option value="">All</option>
        {sources.map(value => <option key={value} value={value}>{sourceLabel(value)}</option>)}
      </select></label>
      <label>Project <select value={project} onChange={event => setProject(event.target.value)}>
        <option value="">All</option>
        {projects.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Account <select value={account} onChange={event => setAccount(event.target.value)}>
        <option value="">All</option>
        {accounts.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Days <select value={days} onChange={event => setDays(Number(event.target.value))}>
        {[7, 30, 90].map(value => <option key={value}>{value}</option>)}
      </select></label>
    </div>
    {loading ? <p className="cockpit-muted" role="status">Loading prompts…</p>
      : error ? <p className="cockpit-error" role="status">Could not load prompts: {error}</p>
        : <>
          <p className="cockpit-muted" role="status">
            {Math.min(filtered.length, limit)} prompts{filtered.length > limit && ' · showing first 200'}
          </p>
          {!groups.length && <p className="cockpit-muted">No prompts match.</p>}
          {groups.map(({ day, items: prompts }) => <section className="cockpit-section" key={prompts[0].Unix}>
            <h2>{day}</h2>
            {prompts.map((item, index) => <PromptRow key={`${item.Source}:${item.Session}:${item.Unix}:${index}`}
              item={item} match={match} onOpenChat={onOpenChat} />)}
          </section>)}
        </>}
  </div>
}

function distinctOptions(values: string[], selected: string): string[] {
  return [...new Set([...values, selected].filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

function PromptRow({ item, match, onOpenChat }: { item: PromptItem; match?: RegExp; onOpenChat: OpenChat }) {
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const date = new Date(item.Unix * 1000)

  async function copy() {
    setError('')
    setCopied(false)
    try { await navigator.clipboard.writeText(item.Text); setCopied(true) }
    catch (cause) { setError(`Could not copy prompt: ${errorText(cause)}`) }
  }

  async function open() {
    setOpening(true)
    setError('')
    try {
      const chat = (await ChatService.List(''))?.find(chat => chat.ID === item.ChatID)
      if (!chat) throw new Error('This chat could not be found.')
      if (!await onOpenChat(chat.Project, chat.ID)) throw new Error("This chat's folder is not a project any more.")
    } catch (cause) { setError(errorText(cause)) }
    finally { setOpening(false) }
  }

  return <article className="cockpit-card cockpit-prompt">
    <div className="cockpit-row cockpit-muted">
      <span className="cockpit-source" data-source={item.Source}>{sourceLabel(item.Source)}</span>
      <time dateTime={date.toISOString()}>{clock.format(date)}</time>
      <span>{[item.Project, item.Account].filter(Boolean).join(' · ')}</span>
    </div>
    <p className={expanded ? undefined : 'cockpit-prompt-clamp'}>
      {match ? item.Text.split(match).map((part, index) => index % 2 ? <mark key={index}>{part}</mark> : part) : item.Text}
    </p>
    <div className="cockpit-row">
      {item.Text.length > 240 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Show less' : 'Show more'}
      </button>}
      <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      {item.Source === 'app' && <button type="button" disabled={opening} onClick={open}>Open chat</button>}
    </div>
    {error && <p className="cockpit-error" role="status">{error}</p>}
  </article>
}
