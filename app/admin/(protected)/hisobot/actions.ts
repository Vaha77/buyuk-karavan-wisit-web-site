"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/require-admin";
import { writeAudit } from "@/lib/audit/service";
import { getDb } from "@/lib/db";
import { CATEGORIES, compareJami, nextYm, parseImportMonth, type Side } from "@/lib/hisobot/core";
import { loadHisobot } from "@/lib/hisobot/queries";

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
      const created = await tx.hisobotMonth.create({ data: head, select: { id: true } });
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
  const month = await db.hisobotMonth.findUnique({ where: { id: monthId }, select: { ym: true } });
  if (!month) return null;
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

/** A row edited in place: total = qty × price when both are given, else the given total. */
export async function updateRow(id: string, input: { dateText?: string | null; name: string; qty?: number | string | null; price?: number | string | null; total?: number | string | null; note?: string | null }) {
  const user = await requireRole("SUPER_ADMIN");
  const qty = amount(input.qty), price = amount(input.price), given = amount(input.total);
  const name = String(input.name ?? "").slice(0, 300), text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
  if ([qty, price, given].some(Number.isNaN)) return { ok: false as const, error: "Raqam noto'g'ri" };
  const total = qty !== null && price !== null ? Math.round(qty * price * 10_000) / 10_000 : given ?? 0;
  const before = await getDb().hisobotRow.findUnique({ where: { id }, select: { dateText: true, name: true, qty: true, price: true, total: true, note: true, month: { select: { ym: true } } } });
  if (!before) return { ok: false as const, error: "Qator topilmadi" };
  const data = { dateText: text(input.dateText, 40), name, qty, price, total, note: text(input.note, 300) };
  await getDb().hisobotRow.update({ where: { id }, data });
  const { month, ...old } = before;
  await writeAudit(user, { action: "UPDATE", entityType: "HISOBOT_ROW", entityId: id, entityName: month.ym, summary: `Hisobot ${month.ym}: qator o'zgardi`, before: { ...old, qty: old.qty?.toString() ?? null, price: old.price?.toString() ?? null, total: old.total.toString() }, after: data });
  done();
  return { ok: true as const, total };
}

export async function deleteRow(id: string) {
  const user = await requireRole("SUPER_ADMIN");
  const row = await getDb().hisobotRow.findUnique({ where: { id }, select: { side: true, name: true, total: true, isAstatka: true, month: { select: { ym: true } } } });
  if (!row || row.isAstatka) return;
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
  const row = await db.hisobotRow.findUnique({ where: { id }, select: { monthId: true, side: true, isAstatka: true, month: { select: { ym: true } } } });
  if (!row || row.isAstatka) return;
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
