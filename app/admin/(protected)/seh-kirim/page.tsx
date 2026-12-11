import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/require-admin";
import { getDb } from "@/lib/db";
import { byStatus, DEFAULT_CHATS, kirimCounts, monthList, needsCheck, searchRows, summarize, type Source } from "@/lib/seh-kirim/core";
import { usd } from "@/lib/seh-kirim/price";
import { ucsPrice } from "@/lib/seh-kirim/ucs";
import { getBuyerNames, getSehRows, sehMonth } from "@/lib/seh-kirim/queries";
import { PageMotion } from "@/components/page-motion";
import { StatCounter } from "@/components/ui/aurora";
import { connectBotAction, editItemAction, linkOwnerAction, renormalizeAction, saveChatsAction, setOwnerAction, voidMessageAction } from "./actions";
import { HistoryImport } from "./import-form";
import { KirimForm } from "./kirim-form";
import { SehSearch } from "./search";
import { SehSeason } from "./season";
import { SehStats } from "./stats";
import "./seh-kirim.css";

export const metadata: Metadata = { title: "Seh oldi-berdi — Admin | BUYUK KARAVAN" };
// "Telegram tarixini yuklash" reads up to 100 messages per server action call (AI, 8 at a time).
export const maxDuration = 300;
type Search = { q?: string; src?: string; month?: string; status?: string; pending?: string; name?: string; bot?: string; import?: string; link?: string; renorm?: string; view?: string; period?: string; kind?: string; variant?: string; from?: string; to?: string; all?: string; hidden?: string };

