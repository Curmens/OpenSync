import { describe, expect, it } from 'vitest'
import { errorText, formatCompact, formatCount, formatDate, recentGroup, timeAgo } from './format'

describe('formatCount', () => {
  it('uses en-US thousands separators', () => {
    expect(formatCount(1_234_567)).toBe('1,234,567')
  })
})

describe('formatCompact', () => {
  it.each([
    [999, '999'],
    [12.34, '12.34'],
    [1234, '1.2K'],
    [5_400_000, '5.4M'],
    [2.1e9, '2.1B'],
  ])('formats %d as %s', (value, expected) => {
    expect(formatCompact(value)).toBe(expected)
  })
})

describe('formatDate', () => {
  it('formats the calendar date with its weekday', () => {
    expect(formatDate('2025-12-11')).toBe('Thu 11 Dec 2025')
    expect(formatDate('2026-12-11')).toBe('Fri 11 Dec 2026')
  })

  it('accepts custom formatting options', () => {
    expect(formatDate('2026-12-11', { month: 'long', year: 'numeric' })).toBe('December 2026')
  })
})

describe('timeAgo', () => {
  const now = new Date(2026, 11, 10, 12)

  it.each([
    [-1, 'now'], [0, 'now'], [59 / 60, 'now'], [1, '1m'], [5, '5m'],
    [60, '1h'], [180, '3h'], [1440, '1d'], [2880, '2d'], [7 * 1440, 'Dec 3'],
  ])('formats a timestamp %d minutes ago as %s', (minutes, expected) => {
    const iso = new Date(now.getTime() - minutes * 60_000).toISOString()
    expect(timeAgo(iso, now)).toBe(expected)
  })

  it('returns an empty string for invalid timestamps', () => {
    expect(timeAgo('not a date', now)).toBe('')
  })
})

describe('errorText', () => {
  it('drops the RuntimeError prefix from binding errors', () => {
    expect(errorText(new Error("RuntimeError: backend 'claude-2' already exists (project)"))).toBe("backend 'claude-2' already exists (project)")
    expect(errorText("RuntimeError: unknown kind 'nope'")).toBe("unknown kind 'nope'")
  })
  it('keeps other messages whole', () => {
    expect(errorText('kind needs at least one route step')).toBe('kind needs at least one route step')
    expect(errorText(new Error('Error: busy'))).toBe('busy')
  })
})

describe('recentGroup', () => {
  const now = new Date(2026, 11, 16, 15, 0)
  it('groups by calendar day', () => {
    expect(recentGroup(new Date(2026, 11, 16, 0, 5).toISOString(), now)).toBe('Today')
    expect(recentGroup(new Date(2026, 11, 15, 23, 59).toISOString(), now)).toBe('Yesterday')
    expect(recentGroup(new Date(2026, 11, 11, 9, 0).toISOString(), now)).toBe('This week')
    expect(recentGroup(new Date(2026, 11, 1).toISOString(), now)).toBe('Older')
    expect(recentGroup('not a date', now)).toBe('Older')
  })
})
