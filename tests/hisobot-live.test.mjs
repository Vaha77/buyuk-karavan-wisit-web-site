import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync } from "node:fs";

register("./ts-resolve.mjs", import.meta.url);
const live = await import("../lib/hisobot/live.ts");
const kassa = await import("../lib/hisobot/kassa.ts");
const { monthChain } = await import("../lib/hisobot/core.ts");

// Invented data only. Tashkent dates: 03.12.2030 10:00 = 05:00Z.
const day = (d, m, y = 2030, h = 5) => new Date(Date.UTC(y, m - 1, d, h));
const months = [{ ym: "2030-11", closed: true }, { ym: "2030-12", closed: false }];
const item = (extra = {}) => ({ id: "i1", source: "SEH", docDate: day(3, 12), name: "Br+20g uzi", qty: 2, kirimAt: day(15, 12), kirimPrice: 905, direction: "OUT", void: false, ...extra });
const rowOf = (plan, id = "r1") => ({ id, ym: plan.ym, ...plan.fields });

test("Seh sync: kirim with a price → a row on the group date; not kirim'd / void / IN / no price / historical → nothing", () => {
  const plan = live.planSehRow(item(), null, months);
  assert.equal(plan.op, "create");
  assert.equal(plan.ym, "2030-12");
  assert.equal(plan.movedFrom, null);
  assert.deepEqual(plan.fields, { dateText: "03.12.30", name: "Br+20g uzi", qty: 2, price: 905, total: 1810 });
  for (const extra of [{ kirimAt: null }, { kirimPrice: null }, { void: true }, { direction: "IN" }, { historical: true }]) assert.deepEqual(live.planSehRow(item(extra), null, months), { op: "none" });
  // A kirim made before the first live month is already in the imported Excel.
  assert.deepEqual(live.planSehRow(item({ docDate: day(3, 11, 2026), kirimAt: day(20, 11, 2026) }), null, [{ ym: "2026-11", closed: true }, { ym: "2026-12", closed: false }]), { op: "none" });
});

test("Seh sync: Chiqim qildim → a CHIQIM row (group date, source note); Ikromjonniki / filter → nothing; cancel → deleted", () => {
  const plan = live.planSehRow(item({ direction: "IN", kind: "CHIQIM", source: "UCS", qty: 2, kirimPrice: 1195 }), null, months);
  assert.deepEqual([plan.op, plan.side, plan.ym], ["create", "CHIQIM", "2030-12"]);
  assert.deepEqual(plan.fields, { dateText: "03.12.30", name: "Br+20g uzi", qty: 2, price: 1195, total: 2390, note: "UCS → Эшобод" });
  for (const kind of ["HIDDEN", "FILTER", null]) assert.deepEqual(live.planSehRow(item({ direction: "IN", kind }), null, months), { op: "none" });
  assert.equal(live.planSehRow(item({ direction: "IN", kind: "CHIQIM", historical: true }), null, months).op, "none");
  assert.equal(live.planSehRow(item({ direction: "IN", kind: "CHIQIM", kirimAt: null, kirimPrice: null }), rowOf(plan), months).op, "delete");
  assert.equal(live.planSehRow(item(), null, months).side, "KIRIM");
});

test("Seh sync: price / qty change updates the row, the same values do nothing, a cancel or void deletes it", () => {
  const row = rowOf(live.planSehRow(item(), null, months));
  assert.deepEqual(live.planSehRow(item(), row, months), { op: "none" });
  const changed = live.planSehRow(item({ kirimPrice: 880 }), row, months);
  assert.equal(changed.op, "update");
  assert.deepEqual(changed.fields, { dateText: "03.12.30", name: "Br+20g uzi", qty: 2, price: 880, total: 1760 });
  assert.equal(live.planSehRow(item({ qty: 3 }), row, months).fields.total, 2715);
  assert.equal(live.planSehRow(item({ kirimAt: null, kirimPrice: null }), row, months).op, "delete");
  assert.equal(live.planSehRow(item({ void: true }), row, months).op, "delete");
  assert.equal(live.planSehRow(null, row, months).op, "delete");
  // A row in a closed month still follows a price change (amounts may change there).
  assert.equal(live.planSehRow(item({ kirimPrice: 1 }), { ...row, ym: "2030-11" }, [{ ym: "2030-11", closed: true }]).op, "update");
});

