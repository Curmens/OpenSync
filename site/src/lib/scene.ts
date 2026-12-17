// Which section is in the middle of the screen. The page's theme and the
// dock's label follow it.
export type Scene = { id: string; label: string; theme: string; index: number }

export const SCENES = [
  { id: 'top', label: 'Overview' },
  { id: 'routes', label: 'Routing' },
  { id: 'fallback', label: 'Fallback' },
  { id: 'usage', label: 'Usage' },
  { id: 'rails', label: 'Guard rails' },
  { id: 'app', label: 'Desktop app' },
  { id: 'install', label: 'Install' },
  { id: 'faqs', label: 'FAQs' },
  { id: 'get', label: 'Get OpenSync' },
] as const

let current: Scene = { id: 'top', label: 'Overview', theme: 'night', index: 0 }
const listeners = new Set<() => void>()

export const sceneStore = {
  get: () => current,
  server: () => current,
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  },
  set(next: Scene) {
    if (next.id === current.id) return
    current = next
    document.documentElement.dataset.theme = next.theme
    for (const fn of listeners) fn()
  },
}
