'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { SCENES, sceneStore } from '@/lib/scene'
import { site } from '@/lib/site'
import { DownloadButton } from './DownloadButton'
import { Icon } from './Icon'
import { Logo } from './Logo'

const useScene = () => useSyncExternalStore(sceneStore.subscribe, sceneStore.get, sceneStore.server)

/** Watches which section crosses the middle of the screen. */
export function SceneWatcher() {
  useEffect(() => {
    const sections = [...document.querySelectorAll<HTMLElement>('[data-scene]')]
    const pick = () => {
      const middle = window.innerHeight * 0.5
      let found = sections[0]
      for (const s of sections) if (s.getBoundingClientRect().top <= middle) found = s
      if (!found) return
      const index = SCENES.findIndex(s => s.id === found.dataset.scene)
      sceneStore.set({ id: found.dataset.scene!, label: SCENES[index]?.label ?? '', theme: found.dataset.theme ?? 'night', index })
    }
    pick()
    window.addEventListener('scroll', pick, { passive: true })
    window.addEventListener('resize', pick)
    return () => { window.removeEventListener('scroll', pick); window.removeEventListener('resize', pick) }
  }, [])
  return null
}

export function Nav() {
  return <header className="nav">
    <div className="gutter nav-inner">
      <div className="nav-brand">
        <a className="wordmark" href="#top" aria-label={`${site.name}, back to top`}><Logo />{site.name}</a>
        <p>Routing for coding agents</p>
      </div>
      <nav aria-label="Primary">
        <a href="#routes">How it works</a>
        <a href="#usage">Usage</a>
        <a href="#app">Desktop app</a>
        <a href="#faqs">FAQs</a>
        <a className="nav-source" href={site.repo}>GitHub</a>
        <DownloadButton compact />
      </nav>
    </div>
  </header>
}

/** Floating dock: where you are, and the way on. */
export function Dock() {
  const scene = useScene()
  const last = scene.id === 'get'
  return <div className="dock-wrap">
    <div className="dock">
      <span className="dock-pulse" aria-hidden="true" />
      <span className="dock-count" aria-hidden="true">{String(scene.index + 1).padStart(2, '0')}<em>/{String(SCENES.length).padStart(2, '0')}</em></span>
      <span className="dock-rule" aria-hidden="true" />
      <span className="dock-label">{scene.label}</span>
      {last
        ? <a className="dock-action dock-round" href="#top" aria-label="Back to top"><Icon name="arrow" size={15} className="up" /></a>
        : <a className="dock-action" href="#get">Download</a>}
    </div>
  </div>
}

/** Section ruler: each section is a stop on the route. */
export function Ruler() {
  const scene = useScene()
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    const update = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight
      setProgress(max > 0 ? window.scrollY / max : 0)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  return <nav className="ruler" aria-label="Sections">
    <span className="ruler-line" aria-hidden="true" />
    {SCENES.map((s, i) => <a key={s.id} href={`#${s.id}`} aria-current={scene.id === s.id ? 'true' : undefined}
      data-passed={scene.index >= i} style={{ top: `${(i / (SCENES.length - 1)) * 100}%` }}>
      <i aria-hidden="true" />
      <span>{s.label}</span>
    </a>)}
    <span className="ruler-marker" aria-hidden="true" style={{ top: `${progress * 100}%` }} />
  </nav>
}
