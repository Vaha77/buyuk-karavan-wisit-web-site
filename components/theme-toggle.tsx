"use client";

/** 🌙 Tungi / ☀️ Kunduzgi: flips html[data-theme] and keeps it a year in the bk-theme cookie (read before paint in app/layout.tsx).
 *  The look (knob, active label) is pure CSS on [data-theme=light], so static pages render it right with no state or flash. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const toggle = () => {
    const root = document.documentElement, light = root.dataset.theme !== "light";
    if (light) root.dataset.theme = "light"; else delete root.dataset.theme;
    document.cookie = `bk-theme=${light ? "light" : "dark"}; path=/; max-age=31536000; samesite=lax`;
  };
  return <button type="button" className={`theme-toggle ${className}`} onClick={toggle} aria-label="Tungi / Kunduzgi rejimni almashtirish">
    <span className="theme-knob" aria-hidden/>
    <span data-e="🌙">🌙 Tungi</span>
    <span data-e="☀️">☀️ Kunduzgi</span>
  </button>;
}
