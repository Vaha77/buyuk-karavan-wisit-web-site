// "Abdulvohid hisobot" stage 2, pure (tests/hisobot-live.test.mjs): the live month (Dekabr 2026 first), Seh/UCS "Kirim qildim"
// → a KIRIM row, month open / closed, "Oy yopish" helpers and the boss view. The database side is lib/hisobot/sync.ts.
import type { SehKind } from "../seh-kirim/core";
import { categoryOf, nextYm } from "./core";

export type SehSource = "SEH" | "UCS";
/** The first live month: earlier months are the Excel import (closed); a kirim made before it is already in that Excel. */
export const LIVE_FROM = "2026-12";
const TZ = 5 * 3_600_000; // Tashkent
const DAY = 86_400_000;
/** "2026-12" of a moment, Tashkent. */
export const ymOf = (date: Date) => new Date(date.getTime() + TZ).toISOString().slice(0, 7);
/** "05.12.26" (the imported rows' Sana style), Tashkent. */
export const dateText = (date: Date) => { const iso = new Date(date.getTime() + TZ).toISOString(); return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}`; };
/** Start of a month (Tashkent) as a Date. */
export const monthStart = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1, 1) - TZ);

// ── Sections ──
/** The KIRIM section a source's rows go to (created with this name when the month has none). */
export const SEH_SECTION: Record<SehSource, string> = { SEH: "Ikromjondan", UCS: "Dilshod UCS" };
/** "Chiqim qildim" rows (sehKind CHIQIM): their CHIQIM section and the note naming where the goods went. */
export const CHIQIM_SECTION: Record<SehSource, string> = { SEH: "Ikromjonga", UCS: "Dilshod UCS ga" };
const CHIQIM_NOTE: Record<SehSource, string> = { SEH: "Seh → Ikromjon", UCS: "UCS → Эшобод" };
const SEH_CATEGORY: Record<SehSource, string> = { SEH: "Ikromjondan (seh)", UCS: "UCS" };
/** An existing header counts when its keyword rule gives the source's category ("Ikromjon", "Ikromjondan"; "Dilshod UCS"). */
export const isSehHeader = (source: SehSource, row: { isSection: boolean; name: string }) => row.isSection && categoryOf("KIRIM", row.name) === SEH_CATEGORY[source];
/** One key per section name: case, apostrophes, spaces, a trailing amount / "." and "lar" ignored ("Yo'lkira 362,53$" = "Yolkiralar"). */
export const sectionKey = (name: string) => name.toLowerCase().replace(/['’‘ʻʼ`]/g, "").replace(/[\d\s.,$]+$/, "").replace(/\s+/g, "").replace(/lar$/, "");
/** A kassa section by name (sectionKey). */
export const isNamedHeader = (name: string) => (row: { isSection: boolean; name: string }) => row.isSection && sectionKey(row.name) === sectionKey(name);
/** Oylik CHIQIM: a header with no row under it (and no total) is not shown; `keep` = the row being edited. */
export const hideEmptySections = <Row extends { id: string; isSection: boolean; total: number }>(rows: Row[], keep?: string | null) =>
  rows.filter((row, index) => !row.isSection || !!row.total || row.id === keep || (!!rows[index + 1] && !rows[index + 1].isSection));

type LayoutRow = { id: string; isSection: boolean; name: string };
/** One side's rows (position order) with `mine` (ids, in their order) put at the start ("start", Seh/UCS: right after the header)
 *  or the end ("end", a new kassa row: before the next header) of the header's block; null when there is no header. */
export function layoutSection<Row extends LayoutRow>(rows: Row[], isHeader: (row: Row) => boolean, mine: string[], at: "start" | "end") {
  const own = new Set(mine), others = rows.filter(row => !own.has(row.id)), header = others.findIndex(isHeader);
  if (header < 0) return null;
  const next = others.findIndex((row, index) => index > header && row.isSection), cut = at === "start" ? header + 1 : next < 0 ? others.length : next;
  const byId = new Map(rows.map(row => [row.id, row]));
  return [...others.slice(0, cut), ...mine.map(id => byId.get(id)!).filter(Boolean), ...others.slice(cut)];
}

