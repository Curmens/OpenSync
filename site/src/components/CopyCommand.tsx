'use client'

import { useState } from 'react'
import { Icon } from './Icon'

export function CopyCommand({ command, label }: { command: string; label: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch { /* Selecting the text still works. */ }
  }
  return <div className="copy-command" aria-label={label}>
    <span className="copy-prompt" aria-hidden="true">$</span>
    <code>{command}</code>
    <button type="button" onClick={() => void copy()} aria-label={copied ? 'Copied' : 'Copy command'}>
      <Icon name={copied ? 'check' : 'copy'} size={15} />
    </button>
  </div>
}