const TABS = { seh: { source: "SEH", label: "Ikromjon seh", group: "BK Seh", who: "Kim oldi" }, ucs: { source: "UCS", label: "UCS", group: "UCS", who: "Kimga" } } as const;
const MONTH_NAMES = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
const BOT: Record<string, string> = { ok: "Bot ulandi ✓ — endi guruhlardagi yangi xabarlar shu yerga tushadi.", env: "SEH_BOT_TOKEN qo‘shilmagan (Vercel → Environment Variables).", error: "Telegram xato qaytardi — token va botni tekshiring.", chat: "Chat ID noto‘g‘ri (masalan -4868250461) yoki ikkalasi bir xil." };
const local = (date: Date) => new Date(date.getTime() + 5 * 3_600_000).toISOString();
const ddmm = (date: Date) => { const iso = local(date); return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`; };
const time = (date: Date) => local(date).slice(11, 16);
const DIR = { CHIQIM: "↑ CHIQIM", FILTER: "? FILTR", HIDDEN: "Ikromjonniki" } as const;
const qty = (value: number, unit: string) => `${value.toLocaleString("ru-RU", { maximumFractionDigits: 3 })}${unit === "dona" ? "" : ` ${unit}`}`;

export default async function SehKirimPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireRole("SUPER_ADMIN");
  const search = await searchParams;
  const tabKey = search.src === "ucs" ? "ucs" : "seh", tab = TABS[tabKey], source: Source = tab.source;
  const month = sehMonth(search.month), season = search.view === "season" && tabKey === "seh", stat = search.view === "stat"; // season: Ikromjon seh only
  const [all, buyers, settings, first] = await Promise.all([stat || season ? [] : getSehRows(source, month), stat || season ? [] : getBuyerNames(), getDb().siteSettings.findUnique({ where: { id: "global" }, select: { sehChatId: true, ucsChatId: true, sehOwnerChatId: true, sehLinkCode: true } }), getDb().sehItem.findFirst({ where: { source }, orderBy: { docDate: "asc" }, select: { docDate: true } })]);
  const query = (patch: Partial<Search> & { status?: string }) => {
    const params = new URLSearchParams(Object.entries({ src: tabKey, month: month.key, q: search.q, status, name: search.name, view: search.view, period: search.period, hidden: search.hidden, ...patch }).filter((pair): pair is [string, string] => !!pair[1]));
    return `/admin/seh-kirim?${params}`;
  };
  const imported = /^\d+-\d+-\d+-\d+$/.test(search.import ?? "") ? search.import!.split("-") : null;
  // ?status=all|done|pending (the old ?pending=1 still means pending); the counts follow tab, month and q.
  const status = search.status === "done" || search.status === "pending" ? search.status : search.pending ? "pending" : undefined;
  // kind (lib/seh-kirim/core.ts sehKind): "Ikromjonniki" rows only with ?hidden=1; the kirim counts are of the OUT rows.
  const found = searchRows(all, search.q).filter(row => row.kind && (search.hidden || row.kind !== "HIDDEN")), counts = kirimCounts(found.filter(row => row.kind === "KIRIM")), rows = byStatus(found, status);
  const chiqimPending = kirimCounts(found.filter(row => row.kind === "CHIQIM")).pending, filterPending = found.filter(row => row.kind === "FILTER" && !row.void).length, hiddenCount = all.filter(row => row.kind === "HIDDEN").length;
  const shown = rows.filter(row => !search.name || row.normName === search.name);
  const totals = summarize(rows, source);
  const [year, monthNo] = month.key.split("-").map(Number);
  const months = monthList(first ? local(first.docDate).slice(0, 7) : null, month.key, sehMonth().key).map(key => ({ key, label: `${MONTH_NAMES[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}` }));

  const tabs = <span className="seg sk-seg">{(Object.keys(TABS) as Array<keyof typeof TABS>).map(key => <Link key={key} href={query({ src: key, q: undefined, status: undefined, name: undefined })} className={key === tabKey ? "on" : ""} aria-current={key === tabKey ? "page" : undefined}>{TABS[key].label}</Link>)}</span>;

  return <div className="seh-page">
    <header className="sk-head">
      <div><h1>{tab.label} — <em>oldi-berdi</em></h1>
      <p className="sk-sub">Faqat {tab.group} guruhidan · sariq qator — hali kirim qilinmagan, qizil — chiqim kutyapti</p></div>
      <nav className="seg sk-view" aria-label="Ko‘rinish">
        <Link href={query({ view: "list" })} className={stat || season ? "" : "on"} aria-current={stat || season ? undefined : "page"}>📋 Oldi-berdi</Link>
        <Link href={query({ view: "stat" })} className={stat ? "on" : ""} aria-current={stat ? "page" : undefined}>📊 Statistika</Link>
        {tabKey === "seh" && <Link href={query({ view: "season" })} className={season ? "on" : ""} aria-current={season ? "page" : undefined}>📅 Mavsum</Link>}
      </nav>
    </header>
    {search.bot && BOT[search.bot] && <p className="sk-note" role="status">{BOT[search.bot]}</p>}
    {/^\d+-\d+(-more-\w*)?$/.test(search.renorm ?? "") && <p className="sk-note" role="status">Qayta hisoblandi: {search.renorm!.split("-")[0]} ta xabar, {search.renorm!.split("-")[1]} ta qator yangilandi (nom/tur/sana).{search.renorm!.includes("-more") && " Vaqt tugadi — qolganini davom ettirish uchun yana bosing."}</p>}
    {imported && <p className="sk-note" role="status">Tarix: {imported[0]} qo‘shildi, {imported[1]} dublikat, {imported[2]} tekshirish kerak{imported[3] ? `, ${imported[3]} noto‘g‘ri yozuv` : ""}.</p>}
    {stat ? <>
      <nav className="sk-bar" aria-label="Filtrlar">{tabs}</nav>
      <SehStats source={source} period={search.period ?? "month"} query={{ src: tabKey, view: "stat", kind: search.kind, variant: search.variant, from: search.from, to: search.to }}/>
    </> : season ? <SehSeason/> : <>
    <nav className="sk-kpis" aria-label="Holat">
      <Link href={query({ status: undefined })} className={`sk-kpi all${status ? "" : " on"}`} aria-current={status ? undefined : "true"} data-card><small>Jami</small> <StatCounter value={counts.all}/></Link>
      <Link href={query({ status: "done" })} className={`sk-kpi done${status === "done" ? " on" : ""}`} aria-current={status === "done" ? "true" : undefined} data-card><small>✓ Kirim qilingan</small> <StatCounter value={counts.done}/></Link>
      <Link href={query({ status: "pending" })} className={`sk-kpi pending${status === "pending" ? " on" : ""}`} aria-current={status === "pending" ? "true" : undefined} data-card><small>⏳ Kirim qilinmagan</small> <StatCounter value={counts.pending}/></Link>
      <div className="sk-kpi chiqim" data-card><small>⏳ Chiqim qilinmagan</small> <StatCounter value={chiqimPending}/></div>
      {source === "UCS" && <div className="sk-kpi pending" data-card><small>? Filtr kutyapti</small> <StatCounter value={filterPending}/></div>}
      {/* Static: the tab + month + q rows (counts' `found`), whatever the status button; exact cents, so no count-up. */}
      <div className="sk-kpi sum" data-card><small>💰 Summa</small> <b>{usd(counts.sum)}</b><span>narxi yozilgan: {counts.priced} ta</span></div>
    </nav>
    <div className="sk-panel">
    <nav className="sk-bar" aria-label="Filtrlar">
      {tabs}
      <SehSearch key={search.q ?? ""} value={search.q ?? ""} base={query({ q: undefined })}/>
      <details className="sk-month"><summary>{MONTH_NAMES[monthNo - 1]} {year} ▾</summary><div>{months.map(item => <Link key={item.key} href={query({ month: item.key })} className={item.key === month.key ? "on" : ""} aria-current={item.key === month.key ? "true" : undefined}>{item.label}</Link>)}</div></details>
      <a className="btn-ghost" href={`/admin/seh-kirim/export?src=${tabKey}&month=${month.key}${search.q ? `&q=${encodeURIComponent(search.q)}` : ""}${status ? `&status=${status}` : ""}`}>📥 Excel</a>
      {!!(hiddenCount || search.hidden) && <Link className="btn-ghost" href={query({ hidden: search.hidden ? undefined : "1" })}>{search.hidden ? "Yashirilganlarni berkitish" : `Yashirilganlarni ko‘rsatish (${hiddenCount})`}</Link>}
    </nav>
    {search.name && <p className="sk-filter">Filtr: <b>{totals.find(total => total.normName === search.name)?.name ?? search.name}</b> <Link href={query({ name: undefined, status: undefined })}>✕ olib tashlash</Link></p>}

    <div className="sk-wrap"><table className="sk-table sk-list">
      <thead><tr><th>Sana</th><th>Nomi</th><th className="c">Soni</th><th>{tab.who}</th><th>Narx (1 dona)</th><th>Mijoz / izoh</th><th className="r">Summa</th><th className="c">Kirim</th></tr></thead>
      <tbody>
        {shown.map(row => <tr key={row.id} className={`${row.void ? "void" : row.kind === "HIDDEN" ? "sk-off" : row.kind === "FILTER" ? "sk-wait" : row.kirimAt ? "ok" : "no row-pending"}${row.kind === "CHIQIM" ? " sk-out" : ""}`}>
          <td data-label="Sana">{ddmm(row.docDate)} {time(row.message.sentAt)}</td>
          <td data-label="Nomi">
            <span className="sk-name">{row.name}</span>
            <details className="sk-more" open={needsCheck(row.message) && !row.void}>
              <summary>{needsCheck(row.message) ? <span className="sk-check">tekshirish</span> : "⋯"}</summary>
              <p className="sk-raw">{row.message.author ? `${row.message.author}: ` : ""}{row.message.text}</p>
              {needsCheck(row.message) && <form action={editItemAction} className="sk-edit"><input type="hidden" name="id" value={row.id}/><input name="name" defaultValue={row.name} aria-label="Nomi" required/><input name="qty" defaultValue={String(row.qty)} inputMode="decimal" aria-label="Soni" required/><button type="submit">Saqlash</button></form>}
              <form action={voidMessageAction}><input type="hidden" name="id" value={row.message.id}/><input type="hidden" name="void" value={row.void ? "0" : "1"}/><button type="submit" className="sk-link">{row.void ? "Xabarni tiklash" : "Xabar o‘chirilgan — bekor qilish (void)"}</button></form>
              {row.owner && !row.kirimAt && <form action={setOwnerAction}><input type="hidden" name="id" value={row.id}/><button type="submit" name="owner" value="" className="sk-link">↺ Filtrga qaytarish</button></form>}
            </details>
          </td>
          <td data-label="Soni" className="c">{qty(row.qty, row.unit)}</td>
          <td data-label={tab.who}>{row.kind !== "KIRIM" && <span className={`sk-dir ${row.kind}`}>{DIR[row.kind!]}</span>} {row.person ?? "—"}</td>
          {row.void ? <><td data-label="Narx (1 dona)">—</td><td data-label="Mijoz / izoh">—</td><td data-label="Summa" className="r">—</td><td data-label="Kirim" className="c"><span className="sk-muted">{row.message.deletedAt ? "o‘chirilgan" : "bekor qilingan"}</span></td></>
            : row.kind === "FILTER" ? <><td data-label="Narx (1 dona)">{usd(ucsPrice(row.message.text, row.name))}</td><td data-label="Mijoz / izoh">—</td><td data-label="Summa" className="r">{usd(ucsPrice(row.message.text, row.name) && Math.round(row.qty * ucsPrice(row.message.text, row.name)! * 100) / 100)}</td>
              <td data-label="Kimniki?" className="c"><form action={setOwnerAction} className="sk-owner"><input type="hidden" name="id" value={row.id}/><button type="submit" name="owner" value="ME" className="btn-g sk-btn sk-chiqim">Meniki</button><button type="submit" name="owner" value="IKROMJON" className="btn-ghost sk-btn">Ikromjonniki</button></form></td></>
            : row.kind === "HIDDEN" ? <><td colSpan={3}><span className="sk-muted">Ikromjonniki — hisobingizda emas</span></td>
              <td className="c"><form action={setOwnerAction}><input type="hidden" name="id" value={row.id}/><button type="submit" name="owner" value="" className="sk-link">↺ qaytarish</button></form></td></>
            : <KirimForm chiqim={row.kind === "CHIQIM"} initial={row.kind === "CHIQIM" && row.source === "UCS" ? ucsPrice(row.message.text, row.name) : null} id={row.id} name={row.name} qty={row.qty} price={row.kirimPrice} sum={row.kirimSum} buyer={row.buyer} done={row.kirimAt ? `✓ ${ddmm(row.kirimAt)}` : null} title={row.kirimAt ? `${row.kirimBy?.name ?? "—"}, ${ddmm(row.kirimAt)} ${time(row.kirimAt)} — bosib bekor qilish` : undefined}/>}
        </tr>)}
        {!shown.length && <tr><td colSpan={8} className="sk-empty">Bu oyda yozuv yo‘q.</td></tr>}
      </tbody>
    </table></div>
    <datalist id="sk-buyers">{buyers.map(name => <option key={name} value={name}/>)}</datalist>
    </div>

    <section className="sk-sum sk-panel">
      <h2>Oy yakuni</h2>
      <div className="sk-wrap"><table className="sk-table">
        <thead><tr><th>Nomi</th><th className="r">Chiqdi</th><th className="r">Kirim</th><th className="r">Farq</th></tr></thead>
        <tbody>
          {totals.map(total => <tr key={total.normName}>
            <td><Link href={query({ name: total.normName, status: "pending" })}>{total.name}</Link></td>
            <td className="r">{qty(total.out, "dona")}</td><td className="r">{qty(total.kirim, "dona")}</td>
            <td className={`r${total.diff ? " red" : ""}`}>{total.diff ? qty(total.diff, "dona") : "—"}</td>
          </tr>)}
          {!totals.length && <tr><td colSpan={4} className="sk-empty">—</td></tr>}
        </tbody>
      </table></div>
    </section>
    </>}

    <details className="sk-cfg">
      <summary>Sozlamalar (guruhlar va bot)</summary>
      <form action={saveChatsAction} className="sk-edit">
        <label>BK Seh chat ID <input name="seh" defaultValue={settings?.sehChatId ?? ""} placeholder={DEFAULT_CHATS.SEH}/></label>
        <label>UCS chat ID <input name="ucs" defaultValue={settings?.ucsChatId ?? ""} placeholder={DEFAULT_CHATS.UCS}/></label>
        <button type="submit">Saqlash</button>
      </form>
      <HistoryImport/>
      <p>Shaxsiy xabar (tahrir / o‘chirish): {settings?.sehOwnerChatId ? <b>Ulangan ✓</b> : "ulanmagan"}</p>
      {search.link && settings?.sehLinkCode && <p className="sk-note">Telegram’da oching: <a href={`https://t.me/krimchiqimyordamchibot?start=${settings.sehLinkCode}`}>t.me/krimchiqimyordamchibot</a> yoki botga yozing: <code>/start {settings.sehLinkCode}</code></p>}
      <form action={linkOwnerAction}><button type="submit" className="sk-link">Shaxsiy xabarni ulash</button></form>
      <form action={renormalizeAction}><input type="hidden" name="cursor" value={search.renorm?.split("-more-")[1] ?? ""}/><button type="submit" className="sk-link">Nomlarni qayta hisoblash (barcha xabarlar){search.renorm?.includes("-more") && " — davom ettirish"}</button></form>
      <form action={connectBotAction}><button type="submit" className="sk-link">Botni ulash (webhook, bir marta)</button></form>
    </details>
    <PageMotion/>
  </div>;
}
