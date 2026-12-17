// Facts the page links to or quotes. Change them here, in one place.
export const site = {
  name: 'OpenSync',
  // The command users type. The binary still ships as `openroute`; switch
  // this once the release is renamed.
  cli: 'opensync',
  repo: 'https://github.com/Curmens/openrouting',
  releases: 'https://github.com/Curmens/openrouting/releases/latest',
  readme: 'https://github.com/Curmens/openrouting#readme',
  download: {
    mac: 'https://github.com/Curmens/openrouting/releases/latest/download/openroute-desktop-darwin-universal.zip',
    windows: 'https://github.com/Curmens/openrouting/releases/latest/download/openroute-desktop-windows-amd64.exe',
    linux: 'https://github.com/Curmens/openrouting/releases/latest/download/openroute-desktop-linux-amd64.tar.gz',
  },
} as const

// The built-in default route for each kind of task, as the app ships it.
export const routes = [
  { kind: 'review', mode: 'read', steps: ['codex', 'claude:opus'], title: 'A second look at every diff.', note: 'A diff, branch or set of files checked for bugs, security and performance, without touching anything.' },
  { kind: 'architect', mode: 'read', steps: ['claude:opus', 'codex'], title: 'Design advice that leaves your files alone.', note: 'Architecture and trade-off questions go to the strongest reasoning model on your plan, read-only.' },
  { kind: 'code', mode: 'write', steps: ['codex', 'claude:sonnet'], title: 'Changes made where there is room.', note: 'Implement a change, fix a bug or write tests. The agent edits files and runs commands in your project.' },
  { kind: 'debug', mode: 'write', steps: ['claude:sonnet', 'codex'], title: 'Failures run down, then fixed.', note: 'The agent reproduces the failure by running commands, finds the cause and fixes it when it can.' },
] as const
