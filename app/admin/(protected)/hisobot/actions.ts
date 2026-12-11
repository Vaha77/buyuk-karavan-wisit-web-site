"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/require-admin";
import { writeAudit } from "@/lib/audit/service";
import { getDb } from "@/lib/db";
import { CATEGORIES, compareJami, nextYm, parseImportMonth, type Side } from "@/lib/hisobot/core";
import { loadHisobot } from "@/lib/hisobot/queries";
import { ISSUE_STATUSES, canClose, dateText, isNamedHeader, ymOf, type IssueStatus } from "@/lib/hisobot/live";
import { defaultText, merge, pickTransfer, snapshotOf, toUsd } from "@/lib/hisobot/kassa";
import { ensureOpenMonth, loadKassaMonth, placeAtEnd } from "@/lib/hisobot/sync";

const done = () => revalidatePath("/admin/hisobot");
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const isSide = (side: unknown): side is Side => side === "KIRIM" || side === "CHIQIM";
/** A finite money / qty value or null ("" and null → null). */
const amount = (value: unknown) => value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) && Math.abs(Number(value)) < 1e12 ? Number(value) : NaN;

/** "Excel JSON'ni yuklash": one month per call (the page sends them one by one, oldest first). An existing ym is skipped unless
 *  overwrite; its kirim[0] ASTATKA row is kept only when no earlier month exists. Returns the site vs JSON jami comparison. */
export async function importMonth(month: unknown, overwrite: boolean) {
  const user = await requireRole("SUPER_ADMIN");
  const ym = (month as { oy?: unknown } | null)?.oy;
  if (typeof ym !== "string" || !YM.test(ym)) return { status: "invalid" as const, error: "oy: YYYY-MM emas" };
  const db = getDb();
  const [existing, previous] = await Promise.all([db.hisobotMonth.findUnique({ where: { ym }, select: { id: true } }), db.hisobotMonth.count({ where: { ym: { lt: ym } } })]);
  const parsed = parseImportMonth(month, previous > 0);
  if (!parsed.ok) return { status: "invalid" as const, error: parsed.error };
  const { rows, jami, ...head } = parsed.month;
  if (!existing || overwrite) {
    const saved = await db.$transaction(async tx => {
      if (existing) await tx.hisobotMonth.delete({ where: { id: existing.id } });
      // An imported month is the Excel as it was: closed (stage 2 — only amounts change until "Qayta ochish").
      const created = await tx.hisobotMonth.create({ data: { ...head, closedAt: new Date(), closedById: user.id }, select: { id: true } });
      await tx.hisobotRow.createMany({ data: rows.map(row => ({ ...row, monthId: created.id, createdById: user.id })) });
      return created;
    }, { timeout: 30_000 });
    await writeAudit(user, { action: existing ? "UPDATE" : "CREATE", entityType: "HISOBOT_MONTH", entityId: saved.id, entityName: ym, summary: `Hisobot ${ym} Excel JSON'dan ${existing ? "qayta yozildi" : "yuklandi"}`, metadata: { rows: rows.length } });
    done();
  }
  const site = (await loadHisobot()).chain.find(item => item.ym === ym)!;
  return { status: existing && !overwrite ? "skipped" as const : "saved" as const, comparison: compareJami(site, jami) };
}

/** "+ Kirim" / "− Chiqim" / "+ Bo'lim": an empty row at the end, or right after `afterPosition` (later rows move down). */
export async function addRow(monthId: string, side: Side, isSection: boolean, afterPosition?: number) {
  const user = await requireRole("SUPER_ADMIN");
  if (!isSide(side) || (afterPosition !== undefined && !Number.isInteger(afterPosition))) return null;
  const db = getDb();
  const month = await db.hisobotMonth.findUnique({ where: { id: monthId }, select: { ym: true, closedAt: true } });
  if (!month || month.closedAt) return null; // a closed month: rows are added only after "Qayta ochish"
  const row = await db.$transaction(async tx => {
    let position: number;
    if (afterPosition === undefined) position = ((await tx.hisobotRow.aggregate({ where: { monthId, side }, _max: { position: true } }))._max.position ?? 2) + 1;
    else {
      position = afterPosition + 1;
      await tx.hisobotRow.updateMany({ where: { monthId, side, position: { gte: position } }, data: { position: { increment: 1 } } });
    }
    return tx.hisobotRow.create({ data: { monthId, side, position, name: "", total: 0, isSection: isSection === true, createdById: user.id }, select: { id: true, position: true } });
  });
  await writeAudit(user, { action: "CREATE", entityType: "HISOBOT_ROW", entityId: row.id, entityName: month.ym, summary: `Hisobot ${month.ym}: ${side === "KIRIM" ? "kirim" : "chiqim"} ${isSection ? "bo'limi" : "qatori"} qo'shildi` });
  done();
  return row;
}