test("Seh sync: a group date in a closed month → the first open month after it, the group date and movedFrom kept", () => {
  const plan = live.planSehRow(item({ docDate: day(28, 11) }), null, months);
  assert.equal(plan.ym, "2030-12");
  assert.equal(plan.movedFrom, "2030-11");
  assert.equal(plan.fields.dateText, "28.11.30");
  assert.equal(live.targetMonth("2030-11", [{ ym: "2030-11", closed: true }, { ym: "2030-12", closed: true }, { ym: "2031-01", closed: false }]), "2031-01");
  assert.equal(live.targetMonth("2030-11", [{ ym: "2030-11", closed: true }]), null); // the caller opens one first
  assert.equal(live.targetMonth("2031-01", months), "2031-01"); // after the latest: created
  assert.equal(live.dateText(new Date(Date.UTC(2030, 11, 31, 20))), "01.01.31"); // 01:00 Tashkent is the next day
});

test("Group order: day, then the message, then the line; layoutSection puts them right after their header", () => {
  const items = [
    { id: "c", docDate: day(5, 12), tgMessageId: 10n }, { id: "b", docDate: day(1, 12, 2030, 18), tgMessageId: 12n },
    { id: "a2", docDate: day(1, 12), tgMessageId: 9n }, { id: "a1", docDate: day(1, 12), tgMessageId: 9n },
  ];
  assert.deepEqual(live.sortGroup(items).map(entry => entry.id), ["a1", "a2", "b", "c"]);
  const rows = [
    { id: "ast", isSection: false, name: "ASTATKA" }, { id: "h1", isSection: true, name: "Ikromjon" }, { id: "s2", isSection: false, name: "x" },
    { id: "m1", isSection: false, name: "manual" }, { id: "h2", isSection: true, name: "Dilshod UCS" }, { id: "u1", isSection: false, name: "y" }, { id: "s1", isSection: false, name: "z" },
  ];
  assert.ok(live.isSehHeader("SEH", rows[1]) && live.isSehHeader("UCS", rows[4]) && !live.isSehHeader("UCS", rows[1]));
  assert.deepEqual(live.layoutSection(rows, row => live.isSehHeader("SEH", row), ["s1", "s2"], "start").map(row => row.id), ["ast", "h1", "s1", "s2", "m1", "h2", "u1"]);
  const withNew = [...rows, { id: "new", isSection: false, name: "kassa" }];
  assert.deepEqual(live.layoutSection(withNew, live.isNamedHeader("IKROMJON"), ["new"], "end").map(row => row.id), ["ast", "h1", "s2", "m1", "new", "h2", "u1", "s1"]);
  assert.equal(live.layoutSection(rows, live.isNamedHeader("Reklama"), [], "end"), null);
});

test("Close: every kassa chiqim decided, transferred and unchanged, the month before closed", () => {
  const ok = live.canClose({ closed: false, previousOpen: false, kassa: [{ status: "transferred" }, { status: "excluded" }] });
  assert.deepEqual(ok, { ok: true, reasons: [] });
  const bad = live.canClose({ closed: false, previousOpen: true, kassa: [{ status: "pending" }, { status: "pending" }, { status: "included" }, { status: "changed" }, { status: "deleted" }] });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.reasons, ["Oldingi oy hali yopilmagan", "2 ta kassa chiqimi ko‘rilmagan", "1 ta kassa chiqimi hisobotga o‘tkazilmagan", "2 ta kassa yozuvi o‘tkazilgandan keyin o‘zgargan — qayta tasdiqlang"]);
  assert.equal(live.canClose({ closed: true, previousOpen: false, kassa: [] }).ok, false);
});

