"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Dialog } from "@/components/admin/bklead/dialog";
import { answerSellerConfirmAction, cancelOrderAction, confirmNoRequestAction, createNoRequestAction, editOrderAction, requestCorrectionAction, resendTelegramAction, setOrderTestAction, transitionOrderAction } from "@/app/admin/(sex)/seh/actions";
import type { OrderRow } from "@/lib/sex/queries";
import { ACTION_LABEL, SELLER_CONFIRM_LABEL, STATUS_LABEL, STATUS_TONE, actionFor, isClosedMonth, matchesOrder, monthName, partMatches, type OrderAction } from "@/lib/sex/rules";
import { formatUsd } from "@/lib/prays/rules";
import { AcceptedBadge, WorkingStatus } from "./working-progress";
import { BusyLabel, DownloadButton, LinkButton, PendingArea, startNavigationProgress } from "@/components/admin/feedback";

type Option = { id: string; name: string };
/** group: the product's category ("Sehdan alohida chiqadi"), used for <optgroup> and search. */
type PartOption = { id: string; label: string; group?: string };
type Props = {
  view?: "active" | "cancelled" | "test";
  role: string; userName: string; rows: OrderRow[]; month: { key: string; label: string }; months: Array<{ key: string; label: string }>;
  parts: PartOption[]; sellers: Option[]; customers: Option[];
  /** Rendered under the header (the seller's "Seh navbati"). */
  top?: React.ReactNode;
  /** Closed month (staff): left the workshop / moved on / cancelled. */
  summary?: { issued: number; carried: number; cancelled: number } | null;
  /** "Ko‘rib tahrirlash" from Tasdiqlash kerak: open the edit form of this order for that request. */
  fix?: { orderId: string; requestId: string } | null;
};

/** Search over the order list (number "11-04" / "1104", product, customer, seller), 200 ms after typing stops. */
export function useOrderSearch(rows: OrderRow[]) {
  const [query, setQuery] = useState(""), [applied, setApplied] = useState("");
  useEffect(() => { const timer = setTimeout(() => setApplied(query), 200); return () => clearTimeout(timer); }, [query]);
  const shown = applied.trim() ? rows.filter(row => matchesOrder(row, applied)) : rows;
  const input = <label className="sx-search" style={{ flex: "none" }}><Search size={15} color="var(--mut)"/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Qidirish: 11-04, mahsulot, mijoz, sotuvchi" aria-label="Zakazlarni qidirish"/>{query && <button type="button" className="sx-btn is-sm" onClick={() => { setQuery(""); setApplied(""); }} aria-label="Tozalash">×</button>}</label>;
  return { input, shown, empty: !!applied.trim() && !shown.length && rows.length > 0 };
}
const noSubscribe = () => () => {};
const lower = (monthKey: string) => monthName(monthKey).toLowerCase();
/** "Oktabrdan o‘tdi" + the old number, crossed out. */
export function CarriedNote({ row }: { row: OrderRow }) {
  if (!row.carriedFrom) return null;
  return <div className="sx-carried"><span className="sx-pill is-sm is-yellow">{monthName(`0000-${row.carriedFrom.slice(0, 2)}`)}dan o‘tdi</span> <small>eski raqam: <s>{row.carriedFrom}</s></small></div>;
}

const WAIT_TEXT = { NEW: "Seh qabul qilishi kutilmoqda", ACCEPTED: "Navbatda · terish kutilmoqda", STARTED: "Sehda terilmoqda", ISSUED: "Omborga qabul kutilmoqda", RECEIVED: "✓ Yopildi", RECEIVED_STORE: "Omborda · mijozga yuklash kutilmoqda", CLIENT_LOADED: "✓ Mijozga yuklandi", CANCELLED: "Bekor qilingan" } as const;
// Phone screen "Seh zakazlari": Navbatda / Terilmoqda / Tayyor over the statuses.
const STAGES = [
  { key: "all", label: "Hammasi", has: () => true },
  { key: "queue", label: "Navbatda", has: (status: OrderRow["status"]) => status === "NEW" || status === "ACCEPTED" },
  { key: "work", label: "Terilmoqda", has: (status: OrderRow["status"]) => status === "STARTED" },
  { key: "done", label: "Tayyor", has: (status: OrderRow["status"]) => status === "ISSUED" || status === "RECEIVED" || status === "RECEIVED_STORE" || status === "CLIENT_LOADED" },
] as const;
/** "🛠 seh kiritdi · ⏳ tasdiq kutilmoqda" / "· ✓ tasdiqlandi" / "✕ sotuvchi: meniki emas" (+ reason). */
export function ConfirmBadge({ row }: { row: Pick<OrderRow, "sellerConfirm" | "sellerRejectReason"> }) {
  if (!row.sellerConfirm) return null;
  const tone = row.sellerConfirm === "PENDING" ? "is-yellow" : row.sellerConfirm === "CONFIRMED" ? "is-green" : "is-red";
  return <span className={`sx-pill is-sm ${tone}`} style={{ marginTop: 4, whiteSpace: "normal" }}>{SELLER_CONFIRM_LABEL[row.sellerConfirm]}{row.sellerRejectReason ? ` · “${row.sellerRejectReason}”` : ""}</span>;
}
/** Filled bar per process step (design `.steps`). */
export const StepBar = ({ row }: { row: OrderRow }) => <div className="steps" aria-hidden="true">{row.steps.map(step => <i key={step.label} className={step.state === "done" ? "f" : undefined}/>)}</div>;
const queueLabel = (row: OrderRow) => (row.queue ? `${STATUS_LABEL.ACCEPTED} (${row.queue}-navbat)` : STATUS_LABEL.ACCEPTED);

