'use client'

import { useEffect, useRef, useState } from 'react'
import { routes, site } from '@/lib/site'
import { Icon } from './Icon'

const DWELL = 6400

// The four kinds of task, each with its default route. The tabs move on by
// themselves while the section is in view, until someone picks one.
export default function RouteKinds() {
  const [active, setActive] = useState(0)
  const [held, setHeld] = useState(false)
  const [hover, setHover] = useState(false)
  const [inView, setInView] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const auto = inView && !held && !hover

  useEffect(() => {
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.45 })
    if (root.current) io.observe(root.current)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!auto || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setTimeout(() => setActive(i => (i + 1) % routes.length), DWELL)
    return () => window.clearTimeout(timer)
  }, [auto, active])

  const route = routes[active]
  return <div className="routes" ref={root} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
    <div className="gutter routes-body">
      <div className="routes-copy" key={route.kind} role="tabpanel" id="route-panel" aria-labelledby={`kind-${route.kind}`}>
        <h2 className="display-lg">{route.title}</h2>
        <p className="body-lg">{route.note}</p>
        <div className="route-card">
          <div className="route-card-head">
            <span className="pill-tag" data-mode={route.mode}><Icon name={route.mode === 'read' ? 'lock' : 'pencil'} size={12} />{route.mode === 'read' ? 'Read-only' : 'Can edit files'}</span>
            <code>{site.cli} run {route.kind}</code>
          </div>
          <ol className="route-steps">
            {route.steps.map((step, index) => <li key={step} style={{ animationDelay: `${120 + index * 110}ms` }}>
              <span>{index === 0 ? 'First' : 'If it can’t'}</span>
              <strong>{step.split(':')[0]}</strong>
              {step.includes(':') && <code>{step.split(':')[1]}</code>}
            </li>)}
          </ol>
        </div>
      </div>
    </div>
    <div className="gutter tabs" role="tablist" aria-label="Kinds of task">
      {routes.map((item, index) => <button key={item.kind} type="button" role="tab" id={`kind-${item.kind}`}
        aria-selected={index === active} aria-controls="route-panel"
        onClick={() => { setActive(index); setHeld(true) }}>
        <i aria-hidden="true" className="tab-rule" />
        <i aria-hidden="true" key={index === active && auto ? `run-${active}` : 'rest'} className="tab-fill"
          data-state={index !== active ? 'off' : auto ? 'run' : 'on'} />
        <span className="tab-name">{item.kind}</span>
        <span className="tab-route">{item.steps.map(s => s.split(':')[0]).join(' → ')}</span>
      </button>)}
    </div>
  </div>
}