/** Quick entry ("Qo'shish ↵"): a filled row at the end of its section's block (section created when missing), or the side's end. */
export async function addQuick(ym: string, input: { side: Side; dateText?: string | null; name: string; qty?: number | string | null; price: number | string | null; section?: string | null }) {
  const user = await requireRole("SUPER_ADMIN");
  const side = input?.side, qty = amount(input?.qty) ?? 1, price = amount(input?.price), name = String(input?.name ?? "").trim().slice(0, 300), header = section(input?.section);
  if (!isSide(side) || !name || price === null || Number.isNaN(qty) || Number.isNaN(price)) return { ok: false as const, error: "Nomi va narx kerak" };
  const db = getDb(), month = await db.hisobotMonth.findUnique({ where: { ym: String(ym) }, select: { id: true, closedAt: true } });
  if (!month) return { ok: false as const, error: "Oy topilmadi" };
  if (month.closedAt) return { ok: false as const, error: "Oy yopiq — avval qayta oching" };
  const data = { dateText: String(input.dateText ?? "").trim().slice(0, 40) || null, name, qty, price, total: Math.round(qty * price * 10_000) / 10_000 };
  const row = await db.$transaction(async tx => {
    const max = (await tx.hisobotRow.aggregate({ where: { monthId: month.id, side }, _max: { position: true } }))._max.position ?? 2;
    const row = await tx.hisobotRow.create({ data: { monthId: month.id, side, position: max + 1, ...data, createdById: user.id }, select: { id: true } });
    if (header) await placeAtEnd(tx, month.id, side, header, row.id, isNamedHeader(header), user.id);
    return row;
  }, { timeout: 30_000 });
  await writeAudit(user, { action: "CREATE", entityType: "HISOBOT_ROW", entityId: row.id, entityName: ym, summary: `Hisobot ${ym}: ${side === "KIRIM" ? "kirim" : "chiqim"} "${name}" qo'shildi${header ? ` → ${header}` : ""}`, after: data });
  done();
  return { ok: true as const };
}

/** A row edited in place: total = qty × price when both are given, else the given total. */
export async function updateRow(id: string, input: { dateText?: string | null; name: string; qty?: number | string | null; price?: number | string | null; total?: number | string | null; note?: string | null }) {
  const user = await requireRole("SUPER_ADMIN");
  const qty = amount(input.qty), price = amount(input.price), given = amount(input.total);
  const name = String(input.name ?? "").slice(0, 300), text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
  if ([qty, price, given].some(Number.isNaN)) return { ok: false as const, error: "Raqam noto'g'ri" };
  const total = qty !== null && price !== null ? Math.round(qty * price * 10_000) / 10_000 : given ?? 0;
  const before = await getDb().hisobotRow.findUnique({ where: { id }, select: { dateText: true, name: true, qty: true, price: true, total: true, note: true, month: { select: { ym: true, closedAt: true } } } });
  if (!before) return { ok: false as const, error: "Qator topilmadi" };
  // A closed month: only the amounts (dona / narx / jami) change, audited like any edit.
  const data = before.month.closedAt ? { dateText: before.dateText, name: before.name, qty, price, total, note: before.note } : { dateText: text(input.dateText, 40), name, qty, price, total, note: text(input.note, 300) };
  await getDb().hisobotRow.update({ where: { id }, data });
  const { month, ...old } = before;
  await writeAudit(user, { action: "UPDATE", entityType: "HISOBOT_ROW", entityId: id, entityName: month.ym, summary: `Hisobot ${month.ym}: qator o'zgardi`, before: { ...old, qty: old.qty?.toString() ?? null, price: old.price?.toString() ?? null, total: old.total.toString() }, after: data });
  done();
  return { ok: true as const, total };
}

export async function deleteRow(id: string) {
  const user = await requireRole("SUPER_ADMIN");
  const row = await getDb().hisobotRow.findUnique({ where: { id }, select: { side: true, name: true, total: true, isAstatka: true, sehItemId: true, month: { select: { ym: true, closedAt: true } } } });
  // A Seh/UCS row goes with its "Kirim qildim" (undo it there); a closed month only after "Qayta ochish".
  if (!row || row.isAstatka || row.sehItemId || row.month.closedAt) return;
  await getDb().hisobotRow.delete({ where: { id } });
  await writeAudit(user, { action: "DELETE", entityType: "HISOBOT_ROW", entityId: id, entityName: row.month.ym, summary: `Hisobot ${row.month.ym}: qator o'chirildi`, before: { side: row.side, name: row.name, total: row.total.toString() } });
  done();
}

