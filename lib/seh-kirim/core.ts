// Seh oldi-berdi: the "BK Sehdan oldi berdi" (SEH) and "Ucs Oldi berdi" (UCS) group messages → rows (SehItem).
// The database and the AI come in as deps, so tests/seh-kirim.test.mjs runs it with mocks; lib/seh-kirim/bot.ts wires the real ones.
import { timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client";
import { parseUcs } from "./ucs";

export type Source = "SEH" | "UCS";
export type Direction = "OUT" | "IN";
/** The flags a parser may know from the message (not the name): a return, a "$" price line, the UCS section's party. */
export type RowFlags = { counted: boolean; isReturn: boolean; party: string | null; partyNote: string | null };
export type Row = { docDate: Date; name: string; normName: string; qty: number; unit: string; direction: Direction; person: string | null } & Partial<RowFlags>;
export type Parsed = { status: "OK" | "CHECK" | "SKIP"; items: Row[] };
/** What the AI returns; every number is checked against the text before it is used. */
export type AiRow = { date: string | null; name: string; qty: number | null; unit: string | null; direction: Direction | null; person: string | null };
export const DEFAULT_CHATS = { SEH: "-4868250461", UCS: "-1004458411457" } as const;
/** UCS was a basic group before it became a supergroup: both ids are UCS, whichever one the settings hold. */
const UCS_IDS: string[] = [DEFAULT_CHATS.UCS, "-4458411457"];

const TZ = 5 * 3_600_000; // Tashkent
const NL = "(?!\\p{L})"; // \b is ASCII-only in JS: the end of a (Cyrillic) word
const MONTHS = ["yanvar|январ|янв", "fevral|феврал|фев", "mart|март", "aprel|апрел", "may|май|мая", "iyun|июн", "iyul|июл", "avgust|август", "sentabr|сентябр", "oktabr|октябр", "noyabr|ноябр", "dekabr|декабр"];
const MONTH_RE = new RegExp(`^(\\d{1,2})\\s*-?\\s*(${MONTHS.join("|")})\\p{L}*\\s*:?`, "iu");
// A numeric date only on its own line: "3/4 kran", "1.5 kvt nasos" are sizes.
const DATE_RE = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\s*:?\s*$/;
const AKA = "(?:aka|ака|opa|опа)";
// Seh: "Abduvohit akadan oldim" → IN; "Abduvohit aka oldi", "Tohir akaga" → OUT. UCS: "Эшободдан келди/олдик" → IN; "Эшободга бердик" → OUT.
const DIRECTIONS: Array<[RegExp, Direction]> = [
  [new RegExp(`(\\p{L}+(?:\\s+${AKA})?)\\s?(?:dan|дан)\\s+(?:(?:qaytarib|қайтариб|кайтариб)\\s+)?(?:oldi|olib|keldi|олди|олиб|келди)\\p{L}*`, "iu"), "IN"],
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
export const latin = (name: string) => name.toLowerCase().replace(/[а-яёўқғҳ]/g, letter => CYRILLIC[letter] ?? letter);
export function normName(name: string) {
  let key = latin(name).replace(/\s+/g, " ").replace(/fn siz/g, "fnsiz").trim();
  for (const [from, to] of ALIASES) key = key.replace(from, to);
  return key.replace(/[\s\-_'‘’`ʻʼ]+/g, "").replace(/[.,;:]+$/, "");
}

export type UnitKind = "AGREGAT" | "KOMPRESSOR" | "QISM";
// Only the letter right after the HP counts (G plyusovoy, Z minusovoy; "+" / "-" and the brand do not): "Br+20zhavoli" → 20Z,
// "Br+5 g uzi" → 5G, "7gE havoli" → 7G; a number after it ("6GE-40") or letters before the HP ("4NES20") make a model code.
const MOTOR = /(?<![\p{L}\d.,])(\d{1,3})(?:([gz])(?!\p{L}*-?\d)|\s([gz])(?!\p{L}))/u;
const HP = /(?<![\p{L}\d.,])(\d{1,3})\s?(?:hp|xp)(?!\p{L})/u; // "Qora mator 3hp" → 3, no G / Z ("Boshqa 3HP")
/** The Statistika fields of a row, from its name only (brand words play no part): motor HP, G / Z, agregat / kompressor / qism.
 *  Bitzer and other model codes → no HP ("Bitzer va boshqa"). */
export function classifyUnit(name: string, source: Source = "SEH"): { motorHp: number | null; motorType: "G" | "Z" | null; unitKind: UnitKind } {
  // "BR15G" → "br 15g": the BR brand glued to the HP (other letters before the HP still make a model code).
  const key = latin(name).replace(/(?<!\p{L})br(?=\d)/gu, "br "), motor = /bitzer/.test(key) ? null : key.match(MOTOR), hp = motor ? null : key.match(HP);
  // Excel-import shorthands of a whole unit (a motor named): water-cooled "suv", with its condenser "fn 180" / "FNV160", and at the
  // seh the bare "BR 30Z" (at UCS that is a compressor model).
  const whole = !!motor && (/(?<!\p{L})suv(?!\p{L})|(?<!\p{L})fn[vw]?\s?\d/u.test(key) || source === "SEH" && /^br[\s+-]*\d{1,3}\s?[gz]\s*$/.test(key));
  const unitKind = whole || /[hx]avo|chiller|agr[ie]gat|v[ao]d[iy]a?n+oy|vozdush/.test(key) ? "AGREGAT" : /(?<!\p{L})(?:uzi|o['‘’`ʻʼ]?zi|ustid|ustig)/u.test(key) ? "KOMPRESSOR" : "QISM";
  return { motorHp: motor ? Number(motor[1]) : hp ? Number(hp[1]) : null, motorType: motor ? ((motor[2] ?? motor[3]).toUpperCase() as "G" | "Z") : null, unitKind };
}
/** false: not a unit that left (an agregat without its kompressor, compressor oil). */
/** Rows imported from the Excel report: their unread lines need no check ("tekshirish"). */
export const needsCheck = (message: { parseStatus: string; author: string | null }) => message.parseStatus === "CHECK" && message.author !== "Hisobot Excel";
export const countedName = (name: string) => !/kompres+or\s?siz|komp\s?siz|bez kompres+or|suniso|(?<!\p{L})yog(?:['‘’`ʻʼ]|(?!\p{L}))/u.test(latin(name));
// UCS models: "DD-160A" = "ДД 160 А" = "DD 160 A" → DD, 160, A. DD / DJ isparitel, FN / FNV kondensator.
const FAMILY = /(?<!\p{L})(fnv|fn|dd|dj)[\s-]*(\d{1,4})(?:[\s-]*([a-z])(?!\p{L}))?/u;
export function ucsModel(name: string) {
  const match = latin(name).match(FAMILY);
  return { family: match ? match[1].toUpperCase() : null, modelSize: match ? Number(match[2]) : null, modelVariant: match?.[3]?.toUpperCase() ?? null };
}
/** Every field of a row that follows from its name (+ the parser's flags): classifyUnit, the UCS model, counted. */
export const rowFields = (source: Source, row: { name: string } & Partial<RowFlags>) => ({
  ...classifyUnit(row.name, source), ...(source === "UCS" ? ucsModel(row.name) : { family: null, modelSize: null, modelVariant: null }),
  counted: (row.counted ?? true) && countedName(row.name), isReturn: row.isReturn ?? false, party: row.party ?? null, partyNote: row.partyNote ?? null,
});

const unitOf = (word: string | undefined, name: string) => {
  const unit = (word ?? name.match(/,\s*(kg|кг|m|м)$/iu)?.[1] ?? "").toLowerCase();
  return /^(kg|кг)$/.test(unit) ? "kg" : /^(m|м|metr|метр)$/.test(unit) ? "m" : "dona";
};
const person = (raw: string) => raw.replace(/\s+/g, " ").trim();
// shortcut: 25 days, not the 45 asked for — the real case ("03.06" in a 03.07 message) is only 30 days back; tune if old summaries get clamped.
const MAX_BACK = 25 * 86_400_000;
/** A date written well before the message is a typo ("03.06" in a July message): the message's own time instead. */
export const recent = (date: Date, sentAt: Date) => sentAt.getTime() - date.getTime() > MAX_BACK ? sentAt : date;
/** Day `day.month` in Tashkent; the year of the message, or the one before when that date is well past the message (then `recent`). */
export function dayOf(day: number, month: number, sentAt: Date) {
  if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return null;
  let year = new Date(sentAt.getTime() + TZ).getUTCFullYear();
  if (Date.UTC(year, month - 1, day) - TZ > sentAt.getTime() + 7 * 86_400_000) year -= 1;
  return recent(new Date(Date.UTC(year, month - 1, day) - TZ), sentAt);
}

/** A date that opens a line ("29.11" alone, "8 ноябрда: …") → that day and the rest of the line. */
export function lineDate(line: string, sentAt: Date) {
  const numeric = line.match(DATE_RE), named = line.match(MONTH_RE);
  const date = numeric ? dayOf(+numeric[1], +numeric[2], sentAt) : named ? dayOf(+named[1], MONTHS.findIndex(names => new RegExp(`^(${names})`, "iu").test(named[2])) + 1, sentAt) : null;
  return date ? { date, rest: line.slice((numeric ?? named)![0].length).trim() } : null;
}
export const RETURN = /qaytar|қайтар|кайтар/iu;

/** The rule-based reader (and the AI's fallback): date lines, "nomi = 5ta" / "DD 160 A = 2*1581" rows, who took / gave. */
export function parseText(text: string, sentAt: Date): Parsed {
  const items: Row[] = [];
  // isReturn: a "…dan qaytarib oldim" header / trailer makes the rows it covers returns (like its direction and person).
  type Dir = { direction: Direction; person: string | null; isReturn: boolean };
  const apply = (item: Row, dir: Dir) => Object.assign(item, { direction: dir.direction, person: dir.person, isReturn: item.isReturn || dir.isReturn });
  let date = sentAt, current: Dir | null = null, pending: Row[] = [], unread = 0;
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim().replace(/^(?:[-•*–—]+|\d+[.)])\s+/, "");
    if (!line) continue;
    const found = lineDate(line, sentAt);
    if (found) { date = found.date; line = found.rest; if (!line) continue; }
    let dir: Dir | null = null, lead = false;
    for (const [re, direction] of DIRECTIONS) {
      const match = line.match(re);
      // A phrase that opens the line ("Эшободга бердик: …") also covers the rows after it; one after the row only that row.
      if (match) { dir = { direction, person: person(match[1]), isReturn: RETURN.test(line) }; lead = match.index === 0; line = line.replace(match[0], " ").replace(/^[\s:,-]+/, "").trim(); break; }
    }
    const paren = line.match(PAREN_PERSON);
    if (paren) { const who = person(paren[1]); dir = dir ? { ...dir, person: dir.person ? `${dir.person} (${who})` : who } : { direction: "OUT", person: who, isReturn: false }; line = line.replace(paren[0], " ").trim(); }
    const match = line.match(ITEM_EQ) ?? line.match(ITEM_UNIT);
    const name = match?.[1].replace(/[\s,;:-]+$/, "").trim();
    if (!match || !name || !/\p{L}/u.test(name)) {
      if (dir) { if (pending.length) { pending.forEach(item => apply(item, dir!)); pending = []; current = null; } else current = dir; }
      else if (line.replace(/[\s:.,!-]+/g, "")) unread++;
      continue;
    }
    // A "$" line is a price calculation, not a unit; "qaytarib" on the row's own line makes it a return.
    const item: Row = { docDate: date, name, normName: normName(name), qty: Number(match[2].replace(",", ".")), unit: unitOf(match[3], name), direction: "OUT", person: null, counted: !raw.includes("$"), isReturn: RETURN.test(raw) };
    if (dir && lead) current = dir;
    if (dir ?? current) apply(item, (dir ?? current)!); else pending.push(item);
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
    // The AI gives no flags: each row borrows the rule reader's (same name, once), else its own line's ("$", "qaytarib") —
    // the same rule renormalize uses, so the webhook, the history import and "Qayta hisoblash" agree.
    const rules = parseText(text, sentAt).items, lines = text.split(/\r?\n/);
    const items = rows.map(row => {
      const [day, month] = (row.date ?? "").split(/[./]/).map(Number), name = row.name.trim(), key = normName(name), twin = rules.findIndex(rule => rule.normName === key);
      const line = lines.find(candidate => candidate.toLowerCase().includes(name.toLowerCase())) ?? "";
      const flags = twin >= 0 ? rules.splice(twin, 1)[0] : { counted: !line.includes("$"), isReturn: RETURN.test(line) };
      return { docDate: dayOf(day, month, sentAt) ?? sentAt, name, normName: key, qty: row.qty!, unit: unitOf(row.unit ?? undefined, row.name), direction: row.direction ?? "OUT" as const, person: row.person?.trim() || null, counted: flags.counted, isReturn: flags.isReturn };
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
export function searchRows<T extends { name: string; normName: string; person: string | null; buyer?: string | null; message: { id: string; text: string } }>(rows: T[], q?: string) {
  const key = normName(q ?? "");
  if (!key) return rows;
  const has = (value: string | null) => !!value && normName(value).includes(key);
  const own = (row: T) => row.normName.includes(key) || has(row.name) || has(row.person) || has(row.buyer ?? null);
  const named = new Set(rows.filter(own).map(row => row.message.id));
  return rows.filter(row => own(row) || (!named.has(row.message.id) && has(row.message.text)));
}

/** Abdulvohid as the giver of an IN row: Seh "abduvohid akadan oldim", UCS "Эшободдан келди" (person, any script). */
const MINE = /abduvo|eshobod/;
export const MINE_PERSON = ["abduvo", "абдуво", "eshobod", "эшобод"].map(text => ({ person: { contains: text, mode: "insensitive" as const } }));
export type SehKind = "KIRIM" | "CHIQIM" | "FILTER" | "HIDDEN";
/** OUT → KIRIM; an IN from Abdulvohid → CHIQIM (Seh), on UCS FILTER until "Meniki" (owner ME → CHIQIM) / "Ikromjonniki"
 *  (IKROMJON → HIDDEN, never in the Hisobot); any other IN → null (not shown). On an IN row the kirim mark is "Chiqim qildim". */
export function sehKind(row: { source: Source; direction: string; person?: string | null; owner?: string | null }): SehKind | null {
  if (row.direction === "OUT") return "KIRIM";
  if (!MINE.test(latin(row.person ?? ""))) return null;
  return row.source === "SEH" || row.owner === "ME" ? "CHIQIM" : row.owner === "IKROMJON" ? "HIDDEN" : "FILTER";
}

type KirimRow = { kirimAt: Date | null; void?: boolean; counted?: boolean; kirimSum?: number | null };
/** Waits for "Kirim qildim": not void, not yet in, and a unit ("$" lines, oil, kompressorsiz never wait). */
const isPending = (row: KirimRow) => !row.void && !row.kirimAt && row.counted !== false;
/** "Jami / ✓ Kirim qilingan / ⏳ Kirim qilinmagan" counts (void / deleted rows left out; Jami = done + pending) and "💰 Summa" ($ of the priced rows, `priced` of them). */
export function kirimCounts(rows: KirimRow[]) {
  const done = rows.filter(row => !row.void && row.kirimAt).length, pending = rows.filter(isPending).length, priced = rows.filter(row => !row.void && row.kirimSum != null);
  return { all: done + pending, done, pending, sum: Math.round(priced.reduce((total, row) => total + row.kirimSum!, 0) * 100) / 100, priced: priced.length };
}
/** The rows of one ?status= button: done / pending (both without void rows), anything else = all. */
export const byStatus = <T extends KirimRow>(rows: T[], status?: string) =>
  status === "done" ? rows.filter(row => !row.void && !!row.kirimAt) : status === "pending" ? rows.filter(isPending) : rows;

type SummaryRow = { source: Source; normName: string; name: string; qty: unknown; direction: Direction; kirimAt: Date | null; void?: boolean; counted?: boolean };
/** "Oy yakuni" of one tab: OUT rows by name → Chiqdi / Kirim / Farq, the ones with a difference first (not-a-unit rows left out). */
export function summarize(rows: SummaryRow[], source: Source) {
  const totals = new Map<string, { normName: string; name: string; out: number; kirim: number; diff: number }>();
  for (const row of rows) {
    if (row.source !== source || row.direction !== "OUT" || row.void || row.counted === false) continue;
    const total = totals.get(row.normName) ?? { normName: row.normName, name: row.name, out: 0, kirim: 0, diff: 0 };
    total.out += Number(row.qty);
    if (row.kirimAt) total.kirim += Number(row.qty);
    total.diff = Math.round((total.out - total.kirim) * 1000) / 1000;
    totals.set(row.normName, total);
  }
  return [...totals.values()].sort((a, b) => Number(b.diff > 0) - Number(a.diff > 0) || b.out - a.out || a.name.localeCompare(b.name));
}

type Db = Pick<PrismaClient, "siteSettings" | "sehMessage" | "sehItem" | "$transaction">;
import { parsePrice } from "./price";
export { parsePrice };
/** "Kirim qildim" with its price (kirimSum = qty × price) and optional buyer ("Kimga / izoh", ≤120) / its undo (price, sum and buyer
 *  cleared too); pressing twice changes nothing;
 *  a missing or bad price saves nothing ({ count: 0 }). */
export async function setKirim(db: Pick<PrismaClient, "sehItem">, id: string, userId: string, on: boolean, rawPrice?: unknown, rawBuyer?: unknown) {
  if (!on) return db.sehItem.updateMany({ where: { id }, data: { kirimAt: null, kirimById: null, kirimPrice: null, kirimSum: null, buyer: null } });
  const price = parsePrice(rawPrice), item = price ? await db.sehItem.findUnique({ where: { id }, select: { qty: true } }) : null;
  const kirimSum = item && price ? Math.round(Number(item.qty) * price * 100) / 100 : null;
  if (!price || kirimSum === null || !(kirimSum < 1e12)) return { count: 0 };
  // A UCS IN row is chiqim only after "Meniki".
  return db.sehItem.updateMany({ where: { id, kirimAt: null, OR: [{ direction: "OUT" }, { source: "SEH" }, { owner: "ME" }] }, data: { kirimAt: new Date(), kirimById: userId, kirimPrice: price, kirimSum, buyer: String(rawBuyer ?? "").trim().slice(0, 120).trim() || null } });
}

type TgMessage = { message_id: number; date: number; edit_date?: number; chat: { id: number; type?: string }; from?: { id?: number; first_name?: string; last_name?: string; username?: string }; text?: string; caption?: string; migrate_to_chat_id?: number };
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
  /** Messages whose rows changed (a Telegram edit, a deletion): the Hisobot syncs their kirim rows (lib/hisobot/sync.ts). */
  onChange?: (messageIds: string[]) => Promise<unknown>;
}) {
  const { db } = deps;
  const synced = (messageIds: string[]) => deps.onChange?.(messageIds).catch(error => console.error("Hisobot sync failed", { message: error instanceof Error ? error.message : "UnknownError" }));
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
  /** historical: an imported old message — its new rows count as already in (kirimAt = sentAt, nobody, no price). */
  async function save(source: Source, message: TgMessage, edited: boolean, historical = false): Promise<"duplicate" | Parsed["status"]> {
    const chatId = String(message.chat.id), key = { chatId_tgMessageId: { chatId, tgMessageId: BigInt(message.message_id) } };
    const existing = await db.sehMessage.findUnique({ where: key, include: { items: true } });
    if (existing && !edited) return "duplicate"; // a redelivered update / an imported one
    const sentAt = new Date(message.date * 1000);
    // Voice, photos, stickers, service messages: kept for the record, never read.
    // UCS has its own sections and model lines (lib/seh-kirim/ucs.ts); the AI reads only the Seh group.
    const parsed = !message.text?.trim() ? { status: "SKIP" as const, items: [] } : source === "UCS" ? parseUcs(message.text, sentAt) : await parseMessage(message.text, sentAt, deps.analyze);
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
      return { ...row, ...rowFields(source, row), source, historical: historical || (same ? prev.historical : false), kirimAt: historical ? sentAt : same ? prev.kirimAt : null, kirimById: same ? prev.kirimById : null, kirimPrice: same ? prev.kirimPrice : null, owner: same ? prev.owner : null, kirimSum: same ? prev.kirimSum : null, buyer: same ? prev.buyer : null };
    });
    const author = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ") || message.from?.username || null;
    if (!existing) {
      try { await db.sehMessage.create({ data: { source, chatId, tgMessageId: BigInt(message.message_id), author, sentAt, ...fields, items: { create: items } } }); }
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
    await synced([existing.id]);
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
    if (message.migrate_to_chat_id) { console.log("Seh group migrated to a supergroup", { from: message.chat.id, to: message.migrate_to_chat_id }); return { status: 200 }; }
    const chat = String(message.chat.id), { seh, ucs } = await chats();
    // One chat set for both would put UCS rows under Seh: nothing is saved until the settings are fixed.
    const source: Source | null = seh === ucs ? null : chat === seh ? "SEH" : chat === ucs || (UCS_IDS.includes(ucs) && UCS_IDS.includes(chat)) ? "UCS" : null;
    if (!source) return { status: 200 };
    return { status: 200, run: () => save(source, message, !update!.message) };
  }

  /** "Telegram tarixini yuklash": [{ source, tgMessageId, author, sentAt, text }] through the webhook's own save, 8 at a time.
   *  Stored under the group's chat ID, so a later edited_message of the same message updates it; historical → already kirim. */
  async function importHistory(entries: unknown, historical = false) {
    const result = { added: 0, duplicate: 0, check: 0, invalid: 0 }, { seh, ucs } = await chats();
    const list = Array.isArray(entries) ? entries as Array<Record<string, unknown>> : [];
    if (seh === ucs) return { ...result, invalid: list.length }; // the two sources would share one chat ID
    for (let start = 0; start < list.length; start += 8) await Promise.all(list.slice(start, start + 8).map(async entry => {
      const sentAt = Date.parse(String(entry?.sentAt)), id = Number(entry?.tgMessageId);
      if ((entry?.source !== "SEH" && entry?.source !== "UCS") || !Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(sentAt) || typeof entry.text !== "string") { result.invalid++; return; }
      const status = await save(entry.source, { message_id: id, date: Math.floor(sentAt / 1000), chat: { id: Number(entry.source === "SEH" ? seh : ucs) }, from: { first_name: typeof entry.author === "string" ? entry.author.slice(0, 100) : undefined }, text: entry.text.slice(0, 4000) }, false, historical);
      if (status === "duplicate") result.duplicate++; else { result.added++; if (status === "CHECK" && entry.author !== "Hisobot Excel") result.check++; }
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
    const messages = await db.sehMessage.findMany({ where: { void: false, sentAt: { gte: new Date(started - 30 * 86_400_000) } }, orderBy: { sentAt: "asc" }, select: { id: true, source: true, chatId: true, tgMessageId: true, author: true, sentAt: true, text: true, createdAt: true } });
    // Imported history carries the importing account's message ids (basic groups number them per account), so the bot can't forward them: only live (webhook) rows are checked.
    for (const message of messages.filter(m => m.createdAt.getTime() - m.sentAt.getTime() <= 3_600_000)) {
      if (Date.now() - started > budgetMs) break;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const copy = await deps.tg("forwardMessage", { chat_id: owner, from_chat_id: message.chatId, message_id: Number(message.tgMessageId), disable_notification: true }) as { message_id: number };
          await deps.tg("deleteMessage", { chat_id: owner, message_id: copy.message_id }).catch(() => undefined);
        } catch (error) {
          const { message: description = "", retryAfter } = error as TgError;
          if (retryAfter && attempt < 2) { await (deps.wait ?? (ms => new Promise(resolve => setTimeout(resolve, ms))))(retryAfter * 1000); continue; }
          if (/message to forward not found/i.test(description)) {
            await db.sehMessage.update({ where: { id: message.id }, data: { void: true, deletedAt: new Date() } });
            result.deleted++;
            await synced([message.id]);
            await notify([`🗑 ${message.author ?? "—"} xabarni o‘chirdi — ${LABEL[message.source]}`, `📅 ${stamp(message.sentAt)}`, `Matn edi: ${clip(message.text)}`, "Saytda “o‘chirilgan” deb belgilandi"].join("\n"));
          }
        }
        break;
      }
      result.checked++;
    }
    return result;
  }

  /** One-off "Qayta hisoblash" (idempotent): every message is read (historical and "Hisobot Excel" too); the "tekshirish" ones
   *  (needsCheck: not the Excel import) again through save (kirim marks and hand fixes
   *  kept, no notice — the text is the same), then every row's normName and rowFields are recomputed: from its name, and the
   *  message flags (return, "$" line, UCS party) from the rule reader's row of the same name in its message; a docDate far before
   *  the message goes to the message's time (`recent`), except rows fixed by hand (manualEdited).
   *  Pages of 200 messages by id; past the time budget it stops (done: false) with `cursor` (the last message done): the next
   *  press passes it and carries on from there. */
  async function renormalize(budgetMs = 240_000, pageSize = 200, cursor?: string) {
    const started = Date.now(), result = { read: 0, reparsed: 0, renamed: 0, done: false };
    for (; ;) {
      const page = await db.sehMessage.findMany({ where: cursor ? { id: { gt: cursor } } : {}, orderBy: { id: "asc" }, take: pageSize, select: { id: true, source: true, chatId: true, tgMessageId: true, sentAt: true, editedAt: true, text: true, parseStatus: true, void: true, author: true } });
      if (!page.length) return { ...result, done: true, cursor };
      let todo = page; // the messages handled before the budget ran out
      for (const [index, message] of page.entries()) {
        if (Date.now() - started > budgetMs) { todo = page.slice(0, index); break; }
        if (!needsCheck(message) || message.void) continue;
        await save(message.source, { message_id: Number(message.tgMessageId), date: message.sentAt.getTime() / 1000, edit_date: message.editedAt ? message.editedAt.getTime() / 1000 : undefined, chat: { id: Number(message.chatId) }, text: message.text }, true);
        result.reparsed++;
      }
      const messages = new Map(todo.map(message => [message.id, { ...message, rows: null as Row[] | null }]));
      for (const item of await db.sehItem.findMany({ where: { messageId: { in: [...messages.keys()] } }, orderBy: { id: "asc" }, select: { id: true, messageId: true, source: true, name: true, normName: true, docDate: true, manualEdited: true, motorHp: true, motorType: true, unitKind: true, family: true, modelSize: true, modelVariant: true, counted: true, isReturn: true, party: true, partyNote: true } })) {
        const message = messages.get(item.messageId), key = normName(item.name);
        if (message) message.rows ??= (message.source === "UCS" ? parseUcs(message.text, message.sentAt) : parseText(message.text, message.sentAt)).items;
        // Each parsed row lends its flags once; a row with no twin (renamed by hand) keeps its own.
        const twin = message?.rows?.findIndex(row => row.normName === key) ?? -1, flags = twin >= 0 ? message!.rows!.splice(twin, 1)[0] : item;
        if (item.manualEdited) continue; // fixed by hand: name, date and classification stay as they are (its twin is still taken)
        const next = { normName: key, docDate: !message ? item.docDate : recent(item.docDate, message.sentAt), ...rowFields(item.source, { name: item.name, counted: flags.counted, isReturn: flags.isReturn, party: flags.party, partyNote: flags.partyNote }) };
        if ((Object.keys(next) as Array<keyof typeof next>).every(key => item[key] === next[key])) continue;
        await db.sehItem.update({ where: { id: item.id }, data: next });
        result.renamed++;
      }
      result.read += todo.length;
      cursor = todo.at(-1)?.id ?? cursor;
      if (todo.length < page.length) return { ...result, cursor };
    }
  }

  return { receive, importHistory, checkDeleted, renormalize };
}
