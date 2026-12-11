// "Kassa chiqimlari filtri" (Oy yopish), pure (tests/hisobot-live.test.mjs): each kassa chiqim of the month → yes / no for the
// hisobot, so'm → $ at the month's rate, the Excel-style text, merging and the "o'zgardi" check. KassaEntry is never changed.
import { sectionKey, type KassaCheck } from "./live";
export { sectionKey };

export type Currency = "USD" | "UZS";
export type KassaEntryInput = { id: string; amount: number; currency: Currency; note: string; categoryId: string; occurredAt: Date; updatedAt: Date; deleted?: boolean };
export type KassaLinkInput = { kassaEntryId: string; include: boolean | null; section: string | null; text: string | null; usdOverride: number | null; rowId: string | null; auto: boolean; snapshot: unknown };
export type KassaRuleInput = { categoryId: string; include: boolean; section: string | null };
export type Snapshot = { amount: number; currency: Currency; updatedAt: string };

/** $ of one entry: so'm ÷ the month's rate, rounded to a whole dollar; USD as is. */
export const toUsd = (amount: number, currency: Currency, rate: number | null) =>
  currency === "USD" ? Math.round(amount * 100) / 100 : rate && rate > 0 ? Math.round(amount / rate) : null;
/** "5,300,000" — as the Excel names carry the so'm amount. */
export const soum = (amount: number) => Math.round(amount).toLocaleString("en-US");
/** The default hisobot text: the kassa note + the so'm amount ("Nozim aka oylik 5,300,000"); a $ entry: the note only. */
export const defaultText = (entry: { note: string; amount: number; currency: Currency }) =>
  (entry.currency === "UZS" ? `${entry.note.trim()} ${soum(entry.amount)}` : entry.note.trim()).slice(0, 300);

/** Several entries as one row ("Do'kon mayda xarajat 7 ta 1,245,000"): so'm summed, $ = the overrides + so'm sum ÷ rate + the
 *  $ entries (one rounding, not one per entry). */
export function merge(label: string, entries: Array<{ amount: number; currency: Currency; usdOverride?: number | null }>, rate: number | null) {
  const free = entries.filter(entry => entry.usdOverride == null), uzs = free.filter(entry => entry.currency === "UZS").reduce((sum, entry) => sum + entry.amount, 0);
  const fromUzs = uzs ? toUsd(uzs, "UZS", rate) : 0;
  const usd = fromUzs === null ? null : Math.round((fromUzs + free.filter(entry => entry.currency === "USD").reduce((sum, entry) => sum + entry.amount, 0) + entries.reduce((sum, entry) => sum + (entry.usdOverride ?? 0), 0)) * 100) / 100;
  const allUzs = entries.filter(entry => entry.currency === "UZS").reduce((sum, entry) => sum + entry.amount, 0);
  return { soum: allUzs, usd, text: `${label.trim()} ${entries.length} ta${allUzs ? ` ${soum(allUzs)}` : ""}`.slice(0, 300) };
}

export const snapshotOf = (entry: Pick<KassaEntryInput, "amount" | "currency" | "updatedAt">): Snapshot => ({ amount: entry.amount, currency: entry.currency, updatedAt: entry.updatedAt.toISOString() });
/** Changed since its transfer: deleted, or the amount, currency or last edit differ from the snapshot. */
export function isChanged(snapshot: unknown, entry: Pick<KassaEntryInput, "amount" | "currency" | "updatedAt" | "deleted"> | null) {
  if (!entry || entry.deleted) return true;
  const shot = snapshot as Partial<Snapshot> | null;
  return !shot || Number(shot.amount) !== entry.amount || shot.currency !== entry.currency || shot.updatedAt !== entry.updatedAt.toISOString();
}

export type KassaView = KassaCheck & {
  entryId: string; occurredAt: Date | null; note: string; categoryId: string | null; amount: number; currency: Currency;
  include: boolean | null; section: string | null; text: string; usd: number | null; auto: boolean; rowId: string | null;
};
/** One row per entry of the month (links of the month whose entry is gone too, as "deleted"). The decision is the link's, else the
 *  category rule's (auto). status: pending (not decided) / excluded / included (yes, not transferred) / transferred / changed. */