/** Drag to reorder: the row goes to index `newIndex` (0-based) of its side without the ASTATKA row (which never moves);
 *  the side is renumbered from its first position. */
export async function moveRow(id: string, newIndex: number) {
  const user = await requireRole("SUPER_ADMIN");
  if (!Number.isInteger(newIndex) || newIndex < 0) return;
  const db = getDb();
  const row = await db.hisobotRow.findUnique({ where: { id }, select: { monthId: true, side: true, isAstatka: true, month: { select: { ym: true, closedAt: true } } } });
  if (!row || row.isAstatka || row.month.closedAt) return;
  await db.$transaction(async tx => {
    const list = await tx.hisobotRow.findMany({ where: { monthId: row.monthId, side: row.side, isAstatka: false }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, position: true } });
    const start = list[0]?.position ?? 3, order = list.filter(item => item.id !== id);
    order.splice(Math.min(newIndex, order.length), 0, list.find(item => item.id === id)!);
    for (const [at, item] of order.entries()) if (item.position !== start + at) await tx.hisobotRow.update({ where: { id: item.id }, data: { position: start + at } });
  });
  await writeAudit(user, { action: "UPDATE", entityType: "HISOBOT_ROW", entityId: id, entityName: row.month.ym, summary: `Hisobot ${row.month.ym}: qator ko'chirildi`, metadata: { newIndex } });
  done();
}

/** "Yangi oy": an empty month right after the latest (any ym while there is none); its astatka is the previous qoldiq. */
export async function createMonth(ym: string) {
  const user = await requireRole("SUPER_ADMIN");
  if (!YM.test(ym)) return null;
  const db = getDb();
  const latest = await db.hisobotMonth.findFirst({ orderBy: { ym: "desc" }, select: { ym: true } });
  if (latest && ym !== nextYm(latest.ym)) return null;
  const month = await db.hisobotMonth.create({ data: { ym, sheetName: `${ym.slice(5)}.${ym.slice(2, 4)}`, title: "" }, select: { id: true, ym: true } });
  await writeAudit(user, { action: "CREATE", entityType: "HISOBOT_MONTH", entityId: month.id, entityName: ym, summary: `Hisobot: ${ym} oyi qo'shildi` });
  done();
  return month;
}

/** Settings: a section header's category by hand (null → back to the keyword rule). */
export async function setSectionCategory(rowId: string, category: string | null) {
  const user = await requireRole("SUPER_ADMIN");
  const row = await getDb().hisobotRow.findUnique({ where: { id: rowId }, select: { side: true, name: true, category: true, isSection: true, month: { select: { ym: true } } } });
  if (!row?.isSection || (category !== null && !CATEGORIES[row.side as Side].includes(category))) return;
  await getDb().hisobotRow.update({ where: { id: rowId }, data: { category } });
  await writeAudit(user, { action: "UPDATE", entityType: "HISOBOT_ROW", entityId: rowId, entityName: row.month.ym, summary: `Hisobot: "${row.name.trim()}" bo'limi turi → ${category ?? "avtomatik"}`, before: { category: row.category }, after: { category } });
  done();
}

// ── Stage 2: month close / reopen, rate, Oy yopish, kassa filter ──
const monthAudit = (user: { id: string; name: string }, monthId: string, ym: string, summary: string, extra: { before?: Record<string, unknown>; after?: Record<string, unknown>; metadata?: Record<string, unknown> } = {}) =>
  writeAudit(user, { action: "UPDATE", entityType: "HISOBOT_MONTH", entityId: monthId, entityName: ym, summary, ...extra });

/** "🔒 Oyni yopish": only when canClose gives no reason (returned to show); the next month opens. Pending Seh/UCS items stay
 *  in the Oy yopish list as "keyingi oyga o'tdi" (lib/hisobot/queries.ts getOyYopish carried). */
export async function closeMonth(ym: string) {
  const user = await requireRole("SUPER_ADMIN");
  const db = getDb();
  const [kassa, previousOpen] = await Promise.all([YM.test(ym) ? loadKassaMonth(db, ym) : null, db.hisobotMonth.count({ where: { ym: { lt: ym }, closedAt: null } })]);
  if (!kassa) return { ok: false, reasons: ["Oy topilmadi"] };
  const check = canClose({ closed: !!kassa.month.closedAt, previousOpen: previousOpen > 0, kassa: kassa.views });
  if (!check.ok) return check;
  await db.hisobotMonth.update({ where: { id: kassa.month.id }, data: { closedAt: new Date(), closedById: user.id } });
  await monthAudit(user, kassa.month.id, ym, `Hisobot ${ym} yopildi`, { metadata: { closed: true } });
  await ensureOpenMonth(db, user);
  done();
  return check;
}