test("Months: the current month opens after the import; closing the last one opens the next; the chain carries the qoldiq", () => {
  assert.deepEqual(live.monthsToOpen([], "2026-12"), []);
  assert.deepEqual(live.monthsToOpen([{ ym: "2026-10", closed: true }, { ym: "2026-11", closed: true }], "2026-12"), ["2026-12"]);
  assert.deepEqual(live.monthsToOpen([{ ym: "2026-11", closed: true }, { ym: "2026-12", closed: false }], "2026-12"), []);
  assert.deepEqual(live.monthsToOpen([{ ym: "2026-11", closed: true }, { ym: "2026-12", closed: true }], "2026-12"), ["2027-01"]);
  assert.deepEqual(live.monthsToOpen([{ ym: "2026-11", closed: true }, { ym: "2026-12", closed: false }], "2027-02"), ["2027-01", "2027-02"]);
  assert.deepEqual(live.monthsToOpen([{ ym: "2026-09", closed: true }], "2026-12"), ["2026-12"]); // never an empty pre-live month
  const chain = monthChain([
    { ym: "2026-11", rows: [{ side: "KIRIM", position: 3, total: 1000, isAstatka: true }, { side: "CHIQIM", position: 3, total: 100 }] },
    { ym: "2026-12", rows: [{ side: "KIRIM", position: 4, total: 1810 }, { side: "CHIQIM", position: 3, total: 447 }] },
    { ym: "2027-01", rows: [] },
  ]);
  assert.deepEqual(chain.map(month => [month.astatka, month.qoldiq]), [[1000, 900], [900, 2263], [2263, 2263]]);
});

test("Kassa: so'm ÷ month rate rounded to whole $, $ entries as is, the Excel text, merge with one rounding", () => {
  assert.equal(kassa.toUsd(22_760_000, "UZS", 11_850), 1921);
  assert.equal(kassa.toUsd(5_300_000, "UZS", 11_850), 447);
  assert.equal(kassa.toUsd(150.5, "USD", 11_850), 150.5);
  assert.equal(kassa.toUsd(1000, "UZS", null), null);
  assert.equal(kassa.defaultText({ note: " Nozim aka oylik ", amount: 5_300_000, currency: "UZS" }), "Nozim aka oylik 5,300,000");
  assert.equal(kassa.defaultText({ note: "Target uchun", amount: 150, currency: "USD" }), "Target uchun");
  const small = [200_000, 145_000, 300_000, 100_000, 250_000, 150_000, 100_000].map(amount => ({ amount, currency: "UZS" }));
  assert.deepEqual(kassa.merge("Do'kon mayda xarajat", small, 11_850), { soum: 1_245_000, usd: 105, text: "Do'kon mayda xarajat 7 ta 1,245,000" });
  assert.deepEqual(kassa.merge("Aralash", [{ amount: 1_185_000, currency: "UZS" }, { amount: 20, currency: "USD" }, { amount: 999, currency: "UZS", usdOverride: 7 }], 11_850), { soum: 1_185_999, usd: 127, text: "Aralash 3 ta 1,185,999" });
});

