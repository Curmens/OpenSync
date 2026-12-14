import { describe, expect, it } from 'vitest'
import { diffStats, splitPath, statusTone } from './diff'

describe('statusTone', () => {
  it.each([['M', 'warn'], ['A', 'good'], ['?', 'good'], ['D', 'bad'], ['R', 'accent'], ['U', 'muted']])(
    'maps %s to %s', (status, tone) => expect(statusTone(status)).toBe(tone),
  )
})

describe('splitPath', () => {
  it('splits at the last slash', () => {
    expect(splitPath('src/pages/ChatPage.tsx')).toEqual({ dir: 'src/pages', name: 'ChatPage.tsx' })
  })

  it('leaves the directory empty for a root file', () => {
    expect(splitPath('README.md')).toEqual({ dir: '', name: 'README.md' })
  })
})

describe('diffStats', () => {
  it('counts only additions and deletions', () => {
    expect(diffStats(['hunk', 'add', 'context', 'del', 'add'].map((kind) => ({ kind }))))
      .toEqual({ added: 2, removed: 1 })
  })

  it('handles absent and empty diffs', () => {
    expect(diffStats(null)).toEqual({ added: 0, removed: 0 })
    expect(diffStats([])).toEqual({ added: 0, removed: 0 })
  })
})
