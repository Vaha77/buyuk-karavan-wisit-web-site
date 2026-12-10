import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolve.mjs", import.meta.url);
const { monthChain, parseImportMonth, compareJami, categoryOf, categorize, categoryTotals, isSectionRow, excelSheet, CATEGORIES } = await import("../lib/hisobot/core.ts");
const { hisobotStats } = await import("../lib/hisobot/stats.ts");

const row = (side, position, total, extra = {}) => ({ side, position, total, name: "x", isSection: false, ...extra });

test("Zanjir: the first month's isAstatka row is the astatka (wherever it sits); later months start from the previous qoldiq", () => {
  const chain = monthChain([
    { ym: "2030-01", rows: [row("KIRIM", 2, 50), row("KIRIM", 3, 1000, { isAstatka: true }), row("CHIQIM", 3, 30), row("CHIQIM", 4, 20)] },
    { ym: "2030-02", rows: [row("KIRIM", 3, 777, { isAstatka: true }), row("KIRIM", 4, 10), row("CHIQIM", 3, 100)] }, // not first → ignored
    { ym: "2030-03", rows: [] },
  ]);
  assert.deepEqual(chain, [
    { ym: "2030-01", astatka: 1000, kirim: 50, chiqim: 50, qoldiq: 1000 },
    { ym: "2030-02", astatka: 1000, kirim: 10, chiqim: 100, qoldiq: 910 },
    { ym: "2030-03", astatka: 910, kirim: 0, chiqim: 0, qoldiq: 910 },
  ]);
  // A new first month without an ASTATKA row: astatka 0, its first "+ Kirim" row stays a kirim.
  assert.deepEqual(monthChain([{ ym: "2030-01", rows: [row("KIRIM", 3, 40)] }])[0], { ym: "2030-01", astatka: 0, kirim: 40, chiqim: 0, qoldiq: 40 });
});

const json = (oy, extra = {}) => ({
  oy, varaq: "Mart", sarlavha: "Test hisobot",
  kirim: [{ row: 3, sana: "28.02.30", nomi: "ASTATKA", dona: null, narx: null, jami: 500 }, { row: 4, sana: null, nomi: "Ikromjondan", dona: null, narx: 77, jami: 0 },
    { row: 5, sana: "2030-03-02T00:00:00.000Z", nomi: "Br+15g uzi ", dona: 2, narx: 40, jami: 80 }],
  chiqim: [{ row: 3, sana: null, nomi: "X/R", dona: "12 $", narx: null, jami: 0, izoh: null }, { row: 4, sana: "03,03,30", nomi: "Fura 21 Tamojniga", dona: null, narx: null, jami: 30, izoh: "naqd" }],
  jami: { kirim: 580, chiqim: 30, qoldiq: 550 }, ...extra,
});

test("Import: ASTATKA row skipped when a previous month exists, kept otherwise; text verbatim; sections; dona text → note", () => {
  const later = parseImportMonth(json("2030-03"), true);
  assert.ok(later.ok);
  assert.deepEqual(later.month.rows.map(item => [item.side, item.position, item.name, item.isSection]),
    [["KIRIM", 4, "Ikromjondan", true], ["KIRIM", 5, "Br+15g uzi ", false], ["CHIQIM", 3, "X/R", true], ["CHIQIM", 4, "Fura 21 Tamojniga", false]]);
  assert.equal(later.month.rows[1].dateText, "2030-03-02T00:00:00.000Z");
  assert.deepEqual([later.month.rows[0].price, later.month.rows[2].qty, later.month.rows[2].note, later.month.rows[3].note], [77, null, "12 $", "naqd"]);
  const first = parseImportMonth(json("2030-03"), false);
  assert.deepEqual([first.month.rows[0].name, first.month.rows[0].isAstatka, first.month.rows[0].isSection, first.month.rows[1].isAstatka], ["ASTATKA", true, false, false]);
  assert.ok(later.month.rows.every(item => !item.isAstatka));
  assert.equal(parseImportMonth({ ...json("2030-13") }, false).ok, false);
  assert.equal(parseImportMonth({ ...json("2030-03"), kirim: [{ row: 3, nomi: "a", jami: "x" }] }, false).ok, false);
});

