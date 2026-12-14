import { useState } from 'react'
import type { Turn } from '../bindings/openrouting/internal/chat/models'
import { compact, isAuthError, outcomeLabel, usageTotal } from './chat'
import { Icon } from './Icon'
import MarkdownText from './Markdown'

export function stepIcon(summary: string): 'run' | 'search' | 'folder' {
  if (/^(run:|Bash)/.test(summary)) return 'run'
  if (/^(search:|Grep|Glob)/.test(summary)) return 'search'
  return 'folder'
}

export default function ChatTurn({ turn, running, onAccounts }: { turn: Turn; running: boolean; onAccounts?: () => void }) {
  const [stepsOpen, setStepsOpen] = useState(false)
  const tools = turn.tools ?? []
  const tokens = usageTotal(turn.usage)

  return <article className="turn-message">
    <div className="turn-user">
      <div className="turn-bubble">{turn.prompt}</div>
      {turn.steers?.map((steer, index) => <div className="turn-steer" key={index}>↳ {steer}</div>)}
    </div>
    {tools.length > 0 && <div className="steps-card">
      <button type="button" className="steps-toggle" aria-expanded={stepsOpen}
        onClick={() => setStepsOpen(open => !open)}>
        <Icon name={stepsOpen ? 'chevronDown' : 'chevronRight'} size={14} />
        {tools.length} {tools.length === 1 ? 'step' : 'steps'}
      </button>
      {stepsOpen && <ul className="steps-list">
        {tools.map((summary, index) => <li className="steps-row" key={index}>
          <Icon name={stepIcon(summary)} size={14} />
          <span className="steps-summary" title={summary}>{summary}</span>
        </li>)}
      </ul>}
    </div>}
    {turn.reply ? <MarkdownText text={turn.reply} /> : running && <div className="turn-thinking">Thinking…</div>}
    <footer className="turn-footer">
      {tokens !== 0 && `${compact(tokens)} tokens · `}{turn.model} · {outcomeLabel(turn.outcome)}
    </footer>
    {turn.error && <div className="turn-error">{turn.error}</div>}
    {turn.outcome === 'failed' && isAuthError(turn.error) && <div className="chat-sign-in-hint">
      This account isn't signed in, or its sign-in expired.
      {onAccounts && <> <button type="button" className="chat-accounts-link" onClick={onAccounts}>Open Accounts</button></>}
    </div>}
  </article>
}
