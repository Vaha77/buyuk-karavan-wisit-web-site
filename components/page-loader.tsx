/** Route loading (every admin loading.tsx): BK mark pulsing on --bg, a thin lime bar running under it. No skeleton blocks. */
export function PageLoader({ full = false }: { full?: boolean }) {
  return <div className={`page-loader${full ? " is-full" : ""}`} role="status" aria-live="polite"><b aria-hidden>BK</b><i aria-hidden/><span>Yuklanmoqda…</span></div>;
}
