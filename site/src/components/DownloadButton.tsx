'use client'

import { useSyncExternalStore } from 'react'
import { site } from '@/lib/site'
import { Icon } from './Icon'

type OS = 'mac' | 'windows' | 'linux'
const names: Record<OS, string> = { mac: 'macOS', windows: 'Windows', linux: 'Linux' }

const subscribe = () => () => {}

function detect(): OS {
  const agent = navigator.userAgent
  if (/Windows/i.test(agent)) return 'windows'
  if (/Linux|X11/i.test(agent) && !/Android/i.test(agent)) return 'linux'
  return 'mac'
}

// The primary action: the desktop app for the visitor's OS, straight from the release.
export function DownloadButton({ compact = false }: { compact?: boolean }) {
  const os = useSyncExternalStore(subscribe, detect, () => 'mac' as OS)
  if (compact) return <a className="pill pill-solid pill-sm" href={site.download[os]}>Download</a>
  return <a className="pill pill-solid" href={site.download[os]}>
    <Icon name="download" size={16} />
    Download for {names[os]}
  </a>
}
