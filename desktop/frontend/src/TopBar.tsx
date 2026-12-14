import type { ReactNode } from 'react'
import { Icon } from './Icon'

export default function TopBar({ title, onExpand, left, right }: {
  title: string
  onExpand?: () => void
  left?: ReactNode
  right?: ReactNode
}) {
  return <header className="top-bar">
    <div className="top-bar-left">
      {onExpand && <button type="button" className="shell-icon-button" aria-label="Show sidebar" onClick={onExpand}>
        <Icon name="sidebar" />
      </button>}
      {left}
    </div>
    <h1>{title}</h1>
    <div className="top-bar-right">{right}</div>
  </header>
}
