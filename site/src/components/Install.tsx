'use client'

import { useState } from 'react'
import { site } from '@/lib/site'
import { CopyCommand } from './CopyCommand'
import { DownloadButton } from './DownloadButton'

const unix = [
  `os=$(uname -s | tr '[:upper:]' '[:lower:]'); arch=$(uname -m)`,
  `case "$arch" in x86_64) arch=amd64 ;; aarch64|arm64) arch=arm64 ;; esac`,
  `curl -fsSL -o ${site.cli} "${site.releases.replace('/latest', '/latest/download')}/openroute-$os-$arch"`,
  `chmod +x ${site.cli} && sudo mv ${site.cli} /usr/local/bin/`,
]
const windows = [
  `$dir = "$env:LOCALAPPDATA\\Programs\\${site.cli}"; New-Item -ItemType Directory -Force $dir | Out-Null`,
  `Invoke-WebRequest ${site.releases.replace('/latest', '/latest/download')}/openroute-windows-amd64.exe -OutFile "$dir\\${site.cli}.exe"`,
  `[Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";$dir", "User")`,
]

const tabs = ['Desktop app', 'CLI · macOS & Linux', 'CLI · Windows'] as const

export default function Install() {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Desktop app')
  return <div className="install">
    <div className="install-tabs" role="tablist" aria-label="Ways to install">
      {tabs.map(name => <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>{name}</button>)}
    </div>
    <div className="install-body" role="tabpanel">
      {tab === 'Desktop app' && <div className="install-desktop">
        <p>One app for macOS (Apple silicon and Intel), Windows and Linux, on x64 and ARM64. It finds the agent CLIs you already have signed in.</p>
        <div className="actions">
          <DownloadButton />
          <a className="pill pill-outline" href={site.releases}>All platforms</a>
        </div>
      </div>}
      {tab !== 'Desktop app' && <div className="install-cli">
        <pre><code>{(tab === 'CLI · Windows' ? windows : unix).join('\n')}</code></pre>
        <p>Then, inside a project:</p>
        <CopyCommand command={`${site.cli} init && ${site.cli} doctor`} label="First run" />
      </div>}
    </div>
  </div>
}
