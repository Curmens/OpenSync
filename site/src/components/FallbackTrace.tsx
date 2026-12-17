'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { site } from '@/lib/site'
import { Icon } from './Icon'

const script = [
  { kind: 'cmd', text: `${site.cli} run code "add retries to the uploader"` },
  { kind: 'route', text: `${site.cli}: code -> codex [write]` },
  { kind: 'limit', text: `${site.cli}: codex unavailable: usage limit reached` },
  { kind: 'check', text: 'working tree unchanged since the failed attempt' },
  { kind: 'route', text: `${site.cli}: falling back to the next backend` },
  { kind: 'route', text: `${site.cli}: code -> claude (sonnet) [write]` },
  { kind: 'out', text: 'EVIDENCE: go test ./internal/upload passed (14 tests)' },
  { kind: 'done', text: 'STATUS: DONE' },
  { kind: 'log', text: 'logged to the run ledger' },
] as const

// Each phase lights up once the trace reaches the line that proves it.
const phases = [
  { name: 'Routed', at: 2, note: 'The code route starts with Codex.' },
  { name: 'Limit hit', at: 3, note: 'Codex is out of quota for now.' },
  { name: 'Fell back', at: 6, note: 'Files untouched, so Claude takes over.' },
  { name: 'Done', at: 8, note: 'The run reports its STATUS and is logged.' },
]

export default function FallbackTrace() {
  const [shown, setShown] = useState(0)
  const [run, setRun] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const started = useRef(false)

  const play = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const t = window.setTimeout(() => setShown(script.length), 0)
      return () => window.clearTimeout(t)
    }
    let i = 0
    let timer = 0
    const step = () => {
      i += 1
      setShown(i)
      if (i < script.length) timer = window.setTimeout(step, script[i].kind === 'limit' ? 1000 : 560)
    }
    timer = window.setTimeout(step, 250)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (run === 0) {
      let stop = () => {}
      const io = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting || started.current) return
        started.current = true
        stop = play()
        io.disconnect()
      }, { threshold: 0.4 })
      if (box.current) io.observe(box.current)
      return () => { io.disconnect(); stop() }
    }
    return play()
  }, [run, play])

  const phase = phases.filter(p => shown >= p.at).length - 1

  return <div className="gutter fallback" ref={box}>
    <div className="fallback-head">
      <h2 className="display-lg">Hit a limit. Keep working.</h2>
      <p className="body-lg">When a subscription runs out of quota or a CLI is missing, the run moves to the next step of the route by itself. A task that edits files only falls back if the failed attempt left them untouched, so two agents never write over each other.</p>
    </div>

    <div className="terminal">
      <div className="terminal-bar">
        <span>~/src/uploader</span>
        <button type="button" onClick={() => { setShown(0); setRun(r => r + 1) }} disabled={shown < script.length}>
          <Icon name="retry" size={13} />Replay
        </button>
      </div>
      <ol className="terminal-lines">
        {script.map((line, index) => <li key={index} data-kind={line.kind} data-on={index < shown}>
          {line.kind === 'cmd' && <span className="terminal-prompt">$</span>}
          <code>{line.text}</code>
        </li>)}
      </ol>
    </div>

    <ol className="phases" aria-label="What happened in this sample run">
      {phases.map((p, i) => <li key={p.name} data-on={i <= phase} data-current={i === phase}>
        <strong>{p.name}</strong>
        <span>{p.note}</span>
      </li>)}
    </ol>
  </div>
}
