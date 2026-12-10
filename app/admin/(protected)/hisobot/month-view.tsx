"use client";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BusyLabel, DownloadButton, PendingArea } from "@/components/admin/feedback";
import { usd } from "@/lib/seh-kirim/price";
import type { Side } from "@/lib/hisobot/core";
import { addRow, createMonth, deleteRow, moveRow, updateRow } from "./actions";

type Row = { id: string; side: Side; position: number; dateText: string | null; name: string; qty: number | null; price: number | null; total: number; note: string | null; isSection: boolean };
const LATER = "Bu keyingi oylarning astatkasini o‘zgartiradi.";
const money = (value: number | null) => value === null ? "" : usd(value);
const num = (text: string) => text.trim() === "" ? null : Number(text.replace(/\s/g, "").replace(",", "."));

/** "📒 Oylik": month picker, the 4 cards (server), KIRIM | CHIQIM side by side in Excel order. Click a row → inline edit; drag → moveRow. */
export function MonthView({ month, picker, newYm, rows, astatkaId, hasLater, labels, cards, totals }: {
  month: { id: string; ym: string } | null; picker: Array<{ ym: string; label: string }>; newYm: string; rows: Row[]; astatkaId: string | null; hasLater: boolean;
  labels: { month: string; next: string } | null; cards?: ReactNode; totals?: { kirim: number; chiqim: number };
}) {
  const router = useRouter(), [pending, start] = useTransition();
  const [text, setText] = useState(""), [editing, setEditing] = useState<string | null>(null), [fresh, setFresh] = useState<string | null>(null), [drag, setDrag] = useState<string | null>(null), [toast, setToast] = useState("");
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 2500); return () => clearTimeout(timer); }, [toast]);
  const at = picker.findIndex(item => item.ym === month?.ym), go = (ym: string) => router.push(`/admin/hisobot?ym=${ym}`);
  const newMonth = () => start(async () => { const created = await createMonth(newYm); if (created) go(created.ym); else setToast(`${newYm} allaqachon bor`); });
  const add = (side: Side, isSection: boolean) => month && start(async () => { const row = await addRow(month.id, side, isSection); if (row) { setEditing(row.id); setFresh(row.id); } });
  const searchAll = () => text.trim() && month && router.push(`/admin/hisobot?ym=${month.ym}&q=${encodeURIComponent(text.trim())}`);
  const drop = (target: Row) => {
    const moving = rows.find(row => row.id === drag);
    setDrag(null);
    if (!moving || moving.id === target.id || moving.side !== target.side) return;
    // Always before the target: its index in the side without the moving row and the ASTATKA row (moveRow's list).
    const index = rows.filter(row => row.side === target.side && row.id !== moving.id && row.id !== astatkaId).findIndex(row => row.id === target.id);
    start(async () => { await moveRow(moving.id, index); });
  };

  const bar = <nav className="hb-bar" aria-label="Oy">
    <button type="button" className="btn-ghost" disabled={at <= 0} onClick={() => go(picker[at - 1].ym)} aria-label="Oldingi oy">◀</button>
    <select className="hb-month" value={month?.ym ?? ""} onChange={event => event.target.value === "new" ? newMonth() : go(event.target.value)} aria-label="Oy">
      {!month && <option value="">—</option>}
      {picker.map(item => <option key={item.ym} value={item.ym}>{item.label}</option>)}
      <option value="new">+ Yangi oy ({newYm})</option>
    </select>
    <button type="button" className="btn-ghost" disabled={at < 0 || at >= picker.length - 1} onClick={() => go(picker[at + 1].ym)} aria-label="Keyingi oy">▶</button>
    {month && <>
      <label className="hb-search"><input type="search" value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === "Enter") searchAll(); }} placeholder="🔍 Shu oyda qidirish…" aria-label="Shu oyda qidirish"/></label>
      <button type="button" className="btn-ghost" disabled={!text.trim()} onClick={searchAll}>Barcha oylarda</button>
      <DownloadButton href={`/admin/hisobot/export?ym=${month.ym}`} className="btn-ghost" label="📥 Excel" fallbackName={`hisobot-${month.ym}.xlsx`}/>
      <button type="button" className="btn-g" disabled={pending} onClick={() => add("KIRIM", false)}>+ Kirim</button>
      <button type="button" className="btn-g hb-red" disabled={pending} onClick={() => add("CHIQIM", false)}>− Chiqim</button>
    </>}
  </nav>;
  if (!month || !labels || !totals) return <>{bar}<p className="hb-panel hb-empty">Hali oy yo‘q — ⚙ Sozlamalar’dan Excel JSON yuklang yoki “+ Yangi oy”.</p></>;

  const query = text.trim().toLowerCase();
  const column = (side: Side) => {
    const list = rows.filter(row => row.side === side && row.id !== astatkaId && (!query || `${row.dateText ?? ""} ${row.name} ${row.note ?? ""}`.toLowerCase().includes(query)));
    return <section className={`hb-panel hb-side ${side === "KIRIM" ? "kirim" : "chiqim"}`}>
      <header className="hb-side-head"><h2>{side === "KIRIM" ? "📥 KIRIM" : "📤 CHIQIM"}</h2><button type="button" className="hb-link" disabled={pending} onClick={() => add(side, true)}>+ Bo‘lim</button></header>
      <div className="hb-wrap"><table className="hb-table hb-rows">
        <thead><tr><th>Sana</th><th>{side === "KIRIM" ? "Kirim" : "Chiqim"}</th><th className="r">dona</th><th className="r">narx</th><th className="r">Jami</th></tr></thead>
        <tbody>
          {list.map(row => row.id === editing
            ? <EditRow key={row.id} row={row} hasLater={hasLater} onDone={message => {
              setEditing(null); setFresh(null);
              if (message) setToast(message);
              // "Bekor" / Escape on a row just added and never filled: it is removed again.
              else if (row.id === fresh && !row.name && !row.total && row.qty === null && row.price === null && !row.dateText && !row.note) start(async () => { await deleteRow(row.id); });
            }}/>
            : <tr key={row.id} id={`r-${row.id}`} className={`${row.isSection ? "hb-sec" : ""}${drag === row.id ? " hb-drag" : ""}`} draggable onDragStart={() => setDrag(row.id)} onDragEnd={() => setDrag(null)}
              onDragOver={event => event.preventDefault()} onDrop={() => drop(row)} onClick={() => setEditing(row.id)} tabIndex={0} onKeyDown={event => { if (event.key === "Enter") setEditing(row.id); }} title="Bosib tahrirlash · sudrab joyini o‘zgartirish">
              {row.isSection ? <td colSpan={4}>{row.name || "(bo‘lim)"}</td> : <>
                <td className="hb-date">{row.dateText}</td>
                <td>{row.name || <span className="hb-dim">(bo‘sh)</span>}{row.note && <small className="hb-note">{row.note}</small>}</td>
                <td className="r">{row.qty?.toLocaleString("ru-RU", { maximumFractionDigits: 3 })}</td>
                <td className="r hb-money">{money(row.price)}</td>
              </>}
              <td className="r hb-money">{row.isSection && !row.total ? "" : money(row.total)}</td>
            </tr>)}
          {!list.length && <tr><td colSpan={5} className="hb-empty">{query ? "Topilmadi." : "Qator yo‘q."}</td></tr>}
        </tbody>
      </table></div>
      <p className="hb-foot"><span>{side === "KIRIM" ? "Jami kirim (astatka bilan)" : "Jami chiqim"}</span><b>{usd(side === "KIRIM" ? totals.kirim : totals.chiqim)}</b></p>
    </section>;
  };

  return <>
    {bar}
    {cards}
    {hasLater && <p className="hb-warn">⚠ {labels.month} — oxirgi oy emas. Qator o‘zgarsa keyingi oylarning ASTATKA’si ham o‘zgaradi.</p>}
    <PendingArea pending={pending}><div className="hb-cols">{column("KIRIM")}{column("CHIQIM")}</div></PendingArea>
    {toast && <div className="bk-toast" role="status"><i className="bk-toast-ok">✓</i><span>{toast}</span></div>}
  </>;
}