export function OrdersBoard({ view = "active", role, userName, rows, month, months, parts, sellers, customers, top, summary, fix }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Month change: the old table stays visible, dimmed, until the new month is rendered.
  const [monthPending, startMonth] = useTransition();
  // Which button was pressed ("<orderId>:<action>"), so only that one shows the spinner.
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [issuing, setIssuing] = useState<OrderRow | null>(null);
  // "Rama qo‘shilmagan": condenser series changed (row.frame is filled for SUPER_ADMIN / ADMIN only).
  const [frameOnly, setFrameOnly] = useState(false), frameCount = rows.filter(row => row.frame).length;
  const [noRequestOpen, setNoRequestOpen] = useState(false);
  const [cancelling, setCancelling] = useState<OrderRow | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [asking, setAsking] = useState<OrderRow | null>(null), [askReason, setAskReason] = useState(""), [asked, setAsked] = useState("");
  const [editing, setEditing] = useState<{ row: OrderRow; requestId: string | null } | null>(() => { const row = fix && rows.find(item => item.id === fix.orderId); return row ? { row, requestId: fix.requestId } : null; });
  const boss = role === "SUPER_ADMIN", workshop = role === "WORKSHOP", seller = role === "SELLER", staff = !workshop && !seller;
  // A seller sees the orders the workshop entered for them and still waits on their answer first.
  const search = useOrderSearch(seller ? [...rows].sort((a, b) => Number(b.sellerConfirm === "PENDING") - Number(a.sellerConfirm === "PENDING")) : rows);
  const [rejecting, setRejecting] = useState<OrderRow | null>(null), [rejectReason, setRejectReason] = useState("");
  // Staff: "🛠 Seh kiritgan" / "⏳ Tasdiqsiz".
  const [entered, setEntered] = useState<"all" | "pending" | null>(null);
  const [stage, setStage] = useState<(typeof STAGES)[number]["key"]>("all");
  // "Oktabrdan N ta zakaz o‘tdi": shown once per month on this device.
  const carried = rows.filter(row => row.monthKey === month.key && row.carriedFrom), bannerKey = `seh-carried-${month.key}`;
  const seen = useSyncExternalStore(noSubscribe, () => { try { return !!localStorage.getItem(bannerKey); } catch { return false; } }, () => true);
  const [closedBanner, setClosedBanner] = useState(false), banner = !seen && !closedBanner;
  const hideBanner = () => { setClosedBanner(true); try { localStorage.setItem(bannerKey, "1"); } catch { /* private mode */ } };
  // "/admin/seh#order-<id>" (dashboard "Diqqat talab"): scroll to that order and highlight it.
  useEffect(() => {
    const row = window.location.hash.startsWith("#order-") ? document.getElementById(window.location.hash.slice(1)) : null;
    if (!row) return;
    row.dataset.focus = "1";
    row.scrollIntoView({ block: "center" });
  }, []);
  const cancelledView = view === "cancelled";
  const showView = (next: "active" | "cancelled" | "test") => { startNavigationProgress(); startMonth(() => router.push(`/admin/seh?month=${month.key}${next === "active" ? "" : `&status=${next}`}`)); };
  const run = (task: () => Promise<{ ok: boolean; error?: string }>, after?: () => void, key: string | null = null) => {
    setBusyKey(key);
    startTransition(async () => {
      setError("");
      const result = await task();
      if (!result.ok) { setError(result.error ?? "Xatolik."); return; }
      after?.(); router.refresh();
    });
  };
  const isBusy = (key: string) => pending && busyKey === key;
  const act = (row: OrderRow, action: OrderAction) => {
    if (action === "issue" && row.type === "ZAPCHAST") { setIssuing(row); return; }
    run(() => transitionOrderAction({ id: row.id, action }), undefined, `${row.id}:${action}`);
  };
  const count = (status: OrderRow["status"]) => rows.filter(row => row.status === status).length;
  const stats = [{ k: "Qabul qilishim kerak", v: count("NEW"), tone: "is-blue" }, { k: "Ishlanmoqda · chiqarishim kerak", v: count("ACCEPTED"), tone: "is-yellow" }];
  const title = workshop ? `Mening vazifalarim · ${userName}` : seller ? "Mening zakazlarim" : `Seh zakazlari · ${month.label}`;
  const subtitle = workshop ? "Zapchast va agregat zakazlari · qabul qiling, chiqqach “Chiqib ketdi” bosing" : seller ? "Bergan zakazlaringiz va ularning holati" : boss ? "Hammasini ko‘rasiz · sizning tugmangiz faqat “Krimga oldim”" : "Hammasini ko‘rasiz · holatni seh va Super Admin o‘zgartiradi";

  const inStage = STAGES.find(item => item.key === stage)!.has;
  const shown = (frameOnly ? search.shown.filter(row => row.frame) : search.shown).filter(row => (view !== "active" || inStage(row.status)) && (!entered || (entered === "pending" ? row.sellerConfirm === "PENDING" : !!row.sellerConfirm)));
  // One status cell and one action cell for the table and the phone cards.
  const statusCell = (row: OrderRow) => <>{row.status === "STARTED" ? <AcceptedBadge label={STATUS_LABEL.STARTED} dueDate={row.dueDate}/> : <span className={`sx-pill is-${STATUS_TONE[row.status]}`}>{row.status === "ACCEPTED" ? queueLabel(row) : STATUS_LABEL[row.status]}</span>}{row.overdue && <div className="sx-muted" style={{ color: "#fb7185", fontWeight: 700, marginTop: 4 }}>24 soatdan oshdi</div>}</>;
  const actions = (row: OrderRow) => {
    if (row.closed && !boss) return asked === row.id ? <span className="sx-muted">✓ So‘rov yuborildi</span> : <button type="button" className="sx-btn is-md" disabled={pending} onClick={() => { setError(""); setAskReason(""); setAsking(row); }}>✏️ Tuzatish so‘rash</button>;
    const action = actionFor(role, row.status); return <>
              {row.closed && boss && <div style={{ marginBottom: 6 }}><button type="button" className="sx-btn is-md is-primary" disabled={pending} onClick={() => { setError(""); setEditing({ row, requestId: null }); }}>Tahrirlash</button></div>}
              {action ? <button type="button" className={`sx-btn is-md ${action === "receive" ? "is-red" : "is-primary"}`} disabled={pending} aria-busy={isBusy(`${row.id}:${action}`)} onClick={() => act(row, action)}><BusyLabel busy={isBusy(`${row.id}:${action}`)}>{ACTION_LABEL[action]}</BusyLabel></button>
                : seller && row.sellerConfirm === "PENDING" ? <span className="sx-actions" style={{ flexWrap: "wrap" }}>
                  <button type="button" className="sx-btn is-md is-primary" disabled={pending} onClick={() => run(() => answerSellerConfirmAction({ id: row.id, answer: "ok" }), undefined, `${row.id}:ok`)}><BusyLabel busy={isBusy(`${row.id}:ok`)}>✓ To‘g‘ri</BusyLabel></button>
                  <button type="button" className="sx-btn is-md is-danger-ghost" disabled={pending} onClick={() => { setError(""); setRejectReason(""); setRejecting(row); }}>✕ Meniki emas</button>
                </span>
                : seller && row.noRequest && !row.sellerConfirmed ? <button type="button" className="sx-btn is-md is-primary" disabled={pending} onClick={() => run(() => confirmNoRequestAction(row.id), undefined, `${row.id}:confirm`)}><BusyLabel busy={isBusy(`${row.id}:confirm`)}>Tasdiqlayman</BusyLabel></button>
                : row.status !== "STARTED" && <span className="sx-muted">{row.status === "RECEIVED_STORE" && row.purpose === "SHOP" ? "✓ Omborda" : WAIT_TEXT[row.status]}</span>}
              {row.status === "STARTED" && row.startedAt && <WorkingStatus acceptedAt={row.startedAt} dueDate={row.dueDate}/>}
              {row.cancelled && <div className="sx-muted" style={{ marginTop: 4 }}>{row.cancelled.by ?? "—"} · {row.cancelled.at}{row.cancelled.reason ? <><br/>Sabab: {row.cancelled.reason}</> : null}</div>}
              {row.canCancel && <div style={{ marginTop: 6 }}><button type="button" className="sx-btn is-sm is-danger-ghost" disabled={pending} onClick={() => { setError(""); setCancelReason(""); setCancelling(row); }}>Bekor qilish</button></div>}
              {row.canMarkTest && <div style={{ marginTop: 6 }}><button type="button" className="sx-btn is-sm" disabled={pending} onClick={() => run(() => setOrderTestAction({ id: row.id, isTest: !row.isTest }), undefined, `${row.id}:test`)}><BusyLabel busy={isBusy(`${row.id}:test`)}>{row.isTest ? "Testdan olib tashlash" : "Test deb belgilash"}</BusyLabel></button></div>}
              {row.telegramFailed && (boss || role === "ADMIN") && <div className="sx-tg-fail">Telegramga yuborilmadi · <button type="button" className="sx-btn is-sm is-danger-ghost" disabled={pending} onClick={() => run(() => resendTelegramAction(row.id), undefined, `${row.id}:resend`)}><BusyLabel busy={isBusy(`${row.id}:resend`)} busyText="Yuborilmoqda…">qayta yuborish</BusyLabel></button></div>}
  </>; };

  return <div className="sx">
    <div className="sx-head">
      <div><span className="sx-crumb">Seh / {workshop ? "Vazifalar" : "Zakazlar"}</span><h1>{title}</h1><p className="sx-lead">{subtitle}</p></div>
      <div className="sx-actions">
        {!workshop && <><LinkButton className="sx-btn is-outline" href="/admin/seh/new?type=agregat">+ Zborka buyurtmasi</LinkButton><LinkButton className="sx-btn is-outline" href="/admin/seh/new?type=zapchast">+ Zapchast zayavkasi</LinkButton></>}
        {workshop && <button type="button" className="sx-btn is-warn" onClick={() => setNoRequestOpen(true)} disabled={!parts.length}>+ Zayavkasiz chiqim</button>}
        {boss && <DownloadButton className="sx-btn is-primary" href={`/admin/seh/export?month=${month.key}`} fallbackName={`seh-zakazlari-${month.key}.xlsx`}/>}
      </div>
    </div>
    {top}
    {staff && <div className="sx-chips sx-month-tabs" aria-label="Oy">{months.map(item => <button key={item.key} type="button" className="sx-chip" aria-pressed={item.key === month.key} disabled={monthPending} onClick={() => { startNavigationProgress(); startMonth(() => router.push(`/admin/seh?month=${item.key}`)); }}>{isClosedMonth(item.key) ? `🔒 ${item.label}` : item.label}</button>)}</div>}
    {banner && carried.length > 0 && <p className="sx-note" role="status" style={{ display: "flex", gap: 8, alignItems: "center" }}><span style={{ flex: 1 }}>↪ {monthName(`0000-${carried[0].carriedFrom!.slice(0, 2)}`)}dan {carried.length} ta zakaz o‘tdi</span><button type="button" className="sx-btn is-sm" onClick={hideBanner} aria-label="Yopish">×</button></p>}
    {summary && <div className="sx-card" style={{ padding: 14 }}><b>🔒 {month.label} yopildi</b><div className="sx-stats" style={{ marginTop: 10 }}>{([["chiqib ketdi", summary.issued], ["keyingi oyga o‘tdi", summary.carried], ["bekor", summary.cancelled]] as const).map(([label, value]) => <div key={label} className="sx-stat is-flat" data-card><span>{label}</span><strong>{value}</strong></div>)}</div></div>}

    {!workshop && <div className="sx-chips" aria-label="Zakazlar">
      <button type="button" className="sx-chip" aria-pressed={view === "active"} disabled={monthPending} onClick={() => showView("active")}>Faol</button>
      <button type="button" className="sx-chip" aria-pressed={cancelledView} disabled={monthPending} onClick={() => showView("cancelled")}>Bekor qilingan</button>
      {staff && <button type="button" className="sx-chip" aria-pressed={view === "test"} disabled={monthPending} onClick={() => showView("test")}>Test</button>}
      {staff && (["all", "pending"] as const).map(key => <button key={key} type="button" className="sx-chip" aria-pressed={entered === key} onClick={() => setEntered(entered === key ? null : key)}>{key === "all" ? "🛠 Seh kiritgan" : "⏳ Tasdiqsiz"} · {rows.filter(row => key === "all" ? !!row.sellerConfirm : row.sellerConfirm === "PENDING").length}</button>)}
      {frameCount > 0 && <button type="button" className="sx-chip" aria-pressed={frameOnly} onClick={() => setFrameOnly(!frameOnly)}>⚠️ Rama qo‘shilmagan: {frameCount} ta</button>}
    </div>}
    {view === "test" && <p className="sx-note">Test zakazlari statistika, Excel eksport va navbat raqamlariga kirmaydi.</p>}
    {!workshop && view === "active" && <div className="seg" role="group" aria-label="Bosqich">{STAGES.map(item => <button key={item.key} type="button" className={stage === item.key ? "on" : undefined} aria-pressed={stage === item.key} onClick={() => setStage(item.key)}>{item.label} · {rows.filter(row => item.has(row.status)).length}</button>)}</div>}
    {workshop && view === "active" && <div className="sx-stats">{stats.map(stat => <div key={stat.k} className={`sx-stat is-flat ${stat.tone}`} data-card><span>{stat.k}</span><strong>{stat.v}</strong></div>)}</div>}
    {error && <p className="sx-note is-error" role="alert">{error}</p>}
    {search.input}

    <PendingArea pending={monthPending}><div className="sx-card">
      <div className={`sx-table-wrap${seller ? " has-mobile-cards" : ""}`}><table className="sx-table" style={{ minWidth: 1180 }}>
        <thead><tr><th>№</th><th>Sana</th><th>Turi</th><th>Mahsulot</th><th>Zayavka beruvchi</th><th>Kimga</th><th>Jarayon</th><th>Holat</th><th>Amal</th></tr></thead>
        <tbody>{shown.map(row => {
          return <tr key={row.id} id={`order-${row.id}`} className={row.overdue ? "is-late" : row.isNew ? "is-new" : ""}>
            <td><NumberCell row={row} month={month.key}/></td>
            <td style={{ color: "var(--tx)", whiteSpace: "nowrap" }}>{row.day}</td>
            <td><span className="sx-tag">{row.kind === "AGREGAT" ? "Agregat" : "Zapchast"}</span>{row.isTest && <><br/><span className="sx-pill is-sm is-grey" style={{ marginTop: 4 }}>Test</span></>}{row.noRequest && <><br/><span className="sx-pill is-sm is-orange" style={{ marginTop: 4 }}>Zayavkasiz</span></>}{row.sellerConfirm && <><br/><ConfirmBadge row={row}/></>}{row.frame && <><br/><span className="sx-pill is-sm is-yellow" style={{ marginTop: 4, whiteSpace: "nowrap" }}>⚠️ Rama qo‘shilmagan · {row.frame}</span></>}</td>
            <td style={{ minWidth: 220, fontWeight: 600, lineHeight: 1.35 }}><div>{row.product}{row.dueDate && <div className="sx-muted" style={{ fontWeight: 500 }}>Muddat: {row.dueDate.split("-").reverse().join(".")}</div>}{row.note && <div className="sx-muted" style={{ fontWeight: 500 }}>Izoh: {row.note}</div>}{row.prices && <PriceLine prices={row.prices}/>}{row.frame && <div className="sx-pill is-yellow" role="note" style={{ marginTop: 6, borderRadius: 8, padding: "6px 10px", whiteSpace: "normal", fontWeight: 600, lineHeight: 1.4 }}>{row.sellerName} zakazida kondensator turi o‘zgargan ({row.frame}). Rama narxi hisobga qo‘shilmagan — rama haqqini qo‘shib hisoblang.</div>}</div></td>
            <td><div style={{ display: "grid", gap: 2 }}><b style={{ fontWeight: 600 }}>{row.sellerName}</b><span className="sx-muted">{row.sellerAt}</span></div></td>
            <td style={{ fontWeight: 700, color: row.purpose === "SHOP" ? "var(--mut)" : "var(--limeTx)" }}>{row.purpose === "SHOP" ? "Vitrina" : `Mijoz: ${row.customerName ?? "—"}`}</td>
            <td style={{ minWidth: 230 }}><StepBar row={row}/><div className="sx-steps" style={{ marginTop: 8 }}>{row.steps.map(step => <span key={step.label} className={`sx-step ${step.state === "done" ? "is-done" : step.state === "wait" ? "is-wait" : ""}`}><b>{step.label}:</b> {step.text}</span>)}</div></td>
            <td>{statusCell(row)}</td>
            <td style={{ minWidth: 210 }}>{actions(row)}</td>
          </tr>;
        })}</tbody>
      </table>
      {seller && <ul className="admin-mobile-cards">{shown.map(row => {
        // The last step that has happened (or is waiting) is the one that matters on a phone.
        const step = row.steps.filter(item => item.state === "done" || item.state === "wait").at(-1) ?? row.steps[0];
        return <li key={row.id} className="admin-mobile-card">
          <div className="admin-mobile-card-head"><div><strong><span className="num-g" style={{ fontSize: 20 }}>{row.number}</span> · {row.day}</strong><NumberCell row={row} month={month.key} note/><small>{row.purpose === "SHOP" ? "Vitrina" : `Mijoz: ${row.customerName ?? "—"}`}</small><ConfirmBadge row={row}/></div><span className="sx-tag">{row.kind === "AGREGAT" ? "Agregat" : "Zapchast"}</span></div>
          <div style={{ fontWeight: 600, lineHeight: 1.35, overflowWrap: "anywhere" }}>{row.product}{row.dueDate && <div className="sx-muted" style={{ fontWeight: 500 }}>Muddat: {row.dueDate.split("-").reverse().join(".")}</div>}{row.note && <div className="sx-muted" style={{ fontWeight: 500 }}>Izoh: {row.note}</div>}{row.prices && <PriceLine prices={row.prices}/>}</div>
          <StepBar row={row}/>
          {step && <span className={`sx-step ${step.state === "done" ? "is-done" : step.state === "wait" ? "is-wait" : ""}`}><b>{step.label}:</b> {step.text}</span>}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}><div>{statusCell(row)}</div><div>{actions(row)}</div></div>
        </li>;
      })}</ul>}
      {search.empty && <p className="sx-muted" style={{ padding: 16, textAlign: "center" }}>Topilmadi</p>}
      {!rows.length && <p className="sx-muted" style={{ padding: 16, textAlign: "center" }}>{workshop ? "Hozircha vazifa yo‘q." : "Zakazlar yo‘q."}</p>}
      </div>
    </div></PendingArea>

    {issuing && <Dialog title={`${issuing.number} · Chiqib ketdi`} onClose={() => setIssuing(null)} busy={pending}>
      <IssueForm row={issuing} busy={pending} onSubmit={issuedQty => run(() => transitionOrderAction({ id: issuing.id, action: "issue", issuedQty }), () => setIssuing(null))}/>
      {error && <p className="sx-note is-error" role="alert" style={{ marginTop: 10 }}>{error}</p>}
    </Dialog>}
    {cancelling && <Dialog title={`${cancelling.number} · bekor qilish`} onClose={() => setCancelling(null)} busy={pending}>
      <form style={{ display: "grid", gap: 12 }} onSubmit={event => { event.preventDefault(); run(() => cancelOrderAction({ id: cancelling.id, reason: cancelReason.trim() || null }), () => setCancelling(null), `${cancelling.id}:cancel`); }}>
        <p className="sx-muted" style={{ fontSize: 14 }}>{cancelling.product}</p>
        <p className="sx-note">Zakaz o‘chirilmaydi — “Bekor qilingan” filtrida qoladi. Seh mas’uliga Telegramda “❌ {cancelling.number} bekor qilindi” boradi.</p>
        {boss && <label className="sx-field">Sabab<textarea value={cancelReason} onChange={event => setCancelReason(event.target.value)} maxLength={300} required minLength={3} placeholder="Masalan: mijoz fikridan qaytdi"/></label>}
        {error && <p className="sx-note is-error" role="alert">{error}</p>}
        <div className="sx-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="sx-btn" onClick={() => setCancelling(null)} disabled={pending}>Yo‘q</button>
          <button type="submit" className="sx-btn is-red" disabled={pending || (boss && cancelReason.trim().length < 3)}><BusyLabel busy={isBusy(`${cancelling.id}:cancel`)} busyText="Bekor qilinmoqda…">Ha, bekor qilish</BusyLabel></button>
        </div>
      </form>
    </Dialog>}
    {rejecting && <Dialog title={`${rejecting.number} · meniki emas`} onClose={() => setRejecting(null)} busy={pending}>
      <form style={{ display: "grid", gap: 12 }} onSubmit={event => { event.preventDefault(); run(() => answerSellerConfirmAction({ id: rejecting.id, answer: "no", reason: rejectReason.trim() || null }), () => setRejecting(null), `${rejecting.id}:no`); }}>
        <p className="sx-muted" style={{ fontSize: 14 }}>{rejecting.product}</p>
        <p className="sx-note">Zakaz to‘xtatiladi, seh guruhiga xabar boradi, Super Admin hal qiladi.</p>
        <label className="sx-field">Sabab <small>· ixtiyoriy</small><textarea value={rejectReason} onChange={event => setRejectReason(event.target.value)} maxLength={300} placeholder="Masalan: bu mijoz meniki emas"/></label>
        {error && <p className="sx-note is-error" role="alert">{error}</p>}
        <button type="submit" className="sx-btn is-red" disabled={pending}><BusyLabel busy={isBusy(`${rejecting.id}:no`)}>✕ Meniki emas</BusyLabel></button>
      </form>
    </Dialog>}
    {asking && <Dialog title={`${asking.number} · tuzatish so‘rash`} onClose={() => setAsking(null)} busy={pending}>
      <form style={{ display: "grid", gap: 12 }} onSubmit={event => { event.preventDefault(); run(() => requestCorrectionAction({ id: asking.id, reason: askReason }), () => { setAsked(asking.id); setAsking(null); }, `${asking.id}:ask`); }}>
        <p className="sx-muted" style={{ fontSize: 14 }}>{asking.product}</p>
        <p className="sx-note">Bu oy yopilgan — o‘zgartirishni Super Admin qiladi. So‘rov unga Telegram va “Tasdiqlash kerak” ga boradi.</p>
        <label className="sx-field">Sabab<textarea value={askReason} onChange={event => setAskReason(event.target.value)} maxLength={500} required minLength={3} placeholder="Masalan: soni 1 emas 2 ta chiqqan"/></label>
        {error && <p className="sx-note is-error" role="alert">{error}</p>}
        <button type="submit" className="sx-btn is-primary" disabled={pending || askReason.trim().length < 3}><BusyLabel busy={isBusy(`${asking.id}:ask`)}>So‘rov yuborish</BusyLabel></button>
      </form>
    </Dialog>}
    {editing && <Dialog title={`${editing.row.number} · tahrirlash`} onClose={() => setEditing(null)} busy={pending}>
      <EditForm row={editing.row} busy={pending} onSubmit={draft => run(() => editOrderAction({ id: editing.row.id, requestId: editing.requestId, ...draft }), () => setEditing(null))}/>
      {error && <p className="sx-note is-error" role="alert" style={{ marginTop: 10 }}>{error}</p>}
    </Dialog>}
    {noRequestOpen && <Dialog title="Zayavkasiz chiqim" onClose={() => setNoRequestOpen(false)} busy={pending} wide>
      <NoRequestForm parts={parts} sellers={sellers} customers={customers} busy={pending} onSubmit={draft => run(() => createNoRequestAction(draft), () => setNoRequestOpen(false))}/>
      {error && <p className="sx-note is-error" role="alert" style={{ marginTop: 10 }}>{error}</p>}
    </Dialog>}
  </div>;
}

