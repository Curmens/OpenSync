// A chat turn records each tool call as one summary line, written by the
// parser in internal/chat: Claude Code as "Name: detail" ("Read: /a/b.go",
// "Bash: go test ./..."), Codex as "run: cmd", "edit: a, b", "search: q", and
// MCP calls as "server.tool". parseTool turns a line into a row to show.

export type ToolKind = 'read' | 'edit' | 'run' | 'search' | 'web' | 'task' | 'other'

export type ToolRow = {
  kind: ToolKind
  verb: string
  // detail is a command or a query; paths are files the call touched.
  detail: string
  paths: string[]
}

const claude: Record<string, [ToolKind, string]> = {
  Read: ['read', 'Read'],
  NotebookRead: ['read', 'Read'],
  LS: ['read', 'Listed'],
  Edit: ['edit', 'Edited'],
  MultiEdit: ['edit', 'Edited'],
  Write: ['edit', 'Wrote'],
  NotebookEdit: ['edit', 'Edited'],
  Bash: ['run', 'Ran'],
  Grep: ['search', 'Searched'],
  Glob: ['search', 'Found'],
  WebFetch: ['web', 'Fetched'],
  WebSearch: ['web', 'Searched web'],
  Task: ['task', 'Delegated'],
  Agent: ['task', 'Delegated'],
  TodoWrite: ['task', 'Updated plan'],
}

const codex: Record<string, [ToolKind, string]> = {
  run: ['run', 'Ran'],
  edit: ['edit', 'Edited'],
  search: ['web', 'Searched web'],
}

export function parseTool(summary: string): ToolRow {
  const colon = summary.indexOf(': ')
  const name = colon < 0 ? summary : summary.slice(0, colon)
  const detail = colon < 0 ? '' : summary.slice(colon + 2)
  const known = codex[name] ?? claude[name]
  if (!known) return { kind: 'other', verb: colon < 0 ? 'Called' : name, detail: colon < 0 ? summary : detail, paths: [] }
  const [kind, verb] = known
  if (kind === 'read' || kind === 'edit') {
    const paths = name === 'edit' ? detail.split(', ').filter(Boolean) : detail ? [detail] : []
    return { kind, verb, detail: '', paths }
  }
  return { kind, verb, detail, paths: [] }
}

// relativePath shows a path inside the project relative to its root, with
// forward slashes, so it can be passed to FilesService; other paths are kept.
export function relativePath(root: string, path: string): string {
  const slash = (value: string) => value.replace(/\\/g, '/')
  const base = slash(root).replace(/\/+$/, '')
  const full = slash(path)
  if (base && full.toLowerCase().startsWith(`${base.toLowerCase()}/`)) return full.slice(base.length + 1)
  return full
}

export function insideProject(root: string, path: string): boolean {
  const rel = relativePath(root, path)
  return !/^(?:[a-z]:)?\//i.test(rel) && !rel.startsWith('../') && rel !== '..'
}

// fileName is the last part of a path, for chips.
export function fileName(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}

// elapsed writes a duration the way the chat footer shows it: 14s, 4m 12s, 1h 3m.
export function elapsed(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours) return `${hours}h ${minutes}m`
  if (minutes) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

// turnDuration is a finished turn's length, or 0 when its times are not known.
export function turnDuration(started: string, ended: string): number {
  const start = Date.parse(started)
  const end = Date.parse(ended)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end < start) return 0
  return end - start
}

// withAttachments adds the files picked in the composer to the prompt as a
// plain list, which every backend can read and open itself.
export function withAttachments(prompt: string, paths: readonly string[]): string {
  if (!paths.length) return prompt
  return `${prompt}\n\nFiles: ${paths.map(path => `@${path}`).join(' ')}`
}

// mentionQuery finds an "@word" being typed at the end of the text, for the
// file picker. It returns null when the caret is not in a mention.
export function mentionQuery(text: string): { start: number; query: string } | null {
  const match = /(^|\s)@([^\s@]*)$/.exec(text)
  if (!match) return null
  return { start: match.index + match[1].length, query: match[2] }
}
