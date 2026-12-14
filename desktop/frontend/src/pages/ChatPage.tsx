import { useEffect, useRef, useState } from 'react'
import { Events } from '@wailsio/runtime'
import * as $events from '../../bindings/events'
import { ChatService } from '../../bindings/openrouting/desktop'
import type { ChatAccount, ChatSummary } from '../../bindings/openrouting/desktop/models'
import type { ChatState } from '../../bindings/openrouting/internal/chat/models'
import { applyEvent, budgetTone, chatTitle, compact, fillTone, outcomeLabel, percent, pickModel, scoreTone, splitBlocks, usageTotal } from '../chat'
import { errorText } from '../format'
import { useProjectRoot } from '../project'

export default function ChatPage({ projectID }: { projectID: string }) {
  const { root, error } = useProjectRoot(projectID)
  if (!root) return <div className="card">
    {root === undefined ? 'Loading project…' : 'Pick a project in the sidebar to chat in its folder.'}
    {error && <p role="status">{error}</p>}
  </div>
  return <ProjectChat key={root} root={root} />
}

function ProjectChat({ root }: { root: string }) {
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [state, setState] = useState<ChatState | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const openID = useRef('')
  const selection = useRef(0)
  const listRequest = useRef(0)

  async function reloadList() {
    const request = ++listRequest.current
    try {
      const list = await ChatService.List(root)
      if (request === listRequest.current) {
        setChats((list ?? []).sort((a, b) => Date.parse(String(b.Updated)) - Date.parse(String(a.Updated))))
      }
    } catch (cause) {
      if (request === listRequest.current) setError(errorText(cause))
    }
  }

  async function openChat(id: string) {
    const request = ++selection.current
    openID.current = id
    setCreating(false)
    setState(null)
    setError('')
    try {
      const snapshot = await ChatService.State(id)
      if (request === selection.current) setState(current => current ?? snapshot)
    } catch (cause) {
      if (request === selection.current) setError(errorText(cause))
    }
  }

  useEffect(() => {
    const offEvent = Events.On($events.ChatEvent, ({ data }) => {
      const { ID, Event } = data
      if (ID !== openID.current) return
      if (Event.Kind === 'fresh') {
        void openChat(Event.Text)
        void reloadList()
      } else {
        setState(current => current && applyEvent(current, ID, Event))
      }
    })
    const offState = Events.On($events.ChatState, ({ data }) => {
      if (data.Chat?.id === openID.current) setState(data)
      void reloadList()
    })
    void reloadList()
    return () => {
      offEvent()
      offState()
      ++selection.current
      ++listRequest.current
    }
  }, [root])

  function startNew() {
    ++selection.current
    openID.current = ''
    setState(null)
    setError('')
    setCreating(true)
  }

  async function create(account: string, mode: 'read' | 'edit', budget: number) {
    const request = selection.current
    setError('')
    try {
      const next = await ChatService.New(root, account, mode, budget)
      if (request === selection.current && next.Chat) {
        openID.current = next.Chat.id
        setCreating(false)
        setState(next)
      }
      void reloadList()
    } catch (cause) {
      if (request === selection.current) setError(errorText(cause))
    }
  }

  async function deleteChat(id: string) {
    if (!window.confirm('Delete this chat?')) return
    await ChatService.Delete(id)
    if (openID.current === id) {
      ++selection.current
      openID.current = ''
      setState(null)
    }
    void reloadList()
  }

  return <div className="chat-layout">
    <aside className="card chat-list" aria-label="Project chats">
      <button type="button" onClick={startNew}>New chat</button>
      {chats.map(chat => <button key={chat.ID} type="button" className="chat-list-item"
        aria-current={state?.Chat?.id === chat.ID ? 'true' : undefined} onClick={() => void openChat(chat.ID)}>
        <strong>{chatTitle({ title: chat.Title })}</strong>
        <span className="chat-meta">{chat.Account} · {compact(chat.Used)} tokens · Score {chat.Score}</span>
      </button>)}
    </aside>
    <div className="chat-main">
      {error && <p className="chat-error" role="status">{error}</p>}
      {creating ? <NewChat root={root} create={create} reportError={setError} /> : state?.Chat ?
        <Conversation key={state.Chat.id} state={state} reportError={setError} deleteChat={deleteChat} /> :
        <div className="card">{openID.current && !error ? 'Loading chat…' : 'Select a chat or start a new one.'}</div>}
    </div>
  </div>
}

