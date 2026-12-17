import { useEffect, useState } from 'react'
import type { Turn } from '../bindings/openrouting/internal/chat/models'
import { FilesService } from '../bindings/openrouting/desktop'
import type { FileDiff, TurnChange } from '../bindings/openrouting/desktop/models'
import { compact, isAuthError, outcomeLabel, usageTotal } from './chat'
import { diffStats } from './diff'
import { errorText } from './format'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import MarkdownText from './Markdown'
import TurnReview, { ReviewFile, useTurnChanges } from './TurnReview'
import { elapsed, fileName, insideProject, parseTool, relativePath, turnDuration } from './tools'
import type { ToolKind, ToolRow } from './tools'

export function stepIcon(summary: string): 'run' | 'search' | 'folder' {
  if (/^(run:|Bash)/.test(summary)) return 'run'
  if (/^(search:|Grep|Glob)/.test(summary)) return 'search'
  return 'folder'
}

const kindIcon: Record<ToolKind, IconName> = {
  read: 'file', edit: 'pencil', run: 'terminal', search: 'search', web: 'globe', task: 'sparkle', other: 'chevronRight',
}

// Long turns keep their last few steps in view; the rest fold away.
const visibleSteps = 5

export default function ChatTurn({ turn, chatID, index, root, running, last, onAccounts, onRetry }: {
  turn: Turn
  chatID: string
  index: number
  root: string
  running: boolean
  last: boolean
  onAccounts?: () => void
  onRetry?: (prompt: string) => void
}) {
  const [allSteps, setAllSteps] = useState(false)
  const [copied, setCopied] = useState(false)
  const tools = turn.tools ?? []
  const tokens = usageTotal(turn.usage)
  const hidden = allSteps ? 0 : Math.max(0, tools.length - visibleSteps)
  const duration = turnDuration(turn.started, turn.ended)
  const reviewable = !running && !!turn.before && !!turn.after
  const { changes } = useTurnChanges(chatID, index, reviewable)
  const review = reviewable && changes ? { chatID, index, changes, reviews: turn.reviews } : undefined

  async function copy() {
    try {
      await navigator.clipboard.writeText(turn.reply)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* The clipboard can be unavailable; the text stays selectable. */ }
  }

  return <article className="turn-message">
    <div className="turn-user">
      <div className="turn-bubble">{turn.prompt}</div>
      {turn.steers?.map((steer, index) => <div className="turn-steer" key={index}>↳ {steer}</div>)}
    </div>
    {(tools.length > 0 || running) && <div className="tool-list">
      {hidden > 0 && <button type="button" className="tool-more" onClick={() => setAllSteps(true)}>
        <Icon name="chevronRight" size={12} />{hidden} earlier {hidden === 1 ? 'step' : 'steps'}
      </button>}
      {tools.slice(hidden).map((summary, step) => <ToolLine key={hidden + step} row={parseTool(summary)} root={root} review={review} />)}
      {running && <LiveLine started={turn.started} tokens={tokens} />}
    </div>}
    {turn.reply ? <MarkdownText text={turn.reply} /> : running && !tools.length && <div className="turn-thinking">Thinking…</div>}
    {review && <TurnReview chatID={chatID} index={index} changes={review.changes} reviews={turn.reviews} />}
    {!running && <footer className="turn-footer">
      {turn.reply && <button type="button" className="turn-action" aria-label={copied ? 'Copied' : 'Copy reply'} title="Copy reply"
        onClick={() => void copy()}><Icon name={copied ? 'check' : 'copy'} size={14} /></button>}
      {last && onRetry && <button type="button" className="turn-action" aria-label="Send this prompt again" title="Send again"
        onClick={() => onRetry(turn.prompt)}><Icon name="retry" size={14} /></button>}
      <span className="turn-meta">
        {turn.model}{duration > 0 && ` · ${elapsed(duration)}`}{tokens !== 0 && ` · ${compact(tokens)} tokens`} · {outcomeLabel(turn.outcome)}
      </span>
    </footer>}
    {turn.error && <div className="turn-error">{turn.error}</div>}
    {turn.outcome === 'failed' && isAuthError(turn.error) && <div className="chat-sign-in-hint">
      This account isn't signed in, or its sign-in expired.
      {onAccounts && <> <button type="button" className="chat-accounts-link" onClick={onAccounts}>Open Accounts</button></>}
    </div>}
  </article>
}