/** "Qayta ochish" with a reason (kept in the AuditLog): rows can be added / deleted again. */
export async function reopenMonth(ym: string, reason: string) {
  const user = await requireRole("SUPER_ADMIN");
  const why = String(reason ?? "").trim().slice(0, 300);
  if (why.length < 3) return { ok: false as const, error: "Sababini yozing" };
  const month = await getDb().hisobotMonth.findUnique({ where: { ym }, select: { id: true, closedAt: true } });
  if (!month?.closedAt) return { ok: false as const, error: "Oy ochiq" };
  await getDb().hisobotMonth.update({ where: { id: month.id }, data: { closedAt: null, closedById: null } });
  await monthAudit(user, month.id, ym, `Hisobot ${ym} qayta ochildi: ${why}`, { before: { closedAt: month.closedAt }, metadata: { reason: why } });
  done();
  return { ok: true as const };
}

/** "Oy kursi" (so'm per $): the kassa filter's rate; default CBU's of the 1st. */
export async function setMonthRate(ym: string, rate: number | string) {
  const user = await requireRole("SUPER_ADMIN");
  const value = Math.round(Number(String(rate).replace(/\s/g, "").replace(",", ".")) * 100) / 100;
  const month = await getDb().hisobotMonth.findUnique({ where: { ym }, select: { id: true, rateUzs: true } });
  if (!month || !(value > 0 && value < 1e7)) return { ok: false as const };
  await getDb().hisobotMonth.update({ where: { id: month.id }, data: { rateUzs: value } });
  await monthAudit(user, month.id, ym, `Hisobot ${ym}: oy kursi ${value}`, { before: { rateUzs: month.rateUzs?.toString() ?? null }, after: { rateUzs: value } });
  done();
  return { ok: true as const };
}

/** Oy yopish: a pending Seh/UCS item's status + note (history in the AuditLog). */
export async function setIssue(sehItemId: string, status: IssueStatus, note?: string | null) {
  const user = await requireRole("SUPER_ADMIN");
  if (!ISSUE_STATUSES.includes(status)) return { ok: false as const };
  const db = getDb();
  const item = await db.sehItem.findUnique({ where: { id: sehItemId }, select: { name: true, docDate: true, hisobotIssue: { select: { status: true, note: true } } } });
  if (!item) return { ok: false as const };
  const data = { status, note: String(note ?? "").trim().slice(0, 300) || null, updatedById: user.id };
  await db.hisobotIssue.upsert({ where: { sehItemId }, create: { sehItemId, ...data }, update: data });
  await writeAudit(user, { action: "UPDATE", entityType: "HISOBOT_ISSUE", entityId: sehItemId, entityName: ymOf(item.docDate), summary: `Oy yopish: "${item.name}" → ${status}`, before: item.hisobotIssue, after: { status: data.status, note: data.note } });
  done();
  return { ok: true as const };
}

/** "Kirim qilingan, lekin xaridor yo'q": the buyer of a kirim'd item ("Kimga / izoh", ≤120; empty clears). */
export async function setBuyer(sehItemId: string, buyer: string) {
  const user = await requireRole("SUPER_ADMIN");
  const value = String(buyer ?? "").trim().slice(0, 120).trim() || null;
  const item = await getDb().sehItem.findUnique({ where: { id: sehItemId }, select: { name: true, docDate: true, buyer: true, kirimAt: true } });
  if (!item?.kirimAt) return { ok: false as const };
  await getDb().sehItem.update({ where: { id: sehItemId }, data: { buyer: value } });
  await writeAudit(user, { action: "UPDATE", entityType: "HISOBOT_ISSUE", entityId: sehItemId, entityName: ymOf(item.docDate), summary: `"${item.name}" xaridori: ${value ?? "—"}`, before: { buyer: item.buyer }, after: { buyer: value } });
  revalidatePath("/admin/seh-kirim");
  done();
  return { ok: true as const };
}

const section = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 120) || null;

/** Kassa filter: one entry's decision (Ha / Yo'q / null = undecided), section, text and $ override. A transferred entry is
 *  changed only after its hisobot row is deleted. */
