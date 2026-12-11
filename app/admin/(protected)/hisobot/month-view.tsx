"use client";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BusyLabel, DownloadButton, PendingArea } from "@/components/admin/feedback";
import { usd } from "@/lib/seh-kirim/price";
import type { Side } from "@/lib/hisobot/core";
import { bossRow, dateText, hideEmptySections } from "@/lib/hisobot/live";
import { askSection, NEW_SECTION } from "./oy-yopish-client";
import { addQuick, addRow, createMonth, deleteRow, moveRow, reopenMonth, setBuyer, updateRow } from "./actions";

type Row = {
  id: string; side: Side; position: number; dateText: string | null; name: string; qty: number | null; price: number | null; total: number; note: string | null; isSection: boolean;
  source?: string | null; movedFrom?: string | null; sehItemId?: string | null; groupDate?: Date | null; kirimAt?: Date | null; buyer?: string | null; late?: boolean;
  lastEdit?: { oldTotal: number; newTotal: number; at: Date; by: string } | null;
};
type Month = { id: string; ym: string; closed: boolean; closedBy: string | null };
const LATER = "Bu keyingi oylarning astatkasini o‘zgartiradi.";
const CLOSED = "Oy yopilgan — keyingi oylar astatkasi o‘zgaradi.";
const MONTHS_FROM = ["Yanvardan", "Fevraldan", "Martdan", "Apreldan", "Maydan", "Iyundan", "Iyuldan", "Avgustdan", "Sentabrdan", "Oktabrdan", "Noyabrdan", "Dekabrdan"];
const money = (value: number | null) => value === null ? "" : usd(value);
const num = (text: string) => text.trim() === "" ? null : Number(text.replace(/\s/g, "").replace(",", "."));
const day = (date: Date) => dateText(new Date(date)).slice(0, 5);

/** "📒 Oylik": month picker, the 4 cards (server), KIRIM | CHIQIM side by side in Excel order. Click a row → inline edit; drag → moveRow.
 *  boss: the Excel's columns only (bossRow), read-only. A closed month: amounts only, no add / delete / move until "Qayta ochish". */
