"use client";
// "Oy yopish" interactivity (oy-yopish.tsx): issue status, buyer, close / reopen, kassa filter (Ha / Yo'q, section, text, $,
// merge, transfer, re-confirm) and the Sozlamalar kassa rules. Every change is a server action; revalidatePath refreshes the page.
import { useState, useTransition } from "react";
import { BusyLabel } from "@/components/admin/feedback";
import { formatCount } from "@/components/ui/aurora";
import { defaultText, toUsd, type Currency } from "@/lib/hisobot/kassa";
import { dateText, type IssueStatus, type KassaCheck } from "@/lib/hisobot/live";
import { closeMonth, reconfirmKassa, reopenMonth, setBuyer, setIssue, setKassaDecision, setKassaRule, setMonthRate, transferKassa } from "./actions";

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

type View = { entryId: string; occurredAt: Date | null; note: string; category: string | null; amount: number; currency: Currency; include: boolean | null; section: string | null; text: string; usd: number | null; auto: boolean; rowId: string | null; status: KassaCheck["status"] };
type Filter = "all" | "pending" | "yes" | "no";
const FILTERS: Array<[Filter, string, (view: View) => boolean]> = [
  ["all", "Hammasi", () => true], ["pending", "⏳ Ko‘rilmagan", view => view.status === "pending"],
  ["yes", "✓ Yoziladi", view => view.include === true], ["no", "✗ Yozilmaydi", view => view.status === "excluded"],
];
const sum = (values: Array<number | null>) => Math.round(values.reduce<number>((total, value) => total + (value ?? 0), 0) * 100) / 100;
const money = (value: number) => formatCount(value);

