import "server-only";
// The database side of lib/hisobot/live.ts and kassa.ts: Seh/UCS "Kirim qildim" → KIRIM rows, opening months, section placement,
// the kassa filter's month. Every row change is audited (bot changes as "Seh bot (avto)" under the first Super Admin).
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit/service";
import { fetchUsdUzsRateOn } from "@/lib/currency/cbu";
import { sehKind } from "@/lib/seh-kirim/core";
import { nextYm, type Side } from "./core";
import { defaultText, FIXED_SECTIONS, kassaViews, merge, naqdStep, naqdToWrite, pickTransfer, sectionSeed, snapshotOf, toUsd, type Currency } from "./kassa";
import { CHIQIM_SECTION, LIVE_FROM, dateText, SEH_SECTION, isNamedHeader, isSehHeader, layoutSection, monthStart, monthsToOpen, planSehRow, sectionKey, sortGroup, ymOf, type SehSource } from "./live";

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

/** Kassa entries → CHIQIM rows (Naqd chiqim "✓ Hisobotga", its backfill and the rules): each group (one entry, or several merged — `text` is then the label, "Do'kon mayda
 *  xarajat" → "… 7 ta 1,245,000") → one CHIQIM row (qty 1, narx = jami = $) at the end of its section (created when missing).
 *  An entry lands once only: pickTransfer + the rowId-is-null check in the transaction. */
export async function writeKassaRows(db: Db, user: Actor, ym: string, groups: Array<{ entryIds: string[]; section: string; text?: string | null }>) {
  const kassa = Array.isArray(groups) ? await loadKassaMonth(db, ym) : null;
  if (!kassa) return { ok: false as const, error: "Oy topilmadi", created: 0, skipped: [] as string[] };
  if (kassa.month.closedAt) return { ok: false as const, error: "Oy yopiq — avval qayta oching", created: 0, skipped: [] };
  const picked = pickTransfer(groups.filter(group => Array.isArray(group?.entryIds) && section(group.section)), kassa.views);
  const views = new Map(kassa.views.map(view => [view.entryId, view])), entries = new Map(kassa.entries.map(entry => [entry.id, entry]));
  let created = 0;
  for (const group of picked.groups) {
    const list = group.entryIds.map(id => views.get(id)!), name = section(group.section)!;
    const merged = list.length > 1 ? merge(String(group.text ?? "").trim() || name, list.map(view => ({ amount: view.amount, currency: view.currency, usdOverride: kassa.links.find(link => link.kassaEntryId === view.entryId)?.usdOverride?.toNumber() ?? null })), kassa.rate) : null;
    const usd = merged ? merged.usd : list[0].usd, text = (merged ? merged.text : String(group.text ?? "").trim() || list[0].text).slice(0, 300);
    if (usd === null) { picked.skipped.push(...group.entryIds); continue; } // no rate yet
    const days = list.map(view => view.occurredAt!).sort((a, b) => a.getTime() - b.getTime()), first = dateText(days[0]), last = dateText(days.at(-1)!);
    try {
      const row = await db.$transaction(async tx => {
        const max = (await tx.hisobotRow.aggregate({ where: { monthId: kassa.month.id, side: "CHIQIM" }, _max: { position: true } }))._max.position ?? 2;
        const row = await tx.hisobotRow.create({ data: { monthId: kassa.month.id, side: "CHIQIM", position: max + 1, dateText: first === last ? first : `${first.slice(0, 2)}–${last}`, name: text, qty: 1, price: usd, total: usd, source: "KASSA", createdById: user.id }, select: { id: true } });
        for (const view of list) {
          await tx.hisobotKassaLink.upsert({ where: { kassaEntryId: view.entryId }, create: { kassaEntryId: view.entryId, monthId: kassa.month.id, include: true, section: name, auto: view.auto, reviewedById: user.id }, update: { include: true, section: name, reviewedById: user.id } });
          const { count } = await tx.hisobotKassaLink.updateMany({ where: { kassaEntryId: view.entryId, rowId: null }, data: { rowId: row.id, snapshot: snapshotOf(entries.get(view.entryId)!) } });
          if (!count) throw new Error("DUPLICATE");
        }
        await placeAtEnd(tx, kassa.month.id, "CHIQIM", name, row.id, isNamedHeader(name), user.id);
        return row;
      }, { timeout: 30_000 });
      created++;
      await audit(user, { action: "CREATE", entityType: "HISOBOT_ROW", entityId: row.id, entityName: ym, summary: `Hisobot ${ym}: kassadan "${text}" → ${name}`, after: { name: text, total: usd }, metadata: { kassaEntryIds: group.entryIds } });
    } catch (error) {
      if ((error as Error)?.message !== "DUPLICATE") throw error;
      picked.skipped.push(...group.entryIds);
    }
  }
  return { ok: true as const, created, skipped: picked.skipped };
}