export function MonthView({ month, picker, newYm, rows, astatkaId, hasLater, labels, cards, banner, totals, boss, tarix, sections }: {
  sections: Record<Side, string[]>;
  month: Month | null; picker: Array<{ ym: string; label: string }>; newYm: string; rows: Row[]; astatkaId: string | null; hasLater: boolean;
  labels: { month: string; next: string } | null; cards?: ReactNode; banner?: ReactNode; totals?: { kirim: number; chiqim: number }; boss: boolean; tarix?: boolean;
}) {
  const router = useRouter(), [pending, start] = useTransition();
  const [text, setText] = useState(""), [editing, setEditing] = useState<string | null>(null), [fresh, setFresh] = useState<string | null>(null), [drag, setDrag] = useState<string | null>(null), [toast, setToast] = useState("");
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 2500); return () => clearTimeout(timer); }, [toast]);
  const mode = boss ? "&mode=boss" : "", closed = !!month?.closed, editable = !boss, open = editable && !closed;
  const at = picker.findIndex(item => item.ym === month?.ym), go = (ym: string) => router.push(`/admin/hisobot?ym=${ym}${mode}`);
  const newMonth = () => start(async () => { const created = await createMonth(newYm); if (created) go(created.ym); else setToast(`${newYm} allaqachon bor`); });
  const add = (side: Side, isSection: boolean) => month && start(async () => { const row = await addRow(month.id, side, isSection); if (row) { setEditing(row.id); setFresh(row.id); } });
  // "+ Bo'lim": a header from Sozlamalar → Bo'limlar (or a new one), opened for editing so an empty CHIQIM header stays visible.
  const addHeader = async (side: Side, value: string) => {
    const name = value === NEW_SECTION ? await askSection(side) : value;
    if (name && month) start(async () => { const row = await addRow(month.id, side, true, undefined, name); if (row) setEditing(row.id); });
  };
  const searchAll = () => text.trim() && month && router.push(`/admin/hisobot?ym=${month.ym}${mode}&q=${encodeURIComponent(text.trim())}`);
  const reopen = () => {
    const reason = month && prompt(`${labels?.month} qayta ochilsin — sababi:`);
    if (month && reason) start(async () => { const result = await reopenMonth(month.ym, reason); setToast(result.ok ? "Oy qayta ochildi" : result.error); });
  };
  const buyer = (row: Row) => {
    const value = row.sehItemId && prompt(`“${row.name}” — kimga?`, row.buyer ?? "");
    if (row.sehItemId && value !== null && value !== undefined) start(async () => { await setBuyer(row.sehItemId!, value); });
  };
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
      {!boss && <option value="new">+ Yangi oy ({newYm})</option>}
    </select>
    <button type="button" className="btn-ghost" disabled={at < 0 || at >= picker.length - 1} onClick={() => go(picker[at + 1].ym)} aria-label="Keyingi oy">▶</button>
    {month && <>
      {closed ? <span className="pill pill-gold" title={month.closedBy ? `Yopgan: ${month.closedBy}` : undefined}>🔒 yopilgan</span> : <span className="pill pill-ok">● ochiq oy</span>}
      {closed && editable && <button type="button" className="btn-ghost" disabled={pending} onClick={reopen}>Oyni qayta ochish</button>}
      <label className="hb-search"><input type="search" value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === "Enter") searchAll(); }} placeholder="🔍 Shu oyda qidirish…" aria-label="Shu oyda qidirish"/></label>
      <button type="button" className="btn-ghost" disabled={!text.trim()} onClick={searchAll}>Barcha oylarda</button>
      {!boss && <Link className="btn-ghost" href={`/admin/hisobot?ym=${month.ym}${tarix ? "" : "&tarix=1"}`} aria-pressed={!!tarix} scroll={false}>🕘 Tarix</Link>}
      <DownloadButton href={`/admin/hisobot/export?ym=${month.ym}${boss ? "&view=boss" : ""}`} className="btn-ghost" label="📥 Excel" fallbackName={`hisobot-${month.ym}${boss ? "-boss" : ""}.xlsx`}/>
      {open && <>
        <button type="button" className="btn-g" disabled={pending} onClick={() => add("KIRIM", false)}>+ Kirim</button>
        <button type="button" className="btn-g hb-red" disabled={pending} onClick={() => add("CHIQIM", false)}>− Chiqim</button>
      </>}
    </>}
  </nav>;
  if (!month || !labels || !totals) return <>{bar}<p className="hb-panel hb-empty">Hali oy yo‘q — ⚙ Sozlamalar’dan Excel JSON yuklang yoki “+ Yangi oy”.</p></>;

  const query = text.trim().toLowerCase();
  const column = (side: Side) => {
    const found = rows.filter(row => row.side === side && row.id !== astatkaId && (!query || `${row.dateText ?? ""} ${row.name} ${row.note ?? ""}`.toLowerCase().includes(query)));
    const list = side === "CHIQIM" ? hideEmptySections(found, editing) : found;
    const kimga = !boss && side === "KIRIM", cols = kimga ? 6 : 5;
    return <section className={`hb-panel hb-side ${side === "KIRIM" ? "kirim" : "chiqim"}`}>
      <header className="hb-side-head"><h2>{side === "KIRIM" ? "📥 KIRIM" : "📤 CHIQIM"}</h2>
        {open ? <select className="hb-link" value="" disabled={pending} aria-label={`${side === "KIRIM" ? "Kirim" : "Chiqim"}: bo‘lim qo‘shish`} onChange={event => void addHeader(side, event.target.value)}>
          <option value="">+ Bo‘lim</option>{sections[side].map(name => <option key={name} value={name}>{name}</option>)}<option value={NEW_SECTION}>+ Yangi bo‘lim…</option>
        </select>
          : <small className="hb-dim">{side === "KIRIM" ? "sana = guruh sanasi · tartib = guruh tartibi" : "kunlik yoziladi"}</small>}</header>
      <div className="hb-wrap"><table className={`hb-table hb-rows${boss ? " hb-ro" : ""}`}>
        <thead><tr><th>Sana</th><th>{side === "KIRIM" ? "Kirim" : "Chiqim"}</th>{kimga && <th>Kimga</th>}<th className="r">dona</th><th className="r">narx</th><th className="r">Jami</th></tr></thead>
        <tbody>
          {list.map(full => {
            if (boss) {
              const row = bossRow(full);
              return <tr key={full.id} id={`r-${full.id}`} className={row.isSection ? "hb-sec" : ""}>
                {row.isSection ? <td colSpan={4}>{row.name}</td> : <><td className="hb-date">{row.dateText}</td><td>{row.name}</td><td className="r">{row.qty?.toLocaleString("ru-RU", { maximumFractionDigits: 3 })}</td><td className="r hb-money">{money(row.price)}</td></>}
                <td className="r hb-money">{row.isSection && !row.total ? "" : money(row.total)}</td>
              </tr>;
            }
            const row = full, seh = (row.source === "SEH" || row.source === "UCS") && row.kirimAt;
            if (row.id === editing) return <EditRow key={row.id} row={row} kimga={kimga} hasLater={hasLater} closed={closed} onDone={message => {
              setEditing(null); setFresh(null);
              if (message) setToast(message);
              // "Bekor" / Escape on a row just added and never filled: it is removed again.
              else if (row.id === fresh && !row.name && !row.total && row.qty === null && row.price === null && !row.dateText && !row.note) start(async () => { await deleteRow(row.id); });
            }}/>;
            return <tr key={row.id} id={`r-${row.id}`} className={`${row.isSection ? "hb-sec" : ""}${drag === row.id ? " hb-drag" : ""}`} draggable={open} onDragStart={() => setDrag(row.id)} onDragEnd={() => setDrag(null)}
              onDragOver={event => event.preventDefault()} onDrop={() => drop(row)} onClick={() => setEditing(row.id)} tabIndex={0} onKeyDown={event => { if (event.key === "Enter") setEditing(row.id); }} title={open ? "Bosib tahrirlash · sudrab joyini o‘zgartirish" : "Bosib summani tahrirlash"}>
              {row.isSection ? <td colSpan={cols - 1}>{row.name || "(bo‘lim)"}</td> : <>
                <td className="hb-date">{row.dateText}</td>
                <td>{row.name || <span className="hb-dim">(bo‘sh)</span>}
                  {seh && (row.late && row.groupDate
                    ? <span className="pill pill-gold hb-mark" title="Kech kirim qilingan, guruh sanasida turibdi">kirim {day(row.kirimAt!)} · guruh {day(row.groupDate)}</span>
                    : <span className={`pill hb-mark ${row.source === "UCS" ? "hb-ucs" : "pill-ok"}`}>{row.source === "SEH" ? "Seh" : "UCS"} ✓ {day(row.kirimAt!)}</span>)}
                  {row.lastEdit && <span className="pill hb-mark hb-edited" title={`${row.lastEdit.by} · ${new Date(row.lastEdit.at).toLocaleString("ru-RU")} — 🕘 Tarix’da`}>✎ {usd(row.lastEdit.oldTotal)}→{usd(row.lastEdit.newTotal)}</span>}
                  {row.movedFrom && <span className="pill pill-wait hb-mark">⟵ {MONTHS_FROM[Number(row.movedFrom.slice(5)) - 1]}</span>}
                  {row.note && <small className="hb-note">{row.note}</small>}</td>
                {kimga && <td>{row.sehItemId && row.kirimAt ? <button type="button" className={`pill hb-buyer${row.buyer ? "" : " hb-dim"}`} disabled={pending} onClick={event => { event.stopPropagation(); buyer(row); }}>{row.buyer ?? "+ kimga"}</button> : null}</td>}
                <td className="r">{row.qty?.toLocaleString("ru-RU", { maximumFractionDigits: 3 })}</td>
                <td className="r hb-money">{money(row.price)}</td>
              </>}
              <td className="r hb-money">{row.isSection && !row.total ? "" : money(row.total)}</td>
            </tr>;
          })}
          {!list.length && <tr><td colSpan={cols} className="hb-empty">{query ? "Topilmadi." : "Qator yo‘q."}</td></tr>}
        </tbody>
      </table></div>
      <p className="hb-foot"><span>{side === "KIRIM" ? "Jami kirim (astatka bilan)" : "Jami chiqim"}</span><b>{usd(side === "KIRIM" ? totals.kirim : totals.chiqim)}</b></p>
    </section>;
  };

  return <>
    {bar}
    {cards}
    {banner}
    {open && <QuickAdd ym={month.ym} lists={sections} onDone={setToast}/>}
    {closed && editable && <p className="hb-warn">🔒 {labels.month} yopilgan: faqat summalar (dona / narx / jami) tuzatiladi — keyingi oylar astatkasi o‘zgaradi. Qo‘shish / o‘chirish — “Oyni qayta ochish”dan keyin.</p>}
    {!closed && hasLater && editable && <p className="hb-warn">⚠ {labels.month} — oxirgi oy emas. Qator o‘zgarsa keyingi oylarning ASTATKA’si ham o‘zgaradi.</p>}
    <PendingArea pending={pending}><div className="hb-cols">{column("KIRIM")}{column("CHIQIM")}</div></PendingArea>
    {!boss && <div className="hb-legend">
      <p><b>Seh ✓ / UCS ✓</b> — guruhdan “Kirim qildim” bosilganda o‘zi tushadi. Sariq belgi: kech kirim qilingan, lekin guruh sanasida turibdi.</p>
      <p><b>✎ eski→yangi</b> — summa tuzatilgan; kim, qachon — 🕘 Tarix’da. Summa istalgan vaqt tuzatiladi.</p>
      <p><b>Boss ko‘rinishi</b> — “Kimga”, kirim sanasi va belgilar yashiriladi: faqat sana · nomi · dona · narx · jami — Excel’dagidek.</p>
    </div>}
    {toast && <div className="bk-toast" role="status"><i className="bk-toast-ok">✓</i><span>{toast}</span></div>}
  </>;
}

