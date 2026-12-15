import { useEffect, useState } from 'react'
import { ChatService, UsageService } from '../../bindings/openrouting/desktop'
import { chatTitle, compact } from '../chat'
import { projectName, sourceLabel } from '../cockpit'
import { errorText, timeAgo } from '../format'
import type { OpenChat } from './SessionsPage'

type ChatSummary = NonNullable<Awaited<ReturnType<typeof ChatService.List>>>[number]
type Row = {
  id: string
  last: number
  source: string
  project: string
  account: string
  model: string
  tokens: number
  chat?: ChatSummary
}

export function CockpitSessions({ onOpenChat }: { onOpenChat: OpenChat }) {
  const [days, setDays] = useState(14)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [openError, setOpenError] = useState('')
  const [opening, setOpening] = useState(false)

  useEffect(() => {
    let active = true
    setRows(null)
    setLoadError('')
    setOpenError('')
    Promise.all([
      ChatService.List(''), UsageService.Sessions(days),
      ChatService.Prompts({ Text: '', Project: '', Account: '', Days: days, Limit: 1000 }),
    ]).then(([chats, sessions, prompts]) => {
      if (!active) return
      const cutoff = new Date()
      cutoff.setDate(cutoff.getDate() - days)
      const chatIDs = new Set((chats ?? []).map(chat => chat.ID))
      const appSessions = new Set((prompts ?? []).filter(item => item.Session && chatIDs.has(item.ChatID)).map(item => item.Session))
      const merged: Row[] = [
        ...(chats ?? []).filter(chat => Date.parse(chat.Updated) >= cutoff.getTime()).map(chat => ({
          id: chat.ID, last: Date.parse(chat.Updated), source: 'app', project: projectName(chat.Project),
          account: chat.Account, model: chat.Model, tokens: chat.Used, chat,
        })),
        ...(sessions ?? []).filter(session => !appSessions.has(session.Session)).map(session => ({
          id: session.Session, last: session.Last * 1000, source: session.Tool, project: session.Project,
          account: session.Account, model: session.Model, tokens: session.Tokens,
        })),
      ]
      setRows(merged.sort((a, b) => b.last - a.last))
    }).catch(cause => {
      if (active) setLoadError(errorText(cause))
    })
    return () => { active = false }
  }, [days])

  async function open(chat: ChatSummary) {
    setOpening(true)
    setOpenError('')
    try {
      if (!await onOpenChat(chat.Project, chat.ID)) throw new Error("This chat's folder is not a project any more.")
    } catch (cause) { setOpenError(errorText(cause)) }
    finally { setOpening(false) }
  }

  return <div className="cockpit-history">
    <div className="cockpit-row cockpit-filters">
      <label>Days <select value={days} onChange={event => setDays(Number(event.target.value))}>
        {[7, 14, 30].map(value => <option key={value}>{value}</option>)}
      </select></label>
    </div>
    {loadError ? <p className="cockpit-error" role="status">Could not load sessions: {loadError}</p>
      : !rows ? <p className="cockpit-muted" role="status">Loading sessions…</p>
        : <>
          <p className="cockpit-muted" role="status">{rows.length} sessions · {compact(rows.reduce((sum, row) => sum + row.tokens, 0))} tokens</p>
          {openError && <p className="cockpit-error" role="status">{openError}</p>}
          <div className="cockpit-table-scroll" role="region" aria-label="Session results" tabIndex={0}>
            <table className="cockpit-table">
              <thead><tr>
                <th scope="col">Last active</th><th scope="col">Source</th><th scope="col">Title or session</th>
                <th scope="col">Project</th><th scope="col">Account</th><th scope="col">Model</th>
                <th scope="col" className="cockpit-number">Tokens</th><th scope="col">Score</th><th scope="col">Actions</th>
              </tr></thead>
              <tbody>
                {rows.map(({ id, last, source, project, account, model, tokens, chat }) => <tr key={`${source}:${id}`}>
                  <td>{timeAgo(new Date(last).toISOString())}</td>
                  <td><span className="cockpit-source" data-source={source}>{sourceLabel(source)}</span></td>
                  <td>{chat ? chatTitle({ title: chat.Title }) : <code title={id}>{id.slice(0, 8)}</code>}</td>
                  <td>{project}</td><td>{account}</td><td>{model}</td>
                  <td className="cockpit-number">{compact(tokens)}</td><td>{chat?.Score}</td>
                  <td>{chat && <button type="button" disabled={opening} onClick={() => open(chat)}>Open</button>}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </>}
  </div>
}