/** "Qayta tasdiqlash" (and a new month rate) of a kassa row whose entries changed / were deleted after the transfer: gone entries leave it, the $ and
 *  (default / merged) text follow the entries now; no entry left → the row is deleted. */
export async function recomputeKassaRow(db: Db, user: Actor, rowId: string) {
  const row = await db.hisobotRow.findUnique({ where: { id: rowId }, select: { name: true, total: true, monthId: true, month: { select: { ym: true, rateUzs: true } }, kassaLinks: true } });
  if (!row?.kassaLinks.length) return { ok: false as const };
  const found = await db.kassaEntry.findMany({ where: { id: { in: row.kassaLinks.map(link => link.kassaEntryId) }, deletedAt: null }, select: { id: true, amount: true, currency: true, note: true, updatedAt: true } });
  const alive = found.map(entry => ({ ...entry, amount: Number(entry.amount), currency: entry.currency as "USD" | "UZS" })), ids = new Set(alive.map(entry => entry.id));
  const rate = row.month.rateUzs === null ? null : Number(row.month.rateUzs), links = row.kassaLinks.filter(link => ids.has(link.kassaEntryId));
  const label = row.name.match(/^(.*) \d+ ta(?: [\d,]+)?$/)?.[1];
  const result = links.length > 1 || label ? merge(label ?? row.name, links.map(link => ({ ...alive.find(entry => entry.id === link.kassaEntryId)!, usdOverride: link.usdOverride?.toNumber() ?? null })), rate)
    : links.length ? { usd: links[0].usdOverride?.toNumber() ?? toUsd(alive[0].amount, alive[0].currency, rate), text: links[0].text ?? defaultText(alive[0]) } : null;
  const usd = result?.usd;
  if (usd === null) return { ok: false as const, error: "Oy kursi yo'q" };
  await db.$transaction(async tx => {
    await tx.hisobotKassaLink.updateMany({ where: { rowId, kassaEntryId: { notIn: [...ids] } }, data: { rowId: null, include: null } });
    for (const entry of alive) await tx.hisobotKassaLink.updateMany({ where: { rowId, kassaEntryId: entry.id }, data: { snapshot: snapshotOf(entry) } });
    if (result) await tx.hisobotRow.update({ where: { id: rowId }, data: { name: result.text, price: usd, total: usd } });
    else await tx.hisobotRow.delete({ where: { id: rowId } });
  });
  await audit(user, { action: result ? "UPDATE" : "DELETE", entityType: "HISOBOT_ROW", entityId: rowId, entityName: row.month.ym, summary: `Hisobot ${row.month.ym}: kassa qatori qayta tasdiqlandi`, before: { name: row.name, total: row.total.toString() }, after: result ? { name: result.text, total: result.usd } : null });
  return { ok: true as const };
}

const section = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 120) || null;
/** A kassa row leaves the hisobot (its links' rowId → null by the foreign key): the entries wait for a decision again or follow theirs. */
async function dropKassaRow(db: Db, user: Actor, ym: string, rowId: string) {
  const row = await db.hisobotRow.findUnique({ where: { id: rowId }, select: { name: true, total: true } });
  await db.hisobotRow.deleteMany({ where: { id: rowId } });
  if (row) await audit(user, { action: "DELETE", entityType: "HISOBOT_ROW", entityId: rowId, entityName: ym, summary: `Hisobot ${ym}: kassa qatori "${row.name}" olib tashlandi`, before: { name: row.name, total: row.total.toString() } });
}

