import "server-only";
import { getDb } from "@/lib/db";
import { tashkentYearMonth } from "@/lib/dashboard/period";
import { MINE_PERSON, sehKind, type Source } from "./core";


const TZ = 5 * 3_600_000;
/** "2026-11" from the URL, else the current Tashkent month; from/to are that month's bounds. */
export function sehMonth(raw?: string) {
  const now = tashkentYearMonth();
  const [year, month] = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw ?? "") ? raw!.split("-").map(Number) : [now.year, now.month];
  return { key: `${year}-${String(month).padStart(2, "0")}`, from: new Date(Date.UTC(year, month - 1, 1) - TZ), to: new Date(Date.UTC(year, month, 1) - TZ) };
}

/** One tab's OUT rows and Abdulvohid's IN rows (chiqim / filter, kind) of the month (Seh and UCS are never read together). */
export async function getSehRows(source: Source, month: { from: Date; to: Date }) {
  const rows = await getDb().sehItem.findMany({
    where: { source, OR: [{ direction: "OUT" }, { direction: "IN", OR: MINE_PERSON }], docDate: { gte: month.from, lt: month.to } },
    include: { message: { select: { id: true, sentAt: true, void: true, deletedAt: true, parseStatus: true, text: true, author: true } }, kirimBy: { select: { name: true } } },
    orderBy: [{ docDate: "desc" }, { message: { sentAt: "desc" } }, { id: "asc" }],
  });
  return rows.map(row => ({ ...row, kind: sehKind(row), qty: Number(row.qty), kirimPrice: row.kirimPrice === null ? null : Number(row.kirimPrice), kirimSum: row.kirimSum === null ? null : Number(row.kirimSum), void: row.message.void }));
}

/** "Kimga / izoh" suggestions: the last 200 distinct buyers, then the active Doimiy mijozlar. */
export async function getBuyerNames() {
  const [buyers, customers] = await Promise.all([
    // One grouped query (Prisma's distinct would load every buyer row into memory).
    getDb().$queryRaw<Array<{ buyer: string }>>`SELECT "buyer" FROM "SehItem" WHERE "buyer" IS NOT NULL GROUP BY "buyer" ORDER BY max("kirimAt") DESC NULLS LAST LIMIT 200`,
    getDb().regularCustomer.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { name: true } }),
  ]);
  const seen = new Set<string>();
  return [...buyers.map(row => row.buyer), ...customers.map(customer => customer.name)].filter(name => !seen.has(name.toLowerCase()) && !!seen.add(name.toLowerCase()));
}
