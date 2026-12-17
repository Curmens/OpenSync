// A sample of the Usage page: a year of daily tokens and each account's
// share. Generated from a fixed seed so every render matches.

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

const WEEKS = 52
const days: number[] = (() => {
  const rand = seeded(7)
  return Array.from({ length: WEEKS * 7 }, (_, i) => {
    const weekend = i % 7 >= 5
    const trend = 0.35 + (i / (WEEKS * 7)) * 0.65
    const value = rand() * trend * (weekend ? 0.35 : 1)
    return value < 0.08 ? 0 : Math.min(4, Math.ceil(value * 4.6))
  })
})()

const accounts = [
  { name: 'claude · work', tokens: '41.2M', share: 46, tone: 'a' },
  { name: 'codex · personal', tokens: '29.8M', share: 33, tone: 'b' },
  { name: 'claude · personal', tokens: '12.6M', share: 14, tone: 'c' },
  { name: 'opencode', tokens: '6.1M', share: 7, tone: 'd' },
] as const

const stats = [
  { value: '89.7M', label: 'tokens this year' },
  { value: '2.9M', label: 'busiest day' },
  { value: '23', label: 'day streak' },
]

export default function UsagePanel() {
  return <div className="usage">
    <dl className="usage-stats">
      {stats.map(s => <div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}
    </dl>
    <div className="usage-card">
      <div className="usage-card-head">
        <span>All projects, last 12 months</span>
        <span className="sample-tag">Sample data</span>
      </div>
      <div className="heatmap" role="img" aria-label="Sample heatmap of tokens used per day over 12 months">
        {days.map((level, i) => <i key={i} data-level={level} />)}
      </div>
      <ul className="usage-accounts">
        {accounts.map(account => <li key={account.name}>
          <span className="usage-account-name"><i data-tone={account.tone} />{account.name}</span>
          <span className="usage-bar"><i data-tone={account.tone} style={{ width: `${account.share}%` }} /></span>
          <span className="usage-account-tokens">{account.tokens}</span>
        </li>)}
      </ul>
    </div>
  </div>
}
