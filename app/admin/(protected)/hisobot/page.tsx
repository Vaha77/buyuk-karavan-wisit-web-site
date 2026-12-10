import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/require-admin";
import { getDb } from "@/lib/db";
import { astatkaRow, CATEGORIES, categoryOf, nextYm, type Side } from "@/lib/hisobot/core";
import { getMonthRows, listMonths, loadHisobot } from "@/lib/hisobot/queries";
import { usd } from "@/lib/seh-kirim/price";
import { sehMonth } from "@/lib/seh-kirim/queries";
import { PageMotion } from "@/components/page-motion";
import { MonthView } from "./month-view";
import { CategorySelect, HisobotImport } from "./settings";
import { HisobotStats } from "./stats";
import "./hisobot.css";

export const metadata: Metadata = { title: "Abdulvohid hisobot — Admin | BUYUK KARAVAN" };
type Search = { ym?: string; view?: string; q?: string; year?: string; compare?: string; from?: string; to?: string };

const MONTH_NAMES = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
const label = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;

export default async function HisobotPage({ searchParams }: { searchParams: Promise<Search> }) {
  // Super Admin only; everyone else gets a 404, not a hint that the page exists.
  if ((await requireAdmin()).role !== "SUPER_ADMIN") notFound();
  const search = await searchParams, view = search.view === "stats" || search.view === "settings" ? search.view : "month";
  const tab = (key: string, text: string) => <Link href={key === "month" ? "/admin/hisobot" : `/admin/hisobot?view=${key}`} className={view === key ? "on" : ""} aria-current={view === key ? "page" : undefined}>{text}</Link>;

  return <div className="hb-page">
    <header className="hb-head">
      <div><h1>Abdulvohid — <em>oylik hisobot</em></h1>
      <p className="hb-sub">Excel’dagidek: chapda KIRIM, o‘ngda CHIQIM, pastda QOLDIQ → keyingi oyning ASTATKA’si. Hammasi $ da.</p></div>
      <nav className="seg hb-view" aria-label="Ko‘rinish">{tab("month", "📒 Oylik")}{tab("stats", "📊 Statistika")}{tab("settings", "⚙ Sozlamalar")}</nav>
    </header>
    {view === "stats" ? <HisobotStats params={search}/> : view === "settings" ? <Settings/> : <Month search={search}/>}
    <PageMotion/>
  </div>;
}

