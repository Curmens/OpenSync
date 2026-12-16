export type Platform = 'mac' | 'windows' | 'linux'

// The Wails runtime knows the OS; a plain browser (tests, vite preview) falls
// back to the user agent. Only styling depends on the answer.
export function detectPlatform(wailsOS: string | undefined, userAgent: string): Platform {
  if (wailsOS === 'darwin') return 'mac'
  if (wailsOS === 'windows') return 'windows'
  if (wailsOS === 'linux') return 'linux'
  if (/Mac OS X|Macintosh/.test(userAgent)) return 'mac'
  if (/Windows/.test(userAgent)) return 'windows'
  return 'linux'
}

export function applyPlatform(el: HTMLElement): Platform {
  const wails = (window as { _wails?: { environment?: { OS?: string } } })._wails
  const platform = detectPlatform(wails?.environment?.OS, navigator.userAgent)
  el.dataset.os = platform
  return platform
}

// Stable color for a project's dot, derived from its name.
const projectColors = ['#5b6bd6', '#c7743a', '#3f9a7a', '#b44f86', '#4c8fc9', '#9a7b2f', '#7a5cc4', '#c0504d']

export function projectColor(name: string): string {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return projectColors[hash % projectColors.length]
}
