import { describe, expect, it } from 'vitest'
import { costLabel, groupByDay, liveOrder, mergePrompts, projectName, type PromptItem } from './cockpit'

describe('liveOrder', () => {
  it('sorts running chats first and newest first within each group without mutating the input', () => {
    const chats = [
      { ID: 'recent-old', Running: false, Updated: '2026-01-03T00:00:00Z' },
      { ID: 'running-old', Running: true, Updated: '2026-01-01T00:00:00Z' },
      { ID: 'recent-new', Running: false, Updated: '2026-01-04T00:00:00Z' },
      { ID: 'running-new', Running: true, Updated: '2026-01-02T00:00:00Z' },
    ]
    expect(liveOrder(chats).map(chat => chat.ID)).toEqual(['running-new', 'running-old', 'recent-new', 'recent-old'])
    expect(chats.map(chat => chat.ID)).toEqual(['recent-old', 'running-old', 'recent-new', 'running-new'])
  })
})

describe('costLabel', () => {
  it('shows the multiplier and compact estimated cost', () => {
    expect(costLabel({ Cost: 3, Estimate: 42_000 }, 14_000)).toBe('×3 · ~42K tok')
  })

  it('omits the estimate without turn history', () => {
    expect(costLabel({ Cost: 1.5, Estimate: 0 }, 0)).toBe('×1.5')
  })

  it('reports an unknown cost when the multiplier is zero', () => {
    expect(costLabel({ Cost: 0, Estimate: 0 }, 14_000)).toBe('cost unknown')
  })
})

it('takes the last path segment, ignoring trailing separators', () => {
  expect(projectName('/home/dev/project/')).toBe('project')
  expect(projectName('C:\\dev\\project')).toBe('project')
})

it('merges prompts newest first, preferring app sessions but not matching blank session IDs', () => {
  const prompt = (Unix: number, Source: string, Session: string): PromptItem => ({
    Unix, Source, Session, Account: '', Project: '', ChatID: '', Text: '',
  })
  const app = [prompt(2, 'app', 'shared'), prompt(6, 'app', ''), prompt(3, 'app', 'shared')]
  const cli = [prompt(8, 'claude', 'shared'), prompt(7, 'claude', ''), prompt(4, 'codex', 'other')]
  expect(mergePrompts(app, cli)).toEqual([cli[1], app[1], cli[2], app[2], app[0]])
  expect(app.map(item => item.Unix)).toEqual([2, 6, 3])
  expect(cli.map(item => item.Unix)).toEqual([8, 7, 4])
})

it('groups by local calendar day, keeping first-seen group and item order', () => {
  const now = new Date(2025, 11, 10, 0, 5)
  const item = (day: number, hour: number) => ({ Unix: new Date(2025, 11, day, hour).getTime() / 1000 })
  const first = item(10, 0)
  const second = item(10, 15)
  const yesterday = item(9, 23)
  const monday = item(8, 12)
  expect(groupByDay([first, yesterday, second, monday], now)).toEqual([
    { day: 'Today', items: [first, second] },
    { day: 'Yesterday', items: [yesterday] },
    { day: 'Mon 8 Dec', items: [monday] },
  ])
  expect(groupByDay([], now)).toEqual([])
})
