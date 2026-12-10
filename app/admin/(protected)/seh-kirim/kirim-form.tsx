"use client";
import { useOptimistic, useRef, useTransition } from "react";
import { gsap, reducedMotion } from "@/lib/motion";
import { toggleKirimAction } from "./actions";

/** A bottom toast outside React: it must outlive the row (with ?status=pending the row leaves after revalidation). */
function toast(text: string) {
  const box = document.createElement("div"), ok = document.createElement("i"), label = document.createElement("span");
  box.className = "bk-toast"; box.setAttribute("role", "status");
  ok.className = "bk-toast-ok"; ok.textContent = "✓"; label.textContent = text;
  box.append(ok, label); document.body.append(box);
  setTimeout(() => box.remove(), 2500);
}

/** "Kirim qildim" / "✓ dd.mm" (click = undo). The ✓ shows at once; the counts follow when the action revalidates. */
export function KirimForm({ id, name, done, title }: { id: string; name: string; done: string | null; title?: string }) {
  const form = useRef<HTMLFormElement>(null), [pending, start] = useTransition(), [on, setOn] = useOptimistic(!!done);
  const submit = (data: FormData) => start(async () => {
    const kirim = !done;
    setOn(kirim);
    const row = form.current?.closest("tr");
    if (kirim && row && !reducedMotion()) gsap.fromTo(row, { backgroundColor: "rgba(215,243,74,.25)" }, { backgroundColor: "rgba(215,243,74,0)", duration: 1.2, ease: "power2.out", clearProps: "backgroundColor" });
    await toggleKirimAction(data);
    if (kirim) toast(`${name} — kirim qilindi`);
  });
  return <form ref={form} action={submit}>
    <input type="hidden" name="id" value={id}/><input type="hidden" name="on" value={done ? "0" : "1"}/>
    {on
      ? <button type="submit" className="sk-done" title={title} disabled={pending}>{done ?? "✓"}</button>
      : <button type="submit" className="btn-g sk-btn" disabled={pending}>Kirim qildim</button>}
  </form>;
}
