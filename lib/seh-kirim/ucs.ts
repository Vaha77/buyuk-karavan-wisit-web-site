// The "Ucs Oldi berdi" group reader. A message has sections: "Эшободга бердик: (Адхамака)" → OUT (UCS gave us),
// "Боситхонакадан келди:" → IN (we gave UCS), "Ikromjon: dilshot akadan oldim" → OUT to the seh; then lines "DD-160A = 2*1581 = 3162".
import { parsePrice } from "./price";
import { latin, lineDate, normName, RETURN, ucsModel, type Direction, type Parsed, type Row } from "./core";

const PARTIES: Array<[RegExp, string]> = [[/eshobod|abduvo[hx]/, "DOKON"], [/ad[hx]am/, "ADHAM"], [/akram/, "AKRAMJON"], [/bosit/, "BOSITXON"], [/ikrom/, "SEH"]];
/** Эшобод / Абдувохид → DOKON, Адхамака → ADHAM, Акрамжонака → AKRAMJON, Боситхонака → BOSITXON, Икромжон → SEH (Latin too). */
export const partyOf = (name: string) => PARTIES.find(([re]) => re.test(latin(name)))?.[1] ?? null;

const OUT_RE = /(\p{L}+?)\s?(?:га|ка|ga|ka)\s+(?:берди|берил|berdi|beril)\p{L}*/iu;
const IN_RE = /(\p{L}+?)\s?(?:дан|dan)\s+(?:келди|олдик|keldi|oldik)\p{L}*/iu;
const SEH_RE = /^(ikromjon|икромжон)\s*:/iu;
const PAREN = /\(([^)]{1,60})\)/u;
// "= 2*1581 = 3162": the first number is the quantity; "= 5ta" / "DJ 55 A 1 та" too.
const ITEM_EQ = /^(.+?)\s*=\s*(\d+(?:[.,]\d+)?)\s*(\*\s*\d)?/u;
const ITEM_TA = /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(?:ta|та|dona|дона|шт|sht)(?!\p{L})/iu;
const TOTAL = /jami|itogo|summa|umumiy/;

type Section = { direction: Direction; party: string | null; who: string; partyNote: string | null; isReturn: boolean };

/** "BR 30 G = 2*1195 = 2390" → 1195: the price after "*" on the row's line, else null. */
export const ucsPrice = (text: string, name: string) => {
  const match = text.split(/\r?\n/).find(line => line.includes(name))?.match(/=\s*\d+(?:[.,]\d+)?\s*\*\s*(\d+(?:[.,]\d+)?)/);
  return match ? parsePrice(match[1]) : null;
};

export function parseUcs(text: string, sentAt: Date): Parsed {
  const items: Row[] = [];
  let date = sentAt, section: Section | null = null, unread = 0, loose = 0;
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim().replace(/^(?:[-•–—]+|\d+[.)])\s+/, "");
    if (!line) continue;
    const found = lineDate(line, sentAt);
    if (found) { date = found.date; line = found.rest; if (!line) continue; }
    const seh = line.match(SEH_RE), out = seh ? null : line.match(OUT_RE), into = seh || out ? null : line.match(IN_RE);
    if (seh || out || into) {
      const who = (seh ?? out ?? into)![1];
      section = { direction: into ? "IN" : "OUT", party: seh ? "SEH" : partyOf(who), who, partyNote: null, isReturn: RETURN.test(line) };
      line = seh ? "" : line.replace((out ?? into)![0], " ");
    }
    const paren = line.match(PAREN);
    if (paren && section) { section.partyNote = paren[1].trim(); line = line.replace(paren[0], " "); }
    line = line.replace(/^[\s:,.-]+/, "").trim();
    if (!line || !/\p{L}/u.test(line) || TOTAL.test(latin(line))) continue; // sums and totals ("= 3162", "Жами: …")
    const eq = line.match(ITEM_EQ), match = eq ?? line.match(ITEM_TA);
    const name = match?.[1].replace(/[\s,;:-]+$/, "").trim();
    if (!match || !name || !/\p{L}/u.test(name)) {
      if (RETURN.test(line) && section) section.isReturn = true; // "Кайтариш:" opens returns
      else unread++;
      continue;
    }
    // "DJ-85A=1220": no "*" and a price-sized number (hundreds+) after a model → that is its price, one piece; "DD-60A = 5" → 5.
    const number = Number(match[2].replace(",", ".")), qty = eq && !eq[3] && ucsModel(name).family && number >= 200 ? 1 : number;
    const person = section ? (section.partyNote ? `${section.who} (${section.partyNote})` : section.who) : null;
    items.push({ docDate: date, name, normName: normName(name), qty, unit: "dona", direction: section?.direction ?? "OUT", person, isReturn: !!section?.isReturn || RETURN.test(raw), party: section?.party ?? null, partyNote: section?.partyNote?.slice(0, 60) ?? null });
    if (!section) loose++;
  }
  return { status: !items.length || unread || loose ? "CHECK" : "OK", items };
}