test("Kassa views: rules auto-apply, links win, transferred / changed / deleted; duplicates never transfer twice", () => {
  const at = day(5, 12), entries = [
    { id: "e1", amount: 5_300_000, currency: "UZS", note: "Nozim aka oylik", categoryId: "oylik", occurredAt: at, updatedAt: at },
    { id: "e2", amount: 3_000_000, currency: "UZS", note: "Uyga ro'zg'or", categoryId: "shaxsiy", occurredAt: at, updatedAt: at },
    { id: "e3", amount: 5000, currency: "USD", note: "Bossmilk kafega", categoryId: "boshqa", occurredAt: at, updatedAt: at },
    { id: "e4", amount: 380_000, currency: "UZS", note: "Azot", categoryId: "seh", occurredAt: at, updatedAt: at },
    { id: "e5", amount: 100, currency: "USD", note: "Target", categoryId: "reklama", occurredAt: at, updatedAt: at },
  ];
  const link = (kassaEntryId, extra) => ({ kassaEntryId, include: true, section: null, text: null, usdOverride: null, rowId: null, auto: false, snapshot: null, ...extra });
  const links = [
    link("e3", { include: false }),
    link("e4", { rowId: "row4", snapshot: kassa.snapshotOf(entries[3]) }),
    link("e5", { rowId: "row5", snapshot: kassa.snapshotOf({ ...entries[4], amount: 90 }), usdOverride: 95 }),
    link("gone", { rowId: "row9", text: "Eski yozuv", snapshot: { amount: 1, currency: "USD", updatedAt: at.toISOString() } }),
  ];
  const rules = [{ categoryId: "oylik", include: true, section: "Xodimlar oylik" }, { categoryId: "shaxsiy", include: false, section: null }];
  const views = kassa.kassaViews(entries, links, rules, 11_850);
  const by = Object.fromEntries(views.map(view => [view.entryId, view]));
  assert.deepEqual([by.e1.status, by.e1.auto, by.e1.section, by.e1.usd, by.e1.text], ["included", true, "Xodimlar oylik", 447, "Nozim aka oylik 5,300,000"]);
  assert.deepEqual([by.e2.status, by.e2.auto], ["excluded", true]);
  assert.deepEqual([by.e3.status, by.e3.auto], ["excluded", false]);
  assert.equal(by.e4.status, "transferred");
  assert.deepEqual([by.e5.status, by.e5.usd], ["changed", 95]);
  assert.equal(by.gone.status, "deleted");
  assert.equal(kassa.kassaViews([entries[0]], [], [], 11_850)[0].status, "pending");
  assert.equal(kassa.isChanged(kassa.snapshotOf(entries[0]), entries[0]), false);
  assert.equal(kassa.isChanged(kassa.snapshotOf(entries[0]), { ...entries[0], currency: "USD" }), true);
  assert.equal(kassa.isChanged(kassa.snapshotOf(entries[0]), { ...entries[0], updatedAt: day(6, 12) }), true);
  assert.equal(kassa.isChanged(kassa.snapshotOf(entries[0]), { ...entries[0], deleted: true }), true);
  assert.equal(kassa.isChanged(kassa.snapshotOf(entries[0]), null), true);
  // Only "included" entries, each once: e1 twice → the second dropped; e2 (no), e4 (already transferred), x (unknown) skipped.
  const picked = kassa.pickTransfer([{ entryIds: ["e1", "e2"], section: "A" }, { entryIds: ["e1", "e4", "x"], section: "B" }], views);
  assert.deepEqual(picked.groups, [{ entryIds: ["e1"], section: "A" }]);
  assert.deepEqual(picked.skipped.sort(), ["e1", "e2", "e4", "x"]);
});

