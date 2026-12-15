import { useEffect, useRef, useState } from 'react'
import { Events } from '@wailsio/runtime'
import * as $events from '../../bindings/events'
import { ChatService, RunService } from '../../bindings/openrouting/desktop'
import { budgetTone, chatTitle, compact, fillTone, percent, scoreTone } from '../chat'
import { costLabel, liveOrder, projectName } from '../cockpit'
import { errorText, timeAgo } from '../format'
import { CockpitPrompts } from './CockpitPrompts'
import { CockpitSessions } from './CockpitSessions'

type ChatSummary = NonNullable<Awaited<ReturnType<typeof ChatService.List>>>[number]
type ChatState = Awaited<ReturnType<typeof ChatService.State>>
type Suggestion = Awaited<ReturnType<typeof ChatService.Suggest>>
type RunSnapshot = NonNullable<Awaited<ReturnType<typeof RunService.Latest>>>
export type OpenChat = (root: string, chatID: string) => Promise<boolean>

const tabs = ['Live', 'Prompts', 'Sessions'] as const
const tabKey = 'openroute.sessionsTab'
const week = 7 * 24 * 60 * 60 * 1000

export default function SessionsPage({ onOpenChat }: { onOpenChat: OpenChat }) {
  const [tab, setTab] = useState<(typeof tabs)[number]>(() =>
    tabs.find(name => name === localStorage.getItem(tabKey)) ?? 'Live')

  useEffect(() => { localStorage.setItem(tabKey, tab) }, [tab])

  return <div className="page cockpit">
    <div className="cockpit-tabs" role="tablist" aria-label="Sessions">
      {tabs.map((name, index) => <button type="button" key={name} role="tab" id={`cockpit-tab-${name}`}
        aria-controls="cockpit-panel" aria-selected={tab === name} tabIndex={tab === name ? 0 : -1}
        onClick={() => setTab(name)} onKeyDown={event => {
          const next = event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
            : event.key === 'ArrowRight' ? (index + 1) % tabs.length
              : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1
          if (next < 0) return
          event.preventDefault()
          setTab(tabs[next])
          document.getElementById(`cockpit-tab-${tabs[next]}`)?.focus()
        }}>{name}</button>)}
    </div>
    <div role="tabpanel" id="cockpit-panel" aria-labelledby={`cockpit-tab-${tab}`} tabIndex={0}>
      {tab === 'Live' ? <Live onOpenChat={onOpenChat} /> : tab === 'Prompts' ? <CockpitPrompts onOpenChat={onOpenChat} /> : <CockpitSessions onOpenChat={onOpenChat} />}
    </div>
  </div>
}

