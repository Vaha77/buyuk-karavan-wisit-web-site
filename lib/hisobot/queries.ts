import "server-only";
import { getDb } from "@/lib/db";
import { categoryTotals, monthChain, nextYm, type Side } from "./core";
import { dayKey } from "@/lib/dashboard/period";
import { kirimCounts, MINE_PERSON, sehKind } from "@/lib/seh-kirim/core";
import { LIVE_FROM, daysSince, holders, monthStart, pendingValue, type SehSource } from "./live";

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

// ── Stage 2: the live month, "Mening ko'rinishim" extras, Tarix, Oy yopish ──

const HISTORY_TYPES = ["HISOBOT_MONTH", "HISOBOT_ROW", "HISOBOT_KASSA", "HISOBOT_ISSUE"];
type Json = Record<string, unknown> | null;

/** One month with its state and every row plus the "my view" extras: source (SEH / UCS / KASSA), the group date vs the kirim
 *  date (late = another day), buyer, movedFrom ("⟵ Dekabrdan") and the last amount edit (old → new, from the AuditLog). */
export async function getMonthLive(ym: string) {
  const db = getDb();
  const month = await db.hisobotMonth.findUnique({ where: { ym }, select: { id: true, ym: true, title: true, sheetName: true, closedAt: true, closedById: true, rateUzs: true } });
  if (!month) return null;
  const [rows, edits, closedBy] = await Promise.all([
    db.hisobotRow.findMany({
      where: { monthId: month.id }, orderBy: [{ side: "asc" }, { position: "asc" }],
      select: { id: true, side: true, position: true, dateText: true, name: true, qty: true, price: true, total: true, note: true, isSection: true, isAstatka: true, category: true, source: true, movedFrom: true, sehItemId: true, sehItem: { select: { docDate: true, kirimAt: true, buyer: true } } },
    }),
    db.auditLog.findMany({ where: { entityType: "HISOBOT_ROW", entityName: ym, action: "UPDATE" }, orderBy: { createdAt: "desc" }, select: { entityId: true, before: true, after: true, createdAt: true, actorNameSnapshot: true } }),
    month.closedById ? db.adminUser.findUnique({ where: { id: month.closedById }, select: { name: true } }) : null,
  ]);
  const lastEdit = new Map<string, { oldTotal: number; newTotal: number; oldPrice: number | null; newPrice: number | null; at: Date; by: string }>();
  for (const edit of edits) {
    const before = edit.before as Json, after = edit.after as Json;
    if (lastEdit.has(edit.entityId) || !before || !after || Number(before.total) === Number(after.total)) continue;
    lastEdit.set(edit.entityId, { oldTotal: Number(before.total), newTotal: Number(after.total), oldPrice: before.price == null ? null : Number(before.price), newPrice: after.price == null ? null : Number(after.price), at: edit.createdAt, by: edit.actorNameSnapshot });
  }
  return {
    month: { ...month, rateUzs: num(month.rateUzs), closed: !!month.closedAt, closedBy: closedBy?.name ?? null },
    rows: rows.map(({ sehItem, ...row }) => ({
      ...row, side: row.side as Side, qty: num(row.qty), price: num(row.price), total: Number(row.total),
      groupDate: sehItem?.docDate ?? null, kirimAt: sehItem?.kirimAt ?? null, buyer: sehItem?.buyer ?? null,
      late: !!sehItem?.kirimAt && dayKey(sehItem.kirimAt) !== dayKey(sehItem.docDate), lastEdit: lastEdit.get(row.id) ?? null,
    })),
  };
}

/** "🕘 Tarix" of a month: every hisobot audit entry (rows, month close / reopen with reason, kassa, issues), newest first. */
export const monthHistory = (ym: string, take = 300) => getDb().auditLog.findMany({
  where: { entityType: { in: HISTORY_TYPES }, entityName: ym }, orderBy: { createdAt: "desc" }, take,
  select: { id: true, action: true, entityType: true, entityId: true, summary: true, before: true, after: true, metadata: true, actorNameSnapshot: true, createdAt: true },
});

/** The pending (not kirim'd) live items up to the month's end, with the issue, the author ("Chiqargan"), the receiver ("Olgan",
 *  the group's person) and the last known kirim price of the same name (for "pending value"). carried: from an earlier month. */
