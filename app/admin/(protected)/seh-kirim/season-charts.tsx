"use client";
import { useEffect, useRef } from "react";
import { countUp, reducedMotion } from "@/lib/motion";

/** Put at the end of SehSeason: each [data-card] gets .on (season.css animations) and counts its numbers up when it enters the viewport. */
export function SeasonMotion() {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const cards = [...mark.current?.parentElement?.querySelectorAll("[data-card]") ?? []];
    if (reducedMotion() || !("IntersectionObserver" in window)) return; // season.css animates only for prefers-reduced-motion: no-preference
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add("on"); countUp(entry.target); observer.unobserve(entry.target); }
    }, { rootMargin: "0px 0px -15% 0px" });
    cards.forEach(card => { card.classList.add("wait"); observer.observe(card); });
    return () => observer.disconnect();
  }, []);
  return <span ref={mark} hidden/>;
}