/** Its "MM-NN" (+ carried note); in a closed month an order that moved on shows its old number and where it went. `note`: the note only (phone card head). */
function NumberCell({ row, month, note = false }: { row: OrderRow; month: string; note?: boolean }) {
  if (row.monthKey > month) return <>{!note && <b className="num-g">{row.carriedFrom ?? row.number}</b>}<div className="sx-muted">→ {lower(row.monthKey)}ga o‘tdi ({row.number})</div></>;
  return <>{!note && <b className="num-g" style={{ fontSize: 17 }}>{row.number}</b>}<CarriedNote row={row}/></>;
}

/** SUPER_ADMIN edit: recipient, note, quantity, and per item "so‘raldi" / "berildi". */
function EditForm({ row, busy, onSubmit }: { row: OrderRow; busy: boolean; onSubmit: (draft: { customerName: string | null; note: string | null; qty: number; items: Array<{ id: string; qty: number; issuedQty: number | null }> }) => void }) {
  const [customerName, setCustomerName] = useState(row.customerName ?? ""), [note, setNote] = useState(row.note ?? ""), [qty, setQty] = useState(String(row.qty));
  const [items, setItems] = useState(row.items.map(item => ({ id: item.id, title: item.title, qty: String(item.qty), issuedQty: item.issuedQty == null ? "" : String(item.issuedQty) })));
  const whole = (value: string) => /^\d{1,4}$/.test(value);
  const valid = whole(qty) && Number(qty) >= 1 && items.every(item => whole(item.qty) && (item.issuedQty === "" || whole(item.issuedQty)));
  const set = (index: number, patch: Partial<(typeof items)[number]>) => setItems(items.map((item, i) => i === index ? { ...item, ...patch } : item));
  return <form style={{ display: "grid", gap: 10 }} onSubmit={event => { event.preventDefault(); if (valid) onSubmit({ customerName: customerName.trim() || null, note: note.trim() || null, qty: Number(qty), items: items.map(item => ({ id: item.id, qty: Number(item.qty), issuedQty: item.issuedQty === "" ? null : Number(item.issuedQty) })) }); }}>
    {row.purpose === "CLIENT" && <label className="sx-field">Mijoz<input value={customerName} onChange={event => setCustomerName(event.target.value)} maxLength={160}/></label>}
    {row.type === "AGREGAT" && <label className="sx-field">Soni<input className="sx-input" value={qty} onChange={event => setQty(event.target.value)} inputMode="numeric"/></label>}
    {items.map((item, index) => <div key={item.id} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 80px 80px", gap: 8, alignItems: "end" }}>
      <span style={{ fontWeight: 600 }}>{item.title}</span>
      <label className="sx-field">so‘raldi<input className="sx-input" value={item.qty} onChange={event => set(index, { qty: event.target.value })} inputMode="numeric"/></label>
      <label className="sx-field">berildi<input className="sx-input" value={item.issuedQty} onChange={event => set(index, { issuedQty: event.target.value })} inputMode="numeric" placeholder="—"/></label>
    </div>)}
    <label className="sx-field">Izoh<input value={note} onChange={event => setNote(event.target.value)} maxLength={500}/></label>
    <p className="sx-note">Har bir o‘zgarish Faoliyat tarixiga yoziladi (oldin / keyin).</p>
    <button type="submit" className="sx-btn is-primary" disabled={busy || !valid}><BusyLabel busy={busy}>Saqlash</BusyLabel></button>
  </form>;
}

