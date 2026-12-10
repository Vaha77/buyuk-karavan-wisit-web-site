"use client";
import { useEffect, useRef } from "react";
import { countUp, hoverLift, pageEnter, rowsIn } from "@/lib/motion";

/** Put once at the end of a page: when the real content mounts (after loading.tsx) its heading, cards, numbers and rows enter. */
export function PageMotion() {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = mark.current?.parentElement;
    if (!root) return;
    pageEnter(root); countUp(root); rowsIn(root);
    return hoverLift(root);
  }, []);
  return <span ref={mark} hidden/>;
}
