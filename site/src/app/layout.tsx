import type { Metadata, Viewport } from 'next'
import { Geist_Mono, Inter, Inter_Tight } from 'next/font/google'
import './globals.css'

const inter = Inter({ variable: '--font-inter', subsets: ['latin'], display: 'swap' })
const interTight = Inter_Tight({ variable: '--font-inter-tight', subsets: ['latin'], weight: ['300', '400', '600'], display: 'swap' })
const mono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'], display: 'swap' })

export const metadata: Metadata = {
  title: 'OpenSync: every coding agent you pay for, in sync',
  description: 'OpenSync routes each coding task to the Claude Code, Codex or opencode subscription that should do it, falls back when one hits its limit, and logs every run.',
}

export const viewport: Viewport = { themeColor: '#0b0c0e' }

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return <html lang="en" data-theme="night" className={`${inter.variable} ${interTight.variable} ${mono.variable}`}>
    <body>{children}</body>
  </html>
}
