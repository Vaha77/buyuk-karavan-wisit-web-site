"use client";
import { useEffect, useRef } from "react";
import { countUp, gsap, reducedMotion, rowsIn } from "@/lib/motion";

/** Put at the end of SehStats (keyed by tab/period/filter): cards stagger in, bars grow, lines draw, numbers count up, table rows slide in. */
export function StatsMotion() {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = mark.current?.parentElement;
    if (!root || reducedMotion()) return;
    countUp(root);
    rowsIn(root, ".st-table tbody tr, .st-heat tbody tr");
    const all = (selector: string) => [...root.querySelectorAll(selector)];
    const cards = all("[data-card]"), bars = all("[data-bar]"), hbars = all("[data-hbar]"), lines = all("[data-line]"), values = all("[data-val]");
    const tweens = [
      cards.length && gsap.fromTo(cards, { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: .55, stagger: .06, ease: "power3.out", clearProps: "transform,opacity" }),
      bars.length && gsap.from(bars, { scaleY: 0, transformOrigin: "50% 100%", duration: .7, stagger: .03, delay: .2, ease: "power3.out" }),
      values.length && gsap.from(values, { opacity: 0, duration: .4, delay: .7, stagger: .03 }),
      hbars.length && gsap.from(hbars, { scaleX: 0, transformOrigin: "0% 50%", duration: .8, stagger: .05, delay: .2, ease: "power3.out" }),
      lines.length && gsap.fromTo(lines, { strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.2, stagger: .2, delay: .2, ease: "power2.out", clearProps: "strokeDasharray,strokeDashoffset" }),
    ];
    return () => { for (const tween of tweens) if (tween) tween.revert(); };
  }, []);
  return <span ref={mark} hidden/>;
}