test("Import: site vs JSON jami — match within 1$, mismatch flagged", () => {
  const parsed = parseImportMonth(json("2030-03"), false);
  const [site] = monthChain([{ ym: "2030-03", rows: parsed.month.rows }]);
  assert.deepEqual(compareJami(site, parsed.month.jami), { ym: "2030-03", site: { kirim: 580, chiqim: 30, qoldiq: 550 }, json: parsed.month.jami, diff: { kirim: 0, chiqim: 0, qoldiq: 0 }, ok: true });
  assert.equal(compareJami({ ...site, astatka: 499.4, qoldiq: 549.4 }, parsed.month.jami).ok, true);
  const bad = compareJami(site, { kirim: 580, chiqim: 35, qoldiq: 545 });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.diff, { kirim: 0, chiqim: -5, qoldiq: 5 });
});

test("Bo'lim sarlavhasi: no dona and (no date, or nothing but a name)", () => {
  assert.equal(isSectionRow({ sana: null, dona: null, narx: 9, jami: 0 }), true);
  assert.equal(isSectionRow({ sana: "01.07.30", dona: null, narx: null, jami: 0 }), true);
  assert.equal(isSectionRow({ sana: "01.07.30", dona: null, narx: null, jami: 12 }), false);
  assert.equal(isSectionRow({ sana: "01.07.30", dona: null, narx: 5, jami: 0 }), false);
  assert.equal(isSectionRow({ sana: null, dona: 2, narx: 5, jami: 10 }), false);
});

test("Kategoriya: every keyword rule, apostrophes and case ignored", () => {
  const kirim = { "IKROMJON berdi": "Ikromjondan (seh)", "Dilshod aka": "UCS", "ucs zavod": "UCS", "Yangi kelgan Yuklar": "Yangi yuk / fura", "Fura 9": "Yangi yuk / fura",
    "Yangi Kirgan Tavarlar": "Yangi yuk / fura", "Krim pullar": "Krim pul", "qarzdan": "Krim pul", "Sovg'a": "Boshqa" };
  const chiqim = { "Dachaga": "Dacha", "Optomchilarga Skitka": "Skidka / narx tushdi", "Narxi tushgan": "Skidka / narx tushdi", "Yo‘lkiralar": "Yuk / yo‘lkira",
    "Fura 3": "Yuk / yo‘lkira", "Tamojniy": "Yuk / yo‘lkira", "Yangi yukga": "Yuk / yo‘lkira", "IkromJon  oldi": "Tovar: Ikromjon", "Dilshod UCS": "Tovar: UCS",
    "Ibroxim Toshkent": "Tovar: Ibrohim", "Xodimlar oylik": "Oylik", "Abed uchun": "Oylik", "Reklamaga": "Reklama", "X/R dan": "X/R", "Klent": "X/R",
    "Do`kon uchun": "Do‘kon / seh xarajat", "Sehga harajat": "Do‘kon / seh xarajat", "Rasxod": "Do‘kon / seh xarajat", "Bositxon aka": "Bossga pul", "Rustam": "Bossga pul",
    "Topshirilgan": "Bossga pul", "Nazarxoji akaga": "Xitoy / Nazar Xoji", "Avazxon": "Xitoy / Nazar Xoji", "Xitoylar uchun xarajat": "Xitoy / Nazar Xoji", "Garantya": "Garantiya", "Kartaga": "Boshqa" };
  for (const [name, category] of Object.entries(kirim)) assert.equal(categoryOf("KIRIM", name), category, name);
  for (const [name, category] of Object.entries(chiqim)) assert.equal(categoryOf("CHIQIM", name), category, name);
  assert.ok(CATEGORIES.CHIQIM.includes("Boshqa") && CATEGORIES.KIRIM.length === 5);
});

test("Kategoriya: rows take the nearest preceding header of their side; a manual override wins; no header → own name", () => {
  const rows = [row("KIRIM", 5, 10, { name: "BR7G" }), row("KIRIM", 4, 0, { name: "Ikromjondan", isSection: true }), row("KIRIM", 3, 7, { name: "Krim pul" }),
    row("CHIQIM", 3, 0, { name: "X/R", isSection: true, category: "Dacha" }), row("CHIQIM", 4, 5, { name: "Reklama" }), row("KIRIM", 6, 1, { name: "UCS", isSection: true }), row("KIRIM", 7, 2, { name: "D500" })];
  assert.deepEqual(categorize(rows), ["Ikromjondan (seh)", "Ikromjondan (seh)", "Krim pul", "Dacha", "Dacha", "UCS", "UCS"]);
  assert.deepEqual(categoryTotals([{ ym: "2030-01", rows }]).map(item => [item.side, item.category, item.total]),
    [["KIRIM", "Ikromjondan (seh)", 10], ["KIRIM", "Krim pul", 7], ["CHIQIM", "Dacha", 5], ["KIRIM", "UCS", 3]]);
  assert.deepEqual(categoryTotals([{ ym: "2030-01", rows: [row("KIRIM", 3, 900, { isAstatka: true }), row("KIRIM", 4, 5, { name: "Krim" })] }]).map(item => item.total), [5]);
});

