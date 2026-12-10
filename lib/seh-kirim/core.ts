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
  [new RegExp(`(\\p{L}+(?:\\s+${AKA})?)\\s?(?:dan|дан)\\s+(?:oldi|olib|keldi|олди|олиб|келди)\\p{L}*`, "iu"), "IN"],
  [new RegExp(`(\\p{L}+(?:\\s+${AKA})?)(?:ga|га)\\s+(?:berdi|берди)\\p{L}*`, "iu"), "OUT"],
  [new RegExp(`(\\p{L}+\\s+${AKA})\\s+(?:oldi|олди|olib ketdi|олиб кетди)${NL}`, "iu"), "OUT"],
  [new RegExp(`(\\p{L}+\\s+${AKA})(?:ga|га)${NL}`, "iu"), "OUT"],
];
const PAREN_PERSON = new RegExp(`\\(\\s*(\\p{L}+\\s*${AKA})[^)]*\\)`, "iu");
const UNIT = "ta|та|dona|дона|шт|sht|kg|кг|m|м|metr|метр";
// The quantity is only the number after "=" or the last one before ta/dona/kg/m ("Truba 20 metr 5ta" → 5); "10G" stays in the name.
const ITEM_EQ = new RegExp(`^(.+?)\\s*=\\s*(\\d+(?:[.,]\\d+)?)\\s*(?:\\*\\s*[\\d.,]+)?\\s*(${UNIT})?${NL}\\.?\\s*(.*)$`, "iu");
const ITEM_UNIT = new RegExp(`^(.+)\\s+(\\d+(?:[.,]\\d+)?)\\s*(${UNIT})${NL}\\.?\\s*(.*)$`, "iu");
const ALIASES: Array<[RegExp, string]> = [
  [/s[ao]l[ie]n[oa]i?d?y? kl[ao]p[ai]n/g, "solenoid klapan"],
  [/\bbr ?\+ ?/g, "brilliant "],
  [/havoli agr[ie]gat/g, "havo"],
];

