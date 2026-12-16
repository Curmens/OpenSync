import { useEffect, useState } from 'react'
import { ChatService } from '../bindings/openrouting/desktop'
import type { FileDiff, TurnChange } from '../bindings/openrouting/desktop/models'
import { errorText } from './format'
import { Icon } from './Icon'
import { fileName } from './tools'

// A turn of a chat that can edit files has snapshots from before and after it.
// useTurnChanges lists what that turn changed; reviews come from the turn.
export function useTurnChanges(chatID: string, index: number, enabled: boolean) {
  const [changes, setChanges] = useState<TurnChange[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!enabled) return
    let live = true
    ChatService.TurnChanges(chatID, index)
      .then(list => { if (live) setChanges(list ?? []) })
      .catch(cause => { if (live) setError(errorText(cause)) })
    return () => { live = false }
  }, [chatID, index, enabled])
  return { changes, error }
}

type Reviews = { [path: string]: string | undefined } | null | undefined

// TurnReview is the card under a reply: every file the turn changed, each one
// to accept (keep) or reject (restore the file as it was before the turn).
export default function TurnReview({ chatID, index, changes, reviews }: {
  chatID: string
  index: number
  changes: TurnChange[]
  reviews: Reviews
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = changes.filter(change => !reviews?.[change.path])
  const added = changes.reduce((sum, change) => sum + change.added, 0)
  const removed = changes.reduce((sum, change) => sum + change.removed, 0)

  async function reviewAll(accept: boolean) {
    if (!accept && !window.confirm(`Undo this turn's changes to ${pending.length} ${pending.length === 1 ? 'file' : 'files'}?`)) return
    setBusy(true)
    setError('')
    const failed: string[] = []
    for (const change of pending) {
      try { await ChatService.Review(chatID, index, change.path, accept) } catch (cause) { failed.push(`${change.path}: ${errorText(cause)}`) }
    }
    setError(failed.join('\n'))
    setBusy(false)
  }

  if (!changes.length) return null
  return <section className="review-card" aria-label="Changes in this turn">
    <header className="review-head">
      <Icon name="pencil" size={14} />
      <span className="review-title">{changes.length} {changes.length === 1 ? 'file' : 'files'} changed</span>
      <span className="review-stats"><span className="tool-add">+{added}</span> <span className="tool-del">−{removed}</span></span>
      <span className="tool-spacer" />
      {pending.length > 1 && <>
        <button type="button" className="review-button" disabled={busy} onClick={() => void reviewAll(false)}>Reject all</button>
        <button type="button" className="review-button review-accept" disabled={busy} onClick={() => void reviewAll(true)}>Accept all</button>
      </>}
    </header>
    {changes.map(change => <ReviewFile key={change.path} chatID={chatID} index={index} change={change}
      review={reviews?.[change.path] ?? ''} />)}
    {error && <p className="review-error" role="status">{error}</p>}
  </section>
}

const statusLabel: Record<string, string> = { A: 'Added', M: 'Modified', D: 'Deleted' }

// ReviewFile is one changed file: a row that opens its diff, with the buttons.
export function ReviewFile({ chatID, index, change, review, open: startOpen = false }: {
  chatID: string
  index: number
  change: TurnChange
  review: string
  open?: boolean
}) {
  const [open, setOpen] = useState(startOpen)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dir = change.path.slice(0, Math.max(0, change.path.length - fileName(change.path).length - 1))

  async function decide(accept: boolean) {
    setBusy(true)
    setError('')
    try { await ChatService.Review(chatID, index, change.path, accept) } catch (cause) { setError(errorText(cause)) }
    setBusy(false)
  }

  return <div className="review-file" data-open={open} data-review={review || undefined}>
    <div className="review-row">
      <button type="button" className="review-toggle" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} />
        <span className="review-status" data-status={change.status} title={statusLabel[change.status]}>{change.status}</span>
        <span className="review-name">{fileName(change.path)}</span>
        {dir && <span className="review-dir">{dir}</span>}
        <span className="review-stats">
          {change.binary ? 'binary' : <><span className="tool-add">+{change.added}</span> <span className="tool-del">−{change.removed}</span></>}
        </span>
      </button>
      {review ? <span className="review-done">{review === 'accepted' ? <><Icon name="check" size={12} />Accepted</> : 'Rejected'}</span>
        : <span className="review-actions">
          <button type="button" className="review-button" disabled={busy} onClick={() => void decide(false)}
            title="Restore this file as it was before the turn">Reject</button>
          <button type="button" className="review-button review-accept" disabled={busy} onClick={() => void decide(true)}>Accept</button>
        </span>}
    </div>
    {error && <p className="review-error" role="status">{error}</p>}
    {open && <TurnFileDiff chatID={chatID} index={index} path={change.path} />}
  </div>
}

function TurnFileDiff({ chatID, index, path }: { chatID: string; index: number; path: string }) {
  const [diff, setDiff] = useState<FileDiff | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    ChatService.TurnDiff(chatID, index, path).then(result => { if (live) setDiff(result) })
      .catch(cause => { if (live) setError(errorText(cause)) })
    return () => { live = false }
  }, [chatID, index, path])
  const lines = diff?.lines ?? []
  return error ? <p className="tool-diff-note">{error}</p>
    : !diff ? <p className="tool-diff-note">Loading changes…</p>
    : diff.binary ? <p className="tool-diff-note">Binary file changed.</p>
    : !lines.length ? <p className="tool-diff-note">No text changes.</p>
    : <div className="tool-diff-lines">{lines.map((line, i) => <div className="tool-diff-row" data-kind={line.kind} key={i}>
      <span className="tool-diff-num" aria-hidden="true">{line.new > 0 ? line.new : line.old > 0 ? line.old : ''}</span>
      <span className="tool-diff-sign" aria-hidden="true">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''}</span>
      <span className="tool-diff-text">{line.text}</span>
    </div>)}</div>
}