/** Quick entry: sana (today) · Kirim/Chiqim · nomi · dona · narx $ · bo'lim (last one per side remembered) · Qo'shish (Enter). */
function QuickAdd({ ym, lists, onDone }: { ym: string; lists: Record<Side, string[]>; onDone: (message: string) => void }) {
  const [side, setSide] = useState<Side>("CHIQIM"), [pending, start] = useTransition(), [error, setError] = useState(""), [added, setAdded] = useState<string[]>([]);
  const sections = [...new Set([...lists[side], ...added.filter(item => item.startsWith(`${side}:`)).map(item => item.slice(side.length + 1))])];
  // "+ Yangi bo'lim…": added to the list, then chosen once the option is rendered.
  const addNew = (select: HTMLSelectElement) => { select.value = ""; void askSection(side).then(name => { if (name) { setAdded(list => [...list, `${side}:${name}`]); requestAnimationFrame(() => { select.value = name; }); } }); };
  const storeKey = `hb-quick-section-${side}`;
  const [today] = useState(() => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10)); // Tashkent
  const submit = (form: HTMLFormElement) => {
    const data = new FormData(form), date = String(data.get("sana") ?? ""), section = String(data.get("bolim") ?? "");
    localStorage.setItem(storeKey, section);
    start(async () => {
      const result = await addQuick(ym, { side, dateText: date ? `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(2, 4)}` : null, name: String(data.get("nomi") ?? ""), qty: String(data.get("dona") ?? ""), price: String(data.get("narx") ?? ""), section: section || null });
      if (!result.ok) { setError(result.error); return; }
      setError("");
      for (const name of ["nomi", "dona", "narx"]) (form.elements.namedItem(name) as HTMLInputElement).value = "";
      (form.elements.namedItem("nomi") as HTMLInputElement).focus();
      onDone("Qo‘shildi");
    });
  };
  return <form className="hb-quick" onSubmit={event => { event.preventDefault(); submit(event.currentTarget); }}>
    <input type="date" name="sana" defaultValue={today} aria-label="Sana"/>
    <select value={side} onChange={event => setSide(event.target.value as Side)} aria-label="Kirim yoki chiqim" className={side === "KIRIM" ? "kirim" : "chiqim"}>
      <option value="KIRIM">+ Kirim</option><option value="CHIQIM">− Chiqim</option>
    </select>
    <input name="nomi" required maxLength={300} placeholder="Nomi (masalan: Ikromjon oylik)" aria-label="Nomi" className="hb-quick-name"/>
    <input name="dona" inputMode="decimal" placeholder="dona" aria-label="dona" size={5}/>
    <input name="narx" inputMode="decimal" required placeholder="narx $" aria-label="narx $" size={7}/>
    {/* key: a new side → a new select, its last section restored from localStorage */}
    <select key={side} name="bolim" defaultValue="" aria-label="Bo‘lim" onChange={event => event.target.value === NEW_SECTION && addNew(event.target)} ref={element => { const saved = element && localStorage.getItem(storeKey); if (element && saved && sections.includes(saved) && !element.dataset.restored) { element.value = saved; element.dataset.restored = "1"; } }}>
      <option value="">Bo‘lim: —</option>
      {sections.map(name => <option key={name} value={name}>Bo‘lim: {name}</option>)}
      <option value={NEW_SECTION}>+ Yangi bo‘lim…</option>
    </select>
    <button type="submit" className="btn-g" disabled={pending}><BusyLabel busy={pending}>Qo‘shish ↵</BusyLabel></button>
    {error && <span className="hb-error" role="alert">{error}</span>}
  </form>;
}