/** The comparison key: lower case, one spelling of apostrophes / spaces, "fn siz" → "fnsiz", the alias map. */
const CYRILLIC: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya", ў: "o", қ: "q", ғ: "g", ҳ: "h" };
/** The comparison key: lower case, Cyrillic in Latin letters, the alias map, then no spaces / "-" / "_" / apostrophes ("ДД-160А" = "DD 160 A"). */
const latin = (name: string) => name.toLowerCase().replace(/[а-яёўқғҳ]/g, letter => CYRILLIC[letter] ?? letter);
export function normName(name: string) {
  let key = latin(name).replace(/\s+/g, " ").replace(/fn siz/g, "fnsiz").trim();
  for (const [from, to] of ALIASES) key = key.replace(from, to);
  return key.replace(/[\s\-_'‘’`ʻʼ]+/g, "").replace(/[.,;:]+$/, "");
}

export type UnitKind = "AGREGAT" | "KOMPRESSOR" | "QISM";
// The HP right before G / Z ("20g", "Br+20g", "Br-20z", "20G E"); a letter after it ("6GE-40") or before the number ("4NES20") is a model code.
const MOTOR = /(?<![\p{L}\d.,])(\d{1,3})([gz])(?!\p{L})/u;
/** The Statistika fields of a row, from its name only (brand words play no part): motor HP, G / Z, agregat / kompressor / qism. */
export function classifyUnit(name: string): { motorHp: number | null; motorType: "G" | "Z" | null; unitKind: UnitKind } {
  const key = latin(name), motor = key.match(MOTOR);
  const unitKind = /[hx]avo|chiller|agr[ie]gat/.test(key) ? "AGREGAT" : /(?<!\p{L})(?:uzi|o['‘’`ʻʼ]?zi)(?!\p{L})/u.test(key) ? "KOMPRESSOR" : "QISM";
  return { motorHp: motor ? Number(motor[1]) : null, motorType: motor ? (motor[2].toUpperCase() as "G" | "Z") : null, unitKind };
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

const QTY_RE = new RegExp(`=\\s*(\\d+(?:[.,]\\d+)?)|(\\d+(?:[.,]\\d+)?)\\s*(?:${UNIT})${NL}`, "giu");
const quantities = (text: string) => new Set([...text.matchAll(QTY_RE)].map(match => Number((match[1] ?? match[2]).replace(",", "."))));
/** AI rows checked against the text (a quantity not written after "=" / before a unit, an empty name → the rule reader is used instead). */
export async function parseMessage(text: string, sentAt: Date, analyze?: (text: string) => Promise<AiRow[]>): Promise<Parsed> {
  if (!analyze) return parseText(text, sentAt);
  try {
    const rows = await analyze(text), written = quantities(text), lower = text.toLowerCase();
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

/** The month picker: from the first month with rows (or the open one) up to the current month, newest first — never a future month. */
export function monthList(first: string | null, open: string, current: string) {
  const start = [first ?? current, open].sort()[0], keys: string[] = [];
  for (let [year, month] = current.split("-").map(Number); `${year}-${String(month).padStart(2, "0")}` >= start; month === 1 ? (year--, month = 12) : month--) keys.push(`${year}-${String(month).padStart(2, "0")}`);
  return keys;
}

/** "🔍 Qidirish": by the normName rule ("dd 160" finds DD-160A and DD 160 A) in the name and Kim oldi / Kimga; the original text
 *  only for messages none of whose rows matched by name (else every row of a many-row message would match). */
export function searchRows<T extends { name: string; normName: string; person: string | null; message: { id: string; text: string } }>(rows: T[], q?: string) {
  const key = normName(q ?? "");
  if (!key) return rows;
  const has = (value: string | null) => !!value && normName(value).includes(key);
  const own = (row: T) => row.normName.includes(key) || has(row.name) || has(row.person);
  const named = new Set(rows.filter(own).map(row => row.message.id));
  return rows.filter(row => own(row) || (!named.has(row.message.id) && has(row.message.text)));
}

type KirimRow = { kirimAt: Date | null; void?: boolean };
/** "Jami / ✓ Kirim qilingan / ⏳ Kirim qilinmagan" counts (void / deleted rows left out; Jami = done + pending). */
export function kirimCounts(rows: KirimRow[]) {
  const live = rows.filter(row => !row.void), done = live.filter(row => row.kirimAt).length;
  return { all: live.length, done, pending: live.length - done };
}
/** The rows of one ?status= button: done / pending (both without void rows), anything else = all. */
export const byStatus = <T extends KirimRow>(rows: T[], status?: string) =>
  status === "done" || status === "pending" ? rows.filter(row => !row.void && !!row.kirimAt === (status === "done")) : rows;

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
/** A kirim price (USD per unit, "1 450,5" allowed): a number > 0 that fits Decimal(14,2), else null. */
export function parsePrice(raw: unknown) {
  const price = Math.round(Number(String(raw ?? "").replace(/\s/g, "").replace(",", ".")) * 100) / 100;
  return price > 0 && price < 1e10 ? price : null;
}
/** "Kirim qildim" with its price (kirimSum = qty × price) / its undo (price and sum cleared too); pressing twice changes nothing;
 *  a missing or bad price saves nothing ({ count: 0 }). */
export async function setKirim(db: Pick<PrismaClient, "sehItem">, id: string, userId: string, on: boolean, rawPrice?: unknown) {
  if (!on) return db.sehItem.updateMany({ where: { id }, data: { kirimAt: null, kirimById: null, kirimPrice: null, kirimSum: null } });
  const price = parsePrice(rawPrice), item = price ? await db.sehItem.findUnique({ where: { id }, select: { qty: true } }) : null;
  const kirimSum = item && price ? Math.round(Number(item.qty) * price * 100) / 100 : null;
  if (!price || kirimSum === null || !(kirimSum < 1e12)) return { count: 0 };
  return db.sehItem.updateMany({ where: { id, kirimAt: null }, data: { kirimAt: new Date(), kirimById: userId, kirimPrice: price, kirimSum } });
}

export type StatsKind = "all" | "AGREGAT" | "KOMPRESSOR";
export type StatsPeriod = "month" | "prev" | "3m" | "year";
/** Statistika period in Tashkent months: joriy oy / oldingi oy / 3 oy (this + 2 before) / yil; prev* = the equal span right before.
 *  `month` = the current Tashkent month (0–11) for the labels; `until` = min(to, now) for the daily chart; an unknown period means "month". */
export function statsRange(raw: string | undefined, now = new Date()) {
  const period: StatsPeriod = raw === "prev" || raw === "3m" || raw === "year" ? raw : "month";
  const local = new Date(now.getTime() + TZ), year = local.getUTCFullYear(), month = local.getUTCMonth();
  const at = (months: number) => new Date(Date.UTC(year, months, 1) - TZ); // Date.UTC rolls month -1 / 12 over the year
  const [start, span] = { month: [month, 1], prev: [month - 1, 1], "3m": [month - 2, 3], year: [0, 12] }[period];
  const to = at(start + span);
  return { period, month, from: at(start), to, prevFrom: at(start - span), prevTo: at(start), until: new Date(Math.min(to.getTime(), now.getTime())) };
}
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
/** Statistika of one source (Seh and UCS never mix; deleted messages left out): kirim sums by kirimAt, the rest from OUT rows
 *  by docDate. Motors group by HP + G/Z whatever the brand; `kind` filters motors / other / top3 only. */
export async function sehStats(db: Pick<PrismaClient, "sehItem">, { source, from, to, prevFrom, prevTo, kind = "all" }: { source: Source; from: Date; to: Date; prevFrom: Date; prevTo: Date; kind?: StatsKind }) {
  const live = { source, direction: "OUT" as const, message: { void: false } };
  const kirim = (gte: Date, lt: Date) => db.sehItem.aggregate({ where: { ...live, kirimAt: { gte, lt } }, _sum: { kirimSum: true } }).then(result => Number(result._sum.kirimSum ?? 0));
  const [current, previous, rows, prices] = await Promise.all([
    kirim(from, to), kirim(prevFrom, prevTo),
    db.sehItem.findMany({ where: { ...live, docDate: { gte: from, lt: to } }, select: { normName: true, qty: true, docDate: true, kirimAt: true, motorHp: true, motorType: true, unitKind: true } }),
    // shortcut: pending value = the average earlier kirim price of the same name (no price list matches these names); rows never priced add 0.
    db.sehItem.groupBy({ by: ["normName"], where: { ...live, kirimPrice: { not: null } }, _avg: { kirimPrice: true } }),
  ]);
  const price = new Map(prices.map(row => [row.normName, Number(row._avg.kirimPrice)]));
  const motors = new Map<number, { hp: number; G: number; Z: number }>(), daily = new Map<string, number>(), kinds = { AGREGAT: 0, KOMPRESSOR: 0, QISM: 0 };
  let qty = 0, other = 0, pending = 0, value: number | null = null;
  for (const row of rows) {
    const amount = Number(row.qty), unitKind = (row.unitKind in kinds ? row.unitKind : "QISM") as UnitKind, day = new Date(row.docDate.getTime() + TZ).toISOString().slice(0, 10);
    qty += amount;
    kinds[unitKind] += amount;
    daily.set(day, (daily.get(day) ?? 0) + amount);
    if (!row.kirimAt) { pending++; if (price.has(row.normName)) value = (value ?? 0) + amount * price.get(row.normName)!; }
    if (kind !== "all" && unitKind !== kind) continue;
    if (row.motorHp !== null && (row.motorType === "G" || row.motorType === "Z")) {
      const bar = motors.get(row.motorHp) ?? { hp: row.motorHp, G: 0, Z: 0 };
      bar[row.motorType] += amount;
      motors.set(row.motorHp, bar);
    } else if (unitKind !== "QISM") other += amount;
  }
  const bars = [...motors.values()].sort((a, b) => a.hp - b.hp).map(bar => ({ hp: bar.hp, G: round(bar.G), Z: round(bar.Z) }));
  return {
    kirimSum: { current: round(current, 2), previous: round(previous, 2), change: previous ? round((current - previous) / previous * 100, 1) : null },
    out: { qty: round(qty), records: rows.length, names: new Set(rows.map(row => row.normName)).size },
    pending: { count: pending, value: value === null ? null : round(value, 2) },
    motors: bars,
    other: round(other),
    top3: bars.flatMap(bar => (["G", "Z"] as const).map(type => ({ hp: bar.hp, type, qty: bar[type] }))).filter(top => top.qty > 0).sort((a, b) => b.qty - a.qty || a.hp - b.hp).slice(0, 3),
    daily: [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([day, total]) => ({ day, qty: round(total) })),
    kinds: { AGREGAT: round(kinds.AGREGAT), KOMPRESSOR: round(kinds.KOMPRESSOR), QISM: round(kinds.QISM) },
  };
}

type TgMessage = { message_id: number; date: number; edit_date?: number; chat: { id: number; type?: string }; from?: { id?: number; first_name?: string; last_name?: string; username?: string }; text?: string; caption?: string };
export type SehUpdate = { update_id: number; message?: TgMessage; edited_message?: TgMessage };

const LABEL = { SEH: "BK Seh", UCS: "UCS" } as const;
const stamp = (date: Date) => { const iso = new Date(date.getTime() + TZ).toISOString(); return `${iso.slice(8, 10)}.${iso.slice(5, 7)} ${iso.slice(11, 16)}`; };
const clip = (text: string) => text.length > 1500 ? `${text.slice(0, 1500)}…` : text;
/** A Telegram API error: its description in `message`, `retryAfter` on 429. */
type TgError = { message?: string; retryAfter?: number };

export function createSehBot(deps: {
  db: Db; secret: string | undefined; analyze?: (text: string) => Promise<AiRow[]>;
  /** Telegram, used only for the owner's private chat (and forward/delete there); never sends to a group. */
  tg?: (method: string, payload: Record<string, unknown>) => Promise<unknown>; siteUrl?: string; wait?: (ms: number) => Promise<unknown>;
}) {
  const { db } = deps;
  const chats = async () => {
    const settings = await db.siteSettings.findUnique({ where: { id: "global" }, select: { sehChatId: true, ucsChatId: true, sehOwnerChatId: true, sehLinkCode: true } });
    const seh = settings?.sehChatId || DEFAULT_CHATS.SEH, ucs = settings?.ucsChatId || DEFAULT_CHATS.UCS, owner = settings?.sehOwnerChatId;
    return { seh, ucs, owner: owner && owner !== seh && owner !== ucs ? owner : null, linkCode: settings?.sehLinkCode ?? null };
  };
  /** A notice to the Super Admin's private chat only; nothing when it is not linked. */
  async function notify(text: string) {
    const { owner } = await chats();
    if (!deps.tg || !owner) return;
    await deps.tg("sendMessage", { chat_id: owner, text, link_preview_options: { is_disabled: true } }).catch(error => console.error("Seh bot notice failed", { message: (error as TgError).message }));
  }
  async function save(source: Source, message: TgMessage, edited: boolean): Promise<"duplicate" | Parsed["status"]> {
    const chatId = String(message.chat.id), key = { chatId_tgMessageId: { chatId, tgMessageId: message.message_id } };
    const existing = await db.sehMessage.findUnique({ where: key, include: { items: true } });
    if (existing && !edited) return "duplicate"; // a redelivered update / an imported one
    const sentAt = new Date(message.date * 1000);
    // Voice, photos, stickers, service messages: kept for the record, never read.
    const parsed = message.text?.trim() ? await parseMessage(message.text, sentAt, deps.analyze) : { status: "SKIP" as const, items: [] };
    const fields = { text: message.text ?? message.caption ?? "[matnsiz xabar]", parseStatus: parsed.status, editedAt: message.edit_date ? new Date(message.edit_date * 1000) : null };
    // An edit finds each row's previous version (same name and quantity, same name, else the same place):
    // its kirim mark stays while the quantity is the same, and a name fixed by hand (manualEdited) is kept.
    const before = existing?.items ?? [], pool = [...before], dropped: typeof before = [];
    const items = parsed.items.map((item, index) => {
      let found = pool.findIndex(row => row.normName === item.normName && Number(row.qty) === item.qty && row.direction === item.direction);
      if (found < 0) found = pool.findIndex(row => row.normName === item.normName && row.direction === item.direction);
      if (found < 0) found = pool.indexOf(before[index]);
      const prev = found >= 0 ? pool.splice(found, 1)[0] : null, same = prev && Number(prev.qty) === item.qty;
      if (prev?.kirimAt && !same) dropped.push(prev);
      const row = { ...item, ...(prev?.manualEdited ? { name: prev.name, normName: prev.normName, manualEdited: true } : {}) };
      return { ...row, ...classifyUnit(row.name), source, kirimAt: same ? prev.kirimAt : null, kirimById: same ? prev.kirimById : null, kirimPrice: same ? prev.kirimPrice : null, kirimSum: same ? prev.kirimSum : null };
    });
    const author = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ") || message.from?.username || null;
    if (!existing) {
      try { await db.sehMessage.create({ data: { source, chatId, tgMessageId: message.message_id, author, sentAt, ...fields, items: { create: items } } }); }
      catch (error) { if ((error as { code?: string })?.code !== "P2002") throw error; return edited ? save(source, message, true) : "duplicate"; }
      return parsed.status;
    }
    // The old text is kept (prevText) in the same write that replaces it.
    const changed = existing.text !== fields.text;
    await db.$transaction([
      db.sehItem.deleteMany({ where: { messageId: existing.id } }),
      db.sehMessage.update({ where: { id: existing.id }, data: { ...fields, ...(changed ? { prevText: existing.text } : {}), items: { create: items } } }),
    ]);
    dropped.push(...pool.filter(row => row.kirimAt));
    if (changed) await notify([
      `✏️ ${existing.author ?? "—"} xabarni tahrirladi — ${LABEL[source]}`,
      `📅 ${stamp(existing.sentAt)}`,
      `Oldin: ${clip(existing.text)}`,
      `Endi: ${clip(fields.text)}`,
      dropped.length ? `⚠️ Kirim belgisi olib tashlandi: ${dropped.map(row => `${row.name} (${Number(row.qty)})`).join(", ")}` : "",
      `🔗 ${deps.siteUrl ?? ""}/admin/seh-kirim?src=${source.toLowerCase()}&month=${new Date(existing.sentAt.getTime() + TZ).toISOString().slice(0, 7)}`,
    ].filter(Boolean).join("\n"));
    return parsed.status;
  }

  /** Webhook: wrong secret → 401; a chat other than the two groups → 200 and nothing; `run` goes to after(). */
  async function receive(secretHeader: string | null, update: SehUpdate | null): Promise<{ status: number; run?: () => Promise<unknown> }> {
    const expected = Buffer.from(deps.secret ?? ""), actual = Buffer.from(secretHeader ?? "");
    if (!expected.length || expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { status: 401 };
    const message = update?.message ?? update?.edited_message;
    if (!message?.chat || typeof message.message_id !== "number") return { status: 200 };
    // Private chat: only "/start <one-time code>" from the site's "Shaxsiy xabarni ulash"; anyone else gets no answer.
    if (message.chat.type === "private") return { status: 200, run: update?.message?.text?.startsWith("/start ") ? () => link(message) : undefined };
    const chat = String(message.chat.id), { seh, ucs } = await chats();
    // One chat set for both would put UCS rows under Seh: nothing is saved until the settings are fixed.
    const source: Source | null = seh === ucs ? null : chat === seh ? "SEH" : chat === ucs ? "UCS" : null;
    if (!source) return { status: 200 };
    return { status: 200, run: () => save(source, message, !update!.message) };
  }

  /** "Telegram tarixini yuklash": [{ source, tgMessageId, author, sentAt, text }] through the webhook's own save, 8 at a time.
   *  Stored under the group's chat ID, so a later edited_message of the same message updates it. */
  async function importHistory(entries: unknown) {
    const result = { added: 0, duplicate: 0, check: 0, invalid: 0 }, { seh, ucs } = await chats();
    const list = Array.isArray(entries) ? entries as Array<Record<string, unknown>> : [];
    if (seh === ucs) return { ...result, invalid: list.length }; // the two sources would share one chat ID
    for (let start = 0; start < list.length; start += 8) await Promise.all(list.slice(start, start + 8).map(async entry => {
      const sentAt = Date.parse(String(entry?.sentAt)), id = Number(entry?.tgMessageId);
      if ((entry?.source !== "SEH" && entry?.source !== "UCS") || !Number.isInteger(id) || id <= 0 || !Number.isFinite(sentAt) || typeof entry.text !== "string") { result.invalid++; return; }
      const status = await save(entry.source, { message_id: id, date: Math.floor(sentAt / 1000), chat: { id: Number(entry.source === "SEH" ? seh : ucs) }, from: { first_name: typeof entry.author === "string" ? entry.author.slice(0, 100) : undefined }, text: entry.text.slice(0, 4000) }, false);
      if (status === "duplicate") result.duplicate++; else { result.added++; if (status === "CHECK") result.check++; }
    }));
    if (!Array.isArray(entries)) result.invalid++;
    return result;
  }

  async function link(message: TgMessage) {
    const code = message.text!.split(/\s+/)[1], { linkCode } = await chats();
    if (!code || !linkCode || code !== linkCode || !message.from?.id) return;
    await db.siteSettings.update({ where: { id: "global" }, data: { sehOwnerChatId: String(message.from.id), sehLinkCode: null } });
    await notify("✅ Ulandi: Seh va UCS guruhlaridagi tahrir va o‘chirishlar shu yerga keladi.");
  }

  /** Daily cron: Telegram says nothing about deletions, so each message of the last 30 days is forwarded to the owner
   *  (silently, the copy deleted at once). "message to forward not found" → void + deletedAt + a notice; any other error marks nothing. */
  async function checkDeleted(budgetMs = 250_000) {
    const { owner } = await chats(), result = { checked: 0, deleted: 0 }, started = Date.now();
    if (!deps.tg || !owner) return result;
    const messages = await db.sehMessage.findMany({ where: { void: false, sentAt: { gte: new Date(started - 30 * 86_400_000) } }, orderBy: { sentAt: "asc" }, select: { id: true, source: true, chatId: true, tgMessageId: true, author: true, sentAt: true, text: true } });
    for (const message of messages) {
      if (Date.now() - started > budgetMs) break;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const copy = await deps.tg("forwardMessage", { chat_id: owner, from_chat_id: message.chatId, message_id: message.tgMessageId, disable_notification: true }) as { message_id: number };
          await deps.tg("deleteMessage", { chat_id: owner, message_id: copy.message_id }).catch(() => undefined);
        } catch (error) {
          const { message: description = "", retryAfter } = error as TgError;
          if (retryAfter && attempt < 2) { await (deps.wait ?? (ms => new Promise(resolve => setTimeout(resolve, ms))))(retryAfter * 1000); continue; }
          if (/message to forward not found/i.test(description)) {
            await db.sehMessage.update({ where: { id: message.id }, data: { void: true, deletedAt: new Date() } });
            result.deleted++;
            await notify([`🗑 ${message.author ?? "—"} xabarni o‘chirdi — ${LABEL[message.source]}`, `📅 ${stamp(message.sentAt)}`, `Matn edi: ${clip(message.text)}`, "Saytda “o‘chirilgan” deb belgilandi"].join("\n"));
          }
        }
        break;
      }
      result.checked++;
    }
    return result;
  }

  /** One-off "Qayta hisoblash" (idempotent): the "tekshirish" messages are read again through save (kirim marks and hand fixes
   *  kept, no notice — the text is the same), then every row's normName and classifyUnit fields are recomputed from its name. */
  async function renormalize() {
    const checks = await db.sehMessage.findMany({ where: { parseStatus: "CHECK", void: false }, select: { source: true, chatId: true, tgMessageId: true, sentAt: true, editedAt: true, text: true } });
    for (const message of checks) await save(message.source, { message_id: message.tgMessageId, date: message.sentAt.getTime() / 1000, edit_date: message.editedAt ? message.editedAt.getTime() / 1000 : undefined, chat: { id: Number(message.chatId) }, text: message.text }, true);
    let renamed = 0;
    for (const item of await db.sehItem.findMany({ select: { id: true, name: true, normName: true, motorHp: true, motorType: true, unitKind: true } })) {
      const next = { normName: normName(item.name), ...classifyUnit(item.name) };
      if ((Object.keys(next) as Array<keyof typeof next>).every(key => item[key] === next[key])) continue;
      await db.sehItem.update({ where: { id: item.id }, data: next });
      renamed++;
    }
    return { reparsed: checks.length, renamed };
  }

  return { receive, importHistory, checkDeleted, renormalize };
}
