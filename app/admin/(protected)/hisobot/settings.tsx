"use client";
import { useState, useTransition } from "react";
import { BusyLabel } from "@/components/admin/feedback";
import type { JamiComparison, Side } from "@/lib/hisobot/core";
import { NAQD_SECTION } from "@/lib/hisobot/kassa";
import type { SectionList } from "@/lib/hisobot/sync";
import { usd } from "@/lib/seh-kirim/price";
import { addSection, archiveSection, importMonth, moveSection, renameSection, setSectionCategory } from "./actions";

type Result = { ym: string; status: string; comparison?: JamiComparison; error?: string };
const STATUS: Record<string, string> = { saved: "yuklandi", skipped: "bor edi — o‘tkazildi", invalid: "xato" };

/** "Excel JSON'ni yuklash": the file is parsed here, months go one per call oldest first (each month's astatka is the previous qoldiq). */
export function HisobotImport() {
  const [busy, setBusy] = useState(false), [status, setStatus] = useState(""), [results, setResults] = useState<Result[]>([]);
  async function upload(form: HTMLFormElement) {
    const data = new FormData(form), file = data.get("file"), overwrite = data.get("overwrite") === "on";
    let months: unknown;
    try { months = file instanceof File && file.size ? JSON.parse(await file.text()) : null; } catch { months = null; }
    if (!Array.isArray(months) || !months.length) { setStatus("Fayl JSON ro‘yxat (oylar) emas."); return; }
    const sorted = [...months].sort((a, b) => String(a?.oy).localeCompare(String(b?.oy)));
    setBusy(true); setResults([]);
    const done: Result[] = [];
    try {
      for (const [at, month] of sorted.entries()) {
        setStatus(`Yuklanmoqda: ${at + 1} / ${sorted.length} (${month?.oy ?? "?"})…`);
        done.push({ ym: String(month?.oy ?? "?"), ...await importMonth(month, overwrite) });
        setResults([...done]);
      }
      setStatus(`Tayyor: ${done.filter(item => item.status === "saved").length} yuklandi, ${done.filter(item => item.status === "skipped").length} o‘tkazildi, ${done.filter(item => !item.comparison?.ok).length} ta farq/xato.`);
    } catch {
      setStatus(`Xato: ${done.length} oydan keyin to‘xtadi — qayta yuklang (bor oylar o‘tkaziladi).`);
    } finally { setBusy(false); }
  }
  const pair = (site: number, json: number, diff: number) => <td className="r hb-money">{usd(site)}<small className={`hb-note${diff ? " hb-bad" : ""}`}>JSON {usd(json)}{diff ? ` · farq ${usd(diff)}` : ""}</small></td>;
  return <>
    <form className="hb-form" onSubmit={event => { event.preventDefault(); void upload(event.currentTarget); }}>
      <label>Fayl (JSON: oy, varaq, sarlavha, kirim, chiqim, jami) <input type="file" name="file" accept=".json,application/json" required/></label>
      <label className="hb-check"><input type="checkbox" name="overwrite"/> Bor oylarni qayta yozish</label>
      <button type="submit" className="btn-g" disabled={busy}><BusyLabel busy={busy} busyText="Yuklanmoqda…">Yuklash</BusyLabel></button>
    </form>
    {status && <p className="hb-note-box" role="status">{status}</p>}
    {!!results.length && <div className="hb-wrap"><table className="hb-table">
      <thead><tr><th>Oy</th><th>Holat</th><th className="r">Kirim (astatka bilan)</th><th className="r">Chiqim</th><th className="r">Qoldiq</th></tr></thead>
      <tbody>{results.map(item => <tr key={item.ym} className={item.comparison && !item.comparison.ok ? "hb-diff" : ""}>
        <td>{item.ym}</td><td>{STATUS[item.status] ?? item.status}{item.error && <small className="hb-note hb-bad">{item.error}</small>}</td>
        {item.comparison ? <>{pair(item.comparison.site.kirim, item.comparison.json.kirim, item.comparison.diff.kirim)}{pair(item.comparison.site.chiqim, item.comparison.json.chiqim, item.comparison.diff.chiqim)}{pair(item.comparison.site.qoldiq, item.comparison.json.qoldiq, item.comparison.diff.qoldiq)}</> : <td colSpan={3}/>}
      </tr>)}</tbody>
    </table></div>}
  </>;
}

