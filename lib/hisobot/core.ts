// "Abdulvohid hisobot" (/admin/hisobot) — pure rules (tests/hisobot.test.mjs): the astatka → qoldiq chain, the Excel JSON import,
// the categories from section headers and the month's Excel cells with formulas.
import { z } from "zod";

export type Side = "KIRIM" | "CHIQIM";
export type ChainRow = { side: Side; position: number; total: number; isAstatka?: boolean };
export type ChainMonth<Row extends ChainRow = ChainRow> = { ym: string; rows: Row[] };
/** kirim / chiqim never include the astatka; Excel's "Jami kirim (astatka bilan)" = astatka + kirim. */
export type MonthTotals = { ym: string; astatka: number; kirim: number; chiqim: number; qoldiq: number };

const round = (value: number) => Math.round(value * 100) / 100;
/** "2030-12" → "2031-01". */
export const nextYm = (ym: string) => { const [year, month] = ym.split("-").map(Number); return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`; };

/** The month's ASTATKA row (isAstatka, set only by the import of the first month). Never a kirim; its total is the astatka
 *  only in the first month — every later month takes the previous qoldiq instead. */
export const astatkaRow = <Row extends ChainRow>(rows: Row[]) => rows.find(row => row.isAstatka);

/** months sorted by ym (gaps are not checked); every other row's total counts, section rows included. */
export function monthChain(months: ChainMonth[]): MonthTotals[] {
  let previous: number | null = null;
  return months.map(month => {
    let kirim = 0, chiqim = 0;
    for (const row of month.rows) if (row.isAstatka) continue; else if (row.side === "KIRIM") kirim += row.total; else chiqim += row.total;
    const astatka: number = previous ?? astatkaRow(month.rows)?.total ?? 0, qoldiq = astatka + kirim - chiqim;
    previous = qoldiq;
    return { ym: month.ym, astatka: round(astatka), kirim: round(kirim), chiqim: round(chiqim), qoldiq: round(qoldiq) };
  });
}

// ── Import ("Claude outputs/hisobot_2024_2026.json" shape: one month per call) ──
const money = z.number().finite();
const jsonRow = z.object({ row: z.number().int().min(1).max(100_000), sana: z.string().max(40).nullish(), nomi: z.string().max(300), dona: z.union([money, z.string().max(300)]).nullish(), narx: money.nullish(), jami: money, izoh: z.string().max(300).nullish() });
export const importMonthSchema = z.object({
  oy: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), varaq: z.string().max(60), sarlavha: z.string().max(300),
  kirim: z.array(jsonRow).min(1).max(5000), chiqim: z.array(jsonRow).max(5000),
  jami: z.object({ kirim: money, chiqim: money, qoldiq: money }),
});
export type ImportMonth = z.infer<typeof importMonthSchema>;
export type RowInput = { side: Side; position: number; dateText: string | null; name: string; qty: number | null; price: number | null; total: number; note: string | null; isSection: boolean; isAstatka: boolean };

/** A section header ("Ikromjondan", "X/R", "Yangi kelgan yuklar"): no dona, and either no date or nothing at all (only a name).
 *  Its narx/jami (a header that carries the section sum) are kept; undated total-only rows count as their own section. */
export const isSectionRow = (row: { sana?: string | null; dona?: unknown; narx?: number | null; jami: number }) =>
  typeof row.dona !== "number" && (!row.sana || (row.narx == null && !row.jami));

/** kirim[0] is the ASTATKA row: kept (isAstatka) only when no earlier month exists. Text stays verbatim;
 *  a non-number dona ("5179 $") goes to the note. */
export function parseImportMonth(input: unknown, hasPrevious: boolean) {
  const parsed = importMonthSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues.slice(0, 3).map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; ") };
  const month = parsed.data;
  const rows = (side: Side, list: ImportMonth["kirim"], astatka = false): RowInput[] => list.map((row, at) => ({
    side, position: row.row, dateText: row.sana ?? null, name: row.nomi, qty: typeof row.dona === "number" ? row.dona : null, price: row.narx ?? null,
    total: row.jami, note: row.izoh ?? (typeof row.dona === "string" && row.dona.trim() ? row.dona : null), isSection: !(astatka && !at) && isSectionRow(row), isAstatka: astatka && !at,
  }));
  return { ok: true as const, month: { ym: month.oy, sheetName: month.varaq, title: month.sarlavha, jami: month.jami, rows: [...rows("KIRIM", hasPrevious ? month.kirim.slice(1) : month.kirim, !hasPrevious), ...rows("CHIQIM", month.chiqim)] } };
}

/** The site's month vs the JSON's Excel jami (kirim with astatka); Excel's ASTATKA cells are sometimes rounded → 1$ tolerance. */
export function compareJami(site: MonthTotals, jami: ImportMonth["jami"], tolerance = 1) {
  const values = { kirim: [round(site.astatka + site.kirim), jami.kirim], chiqim: [site.chiqim, jami.chiqim], qoldiq: [site.qoldiq, jami.qoldiq] } as const;
  const diff = (key: keyof typeof values) => round(values[key][0] - values[key][1]);
  const result = { kirim: diff("kirim"), chiqim: diff("chiqim"), qoldiq: diff("qoldiq") };
  return { ym: site.ym, site: { kirim: values.kirim[0], chiqim: site.chiqim, qoldiq: site.qoldiq }, json: jami, diff: result, ok: Object.values(result).every(value => Math.abs(value) <= tolerance) };
}
export type JamiComparison = ReturnType<typeof compareJami>;

// ── Categories (from the section header a row is under; a header's manual `category` wins) ──
const RULES: Record<Side, Array<[RegExp, string]>> = {
  KIRIM: [[/ikromjon/, "Ikromjondan (seh)"], [/ucs|dilsh/, "UCS"], [/yuk|fura|tavar|tovar|kelgan/, "Yangi yuk / fura"], [/krim|pul|qarz/, "Krim pul"]],
  CHIQIM: [
    [/da(ch|hc)a/, "Dacha"], [/sk[iy][dt]ka|narx\S* tush/, "Skidka / narx tushdi"], [/y[ou]lkira|fura|tamoj|yuk/, "Yuk / yo‘lkira"],
    [/ikromjon oldi/, "Tovar: Ikromjon"], [/ucs|dilsh/, "Tovar: UCS"], [/ibr+o[hx]im|toshkent/, "Tovar: Ibrohim"], [/oyl(i|ki)k|xodim|abed/, "Oylik"],
    [/reklama/, "Reklama"], [/x\/r|klent/, "X/R"],
    // Before "xarajat": "Xitoylar uchun xarajat" is Xitoy.
    [/nazar|avaz|xitoy/, "Xitoy / Nazar Xoji"], [/dokon|seh|rasxod|[xh]arajat|xarjat/, "Do‘kon / seh xarajat"],
    [/bositxon|sobitx|rustam|topshir/, "Bossga pul"], [/garant/, "Garantiya"],
  ],
};
export const OTHER = "Boshqa";
/** The category lists (UI / settings "turga biriktirish"). */
export const CATEGORIES: Record<Side, string[]> = { KIRIM: [...RULES.KIRIM.map(rule => rule[1]), OTHER], CHIQIM: [...RULES.CHIQIM.map(rule => rule[1]), OTHER] };

/** Keyword rule on a name: case-insensitive, apostrophes (' ’ ʻ ʼ `) and repeated spaces ignored. */
export function categoryOf(side: Side, name: string) {
  const text = name.toLowerCase().replace(/['’‘ʻʼ`]/g, "").replace(/\s+/g, " ");
  return RULES[side].find(([pattern]) => pattern.test(text))?.[1] ?? OTHER;
}

export type CategoryRow = ChainRow & { name: string; isSection: boolean; category?: string | null };
/** Each row's category, same order as `rows` (one month): the nearest preceding section header of its side (its override or
 *  its name's rule); a row before any header goes by its own name. */
export function categorize(rows: CategoryRow[]) {
  const header = new Map<CategoryRow, string>();
  for (const side of ["KIRIM", "CHIQIM"] as const) {
    let current: string | null = null;
    for (const row of rows.filter(row => row.side === side).sort((a, b) => a.position - b.position)) {
      if (row.isSection) current = row.category || categoryOf(side, row.name);
      header.set(row, current ?? categoryOf(side, row.name));
    }
  }
  return rows.map(row => header.get(row)!);
}

export type CategoryTotal = { ym: string; side: Side; category: string; total: number };
/** Per month, side and category: Σ total (ASTATKA rows left out). */
export function categoryTotals(months: Array<ChainMonth<CategoryRow>>): CategoryTotal[] {
  const out: CategoryTotal[] = [];
  months.forEach(month => {
    const sums = new Map<string, CategoryTotal>(), categories = categorize(month.rows);
    month.rows.forEach((row, index) => {
      if (row.isAstatka || !row.total) return;
      const key = `${row.side}|${categories[index]}`, item = sums.get(key) ?? { ym: month.ym, side: row.side, category: categories[index], total: 0 };
      item.total += row.total;
      sums.set(key, item);
    });
    out.push(...[...sums.values()].map(item => ({ ...item, total: round(item.total) })));
  });
  return out;
}

// ── Excel export (the original sheet: A–E kirim, F–J chiqim, K izoh; totals row K = qoldiq) ──
export type ExcelCell = string | number | null | { formula: string; result: number };
export type ExcelRowInput = { dateText: string | null; name: string; qty: number | null; price: number | null; total: number; note: string | null; isSection: boolean; isAstatka?: boolean };

/** Row 1 title, row 2 header, rows from 3: kirim's first = ASTATKA (the month's chain astatka; an isAstatka row keeps its
 *  date / name). jami = dona*narx as a formula only when the stored total equals it; otherwise (only a total, or a header's sum)
 *  the value. K = izoh (kirim and chiqim notes joined with " / "). */
export function excelSheet(input: { title: string; astatka: number; kirim: ExcelRowInput[]; chiqim: ExcelRowInput[] }) {
  const own = input.kirim.find(row => row.isAstatka);
  const kirim: ExcelRowInput[] = [{ dateText: own?.dateText ?? null, name: own?.name ?? "ASTATKA", qty: null, price: null, total: input.astatka, note: own?.note ?? null, isSection: false },
    ...input.kirim.filter(row => !row.isAstatka)];
  const count = Math.max(kirim.length, input.chiqim.length), last = count + 2, totalRow = count + 3;
  const rows: ExcelCell[][] = [[input.title], ["Sana", "Nomi", "dona", "narx", "Jami", "Sana", "Nomi", "dona", "narx", "Jami", "Izoh"]];
  const sections: Array<[number, Side]> = [];
  const cells = (row: ExcelRowInput | undefined, line: number, [qty, price]: string[], side: Side): ExcelCell[] => {
    if (!row) return [null, null, null, null, null];
    if (row.isSection) sections.push([line, side]);
    const formula = row.qty !== null && row.price !== null && Math.abs(row.qty * row.price - row.total) < 0.01;
    return [row.dateText, row.name, row.qty, row.price, formula ? { formula: `${qty}${line}*${price}${line}`, result: row.total } : row.total];
  };
  for (let at = 0; at < count; at++) {
    const line = at + 3;
    rows.push([...cells(kirim[at], line, ["C", "D"], "KIRIM"), ...cells(input.chiqim[at], line, ["H", "I"], "CHIQIM"), [kirim[at]?.note, input.chiqim[at]?.note].filter(Boolean).join(" / ") || null]);
  }
  const sum = (list: ExcelRowInput[]) => round(list.reduce((total, row) => total + row.total, 0)), kirimSum = sum(kirim), chiqimSum = sum(input.chiqim);
  rows.push([null, "Jami kirim (astatka bilan)", null, null, { formula: `SUM(E3:E${last})`, result: kirimSum }, null, "Jami chiqim", null, null,
    { formula: `SUM(J3:J${last})`, result: chiqimSum }, { formula: `E${totalRow}-J${totalRow}`, result: round(kirimSum - chiqimSum) }]);
  return { rows, sections, totalRow };
}
