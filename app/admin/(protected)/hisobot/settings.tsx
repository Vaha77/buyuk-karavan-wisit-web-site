"use client";
import { useState, useTransition } from "react";
import { BusyLabel } from "@/components/admin/feedback";
import type { JamiComparison } from "@/lib/hisobot/core";
import { usd } from "@/lib/seh-kirim/price";
import { importMonth, setSectionCategory } from "./actions";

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
