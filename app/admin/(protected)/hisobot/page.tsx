import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/require-admin";
import { getDb } from "@/lib/db";
import { astatkaRow, CATEGORIES, categoryOf, nextYm, type Side } from "@/lib/hisobot/core";
import { getMonthLive, listMonths, loadHisobot, monthHistory, pendingCounts } from "@/lib/hisobot/queries";
import { ensureOpenMonth, hisobotSections, naqdAuto, syncSehAll, type SectionList } from "@/lib/hisobot/sync";
import { usd } from "@/lib/seh-kirim/price";
import { sehMonth } from "@/lib/seh-kirim/queries";
import { PageMotion } from "@/components/page-motion";
import { MonthView } from "./month-view";
import { CategorySelect, HisobotImport, SectionManager } from "./settings";
import { HisobotStats } from "./stats";
import { OyYopish } from "./oy-yopish";
import { KassaRules } from "./kassa-rules";
import { Naqd } from "./naqd";
import "./hisobot.css";

export const metadata: Metadata = { title: "Abdulvohid hisobot — Admin | BUYUK KARAVAN" };
type Search = { ym?: string; view?: string; mode?: string; tarix?: string; q?: string; year?: string; compare?: string; from?: string; to?: string };

const MONTH_NAMES = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
const label = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
const when = (date: Date) => date.toLocaleString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function HisobotPage({ searchParams }: { searchParams: Promise<Search> }) {
  // Super Admin only; everyone else gets a 404, not a hint that the page exists.
  const user = await requireAdmin();
  if (user.role !== "SUPER_ADMIN") notFound();
  await ensureOpenMonth(getDb(), user);
  await syncSehAll(getDb(), user);
  const search = await searchParams, list = await listMonths();
  const view = ["naqd", "oy", "stats", "settings"].includes(search.view ?? "") ? search.view! : "month", boss = search.mode === "boss";
  // The shown month: ?ym= when it exists, else the latest (ensureOpenMonth keeps it the current, open one).
  const ym = list.some(item => item.ym === search.ym) ? search.ym! : list.at(-1)?.ym ?? null;
  const [pending, kassa] = ym ? await Promise.all([pendingCounts(ym), naqdAuto(getDb(), user, ym)]) : [null, null];
  const sections = view === "oy" || view === "stats" ? null : await hisobotSections(getDb());
  const cash = kassa?.views.filter(item => item.status === "pending").length ?? 0, issues = (pending?.all ?? 0) + cash;
  const href = (patch: Partial<Search>) => {
    const params = new URLSearchParams(Object.entries({ view: view === "month" ? undefined : view, ym: search.ym, mode: search.mode, ...patch }).filter((pair): pair is [string, string] => !!pair[1]));
    return `/admin/hisobot${params.size ? `?${params}` : ""}`;
  };
  const tab = (key: string, text: string, badge?: number) => <Link href={href({ view: key === "month" ? undefined : key, q: undefined, tarix: undefined })} className={view === key ? "on" : ""} aria-current={view === key ? "page" : undefined}>{text}{!!badge && <span className="hb-badge">{badge}</span>}</Link>;

  return <div className="hb-page">
    <header className="hb-head">
      <h1>Hisobot — <em>{ym ? label(ym) : "oylik"}</em></h1>
      <nav className="seg hb-view" aria-label="Bo‘lim">{tab("month", "📒 Oylik")}{tab("naqd", "💵 Naqd chiqim", cash)}{tab("oy", "🔒 Oy yopish", issues)}{tab("stats", "📊 Statistika")}{tab("settings", "⚙ Sozlamalar")}</nav>
      <nav className="seg hb-view hb-mode" aria-label="Ko‘rinish">
        <Link href={href({ mode: undefined })} className={boss ? "" : "on"} aria-current={boss ? undefined : "page"}>👤 Mening ko‘rinishim</Link>
        <Link href={href({ mode: "boss" })} className={boss ? "on" : ""} aria-current={boss ? "page" : undefined}>🧑‍💼 Boss ko‘rinishi</Link>
      </nav>
    </header>
    {view === "stats" ? <HisobotStats params={search}/>
      : view === "settings" ? <><Settings lists={sections!}/><KassaRules sections={sections!.CHIQIM.active.map(item => item.name)}/></>
      : view === "naqd" ? ym ? <>
        <nav className="seg hb-view" aria-label="Oy">{[list[list.findIndex(item => item.ym === ym) - 1], null, list[list.findIndex(item => item.ym === ym) + 1]].map((item, at) => at === 1
          ? <span key="now" className="on">{label(ym)}</span> : item && <Link key={item.ym} href={href({ ym: item.ym })}>{at ? `${label(item.ym)} ▶` : `◀ ${label(item.ym)}`}</Link>)}</nav>
        <Naqd ym={ym} user={user} sections={sections!.CHIQIM.active.map(item => item.name)}/></> : <p className="hb-panel hb-empty">Hali oy yo‘q.</p>
      : view === "oy" ? ym ? <OyYopish ym={ym}/> : <p className="hb-panel hb-empty">Hali oy yo‘q.</p>
      : <Month search={search} list={list} ym={ym} boss={boss} pending={pending} sections={sections!}/>}
    <PageMotion/>
  </div>;
}