function NewChat({ root, create, reportError }: {
  root: string
  create: (account: string, mode: 'read' | 'edit', budget: number) => Promise<void>
  reportError: (error: string) => void
}) {
  const [accounts, setAccounts] = useState<ChatAccount[] | null>(null)
  const [account, setAccount] = useState('')
  const [mode, setMode] = useState<'read' | 'edit'>('read')
  const [budget, setBudget] = useState('300000')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    ChatService.Accounts(root).then(list => {
      if (!active) return
      setAccounts(list ?? [])
      setAccount(list?.[0]?.Name ?? '')
    }).catch((cause: unknown) => {
      if (active) reportError(errorText(cause))
    })
    return () => { active = false }
  }, [root, reportError])

  return <form className="card chat-card" onSubmit={async event => {
    event.preventDefault()
    if (!account || busy) return
    setBusy(true)
    try { await create(account, mode, Number(budget)) } finally { setBusy(false) }
  }}>
    <h2>New chat</h2>
    {accounts?.length === 0 && <p>Add a Claude Code or Codex account on the Accounts page.</p>}
    <label className="chat-row">Account
      <select aria-label="Account" value={account} onChange={event => setAccount(event.target.value)} disabled={!accounts?.length}>
        {accounts?.map(item => <option key={item.Name} value={item.Name}>{item.Name} ({item.CLI})</option>)}
      </select>
    </label>
    <fieldset className="chat-row">
      <legend>Mode</legend>
      <label><input type="radio" name="chat-mode" checked={mode === 'read'} onChange={() => setMode('read')} /> Read only</label>
      <label><input type="radio" name="chat-mode" checked={mode === 'edit'} onChange={() => setMode('edit')} /> Can edit files</label>
    </fieldset>
    <label className="chat-row">Token budget
      <input type="number" min={1} required value={budget} onChange={event => setBudget(event.target.value)} />
    </label>
    <div><button type="submit" disabled={!account || busy}>Create</button></div>
  </form>
}

function Meter({ label, value, width, tone }: { label: string; value: string; width: number; tone: string }) {
  return <div className="chat-meter">
    <div className="chat-meter-label"><span>{label}</span><strong>{value}</strong></div>
    <div className="chat-track" aria-hidden="true"><span className={`chat-${tone}`} style={{ width: `${width}%` }} /></div>
  </div>
}