test("Naqd chiqim: Hisobotga → written at once; qaytarish / Meniki emas drop the row; a section change moves it; never twice; backfill + rule auto", () => {
  const at = day(10, 12), entry = (id, categoryId) => ({ id, amount: 3_300_000, currency: "UZS", note: "paddon", categoryId, occurredAt: at, updatedAt: at });
  const entries = [entry("p", "tovar"), entry("yes", "tovar"), entry("rule", "xarid"), entry("in", "tovar")];
  const links = [{ kassaEntryId: "yes", include: true, section: null, text: null, usdOverride: null, rowId: null, auto: false, snapshot: null },
    { kassaEntryId: "in", include: true, section: "Xarajat", text: null, usdOverride: null, rowId: "r1", auto: false, snapshot: kassa.snapshotOf(entries[3]) }];
  const views = kassa.kassaViews(entries, links, [{ categoryId: "xarid", include: true, section: null }], 12_029), by = Object.fromEntries(views.map(view => [view.entryId, view]));
  // "✓ Hisobotga" on a waiting entry: the row is written now, under the default section.
  assert.deepEqual(kassa.naqdStep(by.p, { include: true }), { include: true, section: kassa.NAQD_SECTION, drop: false, write: true });
  // Written: the same section again does nothing (never twice); another one moves it; ↺ / Meniki emas drop it.
  assert.deepEqual(kassa.naqdStep(by.in, { include: true, section: "Xarajat" }), { include: true, section: "Xarajat", drop: false, write: false });
  assert.deepEqual(kassa.naqdStep(by.in, { include: true, section: "Ikromjonga" }), { include: true, section: "Ikromjonga", drop: true, write: true });
  assert.deepEqual(kassa.naqdStep(by.in, { include: null }), { include: null, section: null, drop: true, write: false });
  assert.deepEqual(kassa.naqdStep(by.in, { include: false }), { include: false, section: null, drop: true, write: false });
  // Backfill: "Ha" by hand before the tab + a category rule (auto) → written on load; waiting / written ones are not.
  assert.deepEqual(kassa.naqdToWrite(views), [{ entryIds: ["yes"], section: kassa.NAQD_SECTION }, { entryIds: ["rule"], section: kassa.NAQD_SECTION }]);
  assert.equal(by.rule.auto, true);
  assert.equal(by.p.status, "pending"); // blocks the month close (canClose) until decided
});

test("Oy yopish: holders, days waiting, pending value", () => {
  const list = [
    { source: "SEH", receiver: "Adham aka", status: "SAVOL", qty: 1 }, { source: "SEH", receiver: null, status: "JAVOB_YOQ", qty: 2 },
    { source: "SEH", receiver: "skladchi", status: "SAVOL", qty: 1 }, { source: "SEH", receiver: "Azizbek", status: "QAYTARILDI", qty: 2 },
    { source: "SEH", receiver: null, status: "TOPILMADI", qty: 1 }, { source: "UCS", receiver: "Склад", status: null, qty: 3 },
  ];
  assert.deepEqual(live.holders(list), [
    { holder: "Ikromjon (seh)", count: 2, qty: 4 }, { holder: "Skladchilar", count: 2, qty: 4 }, { holder: "Adham aka", count: 1, qty: 1 }, { holder: "Noma’lum", count: 1, qty: 1 },
  ]);
  assert.equal(live.daysSince(day(11, 12), day(20, 12, 2030, 4)), 8);
  assert.deepEqual(live.pendingValue([{ qty: 2, knownPrice: 905 }, { qty: 1, knownPrice: null }, { qty: 3, knownPrice: 625.5 }]), { value: 3686.5, priced: 2, count: 3 });
});