/** "Kassa chiqimlari filtri": each chiqim → Ha / Yo'q, section, text, $; merged groups live here until the transfer. */
export function KassaFilter({ ym, name, rate, closed, sections, views }: { ym: string; name: string; rate: number | null; closed: boolean; sections: string[]; views: View[] }) {
  const [pending, start] = useTransition(), [filter, setFilter] = useState<Filter>("all"), [message, setMessage] = useState("");
  const [selected, setSelected] = useState<string[]>([]), [groups, setGroups] = useState<Array<{ ids: string[]; label: string }>>([]);
  const run = (task: () => Promise<string | void>) => start(async () => { setMessage((await task()) ?? ""); });
  const byId = new Map(views.map(view => [view.entryId, view]));

  /** Sends the whole decision: text / $ only when they differ from the default (so they follow the entry otherwise). */
  const save = (view: View, patch: Partial<Pick<View, "include" | "section" | "text" | "usd">>) => run(async () => {
    const next = { include: view.include, section: view.section, text: view.text, usd: view.usd, ...patch };
    const text = next.text.trim() && next.text.trim() !== defaultText(view) ? next.text : null;
    const usdOverride = next.usd !== null && next.usd !== toUsd(view.amount, view.currency, rate) ? next.usd : null;
    const result = await setKassaDecision(ym, view.entryId, { include: next.include, section: next.section, text, usdOverride });
    return result.ok ? "" : result.error;
  });

  const included = views.filter(view => view.status === "included"), merged = new Set(groups.flatMap(group => group.ids));
  const transfer = [
    ...groups.map(group => ({ entryIds: group.ids.filter(id => byId.get(id)?.status === "included"), text: group.label, section: group.ids.map(id => byId.get(id)?.section).find(Boolean) ?? "" })),
    ...included.filter(view => !merged.has(view.entryId)).map(view => ({ entryIds: [view.entryId], text: view.text, section: view.section ?? "" })),
  ].filter(group => group.entryIds.length && group.section);
  const transferUsd = sum(transfer.flatMap(group => group.entryIds.map(id => byId.get(id)!.usd)));
  const noSection = included.filter(view => !view.section).length;

  const mergeSelected = () => {
    const label = window.prompt("Birlashtirilgan qator nomi (masalan: Do‘kon mayda xarajat)", byId.get(selected[0])?.category ?? "");
    if (!label?.trim()) return;
    setGroups([...groups.map(group => ({ ...group, ids: group.ids.filter(id => !selected.includes(id)) })).filter(group => group.ids.length > 1), { ids: selected, label: label.trim() }]);
    setSelected([]);
  };
  const groupOf = (id: string) => groups.find(group => group.ids.includes(id));
  const uzs = views.filter(view => view.currency === "UZS"), usdOnly = views.filter(view => view.currency === "USD");
  const yes = views.filter(view => view.include === true), shown = views.filter(FILTERS.find(([key]) => key === filter)![2]);

  return <article className="oy-card oy-kassa" aria-busy={pending}>
    <h3>Oy yopish → <em>Kassa chiqimlari filtri</em> · {name}</h3>
    <p className="hb-sub">Har bir kassa chiqimi: hisobotga yoziladimi yoki yo‘q. So‘mdagisi oy kursi bilan $ ga, so‘m summasi nomida qoladi — Excel’dagidek.</p>
    <div className="oy-bar">
      <form className="oy-rate" onSubmit={event => { event.preventDefault(); const value = new FormData(event.currentTarget).get("rate"); run(async () => (await setMonthRate(ym, String(value))).ok ? "" : "Kurs noto‘g‘ri"); }}>
        <label>Oy kursi: 1 $ = <input name="rate" key={rate ?? ""} defaultValue={rate ?? ""} inputMode="decimal" required disabled={closed} aria-label="Oy kursi (so‘m)"/> so‘m</label>
        {!closed && <button type="submit" className="btn-ghost" disabled={pending}>✎ Saqlash</button>}
      </form>
      <div className="oy-chips" role="group" aria-label="Filtr">{FILTERS.map(([key, label, test]) =>
        <button key={key} type="button" className={`btn-ghost${filter === key ? " on" : ""}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} {views.filter(test).length}</button>)}</div>
    </div>

    <div className="oy-kpis five">
      <div className="oy-kpi"><small>Kassada chiqim</small><b>{views.length} ta</b><span>so‘m {money(sum(uzs.map(view => view.amount)))} · $ {money(sum(usdOnly.map(view => view.amount)))}</span></div>
      <div className="oy-kpi lime"><small>✓ Hisobotga yoziladi</small><b>{money(sum(yes.map(view => view.usd)))} $</b><span>{yes.length} ta yozuv</span></div>
      <div className="oy-kpi red"><small>✗ Yozilmaydi</small><b>{views.filter(view => view.status === "excluded").length} ta</b><span>shaxsiy / boshqa hisob</span></div>
      <div className="oy-kpi warn"><small>⏳ Hali ko‘rilmagan</small><b>{views.filter(view => view.status === "pending").length} ta</b><span>oy yopilmaydi</span></div>
      <div className="oy-kpi"><small>Qoida bo‘yicha avtomatik</small><b>{views.filter(view => view.auto).length} ta</b><span>Sozlamalar → kassa qoidalari</span></div>
    </div>

    {shown.length ? <div className="hb-wrap"><table className="hb-table oy-table oy-ktable">
      <thead><tr><th aria-label="Tanlash"/><th>Sana</th><th>Hisobotga</th><th>Kassadagi yozuv</th><th>Kategoriya</th><th className="r">So‘m</th><th className="r">$</th><th>Hisobotda shunday yoziladi</th><th>Bo‘lim</th></tr></thead>
      <tbody>{shown.map(view => {
        const locked = closed || !!view.rowId, group = groupOf(view.entryId);
        return <tr key={view.entryId} className={view.status === "excluded" ? "oy-off" : undefined}>
          <td>{view.status === "included" && !closed && <input type="checkbox" checked={selected.includes(view.entryId)} aria-label="Birlashtirish uchun tanlash"
            onChange={event => setSelected(event.target.checked ? [...selected, view.entryId] : selected.filter(id => id !== view.entryId))}/>}</td>
          <td className="hb-date">{view.occurredAt ? dateText(view.occurredAt).slice(0, 5) : "—"}</td>
          <td><span className="oy-yn">
            <button type="button" className={view.include === true ? "on yes" : undefined} disabled={locked || pending} aria-pressed={view.include === true} onClick={() => save(view, { include: view.include === true ? null : true })}>✓ Ha</button>
            <button type="button" className={view.include === false ? "on no" : undefined} disabled={locked || pending} aria-pressed={view.include === false} onClick={() => save(view, { include: view.include === false ? null : false })}>✗ Yo‘q</button>
          </span></td>
          <td>{view.note || "—"}{group && <small className="hb-note">⧉ {group.label} · {group.ids.length} ta birlashtirildi <button type="button" className="hb-link" onClick={() => setGroups(groups.filter(item => item !== group))}>ajratish</button></small>}</td>
          <td>{view.category && <span className="oy-tag">{view.category}</span>}</td>
          <td className="r hb-money">{view.currency === "UZS" ? money(view.amount) : "—"}</td>
          <td className="r hb-money">{view.include && !locked
            ? <input key={view.usd ?? ""} className="oy-input oy-usd" defaultValue={view.usd ?? ""} inputMode="decimal" aria-label="$ (qo‘lda)" title="Bo‘sh — kurs bo‘yicha"
              onBlur={event => { const raw = event.target.value.replace(/\s/g, "").replace(",", "."), value = raw ? Number(raw) : null; if (value !== view.usd && (value === null || value >= 0)) save(view, { usd: value }); }}/>
            : view.usd === null ? "—" : money(view.usd)}</td>
          <td>{view.status === "pending" ? <span className="oy-wait">⏳ tanlang</span>
            : view.status === "excluded" ? <span className="hb-dim">— hisobotga yozilmaydi{view.auto ? " (qoida)" : ""}</span>
            : view.status === "included" && !closed ? <input key={view.text} className="oy-input oy-text" defaultValue={view.text} maxLength={300} aria-label="Hisobotdagi matn"
              onBlur={event => { if (event.target.value.trim() !== view.text) save(view, { text: event.target.value }); }}/>
            : <span>{view.text}{view.status === "transferred" && <small className="hb-note oy-ok">✓ hisobotda</small>}
              {(view.status === "changed" || view.status === "deleted") && <small className="hb-note"><span className="oy-pill red">{view.status === "deleted" ? "o‘chirildi" : "o‘zgardi"}</span>
                {view.rowId && !closed && <button type="button" className="hb-link" disabled={pending} onClick={() => run(async () => (await reconfirmKassa(view.rowId!)).ok ? "" : "Qayta tasdiqlab bo‘lmadi (oy kursi?)")}>Qayta tasdiqlash</button>}</small>}</span>}</td>
          <td>{view.include ? <span className="oy-sec">
            {view.status === "included" && !closed
              ? <input key={view.section ?? ""} className="oy-input" list="oy-ksections" defaultValue={view.section ?? ""} placeholder="Bo‘lim…" maxLength={120} aria-label="Bo‘lim"
                onBlur={event => { if (event.target.value.trim() !== (view.section ?? "")) save(view, { section: event.target.value.trim() || null }); }}/>
              : <span className="oy-tag red">{view.section ?? "—"}</span>}
            {view.auto && <small className="oy-auto">auto</small>}</span> : null}</td>
        </tr>;
      })}</tbody>
    </table><datalist id="oy-ksections">{sections.map(item => <option key={item} value={item}/>)}</datalist></div> : <p className="hb-empty">Bu filtrda yozuv yo‘q.</p>}

    {!closed && <div className="oy-foot">
      {selected.length > 1 && <button type="button" className="btn-ghost" onClick={mergeSelected}>⧉ {selected.length} tasini bitta qatorga birlashtirish</button>}
      {noSection > 0 && <span className="hb-note">{noSection} ta “Ha” yozuvda bo‘lim tanlanmagan</span>}
      {message && <span className="hb-error" role="status">{message}</span>}
      <button type="button" className="btn-g" disabled={pending || !transfer.length} onClick={() => run(async () => {
        const result = await transferKassa(ym, transfer);
        setGroups([]); setSelected([]);
        return result.ok ? `${result.created} ta qator o‘tkazildi${result.skipped.length ? ` · ${result.skipped.length} ta o‘tkazib yuborildi` : ""}` : result.error;
      })}><BusyLabel busy={pending}>✓ {transfer.length} ta qatorni hisobotga o‘tkazish ({money(transferUsd)} $)</BusyLabel></button>
    </div>}
  </article>;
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
