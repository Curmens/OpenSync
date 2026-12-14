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
      <div id="topbar-left-slot" />
    </div>
    <div className="top-bar-title">
      <h1>{title}</h1>
      <div id="topbar-title-slot" />
    </div>
    <div className="top-bar-right">
      <div id="topbar-right-slot" />
      {right}
    </div>
  </header>
}