function Conversation({ state, reportError, deleteChat }: {
  state: ChatState
  reportError: (error: string) => void
  deleteChat: (id: string) => Promise<void>
}) {
  const [selectedModel, setSelectedModel] = useState('')
  const [draft, setDraft] = useState('')
  const [budget, setBudget] = useState('')
  const [sending, setSending] = useState(false)
  const messages = useRef<HTMLDivElement>(null)
  const chat = state.Chat
  const turns = chat?.turns

  useEffect(() => {
    if (messages.current) messages.current.scrollTop = messages.current.scrollHeight
  }, [turns])

  if (!chat) return null
  const { id } = chat
  const { Running, Score, Used, BudgetState } = state
  const tiers = state.Tiers ?? []
  const locked = tiers.find(tier => !tier.Unlocked)
  const model = pickModel(state, selectedModel)
  const fill = percent(Score.Fill * 100, 100)
  const over = BudgetState === 'over'

  async function act(action: () => Promise<unknown>) {
    reportError('')
    try { await action() } catch (cause) { reportError(errorText(cause)) }
  }

  async function submit() {
    const text = draft.trim()
    if (!text || over || sending) return
    setSending(true)
    try {
      await act(async () => {
        if (Running) await ChatService.Steer(id, text)
        else await ChatService.Send(id, text, model)
        setDraft(current => current === draft ? '' : current)
      })
    } finally { setSending(false) }
  }

  return <section className="card chat-conversation">
    <header className="chat-card">
      <div className="chat-heading">
        <div><h2>{chatTitle(chat)}</h2><div className="chat-meta">{chat.account} · {chat.mode === 'edit' ? 'Can edit files' : 'Read only'}</div></div>
        <button type="button" onClick={() => void act(() => deleteChat(id))}>Delete</button>
      </div>
      <label className="chat-row">Model
        <select aria-label="Model" value={model} onChange={event => setSelectedModel(event.target.value)} disabled={Running || !tiers.length}>
          {!model && <option value="" disabled>No unlocked model</option>}
          {tiers.map(({ Tier, Unlocked }) => <option key={Tier.model} value={Tier.model} disabled={!Unlocked}>
            {Tier.label}{Unlocked ? '' : ` — locked (needs ${Tier.min_score})`}
          </option>)}
        </select>
      </label>
      <div className="chat-meters">
        <Meter label="Confidence" value={String(Score.Value)} width={percent(Score.Value, 100)} tone={scoreTone(Score.Value)} />
        <Meter label="Context" value={`${fill}% full`} width={fill} tone={fillTone(Score.Fill)} />
        <Meter label="Budget" value={`${compact(Used)} / ${compact(chat.budget)}`} width={percent(Used, chat.budget)} tone={budgetTone(BudgetState)} />
      </div>
      {locked && <div className="chat-row"><span className="chat-meta">{locked.Reason}</span>
        <button type="button" disabled={Running} onClick={() => void act(() => ChatService.Fresh(id))}>Start fresh from summary</button>
      </div>}
    </header>

    <div className="chat-messages" ref={messages}>
      {turns?.map((turn, index) => <article className="chat-turn" key={index}>
        <div className="chat-user">
          <div className="chat-text">{turn.prompt}</div>
          {turn.steers?.map((steer, n) => <div className="chat-text chat-meta" key={n}>Steer: {steer}</div>)}
        </div>
        <div className="chat-reply">
          {splitBlocks(turn.reply).map((block, n) => block.kind === 'code' ?
            <pre key={n}><code>{block.text}</code></pre> : <div key={n} className="chat-text">{block.text}</div>)}
          {!!turn.tools?.length && <details>
            <summary>{turn.tools.length} {turn.tools.length === 1 ? "tool call" : "tool calls"}</summary>
            <ul>{turn.tools.map((tool, n) => <li key={n}>{tool}</li>)}</ul>
          </details>}
          <footer className="chat-meta">{turn.model} · {compact(usageTotal(turn.usage))} tokens · {outcomeLabel(turn.outcome)}</footer>
          {turn.error && <div className="chat-error">{turn.error}</div>}
        </div>
      </article>)}
    </div>

    <div className="chat-card chat-composer">
      <textarea aria-label={Running ? 'Steer the running turn' : 'Message'} rows={3} value={draft} disabled={over}
        placeholder={Running ? 'Steer the running turn…' : 'Write a message…'} onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void submit()
          }
        }} />
      <div className="chat-row">
        <button type="button" disabled={over || sending || !draft.trim()} onClick={() => void submit()}>{Running ? 'Steer' : 'Send'}</button>
        {Running && <button type="button" onClick={() => void act(() => ChatService.Stop(id))}>Stop</button>}
      </div>
      {over && <form className="chat-row" onSubmit={event => {
        event.preventDefault()
        void act(() => ChatService.SetBudget(id, Number(budget)))
      }}>
        <span className="chat-error">Token budget used up.</span>
        <input type="number" aria-label="New token budget" min={Used + 1} required value={budget} onChange={event => setBudget(event.target.value)} />
        <button type="submit">Raise budget</button>
      </form>}
    </div>
  </section>
}
