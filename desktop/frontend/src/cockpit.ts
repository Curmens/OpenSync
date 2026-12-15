import type { ChatService } from '../bindings/openrouting/desktop'
import { compact } from './chat'

export function liveOrder<T extends { Running: boolean; Updated: string }>(chats: readonly T[]): T[] {
  return [...chats].sort((a, b) => Number(b.Running) - Number(a.Running) || Date.parse(b.Updated) - Date.parse(a.Updated))
}

export function costLabel(option: { Cost: number; Estimate: number }, nextTurn: number): string {
  if (option.Cost === 0) return 'cost unknown'
  const multiplier = `×${option.Cost}`
  return nextTurn === 0 ? multiplier : `${multiplier} · ~${compact(Math.round(option.Estimate))} tok`
}

export function projectName(root: string): string {
  return root.split(/[\\/]+/).filter(Boolean).pop() ?? root
}

export type PromptItem = NonNullable<Awaited<ReturnType<typeof ChatService.Prompts>>>[number]

export function mergePrompts(app: readonly PromptItem[], cli: readonly PromptItem[]): PromptItem[] {
  const sessions = new Set(app.map(item => item.Session).filter(Boolean))
  return [...app, ...cli.filter(item => !sessions.has(item.Session))].sort((a, b) => b.Unix - a.Unix)
}

export function groupByDay<T extends { Unix: number }>(items: readonly T[], now = new Date()): { day: string; items: T[] }[] {
  const today = now.toDateString()
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const previous = yesterday.toDateString()
  const format = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  const groups = new Map<string, { day: string; items: T[] }>()
  for (const item of items) {
    const date = new Date(item.Unix * 1000)
    const key = date.toDateString()
    let group = groups.get(key)
    if (!group) {
      group = { day: key === today ? 'Today' : key === previous ? 'Yesterday' : format.format(date).replace(',', ''), items: [] }
      groups.set(key, group)
    }
    group.items.push(item)
  }
  return [...groups.values()]
}

export function sourceLabel(source: string): string {
  return source === 'app' ? 'App' : source === 'claude' ? 'Claude Code' : source === 'codex' ? 'Codex' : source
}