function PriceLine({ prices }: { prices: NonNullable<OrderRow["prices"]> }) {
  return <div className="sx-muted" style={{ fontWeight: 600 }}>Prays narxi {prices.negotiated ? "kelishiladi" : formatUsd(prices.totalBaseUsd ?? null)}</div>;
}

/** "berildi" per item: defaults to the requested quantity, the workshop corrects it. */
export function IssueForm({ row, busy, onSubmit }: { row: OrderRow; busy: boolean; onSubmit: (issued: Record<string, number>) => void }) {
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(row.items.map(item => [item.id, String(item.qty)])));
  const parsed = Object.fromEntries(Object.entries(values).map(([id, value]) => [id, Number(value)]));
  const valid = Object.values(parsed).every(value => Number.isInteger(value) && value >= 0);
  return <form style={{ display: "grid", gap: 10 }} onSubmit={event => { event.preventDefault(); if (valid) onSubmit(parsed); }}>
    {row.items.map(item => <div key={item.id} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 90px 110px", gap: 10, alignItems: "center", padding: "8px 0", borderTop: "1px solid var(--bd)" }}>
      <span style={{ fontWeight: 600 }}>{item.title}</span><span className="sx-muted">so‘raldi: {item.qty}</span>
      <label className="sx-muted" style={{ display: "flex", alignItems: "center", gap: 6 }}>berildi<input className="sx-input" style={{ width: 56, height: 34 }} value={values[item.id]} onChange={event => setValues({ ...values, [item.id]: event.target.value })} inputMode="numeric" aria-label={`${item.title} — berilgan soni`}/></label>
    </div>)}
    <button type="submit" className="sx-btn is-primary" disabled={busy || !valid} style={{ height: 48, borderRadius: 12 }}><BusyLabel busy={busy}>Berib yubordim</BusyLabel></button>
  </form>;
}

