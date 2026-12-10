// Seh oldi-berdi "📊 Statistika": the period (Tashkent months), one narrow query per tab, then pure aggregation
// (tests/seh-stats.test.mjs). Used by the page (stats.tsx) and the Excel (stats-export/route.ts).
import type { PrismaClient } from "../../generated/prisma/client";
import type { Source } from "./core";

const TZ = 5 * 3_600_000; // Tashkent
const SHORT = ["Yan", "Fev", "Mar", "Apr", "May", "Iyun", "Iyul", "Avg", "Sen", "Okt", "Noy", "Dek"];
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const MIN_MONTH = 2024 * 12, MAX_SPAN = 36; // a custom range: not before 2024-01, at most 36 months
const index = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5)) - 1;
const keyOf = (month: number) => `${Math.floor(month / 12)}-${String(month % 12 + 1).padStart(2, "0")}`;
const startOf = (month: number) => new Date(Date.UTC(Math.floor(month / 12), month % 12, 1) - TZ);
const round = (value: number) => Math.round(value * 1000) / 1000;

/** "2026-12" of a date in Tashkent; "Dek 26" for the tables. */
export const monthOf = (date: Date) => new Date(date.getTime() + TZ).toISOString().slice(0, 7);
export const monthLabel = (key: string) => `${SHORT[Number(key.slice(5)) - 1]} ${key.slice(2, 4)}`;
export function monthsBetween(first: string, last: string) {
  const months: string[] = [];
  for (let month = index(first); month <= index(last); month++) months.push(keyOf(month));
  return months;
}

export type StatsPeriod = "month" | "prev" | "3m" | "6m" | "year" | "all" | "range";
export type StatsRange = ReturnType<typeof statsPeriod>;
/** Joriy oy / Oldingi oy / 3 oy / 6 oy / Yil (calendar) / Barchasi / ?from=YYYY-MM&to=YYYY-MM (both needed, swapped if reversed).
 *  from/to = docDate bounds (null for "all"); prev* = the equal span right before (null for "all");
 *  first/last = the month columns (last never after the current month; "all" takes first from the data). */
export function statsPeriod({ period, from, to }: { period?: string; from?: string; to?: string }, now = new Date()) {
  const current = index(monthOf(now));
  if (period !== "all" && from && to && YM.test(from) && YM.test(to)) {
    const [low, high] = [index(from), index(to)].sort((a, b) => a - b), end = Math.max(high, MIN_MONTH);
    return span("range", Math.max(low, end - MAX_SPAN + 1, MIN_MONTH), end, current);
  }
  const kind = (["prev", "3m", "6m", "year", "all"] as const).find(key => key === period) ?? "month";
  if (kind === "all") return { period: kind as StatsPeriod, from: null, to: null, prevFrom: null, prevTo: null, first: null, last: keyOf(current), prevMonths: [] as string[] };
  const year = current - current % 12;
  const [start, end] = { month: [current, current], prev: [current - 1, current - 1], "3m": [current - 2, current], "6m": [current - 5, current], year: [year, year + 11] }[kind];
  return span(kind, start, end, current);
}
function span(period: StatsPeriod, start: number, end: number, current: number) {
  const size = end - start + 1;
  return { period, from: startOf(start) as Date | null, to: startOf(end + 1) as Date | null, prevFrom: startOf(start - size) as Date | null, prevTo: startOf(start) as Date | null,
    first: keyOf(start) as string | null, last: keyOf(Math.max(start, Math.min(end, current))), prevMonths: monthsBetween(keyOf(start - size), keyOf(start - 1)) };
}

/** One SehItem as the stats need it: qty signed (a return subtracts), month in Tashkent; buyer / sum ($) from "Kirim qildim". */
export type StatRow = { month: string; name: string; normName: string; qty: number; direction: string; motorHp: number | null; motorType: string | null; unitKind: string; family: string | null; modelSize: number | null; modelVariant: string | null; party: string | null; buyer?: string | null; sum?: number };
type DbRow = Omit<StatRow, "month" | "qty" | "sum"> & { docDate: Date; qty: unknown; isReturn: boolean; kirimSum?: unknown };
export const toStatRows = (rows: DbRow[]): StatRow[] => rows.map(({ docDate, isReturn, qty, kirimSum, ...row }) => ({ ...row, month: monthOf(docDate), qty: (isReturn ? -1 : 1) * Number(qty), sum: Number(kirimSum ?? 0) }));

const SELECT = { docDate: true, name: true, normName: true, qty: true, isReturn: true, direction: true, motorHp: true, motorType: true, unitKind: true, family: true, modelSize: true, modelVariant: true, party: true, buyer: true, kirimSum: true } as const;
/** The tab's rows of the period (+ the previous span): counted only, void messages out. Seh: what left the seh (OUT) and the
 *  returns ("…dan qaytarib oldim", stored IN) as minus OUT; a plain IN ("akadan oldim") is a kirim to the seh, not in the stats. */
