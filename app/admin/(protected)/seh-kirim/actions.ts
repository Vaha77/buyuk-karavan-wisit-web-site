"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/require-admin";
import { getDb } from "@/lib/db";
import { SITE_URL } from "@/lib/site-url";
import { countedName, normName, rowFields, setKirim } from "@/lib/seh-kirim/core";
import { sehBot, sehSecret, sehTg } from "@/lib/seh-kirim/bot";
import { syncSehMessages, syncSehRow } from "@/lib/hisobot/sync";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const done = () => revalidatePath("/admin/seh-kirim");

/** "Kirim qildim" (on=1, with `price` USD per unit > 0 — else nothing is saved — and an optional `buyer`) / its undo (on=0). */
export async function toggleKirimAction(form: FormData) {
  const user = await requireRole("SUPER_ADMIN");
  await setKirim(getDb(), text(form, "id"), user.id, text(form, "on") === "1", text(form, "price"), text(form, "buyer"));
  await syncSehRow(getDb(), text(form, "id"), user);
  done();
}

/** UCS "Эшободдан келди": Meniki (ME → a chiqim row) / Ikromjonniki (IKROMJON → hidden, never in the Hisobot) / "" → back to the filter; not once chiqim'd. */
export async function setOwnerAction(form: FormData) {
  await requireRole("SUPER_ADMIN");
  const owner = text(form, "owner");
  await getDb().sehItem.updateMany({ where: { id: text(form, "id"), source: "UCS", direction: "IN", kirimAt: null }, data: { owner: owner === "ME" || owner === "IKROMJON" ? owner : null } });
  done();
}

/** A "tekshirish" row fixed by hand; a new quantity drops its kirim mark. */
export async function editItemAction(form: FormData) {
  const user = await requireRole("SUPER_ADMIN");
  const name = text(form, "name").slice(0, 200), qty = Number(text(form, "qty").replace(",", "."));
  const item = await getDb().sehItem.findUnique({ where: { id: text(form, "id") }, select: { id: true, qty: true, messageId: true, source: true, isReturn: true, party: true, partyNote: true } });
  if (!item || !name || !(qty > 0 && qty < 1e9)) return;
  const changed = Number(item.qty) !== qty;
  await getDb().$transaction([
    getDb().sehItem.update({ where: { id: item.id }, data: { name, normName: normName(name), ...rowFields(item.source, { ...item, name, counted: countedName(name) }), qty, manualEdited: true, ...(changed ? { kirimAt: null, kirimById: null, kirimPrice: null, kirimSum: null, buyer: null } : {}) } }),
    getDb().sehMessage.update({ where: { id: item.messageId }, data: { parseStatus: "OK" } }),
  ]);
  await syncSehRow(getDb(), item.id, user);
  done();
}

/** A message deleted in Telegram (the bot is not told): its rows leave the totals; void=0 brings them back. */
export async function voidMessageAction(form: FormData) {
  const user = await requireRole("SUPER_ADMIN");
  await getDb().sehMessage.updateMany({ where: { id: text(form, "id") }, data: { void: text(form, "void") === "1" } });
  await syncSehMessages(getDb(), [text(form, "id")], user);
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

/** "Telegram tarixini yuklash", one batch (≤ 100 messages; the page sends the file in batches and shows the progress):
 *  the webhook's own parser and save; re-uploading skips what is already in. historical → rows saved as already kirim. */
export async function importHistoryBatchAction(entries: unknown, historical: boolean) {
  await requireRole("SUPER_ADMIN");
  if (!Array.isArray(entries) || entries.length > 100) return { added: 0, duplicate: 0, check: 0, invalid: 1 };
  const result = await sehBot().importHistory(entries, historical === true);
  done();
  return result;
}

/** One-off "<sana> gacha … tarixiy": open rows (of messages not deleted) before that Tashkent day → historical, kirimAt = docDate
 *  (pressing again changes nothing). */
export async function markHistoricalAction(before: string) {
  await requireRole("SUPER_ADMIN");
  const until = /^\d{4}-\d{2}-\d{2}$/.test(before) ? new Date(`${before}T00:00:00+05:00`) : null;
  if (!until || Number.isNaN(until.getTime())) return 0;
  const count = await getDb().$executeRaw`UPDATE "SehItem" SET "historical" = true, "kirimAt" = "docDate" WHERE "kirimAt" IS NULL AND "docDate" < ${until} AND "messageId" IN (SELECT id FROM "SehMessage" WHERE NOT void)`;
  done();
  return count;
}

/** "Shaxsiy xabarni ulash": a one-time code; the bot links the chat that sends "/start <code>" (lib/seh-kirim/core.ts). */
export async function linkOwnerAction() {
  await requireRole("SUPER_ADMIN");
  const code = randomBytes(12).toString("hex");
  await getDb().siteSettings.upsert({ where: { id: "global" }, create: { id: "global", sehLinkCode: code }, update: { sehLinkCode: code } });
  redirect("/admin/seh-kirim?link=1");
}

/** "Nomlarni qayta hisoblash": reads every message (re-reads the "tekshirish" ones) and recomputes every row's name / kind / date
 *  (safe to press again; "-more-<cursor>" when it stopped at its time budget: the next press carries on from there). */
export async function renormalizeAction(form: FormData) {
  await requireRole("SUPER_ADMIN");
  const { read, renamed, done: finished, cursor } = await sehBot().renormalize(undefined, undefined, text(form, "cursor") || undefined);
  done();
  redirect(`/admin/seh-kirim?renorm=${read}-${renamed}${finished ? "" : `-more-${cursor ?? ""}`}`);
}
