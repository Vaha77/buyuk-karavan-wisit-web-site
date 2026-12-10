import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./ts-resolve.mjs", import.meta.url);
const { seasonStats } = await import("../lib/seh-kirim/season.ts");
const now = new Date("2026-12-10T07:00:00Z");
const base = { direction: "OUT", family: null, modelSize: null, modelVariant: null, party: null };
const motor = (month, qty, hp, type, unitKind = "AGREGAT") => ({ ...base, month, qty, motorHp: hp, motorType: type, unitKind, name: `${hp}${type}`, normName: `${hp}${type}` });
const other = (month, qty, name, patch = {}) => ({ ...base, month, qty, name, normName: name.toLowerCase(), motorHp: null, motorType: null, unitKind: "KOMPRESSOR", ...patch });

test("Mavsum: years from the first data year to now, cells per month, returns subtract, empty month stays 0", () => {
  const { years, motors } = seasonStats([motor("2024-05", 2, 20, "G"), motor("2026-10", 5, 20, "G"), motor("2026-10", -1, 20, "G"), motor("2025-07", 3, 5, "Z")], now);
  assert.deepEqual(years, [2024, 2025, 2026]);
  const g = motors.find(item => item.key === "20G");
  assert.deepEqual([g.type, g.total, g.yearTotals, g.cells[2][9], g.cells[0][4], g.cells[1][4]], ["G", 6, [2, 0, 4], 4, 2, 0]);
  assert.deepEqual(motors.map(item => item.key), ["20G", "5Z"]); // total desc
  assert.deepEqual(seasonStats([], now).years, [2026]);
  assert.equal(seasonStats([motor("2021-01", 1, 7, "G")], now).years.length, 6); // 5+ years fit
});

test("Mavsum: top season = biggest sum of monthly averages (Qish = Dek/Yan/Fev), top month = biggest average", () => {
  const rows = [motor("2025-12", 4, 10, "Z"), motor("2026-01", 4, 10, "Z"), motor("2026-02", 4, 10, "Z"), motor("2025-07", 9, 10, "Z")];
  const [z] = seasonStats(rows, now).motors;
  assert.deepEqual([z.season[0], z.month], ["Qish", 6]); // Qish 12 > Yoz 9, but Iyul is the single biggest month
});

test("Mavsum: kind filter, parts and IN out, Bitzer va boshqa card", () => {
  const rows = [motor("2026-03", 2, 15, "G"), motor("2026-03", 1, 15, "G", "KOMPRESSOR"), motor("2026-03", 7, 15, "G", "QISM"), { ...motor("2026-03", 9, 15, "G"), direction: "IN" },
    other("2026-01", 3, "Bitzer 4FES"), other("2026-02", -1, "Bitzer 4FES"), other("2026-02", 2, "8 HP", { motorHp: 8, unitKind: "AGREGAT" }), other("2026-02", 1, "Bitzer 2KES", { unitKind: "QISM" })];
  const all = seasonStats(rows, now);
  assert.equal(all.motors[0].total, 3);
  assert.deepEqual(all.other, [{ name: "8 HP", total: 2 }, { name: "Bitzer 4FES", total: 2 }]);
  const agregat = seasonStats(rows, now, "AGREGAT");
  assert.deepEqual([agregat.motors[0].total, agregat.other.map(item => item.name)], [2, ["8 HP"]]);
});

test("season averages: a month the data does not cover yet is left out (data from 2024-05: Jan averages 2025–2026 only)", async () => {
  const { seasonStats } = await import("../lib/seh-kirim/season.ts");
  const row = (month, qty) => ({ month, qty, direction: "OUT", unitKind: "AGREGAT", motorHp: 15, motorType: "G", name: "15g", normName: "15g" });
  // Jan: 2025 = 10, 2026 = 10 → average 10; May: 2024 = 25, 2025–2026 = 0 → 8.3. Dividing Jan by 3 years (6.7) would make May win.
  const [motor] = seasonStats([row("2024-05", 25), row("2025-01", 10), row("2026-01", 10)], new Date("2026-12-10T08:00:00Z")).motors;
  assert.equal(motor.month, 0);
});

test("season: a future-dated row does not break the view; return-only motors get no card", async () => {
  const { seasonStats } = await import("../lib/seh-kirim/season.ts");
  const row = (month, qty, hp = 15) => ({ month, qty, direction: "OUT", unitKind: "AGREGAT", motorHp: hp, motorType: "G", name: `${hp}g`, normName: `${hp}g` });
  const stats = seasonStats([row("2026-03", 4), row("2027-01", 9), row("2026-04", -2, 20)], new Date("2026-12-10T08:00:00Z"));
  assert.deepEqual(stats.years, [2026]);
  assert.deepEqual(stats.motors.map(motor => [motor.key, motor.total]), [["15G", 4]]);
});
