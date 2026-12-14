import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Browser } from '@wailsio/runtime'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Icon } from './Icon'

const InCodeBlock = createContext(false)

function CodeBlock({ lang, text }: { lang: string; text: string }) {
  const [copied, setCopied] = useState(false)
  const resetTimer = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => () => clearTimeout(resetTimer.current), [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return
    }
    clearTimeout(resetTimer.current)
    setCopied(true)
    resetTimer.current = setTimeout(() => setCopied(false), 1500)
  }

  return <div className="md-code-block">
    <div className="md-code-header">
      <span>{lang || 'text'}</span>
      <button type="button" className="md-copy" onClick={copy}>
        <Icon name={copied ? 'check' : 'copy'} size={14} />
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
    <pre><code>{text}</code></pre>
  </div>
}

const components: Components = {
  a: ({ node: _node, href, ...props }) => <a {...props} href={href} title={href}
    onClick={event => {
      event.preventDefault()
      if (href) Browser.OpenURL(href)
    }} />,
  code: function MarkdownCode({ className, children }) {
    const block = useContext(InCodeBlock)
    if (!block) return <code className="md-inline">{children}</code>
    const lang = /(?:^|\s)language-(\S+)/.exec(className ?? '')?.[1] ?? ''
    return <CodeBlock lang={lang} text={String(children ?? '').replace(/\n$/, '')} />
  },
  // A pre parent identifies block code even when no language was specified.
  pre: ({ children }) => <InCodeBlock.Provider value={true}>{children}</InCodeBlock.Provider>,
  table: ({ node: _node, ...props }) => <div className="md-table-scroll"><table {...props} /></div>,
}

export default function MarkdownText({ text }: { text: string }) {
  return <div className="md-content">
    <Markdown components={components} remarkPlugins={[remarkGfm]}>{text}</Markdown>
  </div>
}
