// "Abdulvohid hisobot" Statistika ("Claude outputs/Hisobot_dashboard.html"): pure; from monthChain + categoryTotals (core.ts).
import { MONTHS_LONG } from "../dashboard/format";
import { OTHER, type CategoryTotal, type MonthTotals, type Side } from "./core";

export type StatsFilter = { year?: number; compare?: number; from?: string; to?: string };
const yearOf = (ym: string) => Number(ym.slice(0, 4));
const sum = (values: number[]) => Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;
/** % change (integer); null when there is nothing to compare with. */
const pct = (current: number, previous: number) => previous ? Math.round((current - previous) / Math.abs(previous) * 100) : null;
/** "Yanvar 2025". */
export const monthName = (ym: string) => `${MONTHS_LONG[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
/** Dashboard short money: 2.64M, 421k, 40k. */
export const compact = (value: number) => {
  const abs = Math.abs(value), sign = value < 0 ? "−" : "";
  return abs >= 1e6 ? `${sign}${Number((abs / 1e6).toFixed(2))}M` : abs >= 1e3 ? `${sign}${Math.round(abs / 1e3)}k` : `${sign}${Math.round(abs)}`;
};

/** Everything the dashboard draws. Period from–to (YYYY-MM) cuts every chart; `year` (default: the period's last) picks the
 *  kirim/chiqim KPIs, donuts and the month table; `compare` (default year − 1) is matched month by month (same months). */
/** `pending` (lib/hisobot/live.ts pendingValue): the "Kutilmoqda" KPI — Seh/UCS items out in the group, not yet kirim'd. */
export function hisobotStats(chain: MonthTotals[], cats: CategoryTotal[], filter: StatsFilter = {}, pending: { value: number; priced: number; count: number } | null = null) {
  const months = chain.filter(month => (!filter.from || month.ym >= filter.from) && (!filter.to || month.ym <= filter.to));
  const inPeriod = new Set(months.map(month => month.ym));
  const periodCats = cats.filter(item => inPeriod.has(item.ym));
  const years = [...new Set(months.map(month => yearOf(month.ym)))];
  const year = filter.year && years.includes(filter.year) ? filter.year : years.at(-1) ?? new Date().getFullYear(), compare = filter.compare ?? year - 1;
  const yearMonths = months.filter(month => yearOf(month.ym) === year);
  const sameMonths = new Set(yearMonths.map(month => `${compare}${month.ym.slice(4)}`));
  const compareMonths = chain.filter(month => sameMonths.has(month.ym));
  const delta = (month: MonthTotals) => Math.round((month.qoldiq - month.astatka) * 100) / 100;
  const deltas = months.map(month => ({ ym: month.ym, delta: delta(month) }));
  const best = deltas.reduce<typeof deltas[number] | null>((top, item) => !top || item.delta > top.delta ? item : top, null);
  const worst = deltas.reduce<typeof deltas[number] | null>((low, item) => !low || item.delta < low.delta ? item : low, null);
  const first = months[0], last = months.at(-1);
  const flow = (list: MonthTotals[], key: "kirim" | "chiqim") => sum(list.map(month => month[key]));
  const versus = (key: "kirim" | "chiqim") => {
    const value = flow(yearMonths, key), previous = compareMonths.length ? flow(compareMonths, key) : null;
    return { value, months: yearMonths.length, compare, compareValue: previous, pct: previous === null ? null : pct(value, previous) };
  };

  /** Donut: TOP-`top` categories of the year, the rest as "Boshqalar"; pct of the side's year total. */
  const donut = (side: Side, top = 6) => {
    const by = new Map<string, number>();
    for (const item of periodCats) if (item.side === side && yearOf(item.ym) === year) by.set(item.category, (by.get(item.category) ?? 0) + item.total);
    const list = [...by].map(([category, total]) => ({ category, total: sum([total]) })).sort((a, b) => b.total - a.total);
    const all = sum(list.map(item => item.total)), rest = list.slice(top);
    const shown = rest.length ? [...list.slice(0, top), { category: "Boshqalar", total: sum(rest.map(item => item.total)) }] : list;
    return shown.map(item => ({ ...item, pct: all ? Math.round(item.total / all * 100) : 0 }));
  };

  /** "Kirim / Chiqim — yillar bo'yicha": categories × years of the period, sorted by the last year (then the total), TOP-`top`;
   *  change = last year vs the one before (null when that is 0). */
  const byYear = (side: Side, top = 12) => {
    const by = new Map<string, number[]>();
    for (const item of periodCats) if (item.side === side) {
      const totals = by.get(item.category) ?? years.map(() => 0);
      totals[years.indexOf(yearOf(item.ym))] += item.total;
      by.set(item.category, totals);
    }
    const rows = [...by].map(([category, totals]) => ({ category, totals: totals.map(total => sum([total])), change: years.length > 1 ? pct(totals.at(-1)!, totals.at(-2)!) : null }));
    return rows.sort((a, b) => b.totals.at(-1)! - a.totals.at(-1)! || sum(b.totals) - sum(a.totals)).slice(0, top);
  };

  // "💡 Xulosalar": [icon, before, bold, after].
  const insights: Array<[string, string, string, string]> = [];
  if (first && last) insights.push(["📈", "Astatka ", `${compact(first.astatka)} → ${compact(last.qoldiq)}`, ` (${signed(pct(last.qoldiq, first.astatka))}%) — ${months.length} oyda`]);
  const calendar = MONTHS_LONG.map((_, index) => deltas.filter(item => Number(item.ym.slice(5)) === index + 1));
  const bestCalendar = calendar.map((list, index) => ({ index, list, avg: list.length ? sum(list.map(item => item.delta)) / list.length : -Infinity })).sort((a, b) => b.avg - a.avg)[0];
  if (bestCalendar?.list.length && bestCalendar.avg > 0) insights.push(["❄", "Har ", `${MONTHS_LONG[bestCalendar.index]}`, `da eng katta o‘sish: ${bestCalendar.list.map(item => `${item.ym.slice(0, 4)} ${compact(item.delta).replace(/^(?!−)/, "+")}`).join(", ")}`]);
  const topChiqim = donut("CHIQIM")[0];
  if (topChiqim && topChiqim.category !== "Boshqalar") insights.push(["💸", "Chiqimning eng kattasi — ", topChiqim.category, ` ~${topChiqim.pct}% (${year})`]);
  if (worst && worst.delta < 0) insights.push(["📉", "Eng katta tushish — ", monthName(worst.ym), ` (${compact(worst.delta)}): chiqim ${compact(months.find(month => month.ym === worst.ym)!.chiqim)}`]);

  return {
    years, year, compare, months: months.map(month => month.ym),
    kpis: {
      astatka: { value: last?.qoldiq ?? 0, ym: last?.ym ?? null, start: first?.astatka ?? 0, pct: first && last ? pct(last.qoldiq, first.astatka) : null },
      kirim: versus("kirim"), chiqim: versus("chiqim"),
      best, worst, growth: { count: deltas.filter(item => item.delta > 0).length, total: deltas.length },
      pending,
    },
    /** Astatka chain (month-end qoldiq), the growth / drop bars and the kirim / chiqim pairs — all months of the period. */
    series: months.map(month => ({ ym: month.ym, qoldiq: month.qoldiq, delta: delta(month), kirim: month.kirim, chiqim: month.chiqim })),
    donuts: { chiqim: donut("CHIQIM"), kirim: donut("KIRIM") },
    /** "<year> — oyma-oy hisob": astatka + kirim − chiqim = qoldiq, change ▲▼. */
    table: yearMonths.map(month => ({ ...month, delta: delta(month) })),
    byYear: { years: years.map(item => ({ year: item, months: months.filter(month => yearOf(month.ym) === item).length })), kirim: byYear("KIRIM"), chiqim: byYear("CHIQIM"), other: OTHER },
    insights,
  };
}
const signed = (value: number | null) => value === null ? "—" : value > 0 ? `+${value}` : `${value}`;
export type HisobotStats = ReturnType<typeof hisobotStats>;