export function NoRequestForm({ parts, sellers, customers, busy, onSubmit }: { parts: PartOption[]; sellers: Option[]; customers: Option[]; busy: boolean; onSubmit: (draft: Record<string, unknown>) => void }) {
  const [sellerId, setSellerId] = useState(""), [items, setItems] = useState([{ partId: "", qty: "1" }]), [purpose, setPurpose] = useState<"SHOP" | "CLIENT">("SHOP"), [customer, setCustomer] = useState(""), [note, setNote] = useState("");
  const ready = sellerId && items.every(item => item.partId && Number(item.qty) >= 1) && (purpose === "SHOP" || customer.trim());
  const known = customers.find(item => item.name === customer.trim());
  return <form style={{ display: "grid", gap: 12 }} onSubmit={event => { event.preventDefault(); if (ready) onSubmit({ sellerId, purpose, customerId: purpose === "CLIENT" ? known?.id ?? null : null, customerName: purpose === "CLIENT" ? customer.trim() : null, dueDate: null, note: note.trim() || null, items: items.map(item => ({ productId: item.partId, qty: Number(item.qty) })) }); }}>
    <p className="sx-note">Shoshilinch berilgan tovar: “Chiqib ketdi” holatida yoziladi, sotuvchi tasdiqlaydi, Super Admin krimga oladi.</p>
    <label className="sx-field">Sotuvchi<select value={sellerId} onChange={event => setSellerId(event.target.value)} required><option value="">Tanlang</option>{sellers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <PartRows parts={parts} items={items} setItems={setItems}/>
    <PurposePicker purpose={purpose} setPurpose={setPurpose} customer={customer} setCustomer={setCustomer} customers={customers}/>
    <label className="sx-field">Izoh<input value={note} onChange={event => setNote(event.target.value)} maxLength={500}/></label>
    <button type="submit" className="sx-btn is-primary" disabled={busy || !ready} style={{ height: 48, borderRadius: 12 }}><BusyLabel busy={busy}>Chiqimni yozish</BusyLabel></button>
  </form>;
}

/** Options grouped by category; the search keeps every word (name or category); a chosen item always stays in its list. */
/** Goods of a request: chosen ones as cards (qty − n +, "Almashtirish"), the open row as a picker — category tiles → tappable rows, with search. */
export function PartRows({ parts, items, setItems, priceOf }: { parts: PartOption[]; items: Array<{ partId: string; qty: string }>; setItems: (items: Array<{ partId: string; qty: string }>) => void; priceOf?: (partId: string) => string | null }) {
  const [query, setQuery] = useState(""), [cat, setCat] = useState<string | null>(null), [editing, setEditing] = useState<number | null>(null);
  const byId = new Map(parts.map(part => [part.id, part]));
  const picking = editing ?? items.findIndex(item => !item.partId);
  const groups = [...new Set(parts.map(part => part.group ?? ""))];
  const shown = query.trim() ? parts.filter(part => partMatches(part, query)) : cat !== null ? parts.filter(part => (part.group ?? "") === cat) : [];
  const update = (index: number, patch: Partial<{ partId: string; qty: string }>) => setItems(items.map((row, i) => i === index ? { ...row, ...patch } : row));
  const pick = (partId: string) => { update(picking, { partId }); setEditing(null); setQuery(""); setCat(null); };
  const remove = (index: number) => { setEditing(null); setItems(items.length > 1 ? items.filter((_, i) => i !== index) : [{ partId: "", qty: "1" }]); };
  return <div style={{ display: "grid", gap: 8 }}>
    {items.map((item, index) => {
      const part = byId.get(item.partId);
      if (index === picking || !part) return null;
      const qty = Number(item.qty) || 0;
      return <div key={index} className="sx-card sx-picked">
        <div style={{ minWidth: 0 }}><b>{part.label}</b><small className="sx-muted">{part.group}{priceOf ? ` · ${priceOf(part.id) ?? "narxi kiritilmagan"}` : ""}</small></div>
        <div className="sx-stepper">
          <button type="button" className="sx-btn is-md" onClick={() => update(index, { qty: String(Math.max(1, qty - 1)) })} aria-label={`${part.label} — kamaytirish`}>−</button>
          <input className="sx-input" value={item.qty} onChange={event => update(index, { qty: event.target.value.replace(/\D+/g, "").slice(0, 4) })} inputMode="numeric" aria-label={`${part.label} — soni`}/>
          <button type="button" className="sx-btn is-md" onClick={() => update(index, { qty: String(Math.min(9999, qty + 1)) })} aria-label={`${part.label} — ko‘paytirish`}>+</button>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className="sx-btn is-md" onClick={() => { setEditing(index); setCat(part.group ?? ""); }}>Almashtirish</button>
          <button type="button" className="sx-btn is-md is-danger-ghost" onClick={() => remove(index)} aria-label={`${part.label} — olib tashlash`}>×</button>
        </div>
      </div>;
    })}
    {picking >= 0 ? <div className="sx-card sx-picker">
      <input className="sx-input" value={query} onChange={event => setQuery(event.target.value)} placeholder="Qidirish: nomi yoki modeli (masalan 4nes)" aria-label="Barcha tovardan qidirish"
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); if (shown[0]) pick(shown[0].id); } }}/>
      {!query.trim() && cat !== null && <button type="button" className="sx-btn is-md" style={{ justifySelf: "start" }} onClick={() => setCat(null)}>← Kategoriyalar</button>}
      {!query.trim() && cat === null
        ? <div className="sx-cat-grid">{groups.map(group => <button key={group} type="button" onClick={() => setCat(group)}><b>{group || "Boshqa"}</b><small>{parts.filter(part => (part.group ?? "") === group).length} ta</small></button>)}</div>
        : <div className="sx-pick-list" role="list">{shown.length ? shown.map(part => <button key={part.id} type="button" role="listitem" onClick={() => pick(part.id)}><span>{part.label}</span>{query.trim() && <small>{part.group}</small>}</button>) : <span className="sx-muted">Topilmadi</span>}</div>}
      {(editing !== null || items.some(item => item.partId)) && <button type="button" className="sx-btn is-md" style={{ justifySelf: "start" }} onClick={() => editing !== null ? setEditing(null) : remove(picking)}>Bekor qilish</button>}
    </div>
      : <button type="button" className="sx-btn is-dashed" style={{ justifySelf: "start" }} onClick={() => setItems([...items, { partId: "", qty: "1" }])}>+ Yana tovar qo‘shish</button>}
  </div>;
}

