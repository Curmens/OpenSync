import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChatState } from '../bindings/openrouting/internal/chat/models'
import { scoreTone } from './chat'
import { Icon } from './Icon'

export default function ModelPicker({ state, value, onChange, onFresh, disabled }: {
  state: ChatState
  value: string
  onChange: (value: string) => void
  onFresh: () => void
  disabled: boolean
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const picker = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const tiers = state.Tiers ?? []
  const label = tiers.find(({ Tier }) => Tier.model === value)?.Tier.label ?? 'No unlocked model'

  useEffect(() => { setSlot(document.getElementById('topbar-left-slot')) }, [])
  useEffect(() => { if (disabled) setOpen(false) }, [disabled])
  useEffect(() => {
    if (!open || disabled) return
    const closeOutside = (event: PointerEvent) => {
      if (!picker.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    const first = menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]:not(:disabled)')
      ?? menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    first?.focus()
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open, disabled])

  function choose(action: () => void) {
    setOpen(false)
    trigger.current?.focus()
    action()
  }

  return slot && createPortal(<div className="model-picker" ref={picker}>
    <button type="button" className="chat-quiet model-trigger" ref={trigger} aria-haspopup="menu"
      aria-expanded={open && !disabled} disabled={disabled || !tiers.length} onClick={() => setOpen(current => !current)}>
      <span>{label}</span><Icon name="chevronDown" size={12} />
    </button>
    <span className={`model-score model-score-${scoreTone(state.Score.Value)}`} title="Confidence">{state.Score.Value}</span>
    {open && !disabled && <div className="model-menu" role="menu" aria-label="Models" ref={menu}
      onBlur={event => { if (!picker.current?.contains(event.relatedTarget)) setOpen(false) }}
      onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        const index = rows.indexOf(document.activeElement as HTMLButtonElement)
        rows[(index + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length]?.focus()
      }}>
      {tiers.map(({ Tier, Unlocked, Reason }) => <button type="button" key={Tier.model}
        role="menuitemradio" aria-checked={Tier.model === value} disabled={!Unlocked}
        onClick={() => choose(() => onChange(Tier.model))}>
        <span className="model-row-label"><span>{Tier.label}</span>{!Unlocked && <small>{Reason}</small>}</span>
        <span className="model-requirement">needs {Tier.min_score}
          <span className="model-row-icon">{!Unlocked ? <Icon name="lock" size={13} /> : Tier.model === value && <Icon name="check" size={13} />}</span>
        </span>
      </button>)}
      {tiers.some(tier => !tier.Unlocked) && <>
        <div className="model-divider" role="separator" />
        <button type="button" role="menuitem" onClick={() => choose(onFresh)}>Start fresh from summary</button>
      </>}
    </div>}
  </div>, slot)
}
