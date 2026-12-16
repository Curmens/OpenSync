import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { FilesService } from '../bindings/openrouting/desktop'
import { Icon } from './Icon'
import { fileName, mentionQuery } from './tools'

export default function Composer({ value, onChange, onSubmit, onStop, running, disabled, placeholder, chips, inputReplacement,
  root, attachments = [], onAttachments }: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onStop?: () => void
  running?: boolean
  disabled?: boolean
  placeholder: string
  chips: ReactNode
  inputReplacement?: ReactNode
  // With root and onAttachments, files can be attached with + or by typing @.
  root?: string
  attachments?: string[]
  onAttachments?: (paths: string[]) => void
}) {
  const [picker, setPicker] = useState<'button' | 'mention' | null>(null)
  const [pickerQuery, setPickerQuery] = useState('')
  const [results, setResults] = useState<string[]>([])
  const [active, setActive] = useState(0)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const canAttach = !!root && !!onAttachments
  const hasText = !!value.trim()
  const canSubmit = hasText && !disabled && !inputReplacement
  const action = running ? 'Steer' : 'Send'
  const query = picker === 'mention' ? mentionQuery(value)?.query ?? '' : pickerQuery
  // A string key keeps the search from rerunning when the parent passes a new array.
  const attached = attachments.join('\n')

  useEffect(() => {
    if (!picker || !root) return
    let live = true
    const timer = window.setTimeout(() => {
      FilesService.Search(root, query, 30)
        .then(list => {
          if (!live) return
          const taken = new Set(attached.split('\n'))
          setResults((list ?? []).filter(path => !taken.has(path)))
          setActive(0)
        })
        .catch(() => { if (live) setResults([]) })
    }, 100)
    return () => { live = false; window.clearTimeout(timer) }
  }, [picker, query, root, attached])

  useEffect(() => {
    if (picker !== 'button') return
    search.current?.focus()
    const close = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setPicker(null) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [picker])

  function attach(path: string) {
    if (!onAttachments) return
    if (!attachments.includes(path)) onAttachments([...attachments, path])
    if (picker === 'mention') {
      const mention = mentionQuery(value)
      if (mention) onChange(value.slice(0, mention.start))
    }
    setPicker(null)
    setPickerQuery('')
    textarea.current?.focus()
  }

  // Arrow keys, Enter and Tab pick from the open file list; Escape closes it.
  function pickerKey(event: KeyboardEvent): boolean {
    if (!picker) return false
    if (event.key === 'ArrowDown') setActive(index => Math.min(index + 1, results.length - 1))
    else if (event.key === 'ArrowUp') setActive(index => Math.max(index - 1, 0))
    else if ((event.key === 'Enter' || event.key === 'Tab') && results[active]) attach(results[active])
    else if (event.key === 'Escape') { setPicker(null); textarea.current?.focus() }
    else return false
    event.preventDefault()
    return true
  }

  return <div className="composer" ref={box}>
    <div className="composer-card">
      {attachments.length > 0 && <div className="composer-files" aria-label="Attached files">
        {attachments.map(path => <span className="composer-file" key={path} title={path}>
          <Icon name="file" size={12} />{fileName(path)}
          <button type="button" aria-label={`Remove ${path}`} onClick={() => onAttachments?.(attachments.filter(item => item !== path))}>
            <Icon name="x" size={11} />
          </button>
        </span>)}
      </div>}
      {inputReplacement ?? <div className="composer-input">
        <div className="composer-sizer" aria-hidden="true">{value}{' '}</div>
        <textarea ref={textarea} aria-label={running ? 'Steer the running turn' : 'Message'} rows={1} value={value}
          placeholder={canAttach ? `${placeholder}  @ to add files` : placeholder}
          onChange={event => {
            const text = event.target.value
            onChange(text)
            if (canAttach) setPicker(current => mentionQuery(text) ? 'mention' : current === 'mention' ? null : current)
          }}
          onKeyDown={event => {
            if (picker === 'mention' && pickerKey(event)) return
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
            event.preventDefault()
            if (canSubmit) onSubmit()
          }} />
      </div>}
      <div className="composer-row">
        <div className="composer-chips">
          {canAttach && !inputReplacement && <button type="button" className="composer-action composer-attach" aria-label="Attach files"
            title="Attach files" aria-expanded={picker === 'button'} onClick={() => setPicker(current => current === 'button' ? null : 'button')}>
            <Icon name="plus" />
          </button>}
          {chips}
        </div>
        <div className="composer-actions">
          {running && <button type="button" className="composer-action composer-stop" aria-label="Stop" onClick={onStop}>
            <Icon name="stop" />
          </button>}
          {(!running || hasText) && <button type="button" className="composer-action" aria-label={action}
            disabled={!canSubmit} onClick={onSubmit}><Icon name="send" /></button>}
        </div>
      </div>
    </div>
    {picker && <div className="file-picker glass" role="dialog" aria-label="Attach files">
      {picker === 'button' && <label className="file-picker-search">
        <Icon name="search" size={14} />
        <input ref={search} value={pickerQuery} placeholder="Search files in this project…" aria-label="Search files"
          onChange={event => setPickerQuery(event.target.value)} onKeyDown={event => { pickerKey(event) }} />
      </label>}
      <div className="file-picker-list" role="listbox" aria-label="Files">
        {results.length === 0 && <p className="file-picker-empty">{query ? 'No matching files' : 'No files'}</p>}
        {results.map((path, index) => <div key={path} role="option" aria-selected={index === active} className="file-picker-item"
          onMouseMove={() => { if (index !== active) setActive(index) }}
          onMouseDown={event => { event.preventDefault(); attach(path) }}>
          <Icon name="file" size={13} />
          <span className="file-picker-name">{fileName(path)}</span>
          <span className="file-picker-dir">{path.slice(0, Math.max(0, path.length - fileName(path).length - 1))}</span>
        </div>)}
      </div>
    </div>}
    <p className="composer-note">Replies come from your own Claude Code or Codex sign-in. Check important changes.</p>
  </div>
}

// ContextMeter shows how full the model's context window is, as a ring.
export function ContextMeter({ fill }: { fill: number }) {
  const value = Math.max(0, Math.min(1, fill))
  const percent = Math.round(value * 100)
  const tone = value < 0.5 ? 'good' : value < 0.8 ? 'warn' : 'bad'
  return <span className="composer-chip context-meter" title={`Context window ${percent}% full`} data-tone={tone}>
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <circle cx="8" cy="8" r="6" className="context-meter-track" />
      <circle cx="8" cy="8" r="6" className="context-meter-fill" pathLength="100" strokeDasharray={`${percent} 100`} />
    </svg>
    {percent}%
  </span>
}
