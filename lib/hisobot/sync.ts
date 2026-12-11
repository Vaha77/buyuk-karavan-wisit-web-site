import "server-only";
// The database side of lib/hisobot/live.ts and kassa.ts: Seh/UCS "Kirim qildim" → KIRIM rows, opening months, section placement,
// the kassa filter's month. Every row change is audited (bot changes as "Seh bot (avto)" under the first Super Admin).
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit/service";
import { fetchUsdUzsRateOn } from "@/lib/currency/cbu";
import { sehKind } from "@/lib/seh-kirim/core";
import { nextYm, type Side } from "./core";
import { kassaViews, type Currency } from "./kassa";
import { CHIQIM_SECTION, LIVE_FROM, SEH_SECTION, isNamedHeader, isSehHeader, layoutSection, monthStart, monthsToOpen, planSehRow, sortGroup, ymOf, type SehSource } from "./live";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
export type Actor = { id: string; name: string };

/** Changes nobody pressed (the bot's Telegram edit / deletion): audited under the first active Super Admin. */
async function botActor(db: Db): Promise<Actor | null> {
  const admin = await db.adminUser.findFirst({ where: { role: "SUPER_ADMIN", isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return admin ? { id: admin.id, name: "Seh bot (avto)" } : null;
}
const audit = async (actor: Actor | null | undefined, input: Parameters<typeof writeAudit>[1]) => { if (actor) await writeAudit(actor, input); };
const isUnique = (error: unknown) => (error as { code?: string })?.code === "P2002";

/** Opens months (lib/hisobot/live.ts monthsToOpen): up to `upTo` (default: this Tashkent month), and the next one when all are
 *  closed. Their astatka is the chain's previous qoldiq. Safe to call on every page load. */
export async function ensureOpenMonth(db: Db, actor?: Actor | null, upTo = ymOf(new Date())) {
  const months = await db.hisobotMonth.findMany({ select: { ym: true, closedAt: true } });
  for (const ym of monthsToOpen(months.map(month => ({ ym: month.ym, closed: !!month.closedAt })), upTo)) {
    try {
      const month = await db.hisobotMonth.create({ data: { ym, sheetName: `${ym.slice(5)}.${ym.slice(2, 4)}`, title: "" }, select: { id: true } });
      await audit(actor, { action: "CREATE", entityType: "HISOBOT_MONTH", entityId: month.id, entityName: ym, summary: `Hisobot: ${ym} oyi ochildi` });
    } catch (error) { if (!isUnique(error)) throw error; }
  }
}

const placeSelect = { id: true, isSection: true, name: true, position: true, source: true, sehItem: { select: { id: true, docDate: true, message: { select: { tgMessageId: true } } } } } as const;
type PlaceRow = Prisma.HisobotRowGetPayload<{ select: typeof placeSelect }>;
/** Puts `mine` at the start / end of the header's block (the header is created at the side's end when missing), renumbering
 *  the side from its first position. */
async function place(tx: Tx, monthId: string, side: Side, header: { name: string; is: (row: PlaceRow) => boolean }, mine: (rows: PlaceRow[]) => string[], at: "start" | "end", actorId?: string) {
  const load = () => tx.hisobotRow.findMany({ where: { monthId, side }, orderBy: [{ position: "asc" }, { id: "asc" }], select: placeSelect });
  let rows = await load();
  if (!rows.some(header.is)) {
    await tx.hisobotRow.create({ data: { monthId, side, position: Math.max(2, ...rows.map(row => row.position)) + 1, name: header.name, total: 0, isSection: true, createdById: actorId } });
    rows = await load();
  }
  const ordered = layoutSection(rows, header.is, mine(rows), at)!, base = rows[0].position;
  for (const [index, row] of ordered.entries()) if (row.position !== base + index) await tx.hisobotRow.update({ where: { id: row.id }, data: { position: base + index } });
}
/** Seh/UCS rows of the month in group order, right after their section header (KIRIM; "Chiqim qildim" rows: CHIQIM). */
const placeSeh = (tx: Tx, monthId: string, source: SehSource, side: Side, actorId?: string) => place(tx, monthId, side, side === "KIRIM" ? { name: SEH_SECTION[source], is: row => isSehHeader(source, row) } : { name: CHIQIM_SECTION[source], is: isNamedHeader(CHIQIM_SECTION[source]) },
  rows => sortGroup(rows.filter(row => row.source === source && row.sehItem).map(row => ({ rowId: row.id, id: row.sehItem!.id, docDate: row.sehItem!.docDate, tgMessageId: row.sehItem!.message.tgMessageId }))).map(item => item.rowId), "start", actorId);
/** A new row at the end of its section (kassa transfer). */
export const placeAtEnd = (tx: Tx, monthId: string, side: Side, section: string, rowId: string, is: (row: { isSection: boolean; name: string }) => boolean, actorId?: string) =>
  place(tx, monthId, side, { name: section, is }, () => [rowId], "end", actorId);

const num = (value: { toString(): string } | null) => value === null ? null : Number(value);
const rowSnapshot = (row: { dateText: string | null; name: string; qty: number | null; price: number | null; total: number }) => ({ dateText: row.dateText, name: row.name, qty: row.qty, price: row.price, total: row.total });

/** One SehItem → its KIRIM row (lib/hisobot/live.ts planSehRow): create / update / delete, audited. Called by every place that
 *  sets / unsets kirim, changes qty / price or voids (seh-kirim actions, the bot via syncSehMessages). */
export async function syncSehRow(db: Db, sehItemId: string, actor?: Actor | null, retried = false): Promise<void> {
  const [item, months] = await Promise.all([
    db.sehItem.findUnique({ where: { id: sehItemId }, select: { id: true, source: true, docDate: true, name: true, qty: true, kirimAt: true, kirimPrice: true, direction: true, historical: true, person: true, owner: true, message: { select: { void: true } }, hisobotRow: { select: { id: true, dateText: true, note: true, name: true, qty: true, price: true, total: true, month: { select: { ym: true } } } } } }),
    db.hisobotMonth.findMany({ select: { ym: true, closedAt: true } }),
  ]);
  if (!item || !months.length) return; // a deleted item's row is an orphan (removeOrphans); no month yet: the import comes first
  const input = { id: item.id, source: item.source, docDate: item.docDate, name: item.name, qty: Number(item.qty), kirimAt: item.kirimAt, kirimPrice: num(item.kirimPrice), direction: item.direction, void: item.message.void, historical: item.historical, kind: sehKind(item) };
  const own = item.hisobotRow, row = own ? { id: own.id, ym: own.month.ym, dateText: own.dateText ?? "", name: own.name, qty: num(own.qty) ?? 0, price: num(own.price) ?? 0, total: Number(own.total), ...(own.note === null ? {} : { note: own.note }) } : null;
  const plan = planSehRow(input, row, months.map(month => ({ ym: month.ym, closed: !!month.closedAt })));
  if (plan.op === "none") return;
  actor ??= await botActor(db);
  const label = item.source === "SEH" ? "Seh" : "UCS";
  if (plan.op === "delete") {
    await db.hisobotRow.deleteMany({ where: { id: plan.row.id } });
    return audit(actor, { action: "DELETE", entityType: "HISOBOT_ROW", entityId: plan.row.id, entityName: plan.row.ym, summary: `Hisobot ${plan.row.ym}: ${label} "${plan.row.name}" kirimi bekor — qator o'chdi`, before: rowSnapshot(plan.row), metadata: { sehItemId } });
  }
  if (plan.op === "update") {
    await db.hisobotRow.update({ where: { id: plan.row.id }, data: plan.fields });
    return audit(actor, { action: "UPDATE", entityType: "HISOBOT_ROW", entityId: plan.row.id, entityName: plan.row.ym, summary: `Hisobot ${plan.row.ym}: ${label} "${plan.fields.name}" o'zgardi`, before: rowSnapshot(plan.row), after: plan.fields, metadata: { sehItemId } });
  }
  if (!plan.ym || !months.some(month => month.ym === plan.ym)) {
    if (retried) return;
    const now = ymOf(new Date());
    await ensureOpenMonth(db, actor, plan.ym && plan.ym > now ? plan.ym : now);
    return syncSehRow(db, sehItemId, actor, true);
  }
  const month = await db.hisobotMonth.findUnique({ where: { ym: plan.ym }, select: { id: true } });
  if (!month) return;
  try {
    const created = await db.$transaction(async tx => {
      const max = (await tx.hisobotRow.aggregate({ where: { monthId: month.id, side: plan.side }, _max: { position: true } }))._max.position ?? 2;
      const created = await tx.hisobotRow.create({ data: { monthId: month.id, side: plan.side, position: max + 1, ...plan.fields, source: item.source, sehItemId, movedFrom: plan.movedFrom, createdById: actor?.id }, select: { id: true } });
      await placeSeh(tx, month.id, item.source, plan.side, actor?.id);
      return created;
    }, { timeout: 30_000 });
    await audit(actor, { action: "CREATE", entityType: "HISOBOT_ROW", entityId: created.id, entityName: plan.ym, summary: `Hisobot ${plan.ym}: ${label} "${plan.fields.name}" kirim qilindi${plan.movedFrom ? ` (${plan.movedFrom} dan)` : ""}`, after: plan.fields, metadata: { sehItemId, movedFrom: plan.movedFrom } });
  } catch (error) { if (!isUnique(error)) throw error; } // a parallel sync made it
}

/** Seh/UCS rows whose item is gone (a Telegram edit recreates items; a deleted message): removed, audited. */
export async function removeOrphans(db: Db, actor?: Actor | null) {
  const orphans = await db.hisobotRow.findMany({ where: { source: { in: ["SEH", "UCS"] }, sehItemId: null }, select: { id: true, dateText: true, name: true, qty: true, price: true, total: true, month: { select: { ym: true } } } });
  if (!orphans.length) return;
  actor ??= await botActor(db);
  for (const row of orphans) {
    await db.hisobotRow.deleteMany({ where: { id: row.id } });
    await audit(actor, { action: "DELETE", entityType: "HISOBOT_ROW", entityId: row.id, entityName: row.month.ym, summary: `Hisobot ${row.month.ym}: "${row.name}" — guruh xabari o'zgardi / o'chdi, qator o'chdi`, before: rowSnapshot({ ...row, qty: num(row.qty), price: num(row.price), total: Number(row.total) }) });
  }
}

/** Every item of the messages (a Telegram edit, a void / deletion) + orphan rows. */
export async function syncSehMessages(db: Db, messageIds: string[], actor?: Actor | null) {
  await removeOrphans(db, actor);
  for (const item of await db.sehItem.findMany({ where: { messageId: { in: messageIds } }, select: { id: true } })) await syncSehRow(db, item.id, actor);
}

/** On every Hisobot page load: each live kirim'd item still without a row (kirims made before this feature, a failed sync) gets it. */
export async function syncSehAll(db: Db, actor: Actor) {
  await removeOrphans(db, actor);
  const items = await db.sehItem.findMany({ where: { kirimAt: { gte: monthStart(LIVE_FROM) }, kirimPrice: { not: null }, historical: false, message: { void: false }, hisobotRow: null }, select: { id: true } });
  for (const item of items) await syncSehRow(db, item.id, actor);
  return items.length;
}

/** The kassa filter of a month: its OUT entries (not deleted, occurredAt in the Tashkent month), links, rules and rate; the rate
 *  defaults to CBU's of the 1st (saved once fetched). */
export async function loadKassaMonth(db: Db, ym: string) {
  const month = await db.hisobotMonth.findUnique({ where: { ym }, select: { id: true, ym: true, closedAt: true, rateUzs: true } });
  if (!month) return null;
  let rate = num(month.rateUzs);
  if (rate === null && (rate = await fetchUsdUzsRateOn(`${ym}-01`)) !== null) await db.hisobotMonth.update({ where: { id: month.id }, data: { rateUzs: rate } });
  const entries = await db.kassaEntry.findMany({ where: { type: "OUT", deletedAt: null, occurredAt: { gte: monthStart(ym), lt: monthStart(nextYm(ym)) } }, orderBy: { occurredAt: "asc" }, select: { id: true, amount: true, currency: true, note: true, categoryId: true, occurredAt: true, updatedAt: true, category: { select: { name: true } } } });
  const [links, rules] = await Promise.all([
    db.hisobotKassaLink.findMany({ where: { OR: [{ monthId: month.id }, { kassaEntryId: { in: entries.map(entry => entry.id) } }] } }),
    db.hisobotKassaRule.findMany(),
  ]);
  const input = entries.map(entry => ({ ...entry, amount: Number(entry.amount), currency: entry.currency as Currency }));
  const views = kassaViews(input, links.map(link => ({ ...link, usdOverride: num(link.usdOverride) })), rules, rate);
  const category = new Map(entries.map(entry => [entry.id, entry.category.name]));
  return { month: { ...month, rateUzs: rate }, rate, views: views.map(view => ({ ...view, category: category.get(view.entryId) ?? null })), links, entries: input };
}
