"use client";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { gsap, reducedMotion } from "@/lib/motion";
import { parsePrice, usd } from "@/lib/seh-kirim/price";
import { toggleKirimAction } from "./actions";

/** A bottom toast outside React: it must outlive the row (with ?status=pending the row leaves after revalidation). */
function toast(text: string) {
  const box = document.createElement("div"), ok = document.createElement("i"), label = document.createElement("span");
  box.className = "bk-toast"; box.setAttribute("role", "status");
  ok.className = "bk-toast-ok"; ok.textContent = "✓"; label.textContent = text;
  box.append(ok, label); document.body.append(box);
  setTimeout(() => box.remove(), 2500);
}

/** chiqim: an IN row ("↑ Chiqim qildim", no buyer; `initial` = the UCS message's price). The row's Narx / Kimga / Summa / Kirim cells: a $ price (Summa = qty × price, live), an optional buyer (datalist #sk-buyers), "Kirim qildim" / "✓ dd.mm" (a label: who / when on hover) + "↺" (undo after a confirm).
 *  No price > 0 → the input goes red and shakes, nothing is sent. The ✓ and the buyer show at once; the counts follow on revalidation. */
export function KirimForm({ id, name, qty, price: saved, sum, buyer, done, title, chiqim, initial }: { id: string; name: string; qty: number; price: number | null; sum: number | null; buyer: string | null; done: string | null; title?: string; chiqim?: boolean; initial?: number | null }) {
  const form = useRef<HTMLFormElement>(null), box = useRef<HTMLLabelElement>(null), [pending, start] = useTransition(), [on, setOn] = useOptimistic(!!done);
  const [price, setPrice] = useState(initial ? String(initial) : ""), [who, setWho] = useState(""), [bad, setBad] = useState(false), typed = parsePrice(price);
  const live = typed === null ? null : Math.round(qty * typed * 100) / 100;
  const submit = (data: FormData) => {
    const kirim = !done;
    if (kirim && typed === null) {
      setBad(true); box.current?.querySelector("input")?.focus();
      if (box.current && !reducedMotion()) gsap.fromTo(box.current, { x: -8 }, { x: 0, duration: .5, ease: "elastic.out(1.2,.25)", clearProps: "transform" });
      return;
    }
    start(async () => {
      setOn(kirim);
      const row = form.current?.closest("tr");
      if (kirim && row && !reducedMotion()) gsap.fromTo(row, { backgroundColor: "rgba(215,243,74,.25)" }, { backgroundColor: "rgba(215,243,74,0)", duration: 1.2, ease: "power2.out", clearProps: "backgroundColor" });
      await toggleKirimAction(data);
      if (kirim) toast(`${name} — ${qty} ta × ${usd(typed)} = ${usd(live)}${who.trim() ? ` · ${who.trim()}` : ""}`);
    });
  };
  const formId = `kirim-${id}`;
  // The price and buyer inputs sit in their own cells and join the form through form={formId} (Enter submits it too).
  return <>
    <td data-label="Narx (1 dona)">
      {on ? <span className="sk-money">{usd(saved ?? typed)}</span>
        : <label ref={box} className={`sk-price${bad ? " bad" : ""}`}><span aria-hidden="true">$</span><input name="price" type="text" inputMode="decimal" placeholder="0.00" aria-label={`${name} — narx (1 dona)`} aria-invalid={bad || undefined} form={formId} value={price} onChange={event => { setPrice(event.target.value); setBad(false); }}/></label>}
    </td>
    <td data-label="Mijoz / izoh">
      {chiqim ? <span className="sk-muted">—</span> : on ? <span className="sk-buyer">{buyer ?? who.trim()}</span>
        : <input name="buyer" type="text" className="sk-buyer-in" list="sk-buyers" maxLength={120} placeholder="Kimga sotildi yoki izoh" aria-label={`${name} — mijoz / izoh`} form={formId} value={who} onChange={event => setWho(event.target.value)}/>}
    </td>
    <td data-label="Summa" className="r sk-money">{usd(on ? sum ?? live : live)}</td>
    <td data-label="Kirim" className="c">
      <form ref={form} id={formId} action={submit} noValidate>
        <input type="hidden" name="id" value={id}/><input type="hidden" name="on" value={done ? "0" : "1"}/>
        {on
          ? <><span className="sk-done" title={title}>{done ?? "✓"}</span>
            <button type="submit" className="sk-undo" disabled={pending} aria-label={`${name} — ${chiqim ? "chiqim" : "kirim"}ni bekor qilish`}
              onClick={event => { if (!confirm(`${name} ${chiqim ? "chiqim" : "kirim"}ini bekor qilasizmi? Hisobotdan ham o‘chadi.`)) event.preventDefault(); }}>↺</button></>
          : <button type="submit" className={`btn-g sk-btn${chiqim ? " sk-chiqim" : ""}`} disabled={pending}>{chiqim ? "↑ Chiqim qildim" : "Kirim qildim"}</button>}
      </form>
    </td>
  </>;
}