/** "💵 Naqd chiqim" card (lib/hisobot/kassa.ts naqdStep): the decision is saved and the row written / dropped at once. */
export async function naqdDecide(db: Db, user: Actor, ym: string, entryId: string, choice: { include: boolean | null; section?: string | null }) {
  const kassa = await loadKassaMonth(db, ym), view = kassa?.views.find(item => item.entryId === entryId);
  if (!kassa || !view) return { ok: false as const, error: "Yozuv topilmadi" };
  if (kassa.month.closedAt) return { ok: false as const, error: "Oy yopiq — avval qayta oching" };
  if (choice.include !== null && typeof choice.include !== "boolean") return { ok: false as const, error: "Qiymat noto'g'ri" };
  const step = naqdStep(view, { include: choice.include, section: section(choice.section) });
  if (step.drop) await dropKassaRow(db, user, ym, view.rowId!);
  const data = { include: step.include, section: step.section, auto: false, reviewedById: user.id };
  await db.hisobotKassaLink.upsert({ where: { kassaEntryId: entryId }, create: { kassaEntryId: entryId, monthId: kassa.month.id, ...data }, update: { monthId: kassa.month.id, ...data } });
  await audit(user, { action: "UPDATE", entityType: "HISOBOT_KASSA", entityId: entryId, entityName: ym, summary: `Naqd chiqim: "${view.note}" → ${step.include === null ? "kutyapti" : step.include ? `hisobotga (${step.section})` : "meniki emas"}`, before: { include: view.include, section: view.section }, after: data });
  if (!step.write) return { ok: true as const };
  const written = await writeKassaRows(db, user, ym, [{ entryIds: [entryId], section: step.section! }]);
  return written.ok && written.created ? { ok: true as const } : { ok: false as const, error: written.ok ? "Oy kursi yo'q — kursni kiriting" : written.error };
}

/** Naqd chiqim backfill on every load of an open month: "yes" by hand (before the one-click tab) or by a category rule, not written. */
export async function naqdAuto(db: Db, user: Actor, ym: string) {
  const kassa = await loadKassaMonth(db, ym), groups = kassa && !kassa.month.closedAt && kassa.rate ? naqdToWrite(kassa.views) : [];
  if (!groups.length) return kassa;
  await writeKassaRows(db, user, ym, groups);
  return loadKassaMonth(db, ym);
}

/** A new month rate (open month): every kassa row whose entries did not change is recomputed at it. */
export async function kassaRateChanged(db: Db, user: Actor, ym: string) {
  const kassa = await loadKassaMonth(db, ym);
  if (!kassa || kassa.month.closedAt) return;
  const stale = new Set(kassa.views.filter(view => view.status === "changed" || view.status === "deleted").map(view => view.rowId));
  for (const rowId of new Set(kassa.views.filter(view => view.status === "transferred" && !stale.has(view.rowId)).map(view => view.rowId!))) await recomputeKassaRow(db, user, rowId);
}


export type SectionList = { active: Array<{ id: string; name: string; fixed: boolean; count: number }>; archive: string[] };
/** Sozlamalar → Bo'limlar: each side's list by position (seeded once: kassa.ts sectionSeed over the last 3 months), rows per section
 *  in those months, and the old header / archived names not in it ("🗄 Arxiv"). */
export async function hisobotSections(db: Db): Promise<Record<Side, SectionList>> {
  const ym = ymOf(new Date()), [year, month] = ym.split("-").map(Number), from = new Date(Date.UTC(year, month - 3, 1)).toISOString().slice(0, 7);
  const [recent, headers] = await Promise.all([
    db.hisobotRow.findMany({ where: { month: { ym: { gte: from, lte: ym } } }, orderBy: [{ month: { ym: "asc" } }, { position: "asc" }], select: { side: true, isSection: true, name: true, month: { select: { ym: true } } } }),
    db.hisobotRow.findMany({ where: { isSection: true }, distinct: ["side", "name"], select: { side: true, name: true } }),
  ]);
  const sides = (["CHIQIM", "KIRIM"] as const).map(side => ({ side, ...sectionSeed(recent.filter(row => row.side === side).map(row => ({ ym: row.month.ym, isSection: row.isSection, name: row.name })), ym, side) }));
  const load = () => db.hisobotSection.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  let stored = await load();
  const missing = sides.filter(item => !stored.some(row => row.side === item.side));
  if (missing.length) {
    await db.hisobotSection.createMany({ data: missing.flatMap(item => item.seed.map((name, position) => ({ side: item.side, name, position }))), skipDuplicates: true });
    stored = await load();
  }
  return Object.fromEntries(sides.map(({ side, used }) => {
    const list = stored.filter(row => row.side === side), active = list.filter(row => !row.archived), archive = new Map<string, string>();
    for (const name of [...list.filter(row => row.archived).map(row => row.name), ...headers.filter(row => row.side === side).map(row => row.name.trim())]) {
      const key = sectionKey(name);
      if (key && !active.some(row => sectionKey(row.name) === key) && !archive.has(key)) archive.set(key, name);
    }
    return [side, {
      active: active.map(row => ({ id: row.id, name: row.name, fixed: FIXED_SECTIONS[side].some(name => sectionKey(name) === sectionKey(row.name)), count: used.get(sectionKey(row.name)) ?? 0 })),
      archive: [...archive.values()].sort((a, b) => a.localeCompare(b)),
    }];
  })) as Record<Side, SectionList>;
}