export function kassaViews(entries: KassaEntryInput[], links: KassaLinkInput[], rules: KassaRuleInput[], rate: number | null): KassaView[] {
  const byEntry = new Map(links.map(link => [link.kassaEntryId, link])), byCategory = new Map(rules.map(rule => [rule.categoryId, rule]));
  const live = new Set(entries.map(entry => entry.id));
  const views = entries.map(entry => {
    const link = byEntry.get(entry.id), rule = byCategory.get(entry.categoryId), include = link ? link.include : rule?.include ?? null;
    const status: KassaView["status"] = link?.rowId ? (isChanged(link.snapshot, entry) ? "changed" : "transferred") : include === null ? "pending" : include ? "included" : "excluded";
    return {
      entryId: entry.id, occurredAt: entry.occurredAt, note: entry.note, categoryId: entry.categoryId, amount: entry.amount, currency: entry.currency, include,
      section: link?.section ?? rule?.section ?? null, text: link?.text ?? defaultText(entry), usd: link?.usdOverride ?? toUsd(entry.amount, entry.currency, rate),
      auto: link ? link.auto : !!rule, rowId: link?.rowId ?? null, status,
    };
  });
  // A transferred entry that left the month or was deleted: its row must be confirmed again.
  const gone = links.filter(link => link.rowId && !live.has(link.kassaEntryId)).map(link => {
    const shot = (link.snapshot ?? {}) as Partial<Snapshot>;
    return { entryId: link.kassaEntryId, occurredAt: null, note: link.text ?? "", categoryId: null, amount: Number(shot.amount ?? 0), currency: shot.currency ?? "UZS", include: link.include, section: link.section, text: link.text ?? "", usd: link.usdOverride, auto: link.auto, rowId: link.rowId, status: "deleted" as const };
  });
  return [...views, ...gone];
}

/** Duplicate protection for "hisobotga o'tkazish": only included, not yet transferred entries of the month, each in one group
 *  only (the first); empty groups dropped. The database step repeats the rowId check (updateMany where rowId is null). */
export function pickTransfer<G extends { entryIds: string[] }>(groups: G[], views: KassaView[]) {
  const ready = new Set(views.filter(view => view.status === "included").map(view => view.entryId)), used = new Set<string>(), skipped: string[] = [];
  const out = groups.map(group => ({ ...group, entryIds: group.entryIds.filter(id => {
    if (!ready.has(id) || used.has(id)) { skipped.push(id); return false; }
    used.add(id);
    return true;
  }) })).filter(group => group.entryIds.length);
  return { groups: out, skipped };
}

// ── 💵 Naqd chiqim (one click: the row is written at once) ──
/** The CHIQIM section a kassa row goes under when no other is chosen. */
export const NAQD_SECTION = "💵 Naqd (kassa)";
/** What a card button does: "✓ Hisobotga" (include, section) writes the row now; "✗ Meniki emas" / "↺ qaytarish" (null) drop a
 *  written row; another section on a written row = drop + write under it. The same section again changes nothing (never twice). */
export const YOLKIRA = "Yo'lkira";
/** The card's bo'lim until one is chosen: "yolkira / yo'lkira / yo'l kira" in the note → Yo'lkira, else Naqd (kassa). */
export const naqdDefault = (view: Pick<KassaView, "section" | "note">) => view.section || (/yo['’‘ʻʼ`]?l\s*kira/i.test(view.note ?? "") ? YOLKIRA : NAQD_SECTION);
export function naqdStep(view: Pick<KassaView, "section" | "rowId" | "note">, choice: { include: boolean | null; section?: string | null }) {
  const section = choice.include ? choice.section?.trim() || naqdDefault(view) : null;
  const same = !!view.rowId && choice.include === true && section === naqdDefault(view);
  return { include: choice.include, section, drop: !!view.rowId && !same, write: choice.include === true && !same };
}
/** On every Naqd / Oylik load: decided "yes" (by hand before this tab, or by a category rule) but not written yet → written now. */
export const naqdToWrite = (views: KassaView[]) => views.filter(view => view.status === "included").map(view => ({ entryIds: [view.entryId], section: naqdDefault(view) }));
/** The Naqd bo'lim select (names merged by sectionKey; old rows keep their names): Naqd (kassa), Yo'lkira, this month's CHIQIM sections, then the 10 with the most rows in `recent` (the last
 *  3 months' CHIQIM rows in month + position order); every other name (`all`) goes to "Boshqa…". Duplicates show once. */
export function sectionChoices(recent: Array<{ ym: string; isSection: boolean; name: string }>, ym: string, all: string[]) {
  const label = new Map([NAQD_SECTION, YOLKIRA].map(name => [sectionKey(name), name] as const)), used = new Map<string, number>(), mine: string[] = [];
  const tidy = (name: string) => name.trim().replace(/\s+/g, " ").replace(/[\d\s.,$]+$/, "") || name.trim();
  let header = "", month = "";
  for (const row of recent) {
    if (row.ym !== month) { month = row.ym; header = ""; }
    const key = sectionKey(row.name);
    if (row.isSection) { header = key; if (!label.has(key)) label.set(key, tidy(row.name)); if (row.ym === ym) mine.push(key); }
    else if (header) used.set(header, (used.get(header) ?? 0) + 1);
  }
  const top = [...used].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([key]) => key);
  const main = [...new Set([sectionKey(NAQD_SECTION), sectionKey(YOLKIRA), ...mine, ...top])].filter(Boolean);
  const others = new Map<string, string>();
  for (const name of all) if (!main.includes(sectionKey(name)) && !others.has(sectionKey(name)) && sectionKey(name)) others.set(sectionKey(name), tidy(name));
  return { main: main.map(key => label.get(key)!), others: [...others.values()].sort((a, b) => a.localeCompare(b)) };
}