export async function setKassaDecision(ym: string, entryId: string, input: { include: boolean | null; section?: string | null; text?: string | null; usdOverride?: number | string | null }) {
  const user = await requireRole("SUPER_ADMIN");
  const usdOverride = amount(input.usdOverride), db = getDb();
  if (Number.isNaN(usdOverride) || (input.include !== null && typeof input.include !== "boolean")) return { ok: false as const, error: "Qiymat noto'g'ri" };
  const kassa = await loadKassaMonth(db, ym), view = kassa?.views.find(item => item.entryId === entryId);
  if (!kassa || !view) return { ok: false as const, error: "Yozuv topilmadi" };
  if (view.rowId) return { ok: false as const, error: "Hisobotga o'tgan — avval hisobotdagi qatorni o'chiring" };
  const data = { include: input.include, section: section(input.section), text: String(input.text ?? "").trim().slice(0, 300) || null, usdOverride, auto: false, reviewedById: user.id };
  const before = kassa.links.find(link => link.kassaEntryId === entryId);
  await db.hisobotKassaLink.upsert({ where: { kassaEntryId: entryId }, create: { kassaEntryId: entryId, monthId: kassa.month.id, ...data }, update: { monthId: kassa.month.id, ...data } });
  await writeAudit(user, { action: "UPDATE", entityType: "HISOBOT_KASSA", entityId: entryId, entityName: ym, summary: `Kassa filtri: "${view.note}" → ${data.include === null ? "ko'rilmagan" : data.include ? "hisobotga" : "yozilmaydi"}`, before: before ? { include: before.include, section: before.section, text: before.text, usdOverride: before.usdOverride?.toString() ?? null } : null, after: data });
  done();
  return { ok: true as const };
}

/** A category's standing rule (include + section; null removes it): applies to every entry without its own decision (auto). */
export async function setKassaRule(categoryId: string, include: boolean | null, sectionName?: string | null) {
  const user = await requireRole("SUPER_ADMIN");
  const db = getDb(), category = await db.kassaCategory.findUnique({ where: { id: categoryId }, select: { name: true } });
  if (!category || (include !== null && typeof include !== "boolean")) return { ok: false as const };
  if (include === null) await db.hisobotKassaRule.deleteMany({ where: { categoryId } });
  else await db.hisobotKassaRule.upsert({ where: { categoryId }, create: { categoryId, include, section: section(sectionName) }, update: { include, section: section(sectionName) } });
  await writeAudit(user, { action: "UPDATE", entityType: "HISOBOT_KASSA_RULE", entityId: categoryId, entityName: category.name, summary: `Kassa qoidasi: ${category.name} → ${include === null ? "yo'q" : include ? `hisobotga (${section(sectionName) ?? "—"})` : "yozilmaydi"}`, after: { include, section: section(sectionName) } });
  done();
  return { ok: true as const };
}

/** "✓ N ta qatorni hisobotga o'tkazish": each group (one entry, or several merged — `text` is then the label, "Do'kon mayda
 *  xarajat" → "… 7 ta 1,245,000") → one CHIQIM row (qty 1, narx = jami = $) at the end of its section (created when missing).
 *  An entry lands once only: pickTransfer + the rowId-is-null check in the transaction. */
export async function transferKassa(ym: string, groups: Array<{ entryIds: string[]; section: string; text?: string | null }>) {
  const user = await requireRole("SUPER_ADMIN");
  const db = getDb(), kassa = Array.isArray(groups) ? await loadKassaMonth(db, ym) : null;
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
      await writeAudit(user, { action: "CREATE", entityType: "HISOBOT_ROW", entityId: row.id, entityName: ym, summary: `Hisobot ${ym}: kassadan "${text}" → ${name}`, after: { name: text, total: usd }, metadata: { kassaEntryIds: group.entryIds } });
    } catch (error) {
      if ((error as Error)?.message !== "DUPLICATE") throw error;
      picked.skipped.push(...group.entryIds);
    }
  }
  done();
  return { ok: true as const, created, skipped: picked.skipped };
}

/** "Qayta tasdiqlash" of a kassa row whose entries changed / were deleted after the transfer: gone entries leave it, the $ and
 *  (default / merged) text follow the entries now; no entry left → the row is deleted. */
export async function reconfirmKassa(rowId: string) {
  const user = await requireRole("SUPER_ADMIN");
  const db = getDb();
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
  await writeAudit(user, { action: result ? "UPDATE" : "DELETE", entityType: "HISOBOT_ROW", entityId: rowId, entityName: row.month.ym, summary: `Hisobot ${row.month.ym}: kassa qatori qayta tasdiqlandi`, before: { name: row.name, total: row.total.toString() }, after: result ? { name: result.text, total: result.usd } : null });
  done();
  return { ok: true as const };
}
