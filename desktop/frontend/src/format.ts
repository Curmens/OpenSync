const count = new Intl.NumberFormat('en-US')
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

export function formatCount(n: number): string {
  return count.format(n)
}

export function formatCompact(n: number): string {
  return Math.abs(n) < 1000 ? String(n) : compact.format(n)
}

export function formatDate(iso: string, opts?: Intl.DateTimeFormatOptions): string {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  const options = opts ?? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }
  const formatted = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(date)
  return opts ? formatted : formatted.replace(',', '')
}

export function timeAgo(iso: string, now: Date = new Date()): string {
  const time = Date.parse(iso)
  const minutes = Math.floor((now.getTime() - time) / 60_000)
  if (!Number.isFinite(minutes)) return ''
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`
  if (minutes < 7 * 1440) return `${Math.floor(minutes / 1440)}d`
  return shortDate.format(time)
}

// recentGroup names the sidebar heading a chat updated at iso falls under.
export function recentGroup(iso: string, now: Date = new Date()): string {
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return 'Older'
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const day = 86_400_000
  if (time >= midnight) return 'Today'
  if (time >= midnight - day) return 'Yesterday'
  if (time >= midnight - 6 * day) return 'This week'
  return 'Older'
}

// errorText is a failed binding call's message without the RuntimeError
// prefix the Wails runtime adds.
export function errorText(cause: unknown): string {
  const text = cause instanceof Error ? cause.message : String(cause)
  return text.replace(/^(Runtime)?Error:\s*/, '')
}