async function Month({ search }: { search: Search }) {
  const [{ months, chain }, list] = await Promise.all([loadHisobot(), listMonths()]);
  const picked = months.findIndex(month => month.ym === search.ym), index = picked < 0 ? months.length - 1 : picked;
  const month = months[index], totals = chain[index], newYm = months.length ? nextYm(months[months.length - 1].ym) : sehMonth().key;
  const q = search.q?.trim().slice(0, 100) ?? "";
  const [rows, found] = await Promise.all([
    month ? getMonthRows(month.id) : [],
    q ? getDb().hisobotRow.findMany({ where: { name: { contains: q, mode: "insensitive" } }, orderBy: [{ month: { ym: "desc" } }, { side: "asc" }, { position: "asc" }], take: 200, select: { id: true, side: true, dateText: true, name: true, total: true, month: { select: { ym: true } } } }) : [],
  ]);
  const picker = list.map(item => ({ ym: item.ym, label: label(item.ym) }));
  if (!month) return <MonthView month={null} picker={picker} newYm={newYm} rows={[]} astatkaId={null} hasLater={false} labels={null}/>;
  const start = astatkaRow(rows); // hidden in every month (only the first month counts it, as the astatka)
  return <>
    <MonthView month={{ id: month.id, ym: month.ym }} picker={picker} newYm={newYm} rows={rows} astatkaId={start?.id ?? null} hasLater={index < months.length - 1} labels={{ month: label(month.ym), next: label(nextYm(month.ym)) }}
      cards={<div className="hb-cards">
        <div className="hb-card" data-card><small>ASTATKA (oy boshi)</small><b>{usd(totals.astatka)}</b><span>{index ? `${label(months[index - 1].ym)} qoldig‘idan` : "Birinchi oy — ASTATKA qatoridan"}</span></div>
        <i aria-hidden="true">+</i>
        <div className="hb-card kirim" data-card><small>KIRIM (oy ichida)</small><b>{usd(totals.kirim)}</b><span>astatkasiz</span></div>
        <i aria-hidden="true">−</i>
        <div className="hb-card chiqim" data-card><small>CHIQIM (oy ichida)</small><b>{usd(totals.chiqim)}</b><span>tovar · xarajat · pul</span></div>
        <i aria-hidden="true">=</i>
        <div className="hb-card qoldiq" data-card><small>QOLDIQ (oy oxiri)</small><b>{usd(totals.qoldiq)}</b><span>→ {label(nextYm(month.ym))} ASTATKA</span></div>
      </div>}
      totals={{ kirim: totals.astatka + totals.kirim, chiqim: totals.chiqim }}/>
    {q && <section className="hb-panel hb-found">
      <h2>“{q}” — barcha oylarda: {found.length}{found.length === 200 ? "+" : ""} ta</h2>
      <div className="hb-wrap"><table className="hb-table">
        <thead><tr><th>Oy</th><th>Tomon</th><th>Sana</th><th>Nomi</th><th className="r">Jami</th></tr></thead>
        <tbody>
          {found.map(row => <tr key={row.id}>
            <td><Link href={`/admin/hisobot?ym=${row.month.ym}&q=${encodeURIComponent(q)}#r-${row.id}`}>{label(row.month.ym)}</Link></td>
            <td>{row.side === "KIRIM" ? "Kirim" : "Chiqim"}</td><td className="hb-date">{row.dateText}</td><td>{row.name}</td><td className="r hb-money">{usd(Number(row.total))}</td>
          </tr>)}
          {!found.length && <tr><td colSpan={5} className="hb-empty">Topilmadi.</td></tr>}
        </tbody>
      </table></div>
    </section>}
  </>;
}

async function Settings() {
  const sections = await getDb().hisobotRow.findMany({ where: { isSection: true }, orderBy: [{ side: "asc" }, { name: "asc" }], select: { id: true, side: true, name: true, category: true } });
  // One line per distinct header name and side; the override is written to every row with that name.
  const groups = new Map<string, { side: Side; name: string; ids: string[]; category: string | null }>();
  for (const row of sections) {
    const name = row.name.trim().replace(/\s+/g, " "), key = `${row.side}|${name.toLowerCase()}`, side = row.side as Side;
    if (!name) continue;
    const group = groups.get(key) ?? { side, name, ids: [], category: row.category };
    group.ids.push(row.id);
    group.category ??= row.category;
    groups.set(key, group);
  }
  return <>
    <section className="hb-panel"><h2>Excel JSON’ni yuklash</h2><HisobotImport/></section>
    <section className="hb-panel">
      <h2>Bo‘limlar → turlar</h2>
      <p className="hb-sub">Statistika bo‘lim sarlavhasi bo‘yicha guruhlaydi. “Avtomatik” — nomidagi so‘z bo‘yicha.</p>
      <div className="hb-cols">{(["KIRIM", "CHIQIM"] as const).map(side => <div key={side} className="hb-wrap"><table className="hb-table">
        <thead><tr><th>{side === "KIRIM" ? "Kirim bo‘limi" : "Chiqim bo‘limi"}</th><th className="r">Oylar</th><th>Turi</th></tr></thead>
        <tbody>
          {[...groups.values()].filter(group => group.side === side).map(group => <tr key={group.name}>
            <td>{group.name}</td><td className="r">{group.ids.length}</td>
            <td><CategorySelect ids={group.ids} value={group.category} auto={categoryOf(side, group.name)} options={CATEGORIES[side]} label={group.name}/></td>
          </tr>)}
        </tbody>
      </table></div>)}</div>
    </section>
  </>;
}