export async function loadStats(db: Pick<PrismaClient, "sehItem">, source: Source, range: StatsRange) {
  const where = (from: Date | null, to: Date | null) => ({ source, counted: true, message: { void: false }, ...(source === "SEH" ? { OR: [{ direction: "OUT" as const }, { isReturn: true }] } : {}), ...(from && to ? { docDate: { gte: from, lt: to } } : {}) });
  const load = (rows: unknown[]) => toStatRows(rows as DbRow[]).map(row => source === "SEH" ? { ...row, direction: "OUT" } : row);
  const [rows, prev] = await Promise.all([
    db.sehItem.findMany({ where: where(range.from, range.to), select: SELECT }),
    range.prevFrom ? db.sehItem.findMany({ where: where(range.prevFrom, range.prevTo), select: SELECT }) : [],
  ]);
  const current = load(rows), first = range.first ?? current.reduce((min, row) => row.month < min ? row.month : min, range.last);
  return { rows: current, prev: load(prev), months: monthsBetween(first, range.last) };
}

/** A table line: one key (motor, model, party…) × the month columns. */
export type Line = { key: string; label: string; cells: number[]; total: number };
export function pivot(rows: StatRow[], months: string[], keyFn: (row: StatRow) => string | null, labelFn: (row: StatRow) => string = row => keyFn(row)!) {
  const column = new Map(months.map((month, at) => [month, at])), lines = new Map<string, Line>();
  for (const row of rows) {
    const at = column.get(row.month), key = keyFn(row);
    if (at === undefined || key === null) continue;
    const line = lines.get(key) ?? { key, label: labelFn(row), cells: months.map(() => 0), total: 0 };
    line.cells[at] += row.qty;
    line.total += row.qty;
    lines.set(key, line);
  }
  return [...lines.values()].map(line => ({ ...line, cells: line.cells.map(round), total: round(line.total) }));
}
const byTotal = (a: Line, b: Line) => b.total - a.total || a.key.localeCompare(b.key);
const sum = (lines: Line[], months: string[]): Line => ({ key: "JAMI", label: "JAMI", cells: months.map((_, at) => round(lines.reduce((total, line) => total + line.cells[at], 0))), total: round(lines.reduce((total, line) => total + line.total, 0)) });
const pick = (lines: Line[], key: string, months: string[]) => lines.find(line => line.key === key) ?? { key, label: key, cells: months.map(() => 0), total: 0 };
/** The 3 biggest lines of every month (ties: the line order). */
export const monthTop = (lines: Line[], months: string[]) => months.map((month, at) => ({ month, top: lines.map(line => ({ label: line.label, qty: line.cells[at] })).filter(item => item.qty > 0).sort((a, b) => b.qty - a.qty).slice(0, 3) }));
/** "Kimga ko‘p sotildi": the `limit` biggest buyers by qty (then $; historical and unpriced rows count, $0), one line per name whatever the case; rows without a buyer left out. */
export function topBuyers(rows: StatRow[], limit = 5) {
  const buyers = new Map<string, { buyer: string; qty: number; sum: number }>();
  for (const row of rows) {
    if (!row.buyer) continue;
    const key = row.buyer.toLowerCase(), item = buyers.get(key) ?? { buyer: row.buyer, qty: 0, sum: 0 };
    item.qty += row.qty; item.sum += row.sum ?? 0; buyers.set(key, item);
  }
  return [...buyers.values()].map(item => ({ ...item, qty: round(item.qty), sum: Math.round(item.sum * 100) / 100 }))
    .sort((a, b) => b.qty - a.qty || b.sum - a.sum || a.buyer.localeCompare(b.buyer)).slice(0, limit);
}
export const change = (current: number, previous: number) => previous ? Math.round((current - previous) / previous * 1000) / 10 : null;