test("Excel: ASTATKA first, E=C*D / J=H*I only when the total equals it, SUM totals and K = E−J", () => {
  const item = (name, qty, price, total, extra = {}) => ({ dateText: "01.01", name, qty, price, total, note: null, isSection: false, ...extra });
  const { rows, sections, totalRow } = excelSheet({ title: "T", astatka: 100,
    kirim: [item("Ikromjondan", null, 50, 0, { isSection: true }), item("BR", 2, 10, 20, { note: "k" }), item("Fura", null, null, 7)],
    chiqim: [item("Filtr", 5, 3, 0), item("Dacha", 2, 4, 8, { note: "izoh" })] });
  // kirim's own ASTATKA row keeps its name, takes the chain astatka; kirim + chiqim notes share K.
  assert.deepEqual(rows[2].slice(0, 5), [null, "ASTATKA", null, null, 100]);
  assert.deepEqual(rows[4][4], { formula: "C5*D5", result: 20 });
  assert.equal(rows[2][9], 0); // a detail row whose jami is 0 stays 0
  assert.equal(rows[5][4], 7);
  assert.deepEqual(rows[3].slice(5), ["01.01", "Dacha", 2, 4, { formula: "H4*I4", result: 8 }, "izoh"]);
  assert.equal(rows[4][10], "k");
  assert.equal(totalRow, 7);
  assert.deepEqual(rows[6], [null, "Jami kirim (astatka bilan)", null, null, { formula: "SUM(E3:E6)", result: 127 }, null, "Jami chiqim", null, null, { formula: "SUM(J3:J6)", result: 8 }, { formula: "E7-J7", result: 119 }]);
  assert.deepEqual(sections, [[4, "KIRIM"]]);
  const own = excelSheet({ title: "T", astatka: 9, kirim: [item("Yangi", null, null, 4), item("Boshlang'ich", null, null, 9, { isAstatka: true })], chiqim: [] }).rows;
  assert.deepEqual([own[2][1], own[2][4], own[3][1]], ["Boshlang'ich", 9, "Yangi"]);
});

test("Statistika: KPIs, compare by the same months, donut, table, by-year and conclusions", () => {
  const chain = [
    { ym: "2029-12", astatka: 1000, kirim: 100, chiqim: 50, qoldiq: 1050 },
    { ym: "2030-01", astatka: 1050, kirim: 300, chiqim: 100, qoldiq: 1250 },
    { ym: "2030-02", astatka: 1250, kirim: 50, chiqim: 200, qoldiq: 1100 },
    { ym: "2031-01", astatka: 1100, kirim: 400, chiqim: 120, qoldiq: 1380 },
  ];
  const cats = [{ ym: "2030-01", side: "CHIQIM", category: "Dacha", total: 100 }, { ym: "2031-01", side: "CHIQIM", category: "X/R", total: 90 }, { ym: "2031-01", side: "CHIQIM", category: "Dacha", total: 30 },
    { ym: "2031-01", side: "KIRIM", category: "UCS", total: 400 }];
  const stats = hisobotStats(chain, cats, { year: 2031 });
  assert.deepEqual(stats.kpis.astatka, { value: 1380, ym: "2031-01", start: 1000, pct: 38 });
  assert.deepEqual(stats.kpis.kirim, { value: 400, months: 1, compare: 2030, compareValue: 300, pct: 33 });
  assert.deepEqual([stats.kpis.best, stats.kpis.worst, stats.kpis.growth], [{ ym: "2031-01", delta: 280 }, { ym: "2030-02", delta: -150 }, { count: 3, total: 4 }]);
  assert.deepEqual(stats.donuts.chiqim, [{ category: "X/R", total: 90, pct: 75 }, { category: "Dacha", total: 30, pct: 25 }]);
  assert.deepEqual(stats.table.map(month => month.delta), [280]);
  assert.deepEqual(stats.byYear.chiqim, [{ category: "X/R", totals: [0, 0, 90], change: null }, { category: "Dacha", totals: [0, 100, 30], change: -70 }]);
  assert.deepEqual(stats.insights.map(item => item[2]), ["1k → 1k", "Yanvar", "X/R", "Fevral 2030"]);
  const cut = hisobotStats(chain, cats, { from: "2030-01", to: "2030-02" });
  assert.deepEqual([cut.year, cut.series.length, cut.kpis.astatka.start, cut.kpis.chiqim.compareValue], [2030, 2, 1050, null]);
});
