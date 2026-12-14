import type { ReactNode } from 'react'
import { Icon } from './Icon'

export default function Composer({ value, onChange, onSubmit, onStop, running, disabled, placeholder, chips, inputReplacement }: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onStop?: () => void
  running?: boolean
  disabled?: boolean
  placeholder: string
  chips: ReactNode
  inputReplacement?: ReactNode
}) {
  const hasText = !!value.trim()
  const canSubmit = hasText && !disabled && !inputReplacement
  const action = running ? 'Steer' : 'Send'

  return <div className="composer">
    <div className="composer-card">
      {inputReplacement ?? <div className="composer-input">
        <div className="composer-sizer" aria-hidden="true">{value}{' '}</div>
        <textarea aria-label={running ? 'Steer the running turn' : 'Message'} rows={1} value={value}
          placeholder={placeholder} onChange={event => onChange(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
            event.preventDefault()
            if (canSubmit) onSubmit()
          }} />
      </div>}
      <div className="composer-row">
        <div className="composer-chips">{chips}</div>
        <div className="composer-actions">
          {running && <button type="button" className="composer-action composer-stop" aria-label="Stop" onClick={onStop}>
            <Icon name="stop" />
          </button>}
          {(!running || hasText) && <button type="button" className="composer-action" aria-label={action}
            disabled={!canSubmit} onClick={onSubmit}><Icon name="send" /></button>}
        </div>
      </div>
    </div>
    <p className="composer-note">Replies come from your own Claude Code or Codex sign-in. Check important changes.</p>
  </div>
}