export type StatsKind = "all" | "AGREGAT" | "KOMPRESSOR";
const isMotor = (row: StatRow) => row.motorHp !== null && (row.motorType === "G" || row.motorType === "Z");
/** Ikromjon seh: motors (agregat + kompressor, not parts) by HP + G/Z whatever the brand; `kind` narrows everything. */
export function sehMotorStats(all: StatRow[], months: string[], kind: StatsKind = "all") {
  const rows = all.filter(row => row.direction === "OUT" && row.unitKind !== "QISM" && (kind === "all" || row.unitKind === kind)), motors = rows.filter(isMotor);
  const heat = pivot(motors, months, row => `${row.motorHp}${row.motorType}`).sort((a, b) => parseInt(a.key) - parseInt(b.key) || a.key.localeCompare(b.key));
  const types = pivot(motors, months, row => row.motorType), G = pick(types, "G", months), Z = pick(types, "Z", months);
  const bars = new Map<number, { hp: number; G: number; Z: number }>();
  for (const line of heat) { const hp = parseInt(line.key), bar = bars.get(hp) ?? { hp, G: 0, Z: 0 }; bar[line.key.endsWith("G") ? "G" : "Z"] = line.total; bars.set(hp, bar); }
  return {
    total: round(G.total + Z.total), G: G.total, Z: Z.total,
    top: [...heat].sort(byTotal).find(line => line.total > 0) ?? null,
    bars: [...bars.values()],
    heat, jami: sum(heat, months),
    plusMinus: { G: G.cells, Z: Z.cells },
    monthly: monthTop(heat, months).map((month, at) => ({ ...month, G: G.cells[at], Z: Z.cells[at], total: round(G.cells[at] + Z.cells[at]) })),
    // Bitzer and the like: no HP in the name; "Boshqa N HP": HP but no G/Z letter.
    bitzer: pivot(rows.filter(row => row.motorHp === null), months, row => row.normName, row => row.name).sort(byTotal),
    otherHp: pivot(rows.filter(row => row.motorHp !== null && !isMotor(row)), months, row => `${row.motorHp}`, row => `Boshqa ${row.motorHp} HP`).sort((a, b) => Number(a.key) - Number(b.key)),
  };
}

export const FAMILIES = ["DD", "DJ", "FN", "FNV"] as const;
export const FAMILY_LABEL: Record<string, string> = { DD: "DD (isparitel)", DJ: "DJ (isparitel)", FN: "FN (kondensator)", FNV: "FNV (kondensator)" };
export const PARTIES = ["DOKON", "ADHAM", "AKRAMJON", "BOSITXON", "SEH", "NONE"] as const;
export const PARTY_LABEL: Record<string, string> = { DOKON: "Do‘kon", ADHAM: "Adham aka", AKRAMJON: "Akramjon aka", BOSITXON: "Bositxon aka", SEH: "Seh", NONE: "Noma’lum" };
const modelOrder = (a: Line, b: Line) => { const [fa, sa] = a.key.split(" "), [fb, sb] = b.key.split(" "); return FAMILIES.indexOf(fa as never) - FAMILIES.indexOf(fb as never) || (Number(sa) || 0) - (Number(sb) || 0) || a.key.localeCompare(b.key); };
/** UCS: OUT = UCS gave to us (isparitel DD/DJ, kondensator FN/FNV), IN = we sent to UCS ("UCS'ga kelgan").
 *  Models merge the A/T letter ("DD 100"); `variant` keeps only that letter in the TOP and the heatmap. */
export function ucsStats(all: StatRow[], months: string[], variant?: "A" | "T") {
  const out = all.filter(row => row.direction === "OUT"), models = out.filter(row => FAMILIES.includes(row.family as never));
  const model = (row: StatRow) => `${row.family} ${row.modelSize ?? "?"}`;
  const families = pivot(models, months, row => row.family), monthly = FAMILIES.map(family => pick(families, family, months));
  const heat = pivot(variant ? models.filter(row => row.modelVariant === variant) : models, months, model).sort(modelOrder);
  const parties = pivot(models, months, row => row.party ?? "NONE", row => PARTY_LABEL[row.party ?? "NONE"] ?? row.party!);
  return {
    total: round(monthly.reduce((total, line) => total + line.total, 0)),
    families: Object.fromEntries(monthly.map(line => [line.key, line.total])) as Record<(typeof FAMILIES)[number], number>,
    monthly, heat, jami: sum(heat, months),
    top: [...heat].sort(byTotal).filter(line => line.total > 0).slice(0, 10),
    monthTop: monthTop(heat, months),
    parties: parties.sort((a, b) => PARTIES.indexOf(a.key as never) - PARTIES.indexOf(b.key as never)),
    // For the Excel: "Tur | Kim", the full model with A/T, other things given (motor, ventilyator), and what came to UCS.
    partyByFamily: pivot(models, months, row => `${row.family}|${PARTY_LABEL[row.party ?? "NONE"] ?? row.party}`).sort((a, b) => a.key.localeCompare(b.key)),
    withVariant: pivot(models, months, row => `${model(row)}${row.modelVariant ? ` ${row.modelVariant}` : ""}`).sort(modelOrder),
    other: pivot(out.filter(row => !FAMILIES.includes(row.family as never)), months, row => row.normName, row => row.name).sort(byTotal),
    came: pivot(all.filter(row => row.direction === "IN"), months, row => row.normName, row => row.name).sort(byTotal),
  };
}
