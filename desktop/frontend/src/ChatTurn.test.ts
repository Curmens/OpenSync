import { expect, it, vi } from 'vitest'
import { stepIcon } from './ChatTurn'

vi.mock('@wailsio/runtime', () => ({ Browser: {} }))

it.each([
  ['run: npm test', 'run'],
  ['Bash: pwd', 'run'],
  ['search: notes', 'search'],
  ['Grep: notes', 'search'],
  ['Glob: *.md', 'search'],
  ['Read: notes.md', 'folder'],
  ['Read: run: notes', 'folder'],
])('classifies %s as %s', (summary, icon) => {
  expect(stepIcon(summary)).toBe(icon)
})
