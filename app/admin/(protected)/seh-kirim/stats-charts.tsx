"use client";
import { useEffect, useRef } from "react";
import { countUp, gsap, reducedMotion } from "@/lib/motion";

/** Put at the end of SehStats (keyed by period/kind): bars grow from the bottom, the line draws, numbers count up, TOP-3 staggers. */
export function StatsMotion() {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = mark.current?.parentElement;
    if (!root || reducedMotion()) return;
    countUp(root);
    const bars = root.querySelectorAll("[data-bar]"), line = root.querySelector("[data-line]"), top = root.querySelectorAll("[data-top]");
    const tweens = [
      bars.length && gsap.from(bars, { scaleY: 0, transformOrigin: "50% 100%", duration: .7, stagger: .04, ease: "power3.out" }),
      bars.length && gsap.from(root.querySelectorAll("[data-val]"), { opacity: 0, duration: .4, delay: .5, stagger: .04 }),
      line && gsap.fromTo(line, { strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.2, ease: "power2.out", clearProps: "strokeDasharray,strokeDashoffset" }),
      line && gsap.from(root.querySelector("[data-area]"), { opacity: 0, duration: .8, delay: .5 }),
      top.length && gsap.from(top, { y: 16, opacity: 0, duration: .5, stagger: .1, delay: .4, ease: "power3.out", clearProps: "transform,opacity" }),
    ];
    return () => { for (const tween of tweens) if (tween) tween.revert(); };
  }, []);
  return <span ref={mark} hidden/>;
}
