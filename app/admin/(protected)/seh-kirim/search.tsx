"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** "🔍 Qidirish…": ?q= in the URL 300 ms after typing stops; ✕ clears it. `base` is the page URL without q. */
export function SehSearch({ value, base }: { value: string; base: string }) {
  const router = useRouter(), [text, setText] = useState(value);
  useEffect(() => {
    if (text.trim() === value) return;
    const timer = setTimeout(() => router.replace(text.trim() ? `${base}&q=${encodeURIComponent(text.trim())}` : base), 300);
    return () => clearTimeout(timer);
  }, [text, value, base, router]);
  return <label className="sk-search">
    <input type="search" value={text} onChange={event => setText(event.target.value)} placeholder="🔍 Qidirish…" aria-label="Qidirish"/>
    {text && <button type="button" onClick={() => setText("")} aria-label="Qidiruvni tozalash">✕</button>}
  </label>;
}