// ── Seh / UCS → KIRIM row ──
/** Group order: the group date (day), then the message, then the line inside it (row id: rows are created in line order). */
export const groupOrder = (item: { docDate: Date; tgMessageId: bigint | number | string; id: string }) =>
  `${new Date(item.docDate.getTime() + TZ).toISOString().slice(0, 10)}|${String(item.tgMessageId).padStart(20, "0")}|${item.id}`;
export const sortGroup = <T extends { docDate: Date; tgMessageId: bigint | number | string; id: string }>(items: T[]) =>
  [...items].sort((a, b) => groupOrder(a) < groupOrder(b) ? -1 : groupOrder(a) > groupOrder(b) ? 1 : 0);

export type MonthState = { ym: string; closed: boolean };
/** The month a new row goes to: the group date's month when it is open (or not created yet, after the latest); a closed one →
 *  the first open month after it. null: no open month for it (the caller opens one first). */
export function targetMonth(docYm: string, months: MonthState[]) {
  const sorted = [...months].sort((a, b) => a.ym.localeCompare(b.ym)), own = sorted.find(month => month.ym === docYm), latest = sorted.at(-1);
  if (own ? !own.closed : !latest || docYm > latest.ym) return docYm;
  return sorted.find(month => month.ym > docYm && !month.closed)?.ym ?? null;
}

/** Months to create so that the current month exists and one month is open: after the latest up to `nowYm` (never before
 *  LIVE_FROM), plus the next one when every month is closed. Nothing while there is no month at all (the import comes first). */
export function monthsToOpen(months: MonthState[], nowYm: string) {
  const sorted = [...months].sort((a, b) => a.ym.localeCompare(b.ym)), latest = sorted.at(-1);
  if (!latest) return [];
  const out: string[] = [];
  for (let ym = nextYm(latest.ym); ym <= nowYm; ym = nextYm(ym)) if (ym >= LIVE_FROM) out.push(ym);
  if (!out.length && sorted.every(month => month.closed)) out.push(nextYm(latest.ym));
  return out;
}

export type SehItemInput = { id: string; source: SehSource; docDate: Date; name: string; qty: number; kirimAt: Date | null; kirimPrice: number | null; direction: string; void: boolean; historical?: boolean; kind?: SehKind | null };
export type SehRowFields = { dateText: string; name: string; qty: number; price: number; total: number; note?: string };
/** The row an item makes: a KIRIM (OUT) or CHIQIM (sehKind) item, not void, not historical (already in the Excel import), kirim'd / chiqim'd
 *  (on or after LIVE_FROM) with a price; a CHIQIM row's note names where it went. */
export function sehRowFields(item: SehItemInput): SehRowFields | null {
  const kind = item.kind ?? (item.direction === "OUT" ? "KIRIM" : null); // kind: lib/seh-kirim/core.ts sehKind (server side)
  if (item.void || item.historical || (kind !== "KIRIM" && kind !== "CHIQIM") || !item.kirimAt || item.kirimPrice === null || ymOf(item.kirimAt) < LIVE_FROM) return null;
  return { dateText: dateText(item.docDate), name: item.name.slice(0, 300), qty: item.qty, price: item.kirimPrice, total: Math.round(item.qty * item.kirimPrice * 10_000) / 10_000, ...(kind === "CHIQIM" ? { note: CHIQIM_NOTE[item.source] } : {}) };
}
type ExistingRow = { id: string; ym: string } & SehRowFields;
/** What syncing one item does: delete its row, update it in place (any month: amounts may change in a closed month too),
 *  create it (in `ym`; movedFrom = the group date's month when that one is closed) or nothing. */
export function planSehRow(item: SehItemInput | null, row: ExistingRow | null, months: MonthState[]) {
  const fields = item && sehRowFields(item);
  if (!fields) return row ? { op: "delete" as const, row } : { op: "none" as const };
  if (row) {
    const same = (Object.keys(fields) as Array<keyof SehRowFields>).every(name => fields[name] === row[name]);
    return same ? { op: "none" as const } : { op: "update" as const, row, fields };
  }
  const docYm = ymOf(item!.docDate), ym = targetMonth(docYm, months);
  return { op: "create" as const, ym, fields, side: (fields.note ? "CHIQIM" : "KIRIM") as "KIRIM" | "CHIQIM", movedFrom: ym && ym !== docYm ? docYm : null };
}

