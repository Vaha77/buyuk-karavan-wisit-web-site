// Seh oldi-berdi: the "BK Sehdan oldi berdi" (SEH) and "Ucs Oldi berdi" (UCS) group messages → rows (SehItem).
// The database and the AI come in as deps, so tests/seh-kirim.test.mjs runs it with mocks; lib/seh-kirim/bot.ts wires the real ones.
import { timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client";

export type Source = "SEH" | "UCS";
export type Direction = "OUT" | "IN";
export type Row = { docDate: Date; name: string; normName: string; qty: number; unit: string; direction: Direction; person: string | null };
export type Parsed = { status: "OK" | "CHECK" | "SKIP"; items: Row[] };
/** What the AI returns; every number is checked against the text before it is used. */
export type AiRow = { date: string | null; name: string; qty: number | null; unit: string | null; direction: Direction | null; person: string | null };
export const DEFAULT_CHATS = { SEH: "-4868250461", UCS: "-4458411457" } as const;

const TZ = 5 * 3_600_000; // Tashkent
const NL = "(?!\\p{L})"; // \b is ASCII-only in JS: the end of a (Cyrillic) word
const MONTHS = ["yanvar|январ|янв", "fevral|феврал|фев", "mart|март", "aprel|апрел", "may|май|мая", "iyun|июн", "iyul|июл", "avgust|август", "sentabr|сентябр", "oktabr|октябр", "noyabr|ноябр", "dekabr|декабр"];
const MONTH_RE = new RegExp(`^(\\d{1,2})\\s*-?\\s*(${MONTHS.join("|")})\\p{L}*\\s*:?`, "iu");
// A numeric date only on its own line: "3/4 kran", "1.5 kvt nasos" are sizes.
const DATE_RE = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\s*:?\s*$/;
const AKA = "(?:aka|ака|opa|опа)";
// Seh: "Abduvohit akadan oldim" → IN; "Abduvohit aka oldi", "Tohir akaga" → OUT. UCS: "Эшободдан келди/олдик" → IN; "Эшободга бердик" → OUT.
const DIRECTIONS: Array<[RegExp, Direction]> = [
  [new RegExp(`(\\p{L}+(?:\\s+${AKA})?)(?:dan|дан)\\s+(?:oldi|olib|keldi|олди|олиб|келди)\\p{L}*`, "iu"), "IN"],
  [new RegExp(`(\\p{L}+(?:\\s+${AKA})?)(?:ga|га)\\s+(?:berdi|берди)\\p{L}*`, "iu"), "OUT"],
  [new RegExp(`(\\p{L}+\\s+${AKA})\\s+(?:oldi|олди|olib ketdi|олиб кетди)${NL}`, "iu"), "OUT"],
  [new RegExp(`(\\p{L}+\\s+${AKA})(?:ga|га)${NL}`, "iu"), "OUT"],
];
const PAREN_PERSON = new RegExp(`\\(\\s*(\\p{L}+\\s*${AKA})[^)]*\\)`, "iu");
const UNIT = "ta|та|dona|дона|шт|sht|kg|кг|m|м|metr|метр";
const ITEM_EQ = new RegExp(`^(.+?)\\s*[=:]\\s*(\\d+(?:[.,]\\d+)?)\\s*(?:\\*\\s*[\\d.,]+)?\\s*(${UNIT})?${NL}\\.?\\s*(.*)$`, "iu");
const ITEM_UNIT = new RegExp(`^(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s*(${UNIT})${NL}\\.?\\s*(.*)$`, "iu");
const ALIASES: Array<[RegExp, string]> = [
  [/s[ao]l[ie]n[oa]i?d?y? kl[ao]p[ai]n/g, "solenoid klapan"],
  [/\bbr ?\+ ?/g, "brilliant "],
  [/havoli agr[ie]gat/g, "havo"],
];

/** The comparison key: lower case, one spelling of apostrophes / spaces, "fn siz" → "fnsiz", the alias map. */
export function normName(name: string) {
  let key = name.toLowerCase().replace(/[‘’`ʻʼ]/g, "'").replace(/ё/g, "е").replace(/\s+/g, " ").replace(/fn siz/g, "fnsiz").trim();
  for (const [from, to] of ALIASES) key = key.replace(from, to);
  return key.replace(/\s+/g, " ").replace(/[\s.,;:]+$/, "").trim();
}

const unitOf = (word: string | undefined, name: string) => {
  const unit = (word ?? name.match(/,\s*(kg|кг|m|м)$/iu)?.[1] ?? "").toLowerCase();
  return /^(kg|кг)$/.test(unit) ? "kg" : /^(m|м|metr|метр)$/.test(unit) ? "m" : "dona";
};
const person = (raw: string) => raw.replace(/\s+/g, " ").trim();
/** Day `day.month` in Tashkent; the year of the message, or the one before when that date is well past the message. */
export function dayOf(day: number, month: number, sentAt: Date) {
  if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return null;
  let year = new Date(sentAt.getTime() + TZ).getUTCFullYear();
  if (Date.UTC(year, month - 1, day) - TZ > sentAt.getTime() + 7 * 86_400_000) year -= 1;
  return new Date(Date.UTC(year, month - 1, day) - TZ);
}

/** The rule-based reader (and the AI's fallback): date lines, "nomi = 5ta" / "DD 160 A = 2*1581" rows, who took / gave. */
export function parseText(text: string, sentAt: Date): Parsed {
  const items: Row[] = [];
  let date = sentAt, current: { direction: Direction; person: string | null } | null = null, pending: Row[] = [], unread = 0;
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim().replace(/^(?:[-•*–—]+|\d+[.)])\s+/, "");
    if (!line) continue;
    const numeric = line.match(DATE_RE), named = line.match(MONTH_RE);
    const found = numeric ? dayOf(+numeric[1], +numeric[2], sentAt) : named ? dayOf(+named[1], MONTHS.findIndex(names => new RegExp(`^(${names})`, "iu").test(named[2])) + 1, sentAt) : null;
    if (found) { date = found; line = line.slice((numeric ?? named)![0].length).trim(); if (!line) continue; }
    let dir: { direction: Direction; person: string | null } | null = null, lead = false;
    for (const [re, direction] of DIRECTIONS) {
      const match = line.match(re);
      // A phrase that opens the line ("Эшободга бердик: …") also covers the rows after it; one after the row only that row.
      if (match) { dir = { direction, person: person(match[1]) }; lead = match.index === 0; line = line.replace(match[0], " ").replace(/^[\s:,-]+/, "").trim(); break; }
    }
    const paren = line.match(PAREN_PERSON);
    if (paren) { const who = person(paren[1]); dir = dir ? { ...dir, person: dir.person ? `${dir.person} (${who})` : who } : { direction: "OUT", person: who }; line = line.replace(paren[0], " ").trim(); }
    const match = line.match(ITEM_EQ) ?? line.match(ITEM_UNIT);
    const name = match?.[1].replace(/[\s,;:-]+$/, "").trim();
    if (!match || !name || !/\p{L}/u.test(name)) {
      if (dir) { if (pending.length) { pending.forEach(item => Object.assign(item, dir)); pending = []; current = null; } else current = dir; }
      else if (line.replace(/[\s:.,!-]+/g, "")) unread++;
      continue;
    }
    const item: Row = { docDate: date, name, normName: normName(name), qty: Number(match[2].replace(",", ".")), unit: unitOf(match[3], name), direction: "OUT", person: null };
    if (dir && lead) current = dir;
    if (dir ?? current) Object.assign(item, dir ?? current); else pending.push(item);
    items.push(item);
  }
  // Rows nobody was named for stay OUT (the usual case) but are marked for checking, as are lines that were not understood.
  const status = !items.length || unread || pending.length || items.some(item => !(item.qty > 0) || !item.normName) ? "CHECK" : "OK";
  return { status, items };
}

const numbers = (text: string) => new Set((text.match(/\d+(?:[.,]\d+)?/g) ?? []).map(value => Number(value.replace(",", "."))));
/** AI rows checked against the text (a number not written in it, an empty name → the rule reader is used instead). */
export async function parseMessage(text: string, sentAt: Date, analyze?: (text: string) => Promise<AiRow[]>): Promise<Parsed> {
  if (!analyze) return parseText(text, sentAt);
  try {
    const rows = await analyze(text), written = numbers(text), lower = text.toLowerCase();
    if (!rows.length || rows.some(row => row.qty === null || !written.has(row.qty) || !(row.qty > 0) || !row.name.trim() || !lower.includes(row.name.trim().toLowerCase().split(/\s+/)[0]))) return parseText(text, sentAt);
    const items = rows.map(row => {
      const [day, month] = (row.date ?? "").split(/[./]/).map(Number);
      return { docDate: dayOf(day, month, sentAt) ?? sentAt, name: row.name.trim(), normName: normName(row.name), qty: row.qty!, unit: unitOf(row.unit ?? undefined, row.name), direction: row.direction ?? "OUT" as const, person: row.person?.trim() || null };
    });
    return { status: rows.some(row => !row.direction) ? "CHECK" : "OK", items };
  } catch {
    return parseText(text, sentAt);
  }
}

type SummaryRow = { source: Source; normName: string; name: string; qty: unknown; direction: Direction; kirimAt: Date | null; void?: boolean };
/** "Oy yakuni" of one tab: OUT rows by name → Chiqdi / Kirim / Farq, the ones with a difference first. */
export function summarize(rows: SummaryRow[], source: Source) {
  const totals = new Map<string, { normName: string; name: string; out: number; kirim: number; diff: number }>();
  for (const row of rows) {
    if (row.source !== source || row.direction !== "OUT" || row.void) continue;
    const total = totals.get(row.normName) ?? { normName: row.normName, name: row.name, out: 0, kirim: 0, diff: 0 };
    total.out += Number(row.qty);
    if (row.kirimAt) total.kirim += Number(row.qty);
    total.diff = Math.round((total.out - total.kirim) * 1000) / 1000;
    totals.set(row.normName, total);
  }
  return [...totals.values()].sort((a, b) => Number(b.diff > 0) - Number(a.diff > 0) || b.out - a.out || a.name.localeCompare(b.name));
}

type Db = Pick<PrismaClient, "siteSettings" | "sehMessage" | "sehItem" | "$transaction">;
/** "Kirim qildim" / its undo; pressing twice changes nothing. */
export const setKirim = (db: Pick<PrismaClient, "sehItem">, id: string, userId: string, on: boolean) => on
  ? db.sehItem.updateMany({ where: { id, kirimAt: null }, data: { kirimAt: new Date(), kirimById: userId } })
  : db.sehItem.updateMany({ where: { id }, data: { kirimAt: null, kirimById: null } });

type TgMessage = { message_id: number; date: number; edit_date?: number; chat: { id: number }; from?: { first_name?: string; last_name?: string; username?: string }; text?: string; caption?: string };
export type SehUpdate = { update_id: number; message?: TgMessage; edited_message?: TgMessage };

export function createSehBot(deps: { db: Db; secret: string | undefined; analyze?: (text: string) => Promise<AiRow[]> }) {
  const { db } = deps;
  async function save(source: Source, message: TgMessage, edited: boolean) {
    const chatId = String(message.chat.id), key = { chatId_tgMessageId: { chatId, tgMessageId: message.message_id } };
    const existing = await db.sehMessage.findUnique({ where: key, include: { items: true } });
    if (existing && !edited) return; // a redelivered update
    const sentAt = new Date(message.date * 1000);
    // Voice, photos, stickers, service messages: kept for the record, never read.
    const parsed = message.text?.trim() ? await parseMessage(message.text, sentAt, deps.analyze) : { status: "SKIP" as const, items: [] };
    const fields = { text: message.text ?? message.caption ?? "[matnsiz xabar]", parseStatus: parsed.status, editedAt: message.edit_date ? new Date(message.edit_date * 1000) : null };
    // An edit keeps the "Kirim qildim" mark of each row whose name and quantity stayed the same.
    const old = existing?.items.filter(item => item.kirimAt) ?? [];
    const before = existing?.items ?? [];
    const items = parsed.items.map((item, index) => {
      let kept = old.findIndex(row => row.normName === item.normName && Number(row.qty) === item.qty && row.direction === item.direction);
      // A name fixed by hand / spelled differently: the row in the same place with the same quantity.
      if (kept < 0 && before[index]?.kirimAt && Number(before[index].qty) === item.qty) kept = old.indexOf(before[index]);
      const mark = kept >= 0 ? old.splice(kept, 1)[0] : null;
      return { ...item, source, kirimAt: mark?.kirimAt ?? null, kirimById: mark?.kirimById ?? null };
    });
    const author = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ") || message.from?.username || null;
    if (!existing) {
      try { await db.sehMessage.create({ data: { source, chatId, tgMessageId: message.message_id, author, sentAt, ...fields, items: { create: items } } }); }
      catch (error) { if ((error as { code?: string })?.code !== "P2002") throw error; if (edited) return save(source, message, true); }
      return;
    }
    await db.$transaction([
      db.sehItem.deleteMany({ where: { messageId: existing.id } }),
      db.sehMessage.update({ where: { id: existing.id }, data: { ...fields, items: { create: items } } }),
    ]);
  }

  /** Webhook: wrong secret → 401; a chat other than the two groups → 200 and nothing; `run` goes to after(). */
  async function receive(secretHeader: string | null, update: SehUpdate | null): Promise<{ status: number; run?: () => Promise<unknown> }> {
    const expected = Buffer.from(deps.secret ?? ""), actual = Buffer.from(secretHeader ?? "");
    if (!expected.length || expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { status: 401 };
    const message = update?.message ?? update?.edited_message;
    if (!message?.chat || typeof message.message_id !== "number") return { status: 200 };
    const settings = await db.siteSettings.findUnique({ where: { id: "global" }, select: { sehChatId: true, ucsChatId: true } });
    const chat = String(message.chat.id), seh = settings?.sehChatId || DEFAULT_CHATS.SEH, ucs = settings?.ucsChatId || DEFAULT_CHATS.UCS;
    // One chat set for both would put UCS rows under Seh: nothing is saved until the settings are fixed.
    const source: Source | null = seh === ucs ? null : chat === seh ? "SEH" : chat === ucs ? "UCS" : null;
    if (!source) return { status: 200 };
    return { status: 200, run: () => save(source, message, !update!.message) };
  }

  return { receive };
}
