// The OpenSync mark: one core, three routes out to the agents.
export function Logo({ size = 22 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M16 16C16 9 20 5.5 26 5.5M16 16c7 0 10.5 3 10.5 9M16 16c-4 5-8.5 7-13 6.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity=".55" />
    <circle cx="26" cy="5.5" r="2.6" fill="currentColor" />
    <circle cx="26.5" cy="25" r="2.6" fill="currentColor" />
    <circle cx="3" cy="22.5" r="2.6" fill="currentColor" />
    <circle cx="16" cy="16" r="5.2" fill="var(--signal)" />
  </svg>
}