async function Month({ search, list, ym, boss, pending, sections }: { sections: Record<Side, SectionList>; search: Search; list: Array<{ ym: string }>; ym: string | null; boss: boolean; pending: { SEH: number; UCS: number; all: number } | null }) {
  const [{ months, chain }, live] = await Promise.all([loadHisobot(), ym ? getMonthLive(ym) : null]);
  const index = months.findIndex(month => month.ym === ym), totals = chain[index], newYm = months.length ? nextYm(months[months.length - 1].ym) : sehMonth().key;
  const q = search.q?.trim().slice(0, 100) ?? "";
  const [found, history] = await Promise.all([
    q ? getDb().hisobotRow.findMany({ where: { name: { contains: q, mode: "insensitive" } }, orderBy: [{ month: { ym: "desc" } }, { side: "asc" }, { position: "asc" }], take: 200, select: { id: true, side: true, dateText: true, name: true, total: true, month: { select: { ym: true } } } }) : [],
    search.tarix && ym ? monthHistory(ym) : null,
  ]);
  const picker = list.map(item => ({ ym: item.ym, label: label(item.ym) })), names = { KIRIM: sections.KIRIM.active.map(item => item.name), CHIQIM: sections.CHIQIM.active.map(item => item.name) };
  if (!live || !totals) return <MonthView month={null} picker={picker} newYm={newYm} rows={[]} astatkaId={null} hasLater={false} labels={null} boss={boss} sections={names}/>;
  const { month, rows } = live, start = astatkaRow(rows); // hidden in every month (only the first month counts it, as the astatka)
  const amount = (value: unknown) => value == null || value === "" ? null : usd(Number(value));
  return <>
    <MonthView month={{ id: month.id, ym: month.ym, closed: month.closed, closedBy: month.closedBy }} picker={picker} newYm={newYm} rows={rows} astatkaId={start?.id ?? null} hasLater={index < months.length - 1} boss={boss} tarix={!!search.tarix} sections={names}
      labels={{ month: label(month.ym), next: label(nextYm(month.ym)) }}
      cards={<div className="hb-cards">
        <div className="hb-card" data-card><small>ASTATKA (oy boshi)</small><b>{usd(totals.astatka)}</b><span>{index ? `${label(months[index - 1].ym)} qoldig‘idan` : "Birinchi oy — ASTATKA qatoridan"}</span></div>
        <i aria-hidden="true">+</i>
        <div className="hb-card kirim" data-card><small>KIRIM (oy ichida)</small><b>{usd(totals.kirim)}</b><span>Seh · UCS · fura · krim pul</span></div>
        <i aria-hidden="true">−</i>
        <div className="hb-card chiqim" data-card><small>CHIQIM (oy ichida)</small><b>{usd(totals.chiqim)}</b><span>tovar · xarajat · pul</span></div>
        <i aria-hidden="true">=</i>
        <div className="hb-card qoldiq" data-card><small>QOLDIQ ({month.closed ? "oy oxiri" : "hozir"})</small><b>{usd(totals.qoldiq)}</b><span>→ {label(nextYm(month.ym))} ASTATKA</span></div>
      </div>}
      banner={pending?.all ? <p className="hb-pending">⏳ <span>Guruhda chiqqan, hali <b>kirim qilinmagan: {pending.all} ta</b> — Seh {pending.SEH} · UCS {pending.UCS}. Astatkaga qo‘shilmagan.</span>
        <Link href="/admin/seh-kirim?status=pending" className="hb-pending-go">Ko‘rish va kirim qilish →</Link></p> : null}
      totals={{ kirim: totals.astatka + totals.kirim, chiqim: totals.chiqim }}/>
    {history && <section className="hb-panel hb-history">
      <h2>🕘 Tarix — {label(month.ym)}</h2>
      <ul>{history.map(item => {
        const before = item.before as Record<string, unknown> | null, after = item.after as Record<string, unknown> | null;
        const from = amount(before?.total ?? before?.price), to = amount(after?.total ?? after?.price);
        return <li key={item.id}><time className="hb-date">{when(item.createdAt)}</time><b>{item.actorNameSnapshot}</b><span>{item.summary}</span>{from && to && from !== to && <span className="pill pill-gold">{from} → {to}</span>}</li>;
      })}{!history.length && <li className="hb-empty">Hali o‘zgarish yo‘q.</li>}</ul>
    </section>}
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

async function Settings({ lists }: { lists: Record<Side, SectionList> }) {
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
    <SectionManager lists={lists}/>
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
