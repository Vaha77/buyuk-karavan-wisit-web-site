"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/require-admin";
import { getDb } from "@/lib/db";
import { SITE_URL } from "@/lib/site-url";
import { classifyUnit, normName, setKirim } from "@/lib/seh-kirim/core";
import { sehBot, sehSecret, sehTg } from "@/lib/seh-kirim/bot";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const done = () => revalidatePath("/admin/seh-kirim");

/** "Kirim qildim" (on=1, with `price` USD per unit > 0 — else nothing is saved) / its undo (on=0). */
export async function toggleKirimAction(form: FormData) {
  const user = await requireRole("SUPER_ADMIN");
  await setKirim(getDb(), text(form, "id"), user.id, text(form, "on") === "1", text(form, "price"));
  done();
}

/** A "tekshirish" row fixed by hand; a new quantity drops its kirim mark. */
export async function editItemAction(form: FormData) {
  await requireRole("SUPER_ADMIN");
  const name = text(form, "name").slice(0, 200), qty = Number(text(form, "qty").replace(",", "."));
  const item = await getDb().sehItem.findUnique({ where: { id: text(form, "id") }, select: { id: true, qty: true, messageId: true } });
  if (!item || !name || !(qty > 0 && qty < 1e9)) return;
  const changed = Number(item.qty) !== qty;
  await getDb().$transaction([
    getDb().sehItem.update({ where: { id: item.id }, data: { name, normName: normName(name), ...classifyUnit(name), qty, manualEdited: true, ...(changed ? { kirimAt: null, kirimById: null, kirimPrice: null, kirimSum: null } : {}) } }),
    getDb().sehMessage.update({ where: { id: item.messageId }, data: { parseStatus: "OK" } }),
  ]);
  done();
}

/** A message deleted in Telegram (the bot is not told): its rows leave the totals; void=0 brings them back. */
export async function voidMessageAction(form: FormData) {
  await requireRole("SUPER_ADMIN");
  await getDb().sehMessage.updateMany({ where: { id: text(form, "id") }, data: { void: text(form, "void") === "1" } });
  done();
}

export async function saveChatsAction(form: FormData) {
  await requireRole("SUPER_ADMIN");
  const seh = text(form, "seh"), ucs = text(form, "ucs"), valid = (id: string) => !id || /^-?\d{5,20}$/.test(id);
  if (!valid(seh) || !valid(ucs) || (seh && seh === ucs)) redirect("/admin/seh-kirim?bot=chat");
  await getDb().siteSettings.upsert({ where: { id: "global" }, create: { id: "global", sehChatId: seh || null, ucsChatId: ucs || null }, update: { sehChatId: seh || null, ucsChatId: ucs || null } });
  done();
}

/** One-off "Botni ulash": points @krimchiqimyordamchibot's webhook here; the bot never writes to the groups. */
export async function connectBotAction() {
  await requireRole("SUPER_ADMIN");
  const secret = sehSecret();
  if (!secret) redirect("/admin/seh-kirim?bot=env");
  let result = "ok";
  try { await sehTg("setWebhook", { url: `${SITE_URL}/api/telegram/seh`, secret_token: secret, allowed_updates: ["message", "edited_message"] }); }
  catch (error) { console.error("Seh bot setup failed", { message: error instanceof Error ? error.message : "UnknownError" }); result = "error"; }
  redirect(`/admin/seh-kirim?bot=${result}`);
}

/** "Telegram tarixini yuklash": a JSON file read by the webhook's own parser and save; re-uploading skips what is already in. */
export async function importHistoryAction(form: FormData) {
  await requireRole("SUPER_ADMIN");
  const file = form.get("file");
  let entries: unknown = null;
  try { entries = file instanceof File && file.size ? JSON.parse(await file.text()) : null; } catch { /* reported as invalid */ }
  const { added, duplicate, check, invalid } = await sehBot().importHistory(entries);
  done();
  redirect(`/admin/seh-kirim?import=${[added, duplicate, check, invalid].join("-")}`);
}

/** "Shaxsiy xabarni ulash": a one-time code; the bot links the chat that sends "/start <code>" (lib/seh-kirim/core.ts). */
export async function linkOwnerAction() {
  await requireRole("SUPER_ADMIN");
  const code = randomBytes(12).toString("hex");
  await getDb().siteSettings.upsert({ where: { id: "global" }, create: { id: "global", sehLinkCode: code }, update: { sehLinkCode: code } });
  redirect("/admin/seh-kirim?link=1");
}

/** "Nomlarni qayta hisoblash": re-reads the "tekshirish" messages and recomputes every row's normName (safe to press again). */
export async function renormalizeAction() {
  await requireRole("SUPER_ADMIN");
  const { reparsed, renamed } = await sehBot().renormalize();
  done();
  redirect(`/admin/seh-kirim?renorm=${reparsed}-${renamed}`);
}
