import { describe, expect, it } from 'vitest'
import { elapsed, fileName, insideProject, mentionQuery, parseTool, relativePath, turnDuration, withAttachments } from './tools'

describe('parseTool', () => {
  it('reads Claude Code summaries', () => {
    expect(parseTool('Read: /p/internal/ledger.go')).toEqual({ kind: 'read', verb: 'Read', detail: '', paths: ['/p/internal/ledger.go'] })
    expect(parseTool('Edit: /p/a.go')).toMatchObject({ kind: 'edit', verb: 'Edited', paths: ['/p/a.go'] })
    expect(parseTool('Write: /p/b.go')).toMatchObject({ kind: 'edit', verb: 'Wrote' })
    expect(parseTool('Bash: go test ./...')).toEqual({ kind: 'run', verb: 'Ran', detail: 'go test ./...', paths: [] })
    expect(parseTool('Grep: TODO')).toMatchObject({ kind: 'search', verb: 'Searched', detail: 'TODO' })
    expect(parseTool('TodoWrite')).toMatchObject({ kind: 'task', verb: 'Updated plan', detail: '' })
  })

  it('reads Codex summaries', () => {
    expect(parseTool('run: npm test')).toMatchObject({ kind: 'run', detail: 'npm test' })
    expect(parseTool('edit: a.go, b/c.go')).toMatchObject({ kind: 'edit', paths: ['a.go', 'b/c.go'] })
    expect(parseTool('search: wails mica')).toMatchObject({ kind: 'web', detail: 'wails mica' })
  })

  it('keeps unknown tools readable', () => {
    expect(parseTool('github.create_issue')).toEqual({ kind: 'other', verb: 'Called', detail: 'github.create_issue', paths: [] })
    expect(parseTool('Mystery: thing')).toEqual({ kind: 'other', verb: 'Mystery', detail: 'thing', paths: [] })
  })
})

describe('paths', () => {
  it('makes project paths relative', () => {
    expect(relativePath('/p/app/', '/p/app/src/a.ts')).toBe('src/a.ts')
    expect(relativePath('C:\\work\\app', 'C:\\work\\app\\src\\a.ts')).toBe('src/a.ts')
    expect(relativePath('/p/app', 'src/a.ts')).toBe('src/a.ts')
    expect(insideProject('/p/app', '/p/app/src/a.ts')).toBe(true)
    expect(insideProject('/p/app', '/etc/hosts')).toBe(false)
    expect(insideProject('/p/app', '../x')).toBe(false)
    expect(fileName('/p/app/src/a.ts')).toBe('a.ts')
  })
})

describe('time', () => {
  it('formats durations', () => {
    expect(elapsed(14_200)).toBe('14s')
    expect(elapsed(252_000)).toBe('4m 12s')
    expect(elapsed(3_780_000)).toBe('1h 3m')
    expect(turnDuration('2026-01-01T00:00:00Z', '2026-01-01T00:00:14Z')).toBe(14_000)
    expect(turnDuration('0001-01-01T00:00:00Z', '2026-01-01T00:00:14Z')).toBe(0)
    expect(turnDuration('', '')).toBe(0)
  })
})

describe('composer helpers', () => {
  it('lists attachments after the prompt', () => {
    expect(withAttachments('fix it', [])).toBe('fix it')
    expect(withAttachments('fix it', ['a.go', 'b/c.go'])).toBe('fix it\n\nFiles: @a.go @b/c.go')
  })

  it('finds a mention being typed', () => {
    expect(mentionQuery('look at @led')).toEqual({ start: 8, query: 'led' })
    expect(mentionQuery('@')).toEqual({ start: 0, query: '' })
    expect(mentionQuery('mail me@home')).toBeNull()
    expect(mentionQuery('@a.go then')).toBeNull()
  })
})
