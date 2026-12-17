export type PaletteItem = {
  id: string
  group: string
  label: string
  detail?: string
  keywords?: string
}

// matchItems keeps the items whose label, detail or keywords contain every
// word of the query, ranking label-prefix matches first. Order is otherwise kept.
export function matchItems<T extends PaletteItem>(items: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return items
  const scored: { item: T; score: number; index: number }[] = []
  items.forEach((item, index) => {
    const label = item.label.toLowerCase()
    const haystack = `${label} ${item.detail ?? ''} ${item.keywords ?? ''} ${item.group}`.toLowerCase()
    if (!words.every(word => haystack.includes(word))) return
    const score = label.startsWith(words[0]) ? 0 : label.includes(words[0]) ? 1 : 2
    scored.push({ item, score, index })
  })
  return scored.sort((a, b) => a.score - b.score || a.index - b.index).map(({ item }) => item)
}

// shortcutLabel is the palette shortcut as each OS writes it.
export function shortcutLabel(os: string | undefined): string {
  return os === 'mac' ? '⌘K' : 'Ctrl+K'
}
