import "server-only";
import { getDb } from "@/lib/db";
import { tashkentYearMonth } from "@/lib/dashboard/period";
import type { Source } from "./core";

/** Statistika (lives in core.ts so tests run it with a fake db): sehStats(getDb(), { source, from, to, prevFrom, prevTo, kind }). */
export { sehStats } from "./core";

const TZ = 5 * 3_600_000;
/** "2026-11" from the URL, else the current Tashkent month; from/to are that month's bounds. */
export function sehMonth(raw?: string) {
  const now = tashkentYearMonth();
  const [year, month] = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw ?? "") ? raw!.split("-").map(Number) : [now.year, now.month];
  return { key: `${year}-${String(month).padStart(2, "0")}`, from: new Date(Date.UTC(year, month - 1, 1) - TZ), to: new Date(Date.UTC(year, month, 1) - TZ) };
}

/** One tab's OUT rows of the month (Seh and UCS are never read together). */
export async function getSehRows(source: Source, month: { from: Date; to: Date }) {
  const rows = await getDb().sehItem.findMany({
    where: { source, direction: "OUT", docDate: { gte: month.from, lt: month.to } },
    include: { message: { select: { id: true, sentAt: true, void: true, deletedAt: true, parseStatus: true, text: true, author: true } }, kirimBy: { select: { name: true } } },
    orderBy: [{ docDate: "desc" }, { message: { sentAt: "desc" } }, { id: "asc" }],
  });
  return rows.map(row => ({ ...row, qty: Number(row.qty), kirimPrice: row.kirimPrice === null ? null : Number(row.kirimPrice), kirimSum: row.kirimSum === null ? null : Number(row.kirimSum), void: row.message.void }));
}
