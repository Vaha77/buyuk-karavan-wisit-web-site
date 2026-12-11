"use client";
// "Oy yopish" interactivity (oy-yopish.tsx): issue status, buyer, close / reopen; the "💵 Naqd chiqim" cards (naqd.tsx) and the
// Sozlamalar kassa rules. Every change is a server action; revalidatePath refreshes the page.
import { useState, useTransition } from "react";
import { BusyLabel } from "@/components/admin/feedback";
import { formatCount } from "@/components/ui/aurora";
import { naqdDefault, type Currency } from "@/lib/hisobot/kassa";
import { dateText, type IssueStatus, type KassaCheck } from "@/lib/hisobot/live";
import { closeMonth, decideNaqd, reconfirmKassa, reopenMonth, setBuyer, setIssue, setKassaRule, setMonthRate } from "./actions";

const OTHER = "\u0000other";
const ISSUE: Record<IssueStatus, string> = { SAVOL: "Savol berildi", JAVOB_YOQ: "Javob yo‘q", QAYTARILDI: "Qaytarildi sehga", TOPILMADI: "Topilmadi", KIRIM: "Kirim qildim" };
const TONE: Record<IssueStatus, string> = { SAVOL: "warn", JAVOB_YOQ: "red", QAYTARILDI: "lime", TOPILMADI: "red", KIRIM: "lime" };

/** A pending item's status (+ "Javob yo'q · N kun") and note → setIssue. */
export function IssueCell({ id, status, note, days }: { id: string; status: string | null; note: string | null; days: number | null }) {
  const [pending, start] = useTransition(), current = status as IssueStatus | null;
  const save = (next: string, text: string | null) => next && start(async () => { await setIssue(id, next as IssueStatus, text); });
  return <div className="oy-issue">
    {current && ISSUE[current] && <span className={`oy-pill ${TONE[current]}`}>{ISSUE[current]}{current === "JAVOB_YOQ" && days !== null ? ` · ${days} kun` : ""}</span>}
    <select className="hb-select" value={current ?? ""} disabled={pending} aria-label="Holat" onChange={event => save(event.target.value, note)}>
      <option value="" disabled>Holat…</option>
      {(Object.keys(ISSUE) as IssueStatus[]).map(key => <option key={key} value={key}>{ISSUE[key]}</option>)}
    </select>
    <input key={note ?? ""} className="oy-input" defaultValue={note ?? ""} placeholder="Izoh" maxLength={300} disabled={pending || !current} aria-label="Izoh"
      onBlur={event => { if (current && event.target.value.trim() !== (note ?? "")) save(current, event.target.value); }}/>
  </div>;
}