/** The row in place: Sana · Nomi (+ izoh) · dona · narx · Jami (dona × narx when both are filled). A closed month: amounts only. */
function EditRow({ row, kimga, hasLater, closed, onDone }: { row: Row; kimga: boolean; hasLater: boolean; closed: boolean; onDone: (message?: string) => void }) {
  const [form, setForm] = useState({ dateText: row.dateText ?? "", name: row.name, qty: row.qty?.toString() ?? "", price: row.price?.toString() ?? "", total: String(row.total), note: row.note ?? "" });
  const [pending, start] = useTransition(), [error, setError] = useState("");
  const qty = num(form.qty), price = num(form.price), auto = qty !== null && price !== null && Number.isFinite(qty * price) ? Math.round(qty * price * 10_000) / 10_000 : null;
  const field = (key: keyof typeof form, label: string, extra?: object) => <input value={key === "total" && auto !== null ? String(auto) : form[key]} readOnly={(key === "total" && auto !== null) || (closed && ["dateText", "name", "note"].includes(key))}
    onChange={event => setForm({ ...form, [key]: event.target.value })} aria-label={label} placeholder={label} {...extra}/>;
  const save = () => {
    if ((closed || hasLater) && !confirm(`${closed ? CLOSED : LATER} Saqlansinmi?`)) return;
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
    <td>{field("name", row.isSection ? "Bo‘lim nomi" : "Nomi", { autoFocus: !closed })}{field("note", "Izoh")}
      <span className="hb-edit-btns">
        <button type="button" className="btn-g" disabled={pending} onClick={save}><BusyLabel busy={pending}>Saqlash</BusyLabel></button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => onDone()}>Bekor</button>
        {!closed && !row.sehItemId && <button type="button" className="btn-ghost hb-del" disabled={pending} onClick={remove} aria-label="O‘chirish">🗑</button>}
        {error && <span className="hb-error" role="alert">{error}</span>}
      </span>
    </td>
    {kimga && <td/>}
    <td>{field("qty", "dona", { inputMode: "decimal", size: 5, autoFocus: closed })}</td>
    <td>{field("price", "narx", { inputMode: "decimal", size: 7 })}</td>
    <td>{field("total", "Jami", { inputMode: "decimal", size: 8 })}</td>
  </tr>;
}
