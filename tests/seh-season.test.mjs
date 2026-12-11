import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolve.mjs", import.meta.url);
const { seasonStats, yearChange } = await import("../lib/seh-kirim/season.ts");
const now = new Date("2026-12-10T07:00:00Z");
const span = { first: "2024-05-26" };
const base = { direction: "OUT", family: null, modelSize: null, modelVariant: null, party: null };
const motor = (month, qty, hp, type, unitKind = "AGREGAT") => ({ ...base, month, qty, motorHp: hp, motorType: type, unitKind, name: `${hp}${type}`, normName: `${hp}${type}` });

test("Mavsum: years from the first data year to now; motors only, returns subtract; 5+ years fit", () => {
  const rows = [motor("2024-05", 2, 20, "G"), motor("2026-10", 5, 20, "G"), motor("2026-10", -1, 20, "G"), motor("2025-07", 3, 5, "Z"),
    motor("2026-03", 7, 15, "G", "QISM"), { ...motor("2026-03", 4, null, null), name: "Bitzer", normName: "bitzer" }];
  const { years, yearRows, motors } = seasonStats(rows, now, span);
  assert.deepEqual(years, [2024, 2025, 2026]);
  assert.deepEqual(yearRows.map(row => [row.year, row.total, row.G, row.Z]), [[2024, 2, 2, 0], [2025, 3, 0, 3], [2026, 4, 4, 0]]);
  assert.deepEqual(motors.map(item => [item.key, item.totals, item.total]), [["20G", [2, 0, 4], 6], ["5Z", [0, 3, 0], 3]]);
  assert.deepEqual(seasonStats([], now).years, [2026]);
  assert.equal(seasonStats([motor("2021-01", 1, 7, "G")], now).years.length, 6);
});

test("Mavsum: a month without data is null (not drawn); a future-dated row is skipped", () => {
  const { months, years, motors } = seasonStats([motor("2026-03", 4, 15, "G"), motor("2026-05", 2, 15, "G"), motor("2027-01", 9, 15, "G")], now);
  assert.deepEqual(years, [2026]);
  assert.deepEqual(months[0].slice(0, 6), [null, null, 4, null, 2, null]);
  assert.equal(motors[0].total, 6);
});

test("Mavsum: seasons — Qish = Dek + Yan + Fev of the same year; Z apart; no data → null", () => {
  const rows = [motor("2025-01", 1, 10, "G"), motor("2025-02", 2, 10, "Z"), motor("2025-12", 4, 10, "G"), motor("2026-01", 8, 10, "G"), motor("2025-07", 5, 10, "Z")];
  const { seasons, seasonsZ } = seasonStats(rows, now);
  assert.deepEqual(seasons, [[7, 8], [null, null], [5, null], [null, null]]); // [Qish, Bahor, Yoz, Kuz] × [2025, 2026]
  assert.deepEqual(seasonsZ[0], [2, null]);
});

test("Mavsum: change % current vs previous year, 'yangi' when the previous is 0", () => {
  assert.deepEqual([yearChange(167, 143), yearChange(74, 128), yearChange(66, 18), yearChange(72, 72), yearChange(2, 0), yearChange(0, 0), yearChange(2, 0, 5)], [17, -42, 267, 0, "yangi", 0, 0]);
  const { motors } = seasonStats([motor("2025-03", 2, 6, "G"), motor("2026-03", 3, 6, "G"), motor("2026-04", 1, 4, "G")], now);
  assert.deepEqual(motors.map(item => [item.key, item.change]), [["6G", 50], ["4G", "yangi"]]);
});

test("Mavsum: period text, first-year months count, the unfinished current month", () => {
  const { yearRows, partial } = seasonStats([motor("2024-05", 1, 5, "G"), motor("2026-12", 1, 5, "G")], now, span);
  assert.deepEqual(yearRows.map(row => [row.period, row.months]), [["26 may – dekabr", 7], ["to‘liq yil", null], ["10 dekabrgacha", null]]);
  assert.deepEqual(partial, { month: 11, day: 10 });
  assert.equal(seasonStats([motor("2026-02", 1, 5, "G")], now, { first: "2026-02-03" }).yearRows[0].period, "3 fevral – 10 dekabr");
});

test("Mavsum: an Excel-import name «BR15G xavo» counts as a 15G motor (classifyUnit → unitKind AGREGAT)", async () => {
  const { classifyUnit } = await import("../lib/seh-kirim/core.ts");
  const row = { ...base, month: "2024-07", qty: 3, name: "BR15G xavo", normName: "br15gxavo", ...classifyUnit("BR15G xavo") };
  assert.deepEqual(seasonStats([row], now, span).motors.map(item => [item.key, item.total]), [["15G", 3]]);
});