test("Boss view: only sana, nomi, dona, narx, jami and the section flag", () => {
  const row = { id: "r", side: "KIRIM", dateText: "03.12.30", name: "Br+20g uzi", qty: 1, price: 905, total: 905, isSection: false, note: "izoh", buyer: "Ali", source: "SEH", kirimAt: day(15, 12), groupDate: day(3, 12), late: true, movedFrom: "2030-11", lastEdit: { oldTotal: 1, newTotal: 2 }, category: "x" };
  assert.deepEqual(live.bossRow(row), { dateText: "03.12.30", name: "Br+20g uzi", qty: 1, price: 905, total: 905, isSection: false });
  for (const hidden of ["buyer", "source", "kirimAt", "late", "movedFrom", "lastEdit", "note", "groupDate"]) assert.equal(hidden in live.bossRow(row), false);
});
test("Bo'limlar: seed (Naqd, Yo'lkira, this month, top 10, avto) merged by name; archive / new / rename; yolkira default; empty header hidden", () => {
  const rows = [["2030-10", "Bositxon Aka", 2], ["2030-11", "bositxon aka.", 1], ["2030-11", "Ijara", 3], ["2030-12", "Bositxon  aka", 0], ["2030-12", "Yangi", 0], ["2030-12", "Yolkiralar", 0]]
    .flatMap(([ym, name, n]) => [{ ym, isSection: true, name }, ...Array.from({ length: n }, () => ({ ym, isSection: false, name: "x" }))]);
  const { seed, used } = kassa.sectionSeed(rows, "2030-12", "CHIQIM");
  assert.deepEqual(seed, [kassa.NAQD_SECTION, kassa.YOLKIRA, "Bositxon Aka", "Yangi", "Ijara", ...kassa.FIXED_SECTIONS.CHIQIM.slice(1)]);
  assert.equal(used.get(kassa.sectionKey("bositxon aka")), 3);
  assert.equal(kassa.sectionKey("Yo'lkira 362,53$"), kassa.sectionKey("Yolkiralar"));
  // archived → not in the select; the current value of an old row is kept, in the list's spelling when the same name
  const active = [kassa.NAQD_SECTION, "Yo'lkira", "Ijara"];
  assert.deepEqual(kassa.sectionOptions(active, "yo‘lkiralar."), { names: active, value: "Yo'lkira" });
  assert.deepEqual(kassa.sectionOptions(active, "Eski"), { names: [...active, "Eski"], value: "Eski" });
  // "+ Yangi bo'lim…": a new name is added (tidy), the same name (archived too) is reused
  const list = [{ id: "a", name: "Yo'lkira" }];
  assert.deepEqual(kassa.sectionAdd(list, "  Dacha   xarajat. "), { id: null, name: "Dacha xarajat" });
  assert.deepEqual(kassa.sectionAdd(list, "YOLKIRALAR"), { id: "a", name: "Yo'lkira" });
  // ✎ rename: open months only
  assert.deepEqual(kassa.renameTargets([{ id: "open", name: "Yolkiralar", closed: false }, { id: "shut", name: "Yo'lkira", closed: true }, { id: "x", name: "Ijara", closed: false }, { id: "n", name: null, closed: false }], "Yo'lkira"), ["open"]);
  assert.equal(kassa.sectionKey(" Bositxon   AKA.. "), kassa.sectionKey("bositxon aka"));
  assert.equal(kassa.naqdDefault({ section: null, note: "Yolkira ucs 2 res" }), kassa.YOLKIRA);
  assert.equal(kassa.naqdDefault({ section: null, note: "yo‘l kira" }), kassa.YOLKIRA);
  assert.equal(kassa.naqdDefault({ section: null, note: "Obed" }), kassa.NAQD_SECTION);
  assert.equal(kassa.naqdStep({ section: null, rowId: null, note: "Yolkira ucs 2 res" }, { include: true }).section, kassa.YOLKIRA);
  const rowsOf = list => list.map(([id, isSection, total = 0]) => ({ id, isSection, total }));
  const shown = live.hideEmptySections(rowsOf([["naqd", true], ["ijara", true], ["r1", false, 5], ["new", true], ["last", true]]), "new");
  assert.deepEqual(shown.map(row => row.id), ["ijara", "r1", "new"]);
  // the selects: only the active list + "+ Yangi bo'lim…", which adds and picks the name at once
  const naqd = readFileSync(new URL("../app/admin/(protected)/hisobot/oy-yopish-client.tsx", import.meta.url), "utf8");
  assert.match(naqd, /askSection\("CHIQIM"\)\.then\(name => name && pick\(view, name\)\)/);
  assert.match(naqd, /sectionOptions\(sections, /);
  const month = readFileSync(new URL("../app/admin/(protected)/hisobot/month-view.tsx", import.meta.url), "utf8");
  assert.match(month, /sections\[side\]\.map\(name => <option/);
  assert.match(month, /<option value=\{NEW_SECTION\}>\+ Yangi bo‘lim…<\/option>\s*<\/select>/);
});