function Live({ onOpenChat }: { onOpenChat: OpenChat }) {
  const [chats, setChats] = useState<ChatSummary[] | null>(null)
  const [run, setRun] = useState<RunSnapshot | null>(null)
  const [chatError, setChatError] = useState('')
  const [runError, setRunError] = useState('')

  useEffect(() => {
    let active = true
    let loading = false
    let queued = false
    let runRequest = 0

    async function refreshChats() {
      if (loading) { queued = true; return }
      loading = true
      try {
        const list = await ChatService.List('')
        if (active) { setChats(list ?? []); setChatError('') }
      } catch (cause) {
        if (active) setChatError(errorText(cause))
      } finally {
        loading = false
        if (active && queued) { queued = false; void refreshChats() }
      }
    }

    async function refreshRun() {
      const request = ++runRequest
      try {
        const latest = await RunService.Latest()
        if (active && request === runRequest) {
          setRun(latest && latest.Done === null ? latest : null)
          setRunError('')
        }
      } catch (cause) {
        if (active && request === runRequest) setRunError(errorText(cause))
      }
    }

    const offChat = Events.On($events.ChatState, refreshChats)
    const offRun = Events.On($events.RunDone, refreshRun)
    // A run that starts while this page is open first shows up as output.
    let seenRun = 0
    const offOutput = Events.On($events.RunOutput, ({ data }) => {
      if (data.ID !== seenRun) { seenRun = data.ID; void refreshRun() }
    })
    void refreshChats()
    void refreshRun()
    return () => { active = false; offChat(); offRun(); offOutput() }
  }, [])

  const now = new Date()
  const today = now.toDateString()
  const ordered = liveOrder(chats ?? [])
  const running = ordered.filter(chat => chat.Running)
  const recent = ordered.filter(chat => !chat.Running && Date.parse(chat.Updated) >= now.getTime() - week).slice(0, 12)
  const stats = [
    ['Running now', running.length + Number(run !== null)],
    ['Chats today', ordered.filter(chat => new Date(chat.Updated).toDateString() === today).length],
    ['Tokens in running chats', compact(running.reduce((total, chat) => total + chat.Used, 0))],
  ] as const

  return <div className="cockpit-live">
    <dl className="cockpit-stats">
      {stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    {chatError && <p className="cockpit-error" role="status">Could not load chats: {chatError}</p>}
    {runError && <p className="cockpit-error" role="status">Could not load the latest run: {runError}</p>}
    <section className="cockpit-section" aria-labelledby="cockpit-running">
      <h2 id="cockpit-running">Running</h2>
      {run && <RunCard key={run.ID} run={run} />}
      <div className="cockpit-grid">
        {running.map(chat => <ChatCard key={chat.ID} chat={chat} onOpenChat={onOpenChat} />)}
      </div>
      {chats && !run && !running.length && <p className="cockpit-muted">Nothing running.</p>}
    </section>
    <section className="cockpit-section" aria-labelledby="cockpit-recent">
      <h2 id="cockpit-recent">Recent</h2>
      {recent.length ? <div className="cockpit-grid">
        {recent.map(chat => <ChatCard key={chat.ID} chat={chat} onOpenChat={onOpenChat} />)}
      </div> : chats && <p className="cockpit-muted">No chats in the last 7 days.</p>}
    </section>
  </div>
}

function RunCard({ run }: { run: RunSnapshot }) {
  const [canceling, setCanceling] = useState(false)
  const [error, setError] = useState('')

  async function cancel() {
    setCanceling(true)
    setError('')
    try { await RunService.Cancel(run.ID) }
    catch (cause) { setError(errorText(cause)); setCanceling(false) }
  }

  return <article className="cockpit-card cockpit-run">
    <div className="cockpit-row">
      <p><strong>openroute run</strong> · {run.Kind} · {projectName(run.Root)} · started {timeAgo(run.Started)}</p>
      <button type="button" disabled={canceling} onClick={cancel}>Cancel</button>
    </div>
    {error && <p className="cockpit-error" role="status">{error}</p>}
  </article>
}

function ChatCard({ chat, onOpenChat }: { chat: ChatSummary; onOpenChat: OpenChat }) {
  const { ID } = chat
  const card = useRef<HTMLElement>(null)
  const [seen, setSeen] = useState(false)
  const [state, setState] = useState<ChatState | null>(null)
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null)
  const [steer, setSteer] = useState('')
  const [busy, setBusy] = useState(false)
  const [stateError, setStateError] = useState('')
  const [suggestError, setSuggestError] = useState('')
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    if (!card.current) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setSeen(true); observer.disconnect() }
    })
    observer.observe(card.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!seen) return
    let active = true
    let receivedState = false
    const off = Events.On($events.ChatState, ({ data }) => {
      if (data.Chat?.id === ID) {
        receivedState = true
        setState(data)
        setStateError('')
      }
    })
    ChatService.State(ID).then(snapshot => {
      if (active && !receivedState) setState(snapshot)
    }).catch(cause => { if (active && !receivedState) setStateError(errorText(cause)) })
    return () => { active = false; off() }
  }, [seen, ID])

  const model = state?.Chat?.model ?? chat.Model
  const tiers = state?.Tiers ?? []
  const running = state?.Running ?? chat.Running
  const unlocked = JSON.stringify(tiers.filter(tier => tier.Unlocked).map(tier => tier.Tier.model))

  useEffect(() => {
    if (!seen) return
    let active = true
    ChatService.Suggest(ID).then(result => {
      if (active) { setSuggestion(result); setSuggestError('') }
    }).catch(cause => {
      if (active) { setSuggestion(null); setSuggestError(errorText(cause)) }
    })
    return () => { active = false }
  }, [seen, ID, model, running, chat.Turns, unlocked])

  const option = suggestion?.Model && suggestion.Model !== model
    ? suggestion.Options?.find(option => option.Model === suggestion.Model) : undefined

  async function act(action: () => Promise<void>) {
    setBusy(true)
    setActionError('')
    try { await action() }
    catch (cause) { setActionError(errorText(cause)) }
    finally { setBusy(false) }
  }

  return <article className="cockpit-card" ref={card}>
    <h3><button type="button" className="cockpit-title" onClick={() => act(async () => {
      if (!await onOpenChat(chat.Project, ID)) throw new Error("This chat's folder is not a project any more.")
    })}>{chatTitle({ title: chat.Title })}</button></h3>
    <p className="cockpit-muted">{projectName(chat.Project)} · {chat.Account} · {timeAgo(chat.Updated)}</p>
    {state?.Chat && <div className="cockpit-meters">
      <Meter label="Confidence" value={`${state.Score.Value} / 100`}
        width={percent(state.Score.Value, 100)} tone={scoreTone(state.Score.Value)} />
      <Meter label="Context" value={`${percent(state.Score.Fill, 1)}% full`}
        width={percent(state.Score.Fill, 1)} tone={fillTone(state.Score.Fill)} />
      <Meter label="Budget" value={`${compact(state.Used)} / ${compact(state.Chat.budget)}`}
        width={percent(state.Used, state.Chat.budget)} tone={budgetTone(state.BudgetState)} />
    </div>}
    <div className="cockpit-row">
      <select aria-label="Model" value={model} disabled={busy || !tiers.length}
        onChange={event => { const next = event.target.value; void act(() => ChatService.SetModel(ID, next)) }}>
        {!tiers.some(({ Tier }) => Tier.model === model) && <option value={model} disabled>{model || 'Default'}</option>}
        {tiers.map(({ Tier, Unlocked }) => <option key={Tier.model} value={Tier.model} disabled={!Unlocked}>
          {Tier.label || Tier.model}{!Unlocked && ` — needs ${Tier.min_score}`}
        </option>)}
      </select>
      {suggestion && option && <button type="button" className="cockpit-cheaper" disabled={busy}
        onClick={() => act(() => ChatService.SetModel(ID, option.Model))}>
        Cheaper: {option.Label || option.Model} {costLabel(option, suggestion.NextTurn)}
      </button>}
    </div>
    {running && <form className="cockpit-row" onSubmit={event => {
      event.preventDefault()
      const text = steer.trim()
      if (!text || busy) return
      void act(async () => { await ChatService.Steer(ID, text); setSteer('') })
    }}>
      <input aria-label="Steer" placeholder="Steer…" value={steer} disabled={busy}
        onChange={event => setSteer(event.target.value)} />
      <button type="submit" disabled={busy || !steer.trim()}>Steer</button>
      <button type="button" disabled={busy} onClick={() => act(() => ChatService.Stop(ID))}>Stop</button>
    </form>}
    {(actionError || stateError || suggestError) && <p className="cockpit-error" role="status">{actionError || stateError || suggestError}</p>}
  </article>
}

function Meter({ label, value, width, tone }: { label: string; value: string; width: number; tone: 'good' | 'warn' | 'bad' }) {
  return <div className="usage-meter">
    <div><span>{label}</span><span>{value}</span></div>
    <div className="usage-bar" aria-hidden="true"><span style={{ width: `${width}%`, background: `var(--${tone})` }} /></div>
  </div>
}
