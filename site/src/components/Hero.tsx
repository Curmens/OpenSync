'use client'

import dynamic from 'next/dynamic'
import { site } from '@/lib/site'
import { DownloadButton } from './DownloadButton'

const HeroNetwork = dynamic(() => import('./HeroNetwork'), { ssr: false, loading: () => <div className="hero-stage" /> })

export default function Hero() {
  return <section className="hero" id="top" data-scene="top" data-theme="night" aria-labelledby="hero-title">
    <HeroNetwork />
    <div className="gutter hero-copy">
      <h1 id="hero-title" className="display-xl">
        <span>Every coding agent</span>
        <span>you pay for,</span>
        <span>in sync.</span>
      </h1>
      <p className="lede">
        {site.name} sends each task to the Claude Code, Codex or opencode subscription that should do it,
        falls back when one hits its limit, and logs every run. It runs on the sign-ins you already have.
      </p>
      <div className="actions">
        <DownloadButton />
        <a className="pill pill-outline" href="#routes">See how it works</a>
      </div>
    </div>
  </section>
}
