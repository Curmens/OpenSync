import Hero from '@/components/Hero'
import RouteKinds from '@/components/RouteKinds'
import FallbackTrace from '@/components/FallbackTrace'
import UsagePanel from '@/components/UsagePanel'
import Image from 'next/image'
import Install from '@/components/Install'
import Faqs from '@/components/Faqs'
import { Dock, Nav, Ruler, SceneWatcher } from '@/components/Chrome'
import { DownloadButton } from '@/components/DownloadButton'
import { Logo } from '@/components/Logo'
import { Reveal } from '@/components/Reveal'
import { site } from '@/lib/site'

const agents = [
  { name: 'Claude Code', plan: 'Claude subscription' },
  { name: 'Codex', plan: 'ChatGPT subscription' },
  { name: 'opencode', plan: 'Any provider you set up' },
]

const rails = [
  ['Brief limits', 'Each brief is checked against size limits before anything is sent, so context stays deliberate.'],
  ['A time limit on every attempt', 'A stuck agent is stopped instead of running all night. Set it per run or once in your config.'],
  ['A STATUS report, always', 'A run has to end with DONE, BLOCKED or BUDGET_EXHAUSTED. No report means the run failed.'],
  ['A ledger of every run', 'The route, every attempt and the outcome are logged, per project, for scripts and people alike.'],
  ['Knowledge that stays put', 'Notes about one repository stay with it and never leak into another.'],
  ['Models earned, not assumed', "In chat, stronger models unlock only as the chat's confidence score allows."],
]

export default function Home() {
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <SceneWatcher />
    <Nav />
    <main id="main">
      <Hero />

      <section className="agents" data-scene-part="top" aria-label="Works with">
        <div className="gutter agents-inner">
          <p>Works with the agents you already pay for</p>
          <ul>{agents.map(a => <li key={a.name}><strong>{a.name}</strong><span>{a.plan}</span></li>)}</ul>
        </div>
      </section>

      <section id="routes" data-scene="routes" data-theme="day" aria-label="Routing by kind of task">
        <RouteKinds />
      </section>

      <section id="fallback" data-scene="fallback" data-theme="night" aria-label="Fallback">
        <FallbackTrace />
      </section>

      <section id="usage" data-scene="usage" data-theme="day" aria-labelledby="usage-title">
        <div className="gutter split">
          <Reveal className="split-copy">
            <h2 id="usage-title" className="display-lg">Every token, on every account.</h2>
            <p className="body-lg">{site.name} reads the session logs Claude Code and Codex already keep, for each login folder you use: a year of daily usage, split by account, model and project. It all stays on your machine.</p>
          </Reveal>
          <Reveal className="split-visual"><UsagePanel /></Reveal>
        </div>
      </section>

      <section id="rails" data-scene="rails" data-theme="night" aria-labelledby="rails-title">
        <div className="gutter split rails">
          <Reveal className="split-copy rails-copy">
            <h2 id="rails-title" className="display-lg">The same guard rails on every run.</h2>
            <p className="body-lg">Scripted, from the terminal UI or from the app, every run is checked, routed and logged the same way.</p>
          </Reveal>
          <dl className="rails-list">
            {rails.map(([t, d]) => <Reveal key={t} className="rail"><dt>{t}</dt><dd>{d}</dd></Reveal>)}
          </dl>
        </div>
      </section>

      <section id="app" data-scene="app" data-theme="day" aria-labelledby="app-title">
        <div className="gutter showcase">
          <Reveal className="showcase-copy">
            <h2 id="app-title" className="display-lg">A desktop app that feels at home.</h2>
            <p className="body-lg">Chat with an agent inside any project, accept or reject every file it changed, and see at a glance which sign-ins each route can use. Native glass on macOS and Windows, and <kbd>⌘K</kbd> to jump anywhere.</p>
          </Reveal>
          <Reveal className="showcase-stage">
            <figure className="app-shot">
              <Image src="/app-accounts.webp" width={1577} height={1278} sizes="(min-width: 1440px) 1300px, 92vw"
                alt="The OpenSync desktop app on macOS, on the Accounts page: the Claude Code, Codex and opencode sign-ins, whether each is signed in, and the routes that use it" />
            </figure>
            <p className="showcase-note">The Accounts page, on macOS.</p>
          </Reveal>
        </div>
      </section>

      <section id="install" data-scene="install" data-theme="night" aria-labelledby="install-title">
        <div className="gutter split">
          <Reveal className="split-copy">
            <h2 id="install-title" className="display-lg">Install in a minute.</h2>
            <p className="body-lg">You need at least one agent CLI signed in: Claude Code, Codex or opencode. {site.name} is one binary for macOS, Windows and Linux.</p>
          </Reveal>
          <Reveal className="split-visual"><Install /></Reveal>
        </div>
      </section>

      <section id="faqs" data-scene="faqs" data-theme="day" aria-label="Frequently asked questions">
        <Faqs />
      </section>

      <section id="get" data-scene="get" data-theme="mint" aria-labelledby="get-title" className="closing">
        <div className="gutter">
          <h2 id="get-title" className="display-xl">Spend the subscriptions you already have.</h2>
          <div className="actions">
            <DownloadButton />
            <a className="pill pill-outline" href={site.repo}>View source on GitHub</a>
          </div>
        </div>
        <footer className="gutter footer">
          <div className="footer-brand">
            <a className="wordmark" href="#top"><Logo />{site.name}</a>
            <p>Routes coding tasks across the agent subscriptions you already have.</p>
          </div>
          <nav aria-label="Footer" className="footer-links">
            <div><h3>Product</h3><a href="#routes">Routing</a><a href="#usage">Usage</a><a href="#app">Desktop app</a></div>
            <div><h3>Get it</h3><a href="#install">Install</a><a href={site.releases}>Releases</a><a href={site.readme}>Documentation</a></div>
            <div><h3>Source</h3><a href={site.repo}>GitHub</a></div>
          </nav>
          <div className="footer-base"><span>© 2026 {site.name}</span><span>Not affiliated with Anthropic, OpenAI or opencode.</span></div>
        </footer>
      </section>
    </main>
    <Ruler />
    <Dock />
  </>
}