// all: also Abdulvohid's IN rows not yet chiqim'd / still in the UCS filter ("Ikromjonniki" ones never wait).
const pendingWhere = (ym: string, all = false) => ({ ...(all ? { OR: [{ direction: "OUT" as const }, { direction: "IN" as const, OR: MINE_PERSON, owner: { not: "IKROMJON" } }, { direction: "IN" as const, OR: MINE_PERSON, owner: null }] } : { direction: "OUT" as const }), counted: true, kirimAt: null, docDate: { gte: monthStart(LIVE_FROM), lt: monthStart(nextYm(ym)) }, message: { void: false } });
/** The yellow banner / tab badge: pending items up to the month's end, per source (cheap groupBy, no rows). */
export async function pendingCounts(ym: string) {
  const groups = await getDb().sehItem.groupBy({ by: ["source"], where: pendingWhere(ym), _count: { _all: true } });
  const of = (source: SehSource) => groups.find(group => group.source === source)?._count._all ?? 0;
  return { SEH: of("SEH"), UCS: of("UCS"), all: of("SEH") + of("UCS") };
}
async function pendingItems(ym: string) {
  const db = getDb();
  const items = await db.sehItem.findMany({
    where: pendingWhere(ym, true),
    orderBy: [{ docDate: "asc" }, { id: "asc" }],
    select: { id: true, source: true, docDate: true, name: true, normName: true, qty: true, person: true, direction: true, owner: true, message: { select: { author: true, sentAt: true } }, hisobotIssue: { select: { status: true, note: true, updatedAt: true } } },
  });
  const prices = await db.sehItem.findMany({ where: { kirimPrice: { not: null }, normName: { in: [...new Set(items.map(item => item.normName))] } }, orderBy: { kirimAt: "desc" }, distinct: ["source", "normName"], select: { source: true, normName: true, kirimPrice: true } });
  const price = new Map(prices.map(item => [`${item.source}|${item.normName}`, Number(item.kirimPrice)]));
  return items.map(item => ({
    id: item.id, source: item.source as SehSource, groupDate: item.docDate, name: item.name, qty: Number(item.qty), author: item.message.author, receiver: item.person,
    status: item.hisobotIssue?.status ?? null, note: item.hisobotIssue?.note ?? null, days: item.hisobotIssue ? daysSince(item.hisobotIssue.updatedAt) : null,
    knownPrice: price.get(`${item.source}|${item.normName}`) ?? null, carried: dayKey(item.docDate).slice(0, 7) < ym, kind: sehKind(item),
  })).filter(item => item.kind);
}

/** "Oy yopish" (Seh + UCS): KPIs per source (group dona / messages, kirim'd, pending, edits / deletions the bot reported),
 *  the pending list ("Kirim qilinmaganlar", also the Excel list), "Kimda ochiq qoldi", kirim'd rows without a buyer. */
export async function getOyYopish(ym: string) {
  const db = getDb(), range = { gte: monthStart(ym), lt: monthStart(nextYm(ym)) };
  const [items, edited, deleted, pending] = await Promise.all([
    db.sehItem.findMany({ where: { direction: "OUT", docDate: range }, select: { id: true, source: true, docDate: true, name: true, qty: true, counted: true, kirimAt: true, kirimPrice: true, kirimSum: true, buyer: true, messageId: true, message: { select: { void: true } } } }),
    db.sehMessage.groupBy({ by: ["source"], where: { sentAt: range, prevText: { not: null } }, _count: { _all: true } }),
    db.sehMessage.groupBy({ by: ["source"], where: { sentAt: range, deletedAt: { not: null } }, _count: { _all: true } }),
    pendingItems(ym),
  ]);
  const rows = items.map(item => ({ ...item, qty: Number(item.qty), void: item.message.void, kirimSum: num(item.kirimSum) }));
  const kpi = (source: SehSource) => {
    const own = rows.filter(row => row.source === source), live = own.filter(row => !row.void && row.counted);
    return {
      ...kirimCounts(own), outQty: live.reduce((sum, row) => sum + row.qty, 0), messages: new Set(live.map(row => row.messageId)).size,
      doneQty: live.filter(row => row.kirimAt).reduce((sum, row) => sum + row.qty, 0), pendingQty: live.filter(row => !row.kirimAt).reduce((sum, row) => sum + row.qty, 0),
      edited: edited.find(group => group.source === source)?._count._all ?? 0, deleted: deleted.find(group => group.source === source)?._count._all ?? 0,
    };
  };
  return {
    kpis: { SEH: kpi("SEH"), UCS: kpi("UCS") },
    pending, holders: holders(pending.filter(item => item.kind === "KIRIM")), pendingValue: pendingValue(pending.filter(item => item.kind === "KIRIM")),
    noBuyer: rows.filter(row => !row.void && row.kirimAt && row.kirimPrice !== null && !row.buyer).map(row => ({ id: row.id, source: row.source as SehSource, groupDate: row.docDate, name: row.name, qty: row.qty, price: Number(row.kirimPrice), kirimAt: row.kirimAt })),
  };
}

/** Statistika "Kutilmoqda" KPI: every pending live item up to this month, valued at its last known kirim price. */
export const loadPendingValue = async (ym = dayKey(new Date()).slice(0, 7)) => pendingValue((await pendingItems(ym)).filter(item => item.kind === "KIRIM"));
