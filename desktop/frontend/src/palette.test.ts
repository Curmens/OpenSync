import { describe, expect, it } from 'vitest'
import { matchItems, shortcutLabel } from './palette'

const items = [
  { id: '1', group: 'Go to', label: 'Usage' },
  { id: '2', group: 'Go to', label: 'Run brief' },
  { id: '3', group: 'Chats', label: 'Fix the usage chart', detail: 'openroute' },
  { id: '4', group: 'Projects', label: 'website', detail: '/src/website' },
]

describe('matchItems', () => {
  it('returns everything for an empty query', () => {
    expect(matchItems(items, '  ')).toEqual(items)
  })

  it('needs every word and ranks label prefixes first', () => {
    expect(matchItems(items, 'usage').map(item => item.id)).toEqual(['1', '3'])
    expect(matchItems(items, 'chart openroute').map(item => item.id)).toEqual(['3'])
    expect(matchItems(items, 'projects web').map(item => item.id)).toEqual(['4'])
  })
})

describe('shortcutLabel', () => {
  it('uses each OS convention', () => {
    expect(shortcutLabel('mac')).toBe('⌘K')
    expect(shortcutLabel('windows')).toBe('Ctrl+K')
    expect(shortcutLabel(undefined)).toBe('Ctrl+K')
  })
})
