// Seh "📅 Mavsum": every motor (HP + G/Z, brand-independent) × month × year, the top season and month (tests/seh-season.test.mjs).
import { monthOf, type StatRow, type StatsKind } from "./stats";

export const SEASONS = [["Qish", "❄️", [11, 0, 1]], ["Bahor", "🌱", [2, 3, 4]], ["Yoz", "☀️", [5, 6, 7]], ["Kuz", "🍂", [8, 9, 10]]] as const;
const round = (value: number) => Math.round(value * 1000) / 1000;
const isMotor = (row: StatRow) => row.motorHp !== null && (row.motorType === "G" || row.motorType === "Z");

export type SeasonMotor = { key: string; type: "G" | "Z"; cells: number[][]; yearTotals: number[]; total: number; season: (typeof SEASONS)[number]; month: number };
/** `rows` = loadStats(…"all") of the SEH tab (returns already minus). years = the first year of the data … the current one;
 *  cells[year][month]; top season / month = the biggest monthly average, each month over the years the data covers it. */
export function seasonStats(all: StatRow[], now: Date, kind: StatsKind = "all") {
  const rows = all.filter(row => row.direction === "OUT" && row.unitKind !== "QISM" && (kind === "all" || row.unitKind === kind));
  const last = Number(monthOf(now).slice(0, 4)), first = Math.min(last, ...rows.map(row => Number(row.month.slice(0, 4))));
  const years = Array.from({ length: last - first + 1 }, (_, at) => first + at), map = new Map<string, number[][]>();
  // Months before the data starts (or after this month) are not zeros: they are left out of the averages.
  const start = rows.reduce((min, row) => row.month < min ? row.month : min, monthOf(now)), end = monthOf(now);
  const covered = Array.from({ length: 12 }, (_, month) => Math.max(1, years.filter(year => { const key = `${year}-${String(month + 1).padStart(2, "0")}`; return key >= start && key <= end; }).length));
  for (const row of rows.filter(isMotor)) {
    const key = `${row.motorHp}${row.motorType}`, cells = map.get(key) ?? years.map(() => Array<number>(12).fill(0));
    cells[Number(row.month.slice(0, 4)) - first][Number(row.month.slice(5)) - 1] += row.qty;
    map.set(key, cells);
  }
  const motors: SeasonMotor[] = [...map].map(([key, raw]) => {
    const cells = raw.map(year => year.map(round)), yearTotals = cells.map(year => round(year.reduce((a, b) => a + b, 0)));
    const avg = Array.from({ length: 12 }, (_, month) => cells.reduce((a, year) => a + year[month], 0) / covered[month]);
    const score = (season: (typeof SEASONS)[number]) => season[2].reduce<number>((a, month) => a + avg[month], 0);
    return { key, type: key.slice(-1) as "G" | "Z", cells, yearTotals, total: round(yearTotals.reduce((a, b) => a + b, 0)),
      season: SEASONS.reduce((best, season) => score(season) > score(best) ? season : best), month: avg.indexOf(Math.max(...avg)) };
  }).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
  // Bitzer and the like (no HP or no G/Z): one list, name — total.
  const other = new Map<string, { name: string; total: number }>();
  for (const row of rows.filter(row => !isMotor(row))) { const item = other.get(row.normName) ?? { name: row.name, total: 0 }; item.total += row.qty; other.set(row.normName, item); }
  return { years, motors, other: [...other.values()].map(item => ({ ...item, total: round(item.total) })).filter(item => item.total).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)) };
}
