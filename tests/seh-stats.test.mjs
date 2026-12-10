import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolve.mjs", import.meta.url);
const stats = await import("../lib/seh-kirim/stats.ts");
const now = new Date("2026-12-10T07:00:00Z");
const iso = date => date?.toISOString() ?? null;
const base = { name: "x", normName: "x", direction: "OUT", motorHp: null, motorType: null, unitKind: "QISM", family: null, modelSize: null, modelVariant: null, party: null };
const row = (month, qty, patch) => ({ ...base, month, qty, ...patch });
const motor = (month, qty, hp, type, unitKind = "AGREGAT") => row(month, qty, { motorHp: hp, motorType: type, unitKind, name: `${hp}${type}`, normName: `${hp}${type}` });

test("period: Tashkent month bounds, 6 oy / yil / barchasi / oydan–oygacha", () => {
  assert.equal(stats.monthOf(new Date("2026-11-30T19:30:00Z")), "2026-12"); // 00:30 on 1 Dec in Tashkent
  let range = stats.statsPeriod({ period: "month" }, now);
  assert.deepEqual([range.period, iso(range.from), iso(range.to), iso(range.prevFrom), range.first, range.last], ["month", "2026-11-30T19:00:00.000Z", "2026-12-31T19:00:00.000Z", "2026-10-31T19:00:00.000Z", "2026-12", "2026-12"]);
  range = stats.statsPeriod({ period: "6m" }, now);
  assert.deepEqual([range.first, range.last, range.prevMonths[0], range.prevMonths.length], ["2026-07", "2026-12", "2026-01", 6]);
  range = stats.statsPeriod({ period: "year" }, new Date("2026-03-01T00:00:00Z"));
  assert.deepEqual([range.first, range.last, iso(range.to)], ["2026-01", "2026-03", "2026-12-31T19:00:00.000Z"]); // future months not shown
  range = stats.statsPeriod({ period: "all" }, now);
  assert.deepEqual([range.from, range.prevFrom, range.last], [null, null, "2026-12"]);
  range = stats.statsPeriod({ from: "2026-06", to: "2025-07" }, now); // reversed → swapped
  assert.deepEqual([range.period, range.first, range.last, iso(range.prevFrom), range.prevMonths.length], ["range", "2025-07", "2026-06", "2024-06-30T19:00:00.000Z", 12]);
  assert.equal(stats.statsPeriod({ period: "bogus", from: "2026-13" }, now).period, "month");
  range = stats.statsPeriod({ from: "2019-01", to: "2026-12" }, now); // clamped: at most 36 months, never before 2024-01
  assert.deepEqual([range.first, range.last], ["2024-01", "2026-12"]);
  range = stats.statsPeriod({ from: "2020-01", to: "2021-05" }, now);
  assert.deepEqual([range.first, range.last], ["2024-01", "2024-01"]);
  assert.deepEqual(stats.monthsBetween("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.equal(stats.monthLabel("2025-07"), "Iyul 25");
});

test("Seh motors: returns subtract, parts out, HP then G/Z, TOP-3 per month, kind filter, Bitzer / Boshqa HP", () => {
  const months = ["2026-11", "2026-12"];
  const rows = [
    motor("2026-11", 3, 20, "G"), motor("2026-11", 1, 20, "G", "KOMPRESSOR"), motor("2026-11", 2, 3, "Z"), motor("2026-11", 1, 3, "G"),
    motor("2026-12", 4, 20, "Z"), motor("2026-12", -1, 20, "Z"), // a return
    motor("2026-12", 5, 20, "G", "QISM"), // a part named like a motor
    motor("2026-12", 2, 20, "G", "AGREGAT"), row("2026-12", 9, { direction: "IN", motorHp: 20, motorType: "G", unitKind: "AGREGAT" }),
    row("2026-11", 2, { name: "Bitzer 4GE23", normName: "bitzer4ge23", unitKind: "KOMPRESSOR" }), row("2026-12", 1, { name: "Bitzer 4ge23", normName: "bitzer4ge23", unitKind: "AGREGAT" }),
    row("2026-11", 1, { unitKind: "AGREGAT", motorHp: 5 }),
    motor("2025-01", 50, 7, "G"), // outside the months
  ];
  const seh = stats.sehMotorStats(rows, months);
  assert.deepEqual(seh.heat.map(line => [line.key, line.cells, line.total]), [["3G", [1, 0], 1], ["3Z", [2, 0], 2], ["20G", [4, 2], 6], ["20Z", [0, 3], 3]]);
  assert.deepEqual([seh.total, seh.G, seh.Z, seh.top.key], [12, 7, 5, "20G"]);
  assert.deepEqual(seh.bars, [{ hp: 3, G: 1, Z: 2 }, { hp: 20, G: 6, Z: 3 }]);
  assert.deepEqual(seh.monthly[0], { month: "2026-11", top: [{ label: "20G", qty: 4 }, { label: "3Z", qty: 2 }, { label: "3G", qty: 1 }], G: 5, Z: 2, total: 7 });
  assert.deepEqual(seh.plusMinus, { G: [5, 2], Z: [2, 3] });
  assert.deepEqual(seh.jami.cells, [7, 5]);
  assert.deepEqual(seh.bitzer.map(line => [line.label, line.total]), [["Bitzer 4GE23", 3]]);
  assert.deepEqual(seh.otherHp.map(line => [line.label, line.total]), [["Boshqa 5 HP", 1]]);
  const kompressor = stats.sehMotorStats(rows, months, "KOMPRESSOR");
  assert.deepEqual([kompressor.total, kompressor.bitzer[0].total], [1, 2]);
});

test("Kimga ko‘p sotildi: TOP-5 by qty then $, case merged, no-buyer rows skipped", () => {
  const rows = [["Anvar", 2, 200], ["anvar", 1, 100], ["Bek", 3, 90], ["C", 1, 5], ["D", 1, 4], ["E", 1, 3], ["F", 1, 2], [null, 9, 900], ["", 9, 900]]
    .map(([buyer, qty, sum]) => row("2026-12", qty, { buyer, sum }));
  assert.deepEqual(stats.topBuyers(rows), [{ buyer: "Anvar", qty: 3, sum: 300 }, { buyer: "Bek", qty: 3, sum: 90 }, { buyer: "C", qty: 1, sum: 5 }, { buyer: "D", qty: 1, sum: 4 }, { buyer: "E", qty: 1, sum: 3 }]);
  assert.deepEqual(stats.topBuyers([row("2026-12", 1)]), []);
  assert.deepEqual(stats.toStatRows([{ ...base, docDate: new Date("2026-12-01T00:00:00Z"), qty: "2", isReturn: false, buyer: "Anvar", kirimSum: "12.5" }])[0].sum, 12.5);
});

test("Kimga ko‘p sotildi: historical and unpriced rows count ($0); separate Mijoz / Soni / Summa cells; Excel sheet; loadStats has no kirim/price/historical filter", async () => {
  const rows = stats.toStatRows([
    { ...base, docDate: new Date("2026-12-01T00:00:00Z"), qty: "2", isReturn: false, buyer: "Adhamboy aka 2777", kirimSum: null },
    { ...base, docDate: new Date("2026-12-02T00:00:00Z"), qty: "1", isReturn: false, buyer: "Adhamboy aka 2777", kirimSum: "40" },
  ]);
  assert.deepEqual(stats.topBuyers(rows), [{ buyer: "Adhamboy aka 2777", qty: 3, sum: 40 }]);
  assert.equal(stats.topBuyers(Array.from({ length: 7 }, (_, at) => row("2026-12", 1, { buyer: `B${at}` })), Infinity).length, 7);
  let where;
  await stats.loadStats({ sehItem: { findMany: async query => { where ??= query.where; return []; } } }, "SEH", stats.statsPeriod({ period: "all" }, now));
  assert.deepEqual(Object.keys(where).sort(), ["OR", "counted", "message", "source"]);
  const { readFile } = await import("node:fs/promises"), read = file => readFile(new URL(`../app/admin/(protected)/seh-kirim/${file}`, import.meta.url), "utf8");
  assert.match(await read("stats.tsx"), /<th>Mijoz<\/th><th className="r">Soni<\/th><th className="r">Summa<\/th>[\s\S]*<td className="st-who">\{item\.buyer\}<\/td><td className="r">\{formatCount\(item\.qty\)\} ta<\/td><td className="r">\{usd\(item\.sum\)\}<\/td>/);
  assert.match(await read("stats-export/route.ts"), /sheet\("Kimga sotildi", [^,]+, \["Mijoz", "Soni", "Summa"\], topBuyers\(rows, Infinity\)/);
});

test("UCS: families, A/T merged (variant filter), kimga, other, UCS'ga kelgan", () => {
  const months = ["2026-11", "2026-12"];
  const ucs = (month, qty, family, size, variant, party) => row(month, qty, { family, modelSize: size, modelVariant: variant, party });
  const rows = [
    ucs("2026-11", 2, "DD", 100, "A", "DOKON"), ucs("2026-11", 1, "DD", 100, null, "ADHAM"), ucs("2026-12", 3, "DJ", 115, "T", "DOKON"),
    ucs("2026-12", 1, "FNV", 280, null, null), ucs("2026-12", -1, "DD", 100, "A", "DOKON"), ucs("2026-12", 4, "DD", 60, "A", "SEH"),
    row("2026-12", 10, { name: "Ventilyator 500", normName: "ventilyator500" }),
    row("2026-11", 6, { direction: "IN", name: "10G", normName: "10g" }), row("2026-12", 2, { direction: "IN", name: "10g", normName: "10g" }),
  ];
  const result = stats.ucsStats(rows, months);
  assert.deepEqual(result.families, { DD: 6, DJ: 3, FN: 0, FNV: 1 });
  assert.equal(result.total, 10);
  assert.deepEqual(result.monthly.map(line => line.cells), [[3, 3], [0, 3], [0, 0], [0, 1]]);
  assert.deepEqual(result.heat.map(line => [line.key, line.total]), [["DD 60", 4], ["DD 100", 2], ["DJ 115", 3], ["FNV 280", 1]]);
  assert.deepEqual(result.top.map(line => line.key), ["DD 60", "DJ 115", "DD 100", "FNV 280"]);
  assert.deepEqual(result.parties.map(line => [line.label, line.total]), [["Do‘kon", 4], ["Adham aka", 1], ["Seh", 4], ["Noma’lum", 1]]);
  assert.deepEqual(result.withVariant.map(line => line.key), ["DD 60 A", "DD 100", "DD 100 A", "DJ 115 T", "FNV 280"]);
  assert.deepEqual(result.other.map(line => [line.label, line.total]), [["Ventilyator 500", 10]]);
  assert.deepEqual(result.came.map(line => [line.label, line.cells, line.total]), [["10G", [6, 2], 8]]);
  assert.deepEqual(stats.ucsStats(rows, months, "T").heat.map(line => line.key), ["DJ 115"]);
});

test("sample workbooks (Claude outputs, aggregates only): the 20G and DD monthly columns add up to 258 and 157", () => {
  const months = stats.monthsBetween("2025-07", "2026-12");
  // "Seh_motor_statistika_2025-2026.xlsx" → Motorlar — oylik → 20G; "UCS_statistika_2025-2026.xlsx" → Turlar bo'yicha → DD.
  const g20 = [17, 13, 9, 32, 14, 6, 5, 4, 11, 19, 18, 38, 8, 24, 10, 11, 13, 6], dd = [15, 4, 1, 30, 17, 5, 5, 7, 9, 7, 5, 6, 0, 9, 6, 15, 11, 5];
  const seh = stats.sehMotorStats(months.flatMap((month, at) => [motor(month, g20[at] + 1, 20, "G"), motor(month, -1, 20, "G")]), months);
  assert.equal(seh.top.total, 258);
  assert.equal(seh.monthly[3].top[0].label, "20G");
  const ucs = stats.ucsStats(months.map((month, at) => row(month, dd[at], { family: "DD", modelSize: 100, party: "DOKON" })), months);
  assert.equal(ucs.families.DD, 157);
});

test("loadStats: counted only, void messages out, Seh only OUT, previous span, Barchasi starts at the first month with data", async () => {
  const calls = [];
  const db = { sehItem: { findMany: async args => { calls.push(args); return [{ ...base, docDate: new Date("2026-02-14T10:00:00Z"), qty: "2", isReturn: true }]; } } };
  const result = await stats.loadStats(db, "SEH", stats.statsPeriod({ period: "3m" }, now));
  assert.equal(calls.length, 2);
  assert.deepEqual({ ...calls[0].where, docDate: undefined }, { source: "SEH", counted: true, message: { void: false }, OR: [{ direction: "OUT" }, { isReturn: true }], docDate: undefined });
  assert.equal(iso(calls[1].where.docDate.gte), "2026-06-30T19:00:00.000Z");
  assert.deepEqual([result.months, result.rows[0].qty, result.rows[0].month], [["2026-10", "2026-11", "2026-12"], -2, "2026-02"]);
  calls.length = 0;
  const all = await stats.loadStats(db, "UCS", stats.statsPeriod({ period: "all" }, now));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].where.direction, undefined);
  assert.equal(calls[0].where.OR, undefined);
  // Seh: a return ("Tohir akadan qaytarib oldim" → stored IN) counts as minus OUT in the motor stats.
  const back = await stats.loadStats({ sehItem: { findMany: async () => [{ ...base, direction: "IN", motorHp: 10, motorType: "G", unitKind: "KOMPRESSOR", docDate: new Date("2026-12-05T10:00:00Z"), qty: "1", isReturn: true }] } }, "SEH", stats.statsPeriod({ period: "month" }, now));
  assert.deepEqual([back.rows[0].direction, back.rows[0].qty, stats.sehMotorStats(back.rows, back.months).G], ["OUT", -1, -1]);
  assert.equal(calls[0].where.docDate, undefined);
  assert.deepEqual([all.months[0], all.months.length], ["2026-02", 11]);
});