/** A section header's type: written to every row with that header name ("" → back to the keyword rule). */
export function CategorySelect({ ids, value, auto, options, label }: { ids: string[]; value: string | null; auto: string; options: string[]; label: string }) {
  const [pending, start] = useTransition();
  return <select className="hb-select" defaultValue={value ?? ""} disabled={pending} aria-label={`${label} — turi`}
    onChange={event => { const category = event.target.value || null; start(async () => { for (const id of ids) await setSectionCategory(id, category); }); }}>
    <option value="">Avtomatik ({auto})</option>
    {options.map(option => <option key={option} value={option}>{option}</option>)}
  </select>;
}

/** Sozlamalar → 📂 Bo'limlar: the user's own list per side (the selects show only it, in this order) — ↑ ↓, ✎, 🗄, + Qo'shish;
 *  the old Excel names (and archived ones) under 🗄 Arxiv, each can come back with ↺. */
export function SectionManager({ lists }: { lists: Record<Side, SectionList> }) {
  const [pending, start] = useTransition(), [message, setMessage] = useState("");
  const run = (task: () => Promise<{ ok: boolean; error?: string } | void>) => start(async () => { const result = await task(); setMessage(result && !result.ok ? result.error ?? "Saqlanmadi" : ""); });
  return <section className="hb-panel hb-secs" aria-busy={pending}>
    <h2>📂 Bo‘limlar</h2>
    <p className="hb-sub">Select’larda faqat shu ro‘yxat, shu tartibda. ✎ — nomi (ochiq oylardagi sarlavhalar ham o‘tadi), 🗄 — arxiv (eski qatorlar joyida qoladi).</p>
    {message && <p className="hb-error" role="alert">{message}</p>}
    <div className="hb-cols">{(["CHIQIM", "KIRIM"] as const).map(side => <div key={side}>
      <h3>{side === "CHIQIM" ? "📤 CHIQIM" : "📥 KIRIM"}</h3>
      <ul className="hb-seclist">{lists[side].active.map((item, at, all) => <li key={item.id}>
        <span><button type="button" className="btn-ghost" disabled={pending || !at} aria-label={`${item.name} — yuqoriga`} onClick={() => run(() => moveSection(item.id, -1))}>↑</button>
          <button type="button" className="btn-ghost" disabled={pending || at === all.length - 1} aria-label={`${item.name} — pastga`} onClick={() => run(() => moveSection(item.id, 1))}>↓</button></span>
        <b>{item.name}</b>
        {item.fixed ? <small className="hb-dim">{item.name === NAQD_SECTION ? "standart" : "avto"}</small> : <span>
          <small className="hb-dim">{item.count} qator</small>
          <button type="button" className="btn-ghost" disabled={pending} aria-label={`${item.name} — nomini o‘zgartirish`}
            onClick={() => { const name = prompt("Yangi nom:", item.name)?.trim(); if (name && name !== item.name) run(() => renameSection(item.id, name)); }}>✎</button>
          <button type="button" className="btn-ghost" disabled={pending} aria-label={`${item.name} — arxivlash`}
            onClick={() => { if (confirm(`“${item.name}” arxivlansinmi? Eski qatorlar joyida qoladi.`)) run(() => archiveSection(item.id)); }}>🗄</button>
        </span>}
      </li>)}</ul>
      <form className="hb-secadd" onSubmit={event => { event.preventDefault(); const form = event.currentTarget, name = String(new FormData(form).get("name") ?? ""); run(async () => { const result = await addSection(side, name); if (result.ok) form.reset(); return result; }); }}>
        <input name="name" required maxLength={120} placeholder="Yangi bo‘lim nomi… (masalan: Dacha xarajat)" aria-label={`${side === "CHIQIM" ? "Chiqim" : "Kirim"}: yangi bo‘lim nomi`}/>
        <button type="submit" className="btn-g" disabled={pending}>+ Qo‘shish</button>
      </form>
      {!!lists[side].archive.length && <details className="hb-secarch"><summary>🗄 Arxiv: {lists[side].archive.length} ta eski nom — ko‘rsatish</summary>
        <ul>{lists[side].archive.map(name => <li key={name}>{name}<button type="button" className="hb-link" disabled={pending} onClick={() => run(() => addSection(side, name))}>↺ ro‘yxatga</button></li>)}</ul>
      </details>}
    </div>)}</div>
  </section>;
}