// ── Month close ──
export type KassaCheck = { status: "pending" | "excluded" | "included" | "transferred" | "changed" | "deleted" };
/** "Oyni yopish" is allowed only with no reason: every kassa chiqim decided and transferred, nothing changed after it, the
 *  month before closed. */
export function canClose(input: { closed: boolean; previousOpen: boolean; kassa: KassaCheck[] }) {
  const count = (status: KassaCheck["status"] | Array<KassaCheck["status"]>) => input.kassa.filter(item => [status].flat().includes(item.status)).length;
  const reasons: string[] = [];
  if (input.closed) reasons.push("Oy allaqachon yopilgan");
  if (input.previousOpen) reasons.push("Oldingi oy hali yopilmagan");
  if (count("pending")) reasons.push(`${count("pending")} ta kassa chiqimi ko‘rilmagan`);
  if (count("included")) reasons.push(`${count("included")} ta kassa chiqimi hisobotga o‘tkazilmagan`);
  if (count(["changed", "deleted"])) reasons.push(`${count(["changed", "deleted"])} ta kassa yozuvi o‘tkazilgandan keyin o‘zgargan — qayta tasdiqlang`);
  return { ok: !reasons.length, reasons };
}

// ── Oy yopish ──
export const ISSUE_STATUSES = ["SAVOL", "JAVOB_YOQ", "QAYTARILDI", "TOPILMADI", "KIRIM"] as const;
export type IssueStatus = typeof ISSUE_STATUSES[number];
/** "Javob yo'q · N kun": whole days since the status was set. */
export const daysSince = (date: Date, now = new Date()) => Math.max(0, Math.floor((now.getTime() - date.getTime()) / DAY));
/** "Kimda ochiq qoldi": topilmadi → Noma'lum; returned → the seh / UCS; a "skladchi" receiver → Skladchilar; a named receiver
 *  (the group's "… oldi" / UCS "(Адхамака)") → that person; nobody named → still at the seh / UCS. */
export function holderOf(item: { source: SehSource; receiver: string | null; status: string | null }) {
  const home = item.source === "SEH" ? "Ikromjon (seh)" : "Dilshod (UCS)";
  if (item.status === "TOPILMADI") return "Noma’lum";
  if (item.status === "QAYTARILDI" || !item.receiver?.trim()) return home;
  if (/sklad|склад/i.test(item.receiver)) return "Skladchilar";
  return item.receiver.trim().replace(/\s+/g, " ");
}
/** Holders with their count and dona, the biggest first. */
export function holders<T extends { source: SehSource; receiver: string | null; status: string | null; qty: number }>(items: T[]) {
  const by = new Map<string, { holder: string; count: number; qty: number }>();
  for (const item of items) {
    const holder = holderOf(item), entry = by.get(holder.toLowerCase()) ?? { holder, count: 0, qty: 0 };
    entry.count++; entry.qty += item.qty;
    by.set(holder.toLowerCase(), entry);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || b.qty - a.qty);
}
/** Statistika "kutilmoqda" KPI: Σ qty × the last known kirim price of pending items (those without a price are counted apart). */
export function pendingValue(items: Array<{ qty: number; knownPrice: number | null }>) {
  const priced = items.filter(item => item.knownPrice !== null);
  return { value: Math.round(priced.reduce((sum, item) => sum + item.qty * item.knownPrice!, 0) * 100) / 100, priced: priced.length, count: items.length };
}

// ── Boss view ──
/** The boss sees what the Excel has: sana, nomi, dona, narx, jami (+ the section flag) — never buyer, source, kirim date or marks. */
export const bossRow = (row: { dateText: string | null; name: string; qty: number | null; price: number | null; total: number; isSection: boolean }) =>
  ({ dateText: row.dateText, name: row.name, qty: row.qty, price: row.price, total: row.total, isSection: row.isSection });
