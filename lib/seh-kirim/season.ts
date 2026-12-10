// Seh "📅 Mavsum" ("Claude outputs/Seh_motor_statistika_3yil.html"): motors (HP + G/Z, brand-independent) by year, month and
// season; pure seasonStats (tests/seh-season.test.mjs) + loadSeason for the page (season.tsx) and the Excel (season-export).
import type { PrismaClient } from "../../generated/prisma/client";
import { loadStats, monthOf, statsPeriod, type StatRow } from "./stats";

const TZ = 5 * 3_600_000; // Tashkent
export const MONTH = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
/** Qish = Dek + Yan + Fev of the same year. */
export const SEASONS = [["Qish", "❄", [11, 0, 1]], ["Bahor", "🌱", [2, 3, 4]], ["Yoz", "☀", [5, 6, 7]], ["Kuz", "🍂", [8, 9, 10]]] as const;
const round = (value: number) => Math.round(value * 1000) / 1000;
const dayOf = (date: Date) => new Date(date.getTime() + TZ).toISOString().slice(0, 10);
/** Current year vs the previous: % (integer); "yangi" when every earlier year is 0, otherwise 0 if the previous is 0. */
export const yearChange = (current: number, previous: number, earlier = previous) => previous ? Math.round((current - previous) / previous * 100) : current && !earlier ? "yangi" as const : 0;

export type SeasonMotor = { key: string; type: "G" | "Z"; totals: number[]; total: number; change: number | "yangi" };
type Cells = Array<Array<number | null>>;

/** `all` = loadStats(…"all") of the SEH tab (returns already minus); span = the first motor day (YYYY-MM-DD, Tashkent).
 *  Years: the first data year … the current one; months without data are null (not drawn); rows after this month are left out. */
export function seasonStats(all: StatRow[], now: Date, span?: { first: string }) {
  const end = monthOf(now), last = Number(end.slice(0, 4));
  const rows = all.filter(row => row.direction === "OUT" && row.unitKind !== "QISM" && row.motorHp !== null && (row.motorType === "G" || row.motorType === "Z") && row.month <= end);
  const firstMonth = rows.reduce((min, row) => row.month < min ? row.month : min, end), first = Number(firstMonth.slice(0, 4));
  const years = Array.from({ length: last - first + 1 }, (_, at) => first + at);
  const blank = (): Cells => years.map(() => Array<number | null>(12).fill(null));
  const cells = { all: blank(), G: blank(), Z: blank() }, motors = new Map<string, number[]>();
  for (const row of rows) {
    const year = Number(row.month.slice(0, 4)) - first, month = Number(row.month.slice(5)) - 1, type = row.motorType as "G" | "Z";
    for (const grid of [cells.all, cells[type]]) grid[year][month] = (grid[year][month] ?? 0) + row.qty;
    const key = `${row.motorHp}${type}`, totals = motors.get(key) ?? years.map(() => 0);
    totals[year] += row.qty;
    motors.set(key, totals);
  }
  const clean = (grid: Cells) => grid.map(year => year.map(value => value === null ? null : round(value)));
  const sum = (values: Array<number | null>) => round(values.reduce<number>((total, value) => total + (value ?? 0), 0));
  const months = clean(cells.all), G = clean(cells.G), Z = clean(cells.Z);
  const seasons = (grid: Cells) => SEASONS.map(season => years.map((_, year) => season[2].every(month => grid[year][month] === null) ? null : sum(season[2].map(month => grid[year][month]))));

  // Period texts and the partial month are cut at today, not at the last sale.
  const { first: from } = span ?? { first: `${firstMonth}-01` }, to = dayOf(now);
  const label = (day: string) => `${Number(day.slice(8))} ${MONTH[Number(day.slice(5, 7)) - 1]}`;
  const yearRows = years.map((year, at) => {
    const startCut = from.startsWith(`${year}`) && !from.endsWith("-01-01"), endCut = to.startsWith(`${year}`) && !to.endsWith("-12-31");
    const period = startCut && endCut ? `${label(from)} – ${label(to)}` : startCut ? `${label(from)} – dekabr` : endCut ? `${label(to)}gacha` : "to‘liq yil";
    // "(7 oy)" in the table header: only a cut first year (26 may – 31 dek ≈ 7 months).
    const count = at === 0 && startCut ? Math.round((Date.parse(endCut ? to : `${year}-12-31`) - Date.parse(from)) / 864e5 / 30.44) : null;
    return { year, total: sum(months[at]), G: sum(G[at]), Z: sum(Z[at]), period, months: count };
  });
  const list: SeasonMotor[] = [...motors].map(([key, raw]) => {
    const totals = raw.map(round);
    return { key, type: key.slice(-1) as "G" | "Z", totals, total: round(totals.reduce((a, b) => a + b, 0)), change: yearChange(totals.at(-1)!, totals.at(-2) ?? 0, totals.slice(0, -1).reduce((a, b) => a + b, 0)) };
  }).filter(motor => motor.total > 0).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
  // "Dekabr — 10 kunlik": the current month is not over yet.
  const day = to.startsWith(end) ? Number(to.slice(8)) : 0, partial = day > 0 && day < new Date(Date.UTC(last, Number(end.slice(5)), 0)).getUTCDate() ? { month: Number(end.slice(5)) - 1, day } : null;
  return { years, yearRows, motors: list, months, partial, seasons: seasons(cells.all), seasonsZ: seasons(cells.Z), from, to };
}
export type SeasonStats = ReturnType<typeof seasonStats>;

/** One narrow query (loadStats "all") + the first motor day for the period texts. */
export async function loadSeason(db: Pick<PrismaClient, "sehItem">, now = new Date()) {
  const where = { source: "SEH" as const, counted: true, message: { void: false }, direction: "OUT" as const, motorHp: { not: null }, motorType: { in: ["G", "Z"] }, docDate: { lte: now } };
  const [{ rows }, dates] = await Promise.all([loadStats(db, "SEH", statsPeriod({ period: "all" }, now)), db.sehItem.aggregate({ where, _min: { docDate: true } })]);
  const first = dates._min.docDate;
  return seasonStats(rows, now, first ? { first: dayOf(first) } : undefined);
}
