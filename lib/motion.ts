// Mono Lime motion (GSAP), client only. Every helper is a no-op for prefers-reduced-motion users.
import { gsap } from "gsap";
import { countText } from "./count-text";

export { gsap };
export const reducedMotion = () => typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const OUT = "power3.out";

/** Heading first, then the cards rise in one after another. */
export function pageEnter(root: ParentNode, heads = "h1, [data-anim=head]", cards = "[data-card], .glass, .admin-panel, .bk-card") {
  if (reducedMotion()) return;
  const headList = root.querySelectorAll(heads), cardList = [...root.querySelectorAll(cards)].slice(0, 24);
  if (headList.length) gsap.fromTo(headList, { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: .6, stagger: .07, ease: OUT, clearProps: "transform,opacity" });
  if (cardList.length) gsap.fromTo(cardList, { y: 28, opacity: 0, scale: .97 }, { y: 0, opacity: 1, scale: 1, duration: .6, stagger: .06, delay: .12, ease: OUT, clearProps: "transform,opacity" });
}

/** [data-count="123"] (StatCounter): counts from 0, keeping data-pre/data-suf; numbers inside .rv are left to Reveal. */
export function countUp(root: ParentNode) {
  if (reducedMotion()) return;
  root.querySelectorAll<HTMLElement>("[data-count]:not(.rv [data-count]):not(.rv[data-count])").forEach(element => {
    const target = Number(element.dataset.count), { pre = "", suf = "" } = element.dataset;
    if (!Number.isFinite(target)) return;
    const value = { n: 0 }, text = countText(element);
    gsap.to(value, { n: target, duration: 1.2, ease: OUT, onUpdate: () => text.write(pre + Math.round(value.n).toLocaleString("en-US").replace(/,/g, " ") + suf), onComplete: text.end });
  });
}

/** Table rows slide in from the left (the first 30). */
export function rowsIn(root: ParentNode, selector = "tbody tr") {
  if (reducedMotion()) return;
  const rows = [...root.querySelectorAll(selector)].slice(0, 30);
  if (rows.length) gsap.fromTo(rows, { x: -16, opacity: 0 }, { x: 0, opacity: 1, duration: .45, stagger: .04, delay: .3, ease: "power2.out", clearProps: "transform,opacity" });
}

/** Cards lift 4px under the mouse; returns the cleanup. */
export function hoverLift(root: ParentNode, selector = "[data-card]") {
  if (reducedMotion()) return () => undefined;
  const over = (event: Event) => { const card = (event.target as Element).closest?.(selector); if (card) gsap.to(card, { y: -4, duration: .3, ease: "power2.out" }); };
  const out = (event: Event) => { const card = (event.target as Element).closest?.(selector); if (card && !card.contains((event as MouseEvent).relatedTarget as Node)) gsap.to(card, { y: 0, duration: .3 }); };
  root.addEventListener("mouseover", over);
  root.addEventListener("mouseout", out);
  return () => { root.removeEventListener("mouseover", over); root.removeEventListener("mouseout", out); };
}