/** "Kimga / izoh" of a kirim'd item without a buyer → setBuyer (blur or Enter). */
export function BuyerInput({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return <input className="oy-input" placeholder="Kimga / izoh" maxLength={120} disabled={pending} aria-label="Kimga"
    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
    onBlur={event => { const value = event.target.value.trim(); if (value) start(async () => { await setBuyer(id, value); }); }}/>;
}

/** "🔒 Oyni yopish" (only when canClose is ok) / "Oyni qayta ochish" (reason asked). */
export function CloseMonth({ ym, closed, ok }: { ym: string; closed: boolean; ok: boolean }) {
  const [pending, start] = useTransition(), [error, setError] = useState("");
  const run = () => {
    if (closed) {
      const reason = window.prompt("Qayta ochish sababi:");
      if (reason === null) return;
      start(async () => { const result = await reopenMonth(ym, reason); setError(result.ok ? "" : result.error); });
    } else if (window.confirm("Oyni yopasizmi? Hisobot qulflanadi.")) start(async () => { const result = await closeMonth(ym); setError(result.ok ? "" : result.reasons.join(" · ")); });
  };
  return <>
    <button type="button" className={closed ? "btn-ghost" : "btn-g"} disabled={pending || (!closed && !ok)} onClick={run}>
      <BusyLabel busy={pending}>{closed ? "🔓 Oyni qayta ochish" : "🔒 Oyni yopish"}</BusyLabel></button>
    {error && <span className="hb-error" role="alert">{error}</span>}
  </>;
}

type View = { entryId: string; occurredAt: Date | null; note: string; category: string | null; categoryId: string | null; amount: number; currency: Currency; include: boolean | null; section: string | null; usd: number | null; auto: boolean; rowId: string | null; status: KassaCheck["status"] };
type Filter = "pending" | "done" | "all";
const FILTERS: Array<[Filter, string, (view: View) => boolean]> = [
  ["pending", "⏳ Kutyapti", view => view.status === "pending"], ["done", "✓ Hisobotda", view => !!view.rowId], ["all", "Hammasi", () => true],
];
const money = (value: number) => formatCount(value);

/** "💵 Naqd chiqim": one card per kassa chiqim — "✓ Hisobotga" writes the CHIQIM row at once (no second step), "✗ Meniki emas",
 *  "↺ qaytarish"; a section change moves a written row; "⚙ Qoida" makes the category's choice standing (HisobotKassaRule). */
export function NaqdList({ ym, rate, closed, sections, views, rules }: { ym: string; rate: number | null; closed: boolean; sections: { main: string[]; others: string[] }; views: View[]; rules: string[] }) {
  const [pending, start] = useTransition(), [filter, setFilter] = useState<Filter>("pending"), [message, setMessage] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({}), [other, setOther] = useState<Record<string, boolean>>({});
  const pick = (view: View, section: string) => { setPicked({ ...picked, [view.entryId]: section }); if (view.rowId && section.trim()) decide(view, true, section); };
  const run = (task: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const result = await task(); setMessage(result.ok ? "" : result.error ?? "Saqlanmadi"); });
  const decide = (view: View, include: boolean | null, section?: string) => run(() => decideNaqd(ym, view.entryId, { include, section: section ?? picked[view.entryId] ?? view.section }));
  const shown = views.filter(FILTERS.find(([key]) => key === filter)![2]);
  return <section className="oy-naqd" aria-busy={pending}>
    <div className="oy-bar">
      <form className="oy-rate" onSubmit={event => { event.preventDefault(); const value = new FormData(event.currentTarget).get("rate"); run(() => setMonthRate(ym, String(value))); }}>
        <label>Kurs: 1 $ = <input name="rate" key={rate ?? ""} defaultValue={rate ?? ""} inputMode="decimal" required disabled={closed} aria-label="Oy kursi (so‘m)"/> so‘m</label>
        {!closed && <button type="submit" className="btn-ghost" disabled={pending}>✎ Saqlash</button>}
      </form>
      <div className="oy-chips" role="group" aria-label="Filtr">{FILTERS.map(([key, label, test]) =>
        <button key={key} type="button" className={`btn-ghost${filter === key ? " on" : ""}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} {views.filter(test).length}</button>)}</div>
      {message && <span className="hb-error" role="alert">{message}</span>}
    </div>
    {shown.length ? <ul className="oy-ncards">{shown.map(view => {
      const off = view.status === "excluded", ruled = !!view.categoryId && rules.includes(view.categoryId);
      return <li key={view.entryId} className={`oy-ncard ${view.status}`}>
        <time className="hb-date">{view.occurredAt ? dateText(view.occurredAt).slice(0, 5) : "—"}</time>
        <div className="oy-nnote"><b>{view.note || "—"}</b>{view.category && <span className="oy-tag">{view.category}</span>}</div>
        <div className="oy-nsum">{view.currency === "UZS" ? <><b>{money(view.amount)} so‘m</b><small>≈ ${view.usd === null ? "—" : money(view.usd)}</small></> : <b>${money(view.amount)}</b>}</div>
        {off ? <span/> : other[view.entryId] ? <input className="oy-input" list="oy-naqd-others" autoFocus defaultValue="" placeholder="Bo‘lim qidirish yoki yangi nom…" maxLength={120}
          disabled={closed || pending} aria-label={`${view.note} — boshqa bo‘lim`} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
          onBlur={event => { const value = event.target.value.trim(); setOther({ ...other, [view.entryId]: false }); if (value) pick(view, value); }}/>
        : <select className="hb-select" value={picked[view.entryId] ?? naqdDefault(view)} disabled={closed || pending} aria-label={`${view.note} — bo‘lim`}
          onChange={event => event.target.value === OTHER ? setOther({ ...other, [view.entryId]: true }) : pick(view, event.target.value)}>
          {[...new Set([...sections.main, picked[view.entryId] ?? naqdDefault(view)])].map(name => <option key={name} value={name}>Bo‘lim: {name}</option>)}
          <option value={OTHER}>Boshqa…</option>
        </select>}
        <div className="oy-nbtns">
          {view.status === "pending" || view.status === "included" ? <>
            <button type="button" className="btn-g" disabled={closed || pending} onClick={() => decide(view, true)}>✓ Hisobotga</button>
            <button type="button" className="btn-ghost" disabled={closed || pending} onClick={() => decide(view, false)}>✗ Meniki emas</button>
          </> : <>
            <span className={off ? "hb-dim" : "oy-ok"}>{off ? "✗ Meniki emas" : "✓ Hisobotda"}{view.auto && " (qoida)"}</span>
            {(view.status === "changed" || view.status === "deleted") && <button type="button" className="hb-link" disabled={closed || pending} onClick={() => run(() => reconfirmKassa(view.rowId!))}>
              <span className="oy-pill red">{view.status === "deleted" ? "o‘chirildi" : "o‘zgardi"}</span> qayta tasdiqlash</button>}
            <button type="button" className="btn-ghost" disabled={closed || pending} onClick={() => confirm(`${view.note || "Bu chiqim"} — qaytarilsinmi? Hisobotdan ham o‘chadi.`) && decide(view, null)}>↺ qaytarish</button>
            {!ruled && view.categoryId && view.category && <button type="button" className="hb-link" disabled={pending}
              onClick={() => run(() => setKassaRule(view.categoryId!, !off, off ? null : picked[view.entryId] ?? view.section))}>⚙ Qoida: «{view.category}» = {off ? "Meniki emas" : "Hisobotga"}</button>}
          </>}
        </div>
      </li>;
    })}</ul> : <p className="hb-empty">Bu filtrda yozuv yo‘q.</p>}
    <datalist id="oy-naqd-others">{sections.others.map(name => <option key={name} value={name}/>)}</datalist>
  </section>;
}

/** Sozlamalar: one CHIQIM category's rule — none / doim Yo'q / doim Ha + section → setKassaRule. */
export function RuleRow({ id, name, include, section }: { id: string; name: string; include: boolean | null; section: string | null }) {
  const [pending, start] = useTransition(), [value, setValue] = useState(include === null ? "" : include ? "yes" : "no"), [sectionName, setSectionName] = useState(section ?? "");
  const save = (next: string, nextSection: string) => start(async () => { await setKassaRule(id, next === "" ? null : next === "yes", nextSection || null); });
  return <tr>
    <td>{name}</td>
    <td><select className="hb-select" value={value} disabled={pending} aria-label={`${name} — hisobotga`} onChange={event => { setValue(event.target.value); save(event.target.value, sectionName); }}>
      <option value="">Qoida yo‘q (har safar so‘raladi)</option><option value="no">Doim ✗ Yo‘q</option><option value="yes">Doim ✓ Ha</option>
    </select></td>
    <td>{value === "yes" && <input className="oy-input" list="oy-sections" value={sectionName} placeholder="Bo‘lim…" maxLength={120} disabled={pending} aria-label={`${name} — bo‘lim`}
      onChange={event => setSectionName(event.target.value)} onBlur={() => { if (sectionName.trim() !== (section ?? "")) save(value, sectionName.trim()); }}/>}</td>
  </tr>;
}
