export function statusTone(status: string): 'good' | 'warn' | 'bad' | 'accent' | 'muted' {
  switch (status) {
    case 'M': return 'warn'
    case 'A':
    case '?': return 'good'
    case 'D': return 'bad'
    case 'R': return 'accent'
    default: return 'muted'
  }
}

export function splitPath(path: string): { dir: string; name: string } {
  const slash = path.lastIndexOf('/')
  return { dir: slash < 0 ? '' : path.slice(0, slash), name: path.slice(slash + 1) }
}

export function diffStats(lines: readonly { kind: string }[] | null): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const { kind } of lines ?? []) {
    if (kind === 'add') added++
    if (kind === 'del') removed++
  }
  return { added, removed }
}