/** The row in place: Sana · Nomi (+ izoh) · dona · narx · Jami (dona × narx when both are filled). */
function EditRow({ row, hasLater, onDone }: { row: Row; hasLater: boolean; onDone: (message?: string) => void }) {
  const [form, setForm] = useState({ dateText: row.dateText ?? "", name: row.name, qty: row.qty?.toString() ?? "", price: row.price?.toString() ?? "", total: String(row.total), note: row.note ?? "" });
  const [pending, start] = useTransition(), [error, setError] = useState("");
  const qty = num(form.qty), price = num(form.price), auto = qty !== null && price !== null && Number.isFinite(qty * price) ? Math.round(qty * price * 10_000) / 10_000 : null;
  const field = (key: keyof typeof form, label: string, extra?: object) => <input value={key === "total" && auto !== null ? String(auto) : form[key]} readOnly={key === "total" && auto !== null}
    onChange={event => setForm({ ...form, [key]: event.target.value })} aria-label={label} placeholder={label} {...extra}/>;
  const save = () => {
    if (hasLater && !confirm(`${LATER} Saqlansinmi?`)) return;
    start(async () => {
      const result = await updateRow(row.id, { ...form, total: auto ?? form.total });
      if (result.ok) onDone("Saqlandi"); else setError(result.error);
    });
  };
  const remove = () => {
    if (!confirm(`“${row.name || "bo‘sh qator"}” o‘chirilsinmi?${hasLater ? `\n${LATER}` : ""}`)) return;
    start(async () => { await deleteRow(row.id); onDone("O‘chirildi"); });
  };
  return <tr className="hb-edit" onKeyDown={event => { if (event.key === "Escape") onDone(); if (event.key === "Enter" && event.target instanceof HTMLInputElement && !pending) save(); }}>
    <td>{field("dateText", "Sana", { size: 8 })}</td>
    <td>{field("name", row.isSection ? "Bo‘lim nomi" : "Nomi", { autoFocus: true })}{field("note", "Izoh")}
      <span className="hb-edit-btns">
        <button type="button" className="btn-g" disabled={pending} onClick={save}><BusyLabel busy={pending}>Saqlash</BusyLabel></button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => onDone()}>Bekor</button>
        <button type="button" className="btn-ghost hb-del" disabled={pending} onClick={remove}>🗑</button>
        {error && <span className="hb-error" role="alert">{error}</span>}
      </span>
    </td>
    <td>{field("qty", "dona", { inputMode: "decimal", size: 5 })}</td>
    <td>{field("price", "narx", { inputMode: "decimal", size: 7 })}</td>
    <td>{field("total", "Jami", { inputMode: "decimal", size: 8 })}</td>
  </tr>;
}