export function PurposePicker({ purpose, setPurpose, customer, setCustomer, customers }: { purpose: "SHOP" | "CLIENT"; setPurpose: (value: "SHOP" | "CLIENT") => void; customer: string; setCustomer: (value: string) => void; customers: Option[] }) {
  return <div style={{ display: "grid", gap: 8 }}>
    <span style={{ fontSize: 13, fontWeight: 700 }}>Kimga · ikkalasi ham magazinga kirim bo‘ladi</span>
    <div className="sx-tiles" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
      <button type="button" className="sx-tile is-short" aria-pressed={purpose === "SHOP"} onClick={() => setPurpose("SHOP")}><b>Magazinga (vitrina)</b><span>Mijozsiz — sotuvga turadi</span></button>
      <button type="button" className="sx-tile is-short" aria-pressed={purpose === "CLIENT"} onClick={() => setPurpose("CLIENT")}><b>Mijozga</b><span>Mijoz nomi bilan</span></button>
    </div>
    {purpose === "CLIENT" && <label className="sx-field">Mijoz <small>· doimiy mijozdan tanlang yoki ismini yozing</small>
      <input value={customer} onChange={event => setCustomer(event.target.value)} list="sx-customers" maxLength={160} placeholder="Rustam aka · Namangan" required/>
      <datalist id="sx-customers">{customers.map(item => <option key={item.id} value={item.name}/>)}</datalist>
    </label>}
  </div>;
}
