import { describe, expect, it } from 'vitest'
import { detectPlatform, projectColor } from './platform'

describe('detectPlatform', () => {
  it('trusts the Wails environment first', () => {
    expect(detectPlatform('darwin', 'Windows NT')).toBe('mac')
    expect(detectPlatform('windows', 'Macintosh')).toBe('windows')
    expect(detectPlatform('linux', 'Macintosh')).toBe('linux')
  })

  it('falls back to the user agent', () => {
    expect(detectPlatform(undefined, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('mac')
    expect(detectPlatform(undefined, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows')
    expect(detectPlatform(undefined, 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux')
  })
})

it('gives a project the same color every time', () => {
  expect(projectColor('openrouting')).toBe(projectColor('openrouting'))
  expect(projectColor('')).toMatch(/^#[0-9a-f]{6}$/)
})
