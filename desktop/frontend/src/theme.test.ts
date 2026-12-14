import { describe, expect, it } from 'vitest'
import { applyAppearance, defaultAppearance, loadAppearance, resolveScheme, saveAppearance } from './theme'
import type { Appearance } from './theme'

describe('loadAppearance', () => {
  it('uses defaults when storage has no value', () => {
    expect(loadAppearance({ getItem: () => null })).toEqual({
      theme: 'eucalyptus', mode: 'system', wide: false,
    })
  })

  it.each(['{', 'null', '42'])('uses defaults for an invalid value: %s', raw => {
    expect(loadAppearance({ getItem: () => raw })).toEqual(defaultAppearance)
  })

  it('fills missing fields and validates fields independently', () => {
    expect(loadAppearance({ getItem: () => '{"theme":"claude"}' })).toEqual({
      ...defaultAppearance, theme: 'claude',
    })
    expect(loadAppearance({ getItem: () => '{"theme":"blue","mode":"dark","wide":"true"}' })).toEqual({
      ...defaultAppearance, mode: 'dark',
    })
    expect(loadAppearance({ getItem: () => '{"mode":"auto","wide":true}' })).toEqual({
      ...defaultAppearance, wide: true,
    })
  })
})

it('round trips a saved appearance under the appearance key', () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
  const appearance: Appearance = { theme: 'breeze', mode: 'light', wide: true }
  saveAppearance(storage, appearance)
  expect(values.get('openroute.appearance')).toBe(JSON.stringify(appearance))
  expect(loadAppearance(storage)).toEqual(appearance)
})

it('resolves system preferences and honours explicit modes', () => {
  expect(resolveScheme('system', false)).toBe('light')
  expect(resolveScheme('system', true)).toBe('dark')
  expect(resolveScheme('light', false)).toBe('light')
  expect(resolveScheme('light', true)).toBe('light')
  expect(resolveScheme('dark', false)).toBe('dark')
  expect(resolveScheme('dark', true)).toBe('dark')
})

it('applies and updates the root appearance attributes and color scheme', () => {
  const el = { dataset: {}, style: {} } as HTMLElement
  applyAppearance(el, { theme: 'claude', mode: 'system', wide: true }, true)
  expect(el.dataset).toEqual({ theme: 'claude', scheme: 'dark', wide: 'true' })
  expect(el.style.colorScheme).toBe('dark')

  applyAppearance(el, { theme: 'breeze', mode: 'light', wide: false }, true)
  expect(el.dataset).toEqual({ theme: 'breeze', scheme: 'light', wide: 'false' })
  expect(el.style.colorScheme).toBe('light')
})