type ReviewContext = {
  chatID: string
  index: number
  changes: TurnChange[]
  reviews: { [path: string]: string | undefined } | null | undefined
}

function ToolLine({ row, root, review }: { row: ToolRow; root: string; review?: ReviewContext }) {
  const [open, setOpen] = useState(false)
  const files = row.paths.map(path => ({ path, rel: relativePath(root, path), inside: insideProject(root, path) }))
  const diffable = row.kind === 'edit' && files.some(file => file.inside)
  const body = <>
    <Icon name={kindIcon[row.kind]} size={14} />
    <span className="tool-verb">{row.verb}</span>
    {files.map(file => <span className="tool-file" key={file.path} title={file.rel}>{fileName(file.path)}</span>)}
    {row.detail && <code className="tool-detail" title={row.detail}>{row.detail}</code>}
    <span className="tool-spacer" />
    {diffable && <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} />}
  </>
  if (!diffable) return <div className="tool-line">{body}</div>
  return <div className="tool-line-group" data-open={open}>
    <button type="button" className="tool-line" aria-expanded={open} onClick={() => setOpen(value => !value)}>{body}</button>
    {open && files.filter(file => file.inside).map(file => {
      // With turn snapshots, show what this turn did to the file, with Accept and Reject.
      const change = review?.changes.find(item => item.path === file.rel)
      if (review && change) return <ReviewFile key={file.rel} chatID={review.chatID} index={review.index} change={change}
        review={review.reviews?.[change.path] ?? ''} open />
      if (review) return <p className="tool-diff-note" key={file.rel}>This turn left {file.rel} as it was.</p>
      return <InlineDiff key={file.rel} root={root} path={file.rel} />
    })}
  </div>
}

function InlineDiff({ root, path }: { root: string; path: string }) {
  const [diff, setDiff] = useState<FileDiff | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    FilesService.Diff(root, path).then(result => { if (live) setDiff(result) })
      .catch(cause => { if (live) setError(errorText(cause)) })
    return () => { live = false }
  }, [root, path])
  const lines = diff?.lines ?? []
  const { added, removed } = diffStats(lines)
  return <div className="tool-diff">
    <div className="tool-diff-head">
      <span title={path}>{path}</span>
      {diff && !diff.binary && <span className="tool-diff-stats"><span className="tool-add">+{added}</span> <span className="tool-del">−{removed}</span></span>}
    </div>
    {error ? <p className="tool-diff-note">{error}</p>
      : !diff ? <p className="tool-diff-note">Loading changes…</p>
      : diff.binary ? <p className="tool-diff-note">Binary file changed.</p>
      : !lines.length ? <p className="tool-diff-note">No uncommitted changes in this file now.</p>
      : <div className="tool-diff-lines">{lines.map((line, index) => <div className="tool-diff-row" data-kind={line.kind} key={index}>
        <span className="tool-diff-num" aria-hidden="true">{line.new > 0 ? line.new : line.old > 0 ? line.old : ''}</span>
        <span className="tool-diff-sign" aria-hidden="true">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''}</span>
        <span className="tool-diff-text">{line.text}</span>
      </div>)}</div>}
    <p className="tool-diff-foot">The file's uncommitted changes as they are now, against the last commit.</p>
  </div>
}

function LiveLine({ started, tokens }: { started: string; tokens: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const since = Date.parse(started)
  return <div className="tool-line tool-live" role="status">
    <span className="tool-spinner" aria-hidden="true" />
    <span className="tool-verb">Working</span>
    <span className="tool-spacer" />
    <span className="tool-meta">
      {Number.isFinite(since) && since > 0 && elapsed(now - since)}{tokens !== 0 && ` · ${compact(tokens)} tokens`}
    </span>
  </div>
}
