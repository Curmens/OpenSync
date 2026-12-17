'use client'

import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

// Content is visible by default; this only adds the arrival once it scrolls in.
export function Reveal({ children, className = '', as: Tag = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'article' }) {
  const node = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = node.current
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return // Already on screen: leave it be.
    el.dataset.reveal = 'waiting'
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      el.dataset.reveal = 'in'
      io.disconnect()
    }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <Tag ref={node as never} className={className}>{children}</Tag>
}
