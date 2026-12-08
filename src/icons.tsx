const s = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export const Icon = {
  back: () => <svg width="20" height="20" viewBox="0 0 24 24" {...s} strokeWidth={2.2} aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>,
  walk: () => <svg width="18" height="18" viewBox="0 0 24 24" {...s} strokeWidth={2} aria-hidden="true"><circle cx="13" cy="4" r="2" /><path d="M10 21l2-6-3-3 2-5 3 3 3 1M9 12l-3 2" /></svg>,
  clock: () => <svg width="18" height="18" viewBox="0 0 24 24" {...s} strokeWidth={2} aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  seat: () => <svg width="18" height="18" viewBox="0 0 24 24" {...s} strokeWidth={2} aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></svg>,
  ok: () => <svg width="32" height="32" viewBox="0 0 24 24" {...s} strokeWidth={2.4} aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>,
  wait: () => <svg width="28" height="28" viewBox="0 0 24 24" {...s} strokeWidth={1.8} aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  x: () => <svg width="28" height="28" viewBox="0 0 24 24" {...s} strokeWidth={1.8} aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>,
  search: () => <svg width="28" height="28" viewBox="0 0 24 24" {...s} strokeWidth={1.8} aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>,
}

export const Logo = () => (
  <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="9" fill="var(--btn)" />
    <circle cx="9.5" cy="21.5" r="3.4" fill="none" stroke="var(--btnink)" strokeWidth="2.2" />
    <rect x="18.8" y="6.8" width="6.8" height="6.8" fill="var(--signal)" />
    <path d="M12.5 19.5c4-1 3.5-5 6.3-5.6" fill="none" stroke="var(--btnink)" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)
