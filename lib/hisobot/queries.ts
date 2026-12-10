import "server-only";
import { getDb } from "@/lib/db";
import { categoryTotals, monthChain, type Side } from "./core";

const num = (value: { toString(): string } | null) => value === null ? null : Number(value);

/** The month picker: every month, oldest first. */
export const listMonths = () => getDb().hisobotMonth.findMany({ orderBy: { ym: "asc" }, select: { id: true, ym: true, sheetName: true, title: true } });

/** One month's rows (both sides) in Excel order, numbers as number. */
export async function getMonthRows(monthId: string) {
  const rows = await getDb().hisobotRow.findMany({
    where: { monthId }, orderBy: [{ side: "asc" }, { position: "asc" }],
    select: { id: true, side: true, position: true, dateText: true, name: true, qty: true, price: true, total: true, note: true, isSection: true, isAstatka: true, category: true },
  });
  return rows.map(row => ({ ...row, side: row.side as Side, qty: num(row.qty), price: num(row.price), total: Number(row.total) }));
}

/** Every month with the narrow rows the chain and the categories need; chain[i].astatka is month i's ASTATKA card. */
export async function loadHisobot() {
  const months = await getDb().hisobotMonth.findMany({
    orderBy: { ym: "asc" },
    select: { id: true, ym: true, rows: { select: { side: true, position: true, total: true, isSection: true, isAstatka: true, name: true, category: true } } },
  });
  const all = months.map(month => ({ id: month.id, ym: month.ym, rows: month.rows.map(row => ({ ...row, side: row.side as Side, total: Number(row.total) })) }));
  return { months: all, chain: monthChain(all), cats: categoryTotals(all) };
}
