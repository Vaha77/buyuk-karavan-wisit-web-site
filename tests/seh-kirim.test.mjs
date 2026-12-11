import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { register } from "node:module";

register("./ts-resolve.mjs", import.meta.url);
const core = await import("../lib/seh-kirim/core.ts");
const source = async file => (await readFile(new URL(`../${file}`, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const at = iso => new Date(iso);
const day = date => new Date(date.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
const brief = parsed => parsed.items.map(item => [day(item.docDate), item.name, item.qty, item.unit, item.direction, item.person]);

test("parser: 5 real messages → rows, quantities, direction, date", () => {
  // Seh, several rows, "Abduvohit aka oldi" closes them.
  let parsed = core.parseText("29.11\nImperial 10G E uzi = 3ta\nImperial 8Z E havo FN80 = 1ta\nAbduvohit aka oldi", at("2026-11-29T09:43:00Z"));
  assert.equal(parsed.status, "OK");
  assert.deepEqual(brief(parsed), [["2026-11-29", "Imperial 10G E uzi", 3, "dona", "OUT", "Abduvohit aka"], ["2026-11-29", "Imperial 8Z E havo FN80", 1, "dona", "OUT", "Abduvohit aka"]]);

  // "fn siz": kept as written, one key with "FNsiz".
  parsed = core.parseText("Imperial 20G havo fn siz = 2 ta\nTohir aka oldi", at("2026-11-06T06:00:00Z"));
  assert.deepEqual(brief(parsed), [["2026-11-06", "Imperial 20G havo fn siz", 2, "dona", "OUT", "Tohir aka"]]);
  assert.equal(parsed.items[0].normName, core.normName("Imperial 20G havo FNsiz"));

  // "(Tohir akaga)" names only its own row; the next one waits for "Abduvohit aka oldi".
  parsed = core.parseText("21.11\nBr+15G uzi = 1ta (Tohir akaga)\nImperial 10G E uzi = 1ta\nAbduvohit aka oldi", at("2026-11-21T08:47:00Z"));
  assert.deepEqual(brief(parsed), [["2026-11-21", "Br+15G uzi", 1, "dona", "OUT", "Tohir aka"], ["2026-11-21", "Imperial 10G E uzi", 1, "dona", "OUT", "Abduvohit aka"]]);
  assert.equal(parsed.items[0].normName, "brilliant15guzi");

  // "akadan oldim": the seh took it from us → IN; kg rows.
  parsed = core.parseText("Truba f22, kg = 18.25\nPripoy = 5,7 kg\nAbduvohit akadan oldim", at("2026-11-04T07:00:00Z"));
  assert.deepEqual(brief(parsed), [["2026-11-04", "Truba f22, kg", 18.25, "kg", "IN", "Abduvohit aka"], ["2026-11-04", "Pripoy", 5.7, "kg", "IN", "Abduvohit aka"]]);

  // UCS: "8 ноябрда:", the opening "Эшободга бердик:" covers the next row too; "2*1581" is 2 pieces.
  parsed = core.parseText("8 ноябрда:\nЭшободга бердик: (Адхамака) DD 160 A = 2*1581\nDJ 55 A = 1 та", at("2026-11-09T11:10:00Z"));
  assert.equal(parsed.status, "OK");
  assert.deepEqual(brief(parsed), [["2026-11-08", "DD 160 A", 2, "dona", "OUT", "Эшобод (Адхамака)"], ["2026-11-08", "DJ 55 A", 1, "dona", "OUT", "Эшобод (Адхамака)"]]);
  assert.equal(core.parseText("Эшободдан келди\nDD 140 A = 1", at("2026-11-20T09:00:00Z")).items[0].direction, "IN");
});

test("parser: unread lines / no person → CHECK; aliases; a date of last year", () => {
  assert.equal(core.parseText("Imperial 10G = 2ta", at("2026-11-01T06:00:00Z")).status, "CHECK");
  assert.equal(core.parseText("salom, ertaga kelaman", at("2026-11-01T06:00:00Z")).status, "CHECK");
  assert.equal(core.normName("Salinoy  klapin 1/2"), "solenoidklapan1/2");
  assert.equal(core.normName("Havoli agrigat 10G"), "havo10g");
  for (const [a, b] of [["DD-160A", "DD 160 A"], ["DD-60A", "DD 60 A"], ["ДД 160 А", "DD_160A"], ["Imperial 10G E uzi.", "imperial 10g e-uzi"]]) assert.equal(core.normName(a), core.normName(b), a);
  assert.notEqual(core.normName("DD 160 A"), core.normName("DD 60 A"));
  // No space between the number and the unit, "aka dan oldim" → IN.
  assert.deepEqual(brief(core.parseText("03.12\nTruba f12 =1.775kg abduvohid aka dan oldim", at("2026-12-03T06:00:00Z"))), [["2026-12-03", "Truba f12", 1.775, "kg", "IN", "abduvohid aka"]]);
  assert.equal(core.parseText("03.12\nTruba f12 =1.775kg abduvohid aka dan oldim", at("2026-12-03T06:00:00Z")).status, "OK");
  assert.equal(day(core.parseText("30.12\nA1 = 1ta\nTohir aka oldi", at("2027-01-02T06:00:00Z")).items[0].docDate), "2026-12-30");
  // Sizes are not dates; "Tohir aka berdi" names Tohir aka.
  const sizes = core.parseText("3/4 kran = 5ta\nTohir akaga berdim", at("2026-11-20T06:00:00Z"));
  assert.deepEqual(brief(sizes), [["2026-11-20", "3/4 kran", 5, "dona", "OUT", "Tohir aka"]]);
});

test("AI rows are used only when every number is written in the message", async () => {
  const text = "29.11\nImperial 10G E uzi = 3ta\nAbduvohit aka oldi", sentAt = at("2026-11-29T09:43:00Z");
  const good = await core.parseMessage(text, sentAt, async () => [{ date: "29.11", name: "Imperial 10G E uzi", qty: 3, unit: "dona", direction: "OUT", person: "Abduvohit aka" }]);
  assert.deepEqual(brief(good), [["2026-11-29", "Imperial 10G E uzi", 3, "dona", "OUT", "Abduvohit aka"]]);
  const invented = await core.parseMessage(text, sentAt, async () => [{ date: "29.11", name: "Imperial 10G E uzi", qty: 30, unit: "dona", direction: "OUT", person: null }]);
  assert.equal(invented.items[0].qty, 3); // the rule reader, not the made-up 30
  const failed = await core.parseMessage(text, sentAt, async () => { throw new Error("AI down"); });
  assert.equal(failed.items[0].qty, 3);
});

test("chiqim: Seh «abduvohid akadan oldim» → CHIQIM, «aka oldi» → KIRIM; UCS «Эшободдан келди» → filter, Meniki / Ikromjonniki; price from 2*1195", async () => {
  const at = new Date("2026-12-02T07:00:00Z"), kinds = (parsed, source, owner) => parsed.items.map(row => core.sehKind({ source, ...row, owner }));
  assert.deepEqual(kinds(core.parseText("Truba f22 = 18.2 kg\nabduvohid akadan oldim", at), "SEH"), ["CHIQIM"]);
  assert.deepEqual(kinds(core.parseText("Bitzer 6ge40 uzi = 1ta\nabduvohid aka oldi", at), "SEH"), ["KIRIM"]);
  assert.deepEqual(kinds(core.parseText("Truba f22 = 2 kg\nTohir akadan oldim", at), "SEH"), [null]); // someone else's IN: not shown
  const { parseUcs, ucsPrice } = await import("../lib/seh-kirim/ucs.ts"), text = "Эшободдан келди:\nBR 30 G = 2*1195 = 2390\nЭшободга бердик:\nDD 60 A = 1*670";
  const parsed = parseUcs(text, at);
  for (const [owner, kind] of [[null, "FILTER"], ["ME", "CHIQIM"], ["IKROMJON", "HIDDEN"]]) assert.deepEqual(kinds(parsed, "UCS", owner), [kind, "KIRIM"]);
  assert.equal(ucsPrice(text, parsed.items[0].name), 1195);
});

const counts = ({ reparsed, renamed, done }) => ({ reparsed, renamed, done });
function fakeDb(settings = {}) {
  const messages = [], items = [];
  settings = { sehChatId: null, ucsChatId: "-100", sehOwnerChatId: null, sehLinkCode: null, ...settings };
  const sehItem = {
    deleteMany: async ({ where }) => { for (let i = items.length - 1; i >= 0; i--) if (items[i].messageId === where.messageId) items.splice(i, 1); },
    findMany: async ({ where } = {}) => where?.messageId?.in ? items.filter(row => where.messageId.in.includes(row.messageId)) : items,
    findUnique: async ({ where }) => items.find(row => row.id === where.id) ?? null,
    update: async ({ where, data }) => Object.assign(items.find(row => row.id === where.id), data),
    updateMany: async ({ where, data }) => { const rows = items.filter(row => row.id === where.id && (!("kirimAt" in where) || row.kirimAt === where.kirimAt)); rows.forEach(row => Object.assign(row, data)); return { count: rows.length }; },
  };
  let next = 0; // unique ids even after deleteMany
  const addItems = (messageId, create) => create.forEach(item => items.push({ id: `i${++next}`, messageId, ...item }));
  const db = {
    siteSettings: { settings, findUnique: async () => ({ ...settings }), update: async ({ data }) => Object.assign(settings, data) },
    sehMessage: {
      findUnique: async ({ where }) => { const row = messages.find(m => m.chatId === where.chatId_tgMessageId.chatId && m.tgMessageId === where.chatId_tgMessageId.tgMessageId); return row ? { ...row, items: items.filter(item => item.messageId === row.id) } : null; },
      create: async ({ data: { items: nested, ...data } }) => { if (messages.some(m => m.chatId === data.chatId && m.tgMessageId === data.tgMessageId)) throw Object.assign(new Error("unique"), { code: "P2002" }); const row = { id: `m${messages.length + 1}`, createdAt: new Date(), ...data }; messages.push(row); addItems(row.id, nested.create); return row; },
      update: async ({ where, data: { items: nested, ...data } }) => { const row = messages.find(m => m.id === where.id); Object.assign(row, data); if (nested) addItems(row.id, nested.create); return row; },
      findMany: async ({ where, orderBy, take }) => {
        const rows = messages.filter(m => (where.void !== false || !m.void) && (!where.parseStatus || m.parseStatus === where.parseStatus) && (!where.id || m.id > where.id.gt));
        if (orderBy?.id) rows.sort((a, b) => a.id < b.id ? -1 : 1);
        return take ? rows.slice(0, take) : rows;
      },
    },
    sehItem,
    $transaction: async operations => Promise.all(operations),
  };
  return { db, messages, items };
}

const update = (chat, text, extra = {}) => ({ update_id: 1, message: { message_id: 7, date: Date.parse("2026-11-29T09:43:00Z") / 1000, chat: { id: chat }, from: { first_name: "Ikromjon" }, text, ...extra } });
async function deliver(bot, body, secret = "s3cret") {
  const result = await bot.receive(secret, body);
  if (result.run) await result.run();
  return result.status;
}

test("UCS supergroup: -1004458411457 is saved as UCS, also with the old basic-group id in the settings; a migration notice saves nothing", async () => {
  for (const ucsChatId of [null, "-4458411457"]) {
    const { db, messages } = fakeDb({ ucsChatId }), bot = core.createSehBot({ db, secret: "s3cret" });
    await deliver(bot, update(-4458411457, "x", { migrate_to_chat_id: -1004458411457 }));
    assert.equal(messages.length, 0);
    await deliver(bot, update(-1004458411457, "A1 = 1ta\nTohir aka oldi"));
    assert.deepEqual(messages.map(m => [m.source, m.chatId]), [["UCS", "-1004458411457"]]);
  }
});

test("webhook: secret, other chats ignored, no duplicates, edits rewrite rows and keep unchanged kirim marks", async () => {
  const { db, messages, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  assert.equal(await deliver(bot, update(-4868250461, "A1 = 1ta\nTohir aka oldi"), "wrong"), 401);
  assert.equal(await deliver(bot, update(-555, "A1 = 1ta\nTohir aka oldi")), 200);
  assert.equal(messages.length, 0);

  const text = "29.11\nImperial 10G E uzi = 3ta\nImperial 30G havo = 4ta\nAbduvohit aka oldi";
  await deliver(bot, update(-4868250461, text));
  await deliver(bot, update(-4868250461, text)); // Telegram redelivery
  assert.equal(messages.length, 1);
  assert.equal(items.length, 2);
  assert.deepEqual([messages[0].source, messages[0].author, items[0].source], ["SEH", "Ikromjon", "SEH"]);

  await core.setKirim(db, items[0].id, "boss", true, 1);
  await core.setKirim(db, items[1].id, "boss", true, 1);
  const edited = update(-4868250461, text.replace("= 4ta", "= 5ta"));
  await deliver(bot, { update_id: 2, edited_message: { ...edited.message, edit_date: edited.message.date + 60 } });
  assert.equal(messages.length, 1);
  assert.deepEqual(items.map(item => [item.name, item.qty, !!item.kirimAt]), [["Imperial 10G E uzi", 3, true], ["Imperial 30G havo", 5, false]]);
  assert.ok(messages[0].editedAt);

  // A quick edit whose create lost the race to the original is applied as an edit.
  const race = update(-4868250461, "B1 = 1ta\nTohir aka oldi", { message_id: 9 });
  const slow = bot.receive("s3cret", { update_id: 3, edited_message: { ...race.message, text: "B1 = 2ta\nTohir aka oldi", edit_date: race.message.date + 5 } });
  await deliver(bot, race);
  await (await slow).run();
  assert.equal(items.find(item => item.name === "B1").qty, 2);
  items.splice(items.findIndex(item => item.name === "B1"), 1); messages.splice(1, 1);

  await deliver(bot, update(-100, null, { message_id: 8, voice: { file_id: "x" } }));
  assert.deepEqual([messages[1].source, messages[1].parseStatus, items.length], ["UCS", "SKIP", 2]);
});

test("kirim: 6 out, 5 marked → farq 1 and exactly that row is open; idempotent; Seh and UCS never mix", async () => {
  const { db, items } = fakeDb();
  const row = (id, source, qty, kirimAt = null) => ({ id, source, normName: "imperial 10g e uzi", name: "Imperial 10G E uzi", qty, direction: "OUT", kirimAt });
  items.push(row("a", "SEH", 3), row("b", "SEH", 2), row("c", "SEH", 1), row("u", "UCS", 7), { ...row("in", "SEH", 9), direction: "IN" });
  assert.equal((await core.setKirim(db, "a", "boss", true, 1)).count, 1);
  assert.equal((await core.setKirim(db, "a", "boss", true, 1)).count, 0); // pressed twice
  await core.setKirim(db, "b", "boss", true, 1);
  const [seh] = core.summarize(items, "SEH");
  assert.deepEqual([seh.out, seh.kirim, seh.diff], [6, 5, 1]);
  assert.deepEqual(items.filter(item => item.source === "SEH" && item.direction === "OUT" && !item.kirimAt).map(item => item.id), ["c"]);
  assert.deepEqual(core.summarize(items, "UCS").map(total => [total.out, total.kirim]), [[7, 0]]);
  await core.setKirim(db, "a", "boss", false);
  assert.equal(core.summarize(items, "SEH")[0].kirim, 2);
});

test("page, actions and Excel: Super Admin only, one source per query", async () => {
  for (const file of ["app/admin/(protected)/seh-kirim/page.tsx", "app/admin/(protected)/seh-kirim/actions.ts", "app/admin/(protected)/seh-kirim/export/route.ts"]) assert.match(await source(file), /requireRole\("SUPER_ADMIN"\)/, file);
  const actions = await source("app/admin/(protected)/seh-kirim/actions.ts");
  assert.equal(actions.match(/requireRole\("SUPER_ADMIN"\)/g).length, actions.match(/^export async function/gm).length);
  assert.match(await source("lib/seh-kirim/queries.ts"), /where: \{ source,/);
  assert.match(await source("app/admin/(protected)/seh-kirim/export/route.ts"), /summarize\(rows, source\)/);
});

test("quantity: only after \"=\" or before ta/dona/kg/m; AI numbers follow the same rule", async () => {
  const sentAt = at("2026-11-20T06:00:00Z");
  assert.deepEqual(brief(core.parseText("Truba 20 metr 5ta\nTohir aka oldi", sentAt)), [["2026-11-20", "Truba 20 metr", 5, "dona", "OUT", "Tohir aka"]]);
  assert.deepEqual(brief(core.parseText("Imperial 10G E uzi =3ta\nTohir aka oldi", sentAt)), [["2026-11-20", "Imperial 10G E uzi", 3, "dona", "OUT", "Tohir aka"]]);
  // "10" of "10G" is a name: the AI's 10 is refused, the rule reader finds no quantity → CHECK.
  const parsed = await core.parseMessage("Imperial 10G E uzi\nTohir aka oldi", sentAt, async () => [{ date: null, name: "Imperial 10G E uzi", qty: 10, unit: "dona", direction: "OUT", person: "Tohir aka" }]);
  assert.deepEqual([parsed.status, parsed.items.length], ["CHECK", 0]);
});

test("history import: same save as the webhook, duplicates skipped, a later edited_message updates it", async () => {
  const { db, messages, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  const entry = { source: "SEH", tgMessageId: 50, author: "Ikromjon", sentAt: "2026-11-21T08:47:00Z", text: "A1 = 2ta\nTohir aka oldi" };
  const result = await bot.importHistory([entry, { ...entry, source: "UCS", tgMessageId: 51, text: "salom" }, entry]);
  assert.deepEqual(result, { added: 2, duplicate: 1, check: 1, invalid: 0 });
  assert.deepEqual(messages.map(m => [m.source, m.chatId, m.author]).sort(), [["SEH", "-4868250461", "Ikromjon"], ["UCS", "-100", "Ikromjon"]]);
  assert.deepEqual((await bot.importHistory("nonsense")).invalid, 1);
  await deliver(bot, { update_id: 9, edited_message: { message_id: 50, date: Date.parse(entry.sentAt) / 1000, edit_date: Date.parse(entry.sentAt) / 1000 + 60, chat: { id: -4868250461 }, text: "A1 = 3ta\nTohir aka oldi" } });
  assert.deepEqual([messages.length, items.map(item => item.qty)], [2, [3]]);
});

test("a row fixed by hand keeps its name on a Telegram edit; a new quantity drops its kirim mark", async () => {
  const { db, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  const send = (text, edit) => deliver(bot, { update_id: 1, [edit ? "edited_message" : "message"]: { message_id: 70, date: 1_795_000_000, ...(edit ? { edit_date: 1_795_000_100 } : {}), chat: { id: -4868250461 }, text } });
  await send("Imprl 1OG = 2ta\nTohir aka oldi");
  Object.assign(items[0], { name: "Imperial 10G", normName: "imperial 10g", manualEdited: true });
  await core.setKirim(db, items[0].id, "boss", true, 1);
  await send("Imprl 1OG = 2ta\nTohir aka oldi.", true);
  assert.deepEqual([items[0].name, items[0].manualEdited, !!items[0].kirimAt], ["Imperial 10G", true, true]);
  await send("Imprl 1OG = 3ta\nTohir aka oldi", true);
  assert.deepEqual([items[0].name, items[0].qty, !!items[0].kirimAt], ["Imperial 10G", 3, false]);
});

test("the bot never writes to the groups: no Telegram call while reading, only setWebhook in the code", async () => {
  const calls = [], realFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => { calls.push(String(args[0])); throw new Error("no network"); };
  try {
    const { db } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret", analyze: async () => [] });
    await deliver(bot, update(-4868250461, "A1 = 1ta\nTohir aka oldi"));
    await deliver(bot, { update_id: 2, edited_message: { ...update(-4868250461, "A1 = 2ta\nTohir aka oldi").message, edit_date: 1 } });
    await bot.importHistory([{ source: "UCS", tgMessageId: 3, sentAt: "2026-11-01T00:00:00Z", text: "B = 1ta" }]);
  } finally { globalThis.fetch = realFetch; }
  assert.deepEqual(calls, []);
  const code = (await Promise.all(["lib/seh-kirim/core.ts", "lib/seh-kirim/bot.ts", "app/api/telegram/seh/route.ts", "app/admin/(protected)/seh-kirim/actions.ts"].map(source))).join("\n");
  assert.doesNotMatch(code, /setMessageReaction|sendDocument|sendPhoto|copyMessage/);
  assert.deepEqual([...code.matchAll(/sehTg\("(\w+)"/g)].map(match => match[1]), ["setWebhook"]);
});

const OWNER = "777";
function telegram(fail = {}) {
  const calls = [];
  const tg = async (method, payload) => {
    calls.push({ method, ...payload });
    const error = method === "forwardMessage" && fail[payload.message_id]?.();
    if (error) throw error;
    return { message_id: 900 + calls.length };
  };
  return { calls, tg };
}
const groups = ["-4868250461", "-100"];

test("edit notice: only when the text changed, only to the linked owner, never to a group", async () => {
  for (const owner of [OWNER, null]) {
    const { db } = fakeDb({ sehOwnerChatId: owner }), { calls, tg } = telegram(), bot = core.createSehBot({ db, secret: "s3cret", tg, siteUrl: "https://x.uz" });
    const send = (text, edit) => deliver(bot, { update_id: 1, [edit ? "edited_message" : "message"]: { message_id: 80, date: Date.parse("2026-11-29T09:43:00Z") / 1000, ...(edit ? { edit_date: 1_795_000_100 } : {}), chat: { id: -4868250461 }, from: { first_name: "Ikromjon" }, text } });
    await send("A1 = 2ta\nTohir aka oldi");
    await core.setKirim(db, (await db.sehMessage.findUnique({ where: { chatId_tgMessageId: { chatId: "-4868250461", tgMessageId: 80n } } })).items[0].id, "boss", true, 1);
    await send("A1 = 2ta\nTohir aka oldi", true); // same text: no notice
    await send("A1 = 3ta\nTohir aka oldi", true);
    if (!owner) { assert.deepEqual(calls, []); continue; }
    assert.equal(calls.length, 1);
    assert.equal(calls[0].chat_id, OWNER);
    assert.equal(calls[0].text, "✏️ Ikromjon xabarni tahrirladi — BK Seh\n📅 29.11 14:43\nOldin: A1 = 2ta\nTohir aka oldi\nEndi: A1 = 3ta\nTohir aka oldi\n⚠️ Kirim belgisi olib tashlandi: A1 (2)\n🔗 https://x.uz/admin/seh-kirim?src=seh&month=2026-11");
    assert.equal((await db.sehMessage.findUnique({ where: { chatId_tgMessageId: { chatId: "-4868250461", tgMessageId: 80n } } })).prevText, "A1 = 2ta\nTohir aka oldi");
  }
});

test("delete check: not found → void + one notice; other errors mark nothing; a good forward's copy is deleted; groups get no message", async () => {
  const { db, messages } = fakeDb({ sehOwnerChatId: OWNER });
  const now = Date.now() / 1000;
  for (const [id, text] of [[1, "A = 1ta\nTohir aka oldi"], [2, "B = 2ta\nTohir aka oldi"], [3, "C = 3ta\nTohir aka oldi"], [4, "D = 4ta\nTohir aka oldi"]]) await deliver(core.createSehBot({ db, secret: "s3cret" }), update(-4868250461, text, { message_id: id, date: Math.floor(now) - 600 }));
  let limited = 0;
  const waits = [], { calls, tg } = telegram({
    2: () => new Error("Seh bot forwardMessage failed: Bad Request: message to forward not found"),
    3: () => new Error("fetch failed"),
    4: () => limited++ ? null : Object.assign(new Error("Too Many Requests"), { retryAfter: 2 }),
  });
  const bot = core.createSehBot({ db, secret: "s3cret", tg, wait: async ms => waits.push(ms) });
  assert.deepEqual(await bot.checkDeleted(), { checked: 4, deleted: 1 });
  assert.deepEqual(messages.map(m => [m.tgMessageId, !!m.void, !!m.deletedAt]), [[1n, false, false], [2n, true, true], [3n, false, false], [4n, false, false]]);
  assert.deepEqual(waits, [2000]);
  const notices = calls.filter(call => call.method === "sendMessage");
  assert.equal(notices.length, 1);
  assert.match(notices[0].text, /^🗑 Ikromjon xabarni o‘chirdi — BK Seh\n📅 \d\d\.\d\d \d\d:\d\d\nMatn edi: B = 2ta\nTohir aka oldi\nSaytda “o‘chirilgan” deb belgilandi$/);
  const forwards = calls.filter(call => call.method === "forwardMessage");
  assert.ok(forwards.every(call => call.chat_id === OWNER && call.disable_notification === true));
  const deletes = calls.filter(call => call.method === "deleteMessage");
  assert.deepEqual(deletes.map(call => call.chat_id), [OWNER, OWNER]); // the copies of 1 and 4
  assert.ok(calls.every(call => !groups.includes(String(call.chat_id))));
});

async function deleteCheck(ago) {
  const { db, messages } = fakeDb({ sehOwnerChatId: OWNER });
  await deliver(core.createSehBot({ db, secret: "s3cret" }), update(-4868250461, "A = 1ta\nTohir aka oldi", { message_id: 1, date: Math.floor(Date.now() / 1000) - ago }));
  const { calls, tg } = telegram({ 1: () => new Error("Bad Request: message to forward not found") });
  return { result: await core.createSehBot({ db, secret: "s3cret", tg }).checkDeleted(), message: messages[0], notices: calls.filter(call => call.method === "sendMessage") };
}

test("delete check: imported history (created >1h after sent) is not voided and gets no notice even when not found", async () => {
  const { result, message, notices } = await deleteCheck(86_400);
  assert.deepEqual(result, { checked: 0, deleted: 0 });
  assert.deepEqual([!!message.void, !!message.deletedAt, notices.length], [false, false, 0]);
});

test("delete check: a live message not found is voided with one notice", async () => {
  const { result, message, notices } = await deleteCheck(60);
  assert.deepEqual(result, { checked: 1, deleted: 1 });
  assert.deepEqual([!!message.void, !!message.deletedAt, notices.length], [true, true, 1]);
  assert.match(notices[0].text, /^🗑 Ikromjon xabarni o‘chirdi/);
});

test("/start: only with the one-time code; a stranger or no code links nothing and gets no answer", async () => {
  const { db } = fakeDb({ sehLinkCode: "abc123" }), { calls, tg } = telegram(), bot = core.createSehBot({ db, secret: "s3cret", tg });
  const start = (text, from = 42) => deliver(bot, { update_id: 5, message: { message_id: 1, date: 1, chat: { id: from, type: "private" }, from: { id: from }, text } });
  await start("/start");
  await start("/start wrong", 99);
  await start("salom");
  assert.equal(db.siteSettings.settings.sehOwnerChatId, null);
  assert.deepEqual(calls, []);
  await start("/start abc123");
  assert.deepEqual([db.siteSettings.settings.sehOwnerChatId, db.siteSettings.settings.sehLinkCode], ["42", null]);
  assert.deepEqual(calls.map(call => [call.method, call.chat_id]), [["sendMessage", "42"]]);
  await start("/start abc123", 99); // the code works once
  assert.equal(db.siteSettings.settings.sehOwnerChatId, "42");
});

test("renormalize: re-reads CHECK messages (kirim kept), recomputes old keys, a second run changes nothing", async () => {
  const { db, messages, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  await deliver(bot, update(-4868250461, "03.12\nTruba f12 =1.775kg abduvohid aka dan oldim"));
  await deliver(bot, update(-4868250461, "DD-160A = 1ta\nTohir aka oldi", { message_id: 8 }));
  // As the old parser left them: the Truba row CHECK / OUT (already marked), the DD row with the old key.
  Object.assign(messages[0], { parseStatus: "CHECK" });
  Object.assign(items[0], { direction: "OUT", normName: "truba f12" });
  items[1].normName = "dd-160a";
  await core.setKirim(db, items[0].id, "boss", true, 1);
  assert.deepEqual(counts(await bot.renormalize()), { reparsed: 1, renamed: 1, done: true });
  assert.deepEqual(items.map(item => [item.normName, item.direction, item.qty, !!item.kirimAt]), [["dd160a", "OUT", 1, false], ["trubaf12", "IN", 1.775, true]]);
  assert.equal(messages[0].parseStatus, "OK");
  assert.deepEqual(counts(await bot.renormalize()), { reparsed: 0, renamed: 0, done: true });
  // Pages of one message give the same result; past the time budget it stops (done: false) having changed nothing wrong.
  items[1].normName = "dd-160a";
  assert.deepEqual(counts(await bot.renormalize(-1)), { reparsed: 0, renamed: 0, done: false });
  assert.deepEqual(counts(await bot.renormalize(240_000, 1)), { reparsed: 0, renamed: 1, done: true });
  assert.deepEqual(counts(await bot.renormalize(240_000, 1)), { reparsed: 0, renamed: 0, done: true });
  assert.match(await source("app/admin/(protected)/seh-kirim/actions.ts"), /renorm=\$\{read\}-\$\{renamed\}\$\{finished \? "" : `-more-\$\{cursor \?\? ""\}`\}/);
});

test("renormalize: every message is read, an Excel-import CHECK is not re-read by the AI, and a stop carries on from its cursor", async () => {
  const { db, messages, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  for (const id of [1, 2, 3]) await deliver(bot, update(-4868250461, `BR15G xavo = ${id}ta\nTohir aka oldi`, { message_id: id }));
  Object.assign(messages[0], { parseStatus: "CHECK", author: "Hisobot Excel" });
  items.forEach(item => Object.assign(item, { unitKind: "QISM", motorHp: null })); // as stored before "xavo" was read
  const stopped = await bot.renormalize(-1, 1);
  assert.deepEqual([stopped.read, stopped.done, stopped.cursor], [0, false, undefined]);
  const first = await bot.renormalize(240_000, 1, "m1"); // carries on after m1: m2, m3 only
  assert.deepEqual([first.read, first.reparsed, first.renamed, first.done, first.cursor], [2, 0, 2, true, "m3"]);
  assert.deepEqual(items.map(item => item.unitKind), ["QISM", "AGREGAT", "AGREGAT"]);
  assert.deepEqual(counts(await bot.renormalize()), { reparsed: 0, renamed: 1, done: true }); // from the start: m1 too, no AI re-read
  assert.deepEqual(items.map(item => [item.motorHp, item.motorType, item.unitKind, item.counted]), Array(3).fill([15, "G", "AGREGAT", true]));
});

test("💰 Summa: the tab + month + q rows (status ignored), void out, narxi yozilgan count", async () => {
  const row = (id, source, name, kirimSum, extra = {}) => ({ id, source, name, normName: core.normName(name), person: null, qty: 1, direction: "OUT", kirimAt: kirimSum === undefined ? null : new Date(), kirimSum: kirimSum ?? null, message: { id: id, text: "" }, ...extra });
  // getSehRows reads one tab and one month, so `found` never mixes Seh and UCS; the page passes `found`, not the status rows.
  const seh = [row("a", "SEH", "DD-160A", 600), row("b", "SEH", "Imperial 10G", 83), row("c", "SEH", "Imperial 10G", null), row("d", "SEH", "DD-160A"), row("v", "SEH", "DD-160A", 999, { void: true })];
  assert.deepEqual(core.kirimCounts(seh), { all: 4, done: 3, pending: 1, sum: 683, priced: 2 });
  assert.deepEqual([core.kirimCounts(core.searchRows(seh, "dd 160")).sum, core.kirimCounts(core.searchRows(seh, "dd 160")).priced], [600, 1]);
  assert.equal((await import("../lib/seh-kirim/price.ts")).usd(683), "$683.00");
  const page = await source("app/admin/(protected)/seh-kirim/page.tsx");
  assert.match(page, /getSehRows\(source, month\)/);
  assert.match(page, /counts = kirimCounts\(found\.filter\(row => row\.kind === "KIRIM"\)\), rows = byStatus\(found, status\)/);
  assert.match(page, /<div className="sk-kpi sum" data-card><small>💰 Summa<\/small> <b>\{usd\(counts\.sum\)\}<\/b><span>narxi yozilgan: \{counts\.priced\} ta<\/span><\/div>/);
});

test("date typo: a date far before the message (\"03.06\" in a 03.07 message) → the message's day; renormalize fixes old rows, not hand-fixed ones", async () => {
  const sentAt = at("2025-07-03T07:00:00Z");
  assert.deepEqual(brief(core.parseText("03.06\nA1 = 1ta\nTohir aka oldi", sentAt)), [["2025-07-03", "A1", 1, "dona", "OUT", "Tohir aka"]]);
  assert.equal(day(core.parseText("29.06\nA1 = 1ta\nTohir aka oldi", sentAt).items[0].docDate), "2025-06-29"); // a few days back stays
  assert.equal(day((await core.parseMessage("03.06\nA1 = 1ta\nTohir aka oldi", sentAt, async () => [{ date: "03.06", name: "A1", qty: 1, unit: "dona", direction: "OUT", person: "Tohir aka" }])).items[0].docDate), "2025-07-03");
  const { db, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  await deliver(bot, update(-4868250461, "A1 = 1ta\nB2 = 1ta\nTohir aka oldi", { date: sentAt.getTime() / 1000 }));
  const old = new Date("2025-06-02T19:00:00Z"); // as the old parser stored "03.06"
  Object.assign(items[0], { docDate: old }); Object.assign(items[1], { docDate: old, manualEdited: true });
  assert.deepEqual(counts(await bot.renormalize()), { reparsed: 0, renamed: 1, done: true });
  assert.deepEqual(items.map(item => day(item.docDate)), ["2025-07-03", "2025-06-03"]);
  assert.deepEqual(counts(await bot.renormalize()), { reparsed: 0, renamed: 0, done: true });
});

test("month picker: first month with rows → current month, never a future one", () => {
  assert.deepEqual(core.monthList("2026-10", "2026-12", "2026-12"), ["2026-12", "2026-11", "2026-10"]);
  assert.deepEqual(core.monthList(null, "2026-12", "2026-12"), ["2026-12"]);
  assert.deepEqual(core.monthList("2026-11", "2027-03", "2026-12"), ["2026-12", "2026-11"]);
  assert.deepEqual(core.monthList("2025-12", "2026-01", "2026-01"), ["2026-01", "2025-12"]);
});

test("sidebar: \"Seh oldi-berdi\" after Kassa only in the Super Admin Do‘kon block, with the open-rows badge", async () => {
  const shell = await source("components/admin/admin-shell.tsx");
  const block = shell.slice(shell.indexOf('user.role === "SUPER_ADMIN" && <NavFold id="nav-dokon"'), shell.indexOf("</NavFold>}{groups.map"));
  assert.ok(block.length > 0);
  assert.ok(block.indexOf('href="/admin/seh-kirim"') > block.indexOf('href="/admin/kassa"'));
  assert.match(block, /sehKirimBadge > 0 && <span className="admin-nav-badge is-count">/);
  // Outside that block (what a SELLER sees) there is no sidebar link to it; the page itself is Super Admin only.
  assert.doesNotMatch(shell.replace(block, ""), /href="\/admin\/seh-kirim"/);
  assert.match(await source("lib/admin/shell-data.ts"), /user\.role === "SUPER_ADMIN" \? Prisma\.sql`\(SELECT count\(\*\) FROM "SehItem"/);
});

test("search: \"dd 160\" finds only DD-160A / DD 160 A rows, Oy yakuni and Excel use the same filter", async () => {
  const row = (id, message, name, person = "Eshobod", text = `${name} = 1ta`) => ({ id, source: "UCS", name, normName: core.normName(name), qty: 1, direction: "OUT", kirimAt: null, person, message: { id: message, text } });
  const rows = [
    row("a", "m1", "DD-160A"), row("b", "m2", "DD 160 A"), row("c", "m3", "DD 60 A"),
    row("d", "m4", "DJ 55 A", "Eshobod", "DD 160 A = 1ta\nDJ 55 A = 2ta"), row("e", "m4", "DD 160 A", "Eshobod", "DD 160 A = 1ta\nDJ 55 A = 2ta"),
    row("f", "m5", "Truba f12", "Tohir aka", "Truba f12 = 1ta (chillerga ishlatildi)"),
  ];
  assert.deepEqual(core.searchRows(rows, "dd 160").map(item => item.id), ["a", "b", "e"]);
  assert.deepEqual(core.summarize(core.searchRows(rows, "dd 160"), "UCS").map(total => [total.normName, total.out]), [["dd160a", 3]]);
  assert.deepEqual(core.searchRows(rows, "TOHIR-AKA").map(item => item.id), ["f"]);
  assert.deepEqual(core.searchRows(rows, "chillerga").map(item => item.id), ["f"]); // the original text
  assert.equal(core.searchRows(rows, "  ").length, rows.length);
  const page = await source("app/admin/(protected)/seh-kirim/page.tsx"), excel = await source("app/admin/(protected)/seh-kirim/export/route.ts");
  assert.match(page, /const found = searchRows\(all, search\.q\)[\s\S]*const totals = summarize\(rows, source\)/);
  assert.match(excel, /searchRows\(await getSehRows\(source, month\), params\.get\("q"\)/);
});

test("status buttons: 10 rows (6 done, 4 pending) → 10/6/4; status filters the rows and Oy yakuni; q changes the counts", async () => {
  const rows = Array.from({ length: 10 }, (_, index) => ({ id: `r${index}`, source: "SEH", name: index < 3 ? "DD-160A" : "Imperial 10G", normName: core.normName(index < 3 ? "DD-160A" : "Imperial 10G"), person: "Tohir aka", qty: 1, direction: "OUT", kirimAt: index < 6 ? new Date() : null, message: { id: `m${index}`, text: "" } }));
  rows.push({ ...rows[9], id: "void", void: true }); // void / deleted: never counted
  assert.deepEqual(core.kirimCounts(rows), { all: 10, done: 6, pending: 4, sum: 0, priced: 0 });
  assert.equal(core.byStatus(rows, "pending").length, 4);
  assert.equal(core.byStatus(rows, "done").length, 6);
  assert.equal(core.byStatus(rows, undefined).length, 11);
  assert.deepEqual(core.summarize(core.byStatus(rows, "pending"), "SEH").map(total => [total.name, total.out, total.kirim]), [["Imperial 10G", 4, 0]]);
  assert.deepEqual(core.kirimCounts(core.searchRows(rows, "dd 160")), { all: 3, done: 3, pending: 0, sum: 0, priced: 0 });
  // A "$" line / oil / kompressorsiz (counted: false) never waits for kirim: not pending, not in Oy yakuni.
  const priced = [...rows, { ...rows[9], id: "price", name: "10G", normName: "10g", counted: false }];
  assert.deepEqual(core.kirimCounts(priced), { all: 10, done: 6, pending: 4, sum: 0, priced: 0 });
  assert.equal(core.byStatus(priced, "pending").length, 4);
  assert.ok(core.summarize(priced, "SEH").every(total => total.normName !== "10g"));
  assert.match(await source("lib/admin/shell-data.ts"), /\(i\.direction = 'OUT' OR \(i\.person ~\* '\(abduvo\|абдуво\|eshobod\|эшобод\)' AND \(i\.source = 'SEH' OR i\.owner IS DISTINCT FROM 'IKROMJON'\)\)\) AND i\.counted AND i\."kirimAt" IS NULL/);
  const page = await source("app/admin/(protected)/seh-kirim/page.tsx"), excel = await source("app/admin/(protected)/seh-kirim/export/route.ts");
  assert.match(page, /counts = kirimCounts\(found\.filter\(row => row\.kind === "KIRIM"\)\), rows = byStatus\(found, status\)[\s\S]*const totals = summarize\(rows, source\)/);
  assert.match(excel, /byStatus\(searchRows\(await getSehRows\(source, month\), params\.get\("q"\) \?\? undefined\), params\.get\("status"\)/);
});

test("classifyUnit: HP + G/Z from the name, brand ignored; agregat / kompressor / qism", () => {
  const cases = [
    ["Imperial 20g E havoli agrigat fn 170", 20, "G", "AGREGAT"], ["Br-20z E havoli agrigat fn siz", 20, "Z", "AGREGAT"],
    ["Imperial 10G E uzi", 10, "G", "KOMPRESSOR"], ["Br+15g havoli agrigat", 15, "G", "AGREGAT"],
    ["Bitzer 6GE-40 uzi", null, null, "KOMPRESSOR"], ["Filtr 305s", null, null, "QISM"],
    ["Imperial 8Z E havo FN80", 8, "Z", "AGREGAT"], ["Bitzer 4NES20 o‘zi", null, null, "KOMPRESSOR"], ["4DES7 chiller", null, null, "AGREGAT"],
    ["Империал 20Г хаволи агрегат", 20, "G", "AGREGAT"], ["Imperial 10G", 10, "G", "QISM"],
    ["BR15G xavo", 15, "G", "AGREGAT"], ["BR 30Z xavo", 30, "Z", "AGREGAT"], ["Br 20G xavoli", 20, "G", "AGREGAT"], ["BR 7G havo", 7, "G", "AGREGAT"],
    ["BR 30Z suv", 30, "Z", "AGREGAT"], ["br 20 z fn 180", 20, "Z", "AGREGAT"], ["BR25Z  FNV160", 25, "Z", "AGREGAT"], ["BR 20 z fnw 160", 20, "Z", "AGREGAT"],
    ["BR 30Z", 30, "Z", "AGREGAT"], ["Br-5z", 5, "Z", "AGREGAT"], ["Br+10g", 10, "G", "AGREGAT"], ["Br+20g vadinnoy", 20, "G", "AGREGAT"], ["FN160", null, null, "QISM"]
  ];
  assert.deepEqual(["BR15G xavo Kompsiz", "BR 20G havo kompressorsiz", "BR15G xavo"].map(core.countedName), [false, false, true]);
  for (const [name, motorHp, motorType, unitKind] of cases) assert.deepEqual(core.classifyUnit(name), { motorHp, motorType, unitKind }, name);
});

test("kirim with a price: 0 / empty / text → nothing saved; 1450 × 1 → sum 1450; undo and a Telegram qty edit clear price and sum", async () => {
  const { db, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  const send = (text, edit) => deliver(bot, { update_id: 1, [edit ? "edited_message" : "message"]: { message_id: 90, date: 1_795_000_000, ...(edit ? { edit_date: 1_795_000_100 } : {}), chat: { id: -4868250461 }, text } });
  await send("Br+15g havoli agrigat = 1ta\nImperial 10G E uzi = 2ta\nTohir aka oldi");
  assert.deepEqual(items.map(item => [item.motorHp, item.motorType, item.unitKind]), [[15, "G", "AGREGAT"], [10, "G", "KOMPRESSOR"]]);
  const [a, b] = items;
  for (const price of [0, "0", "", "  ", "abc", "-5", undefined]) assert.equal((await core.setKirim(db, a.id, "boss", true, price)).count, 0, String(price));
  assert.deepEqual([a.kirimAt, a.kirimPrice, a.kirimSum], [null, null, null]);
  assert.equal((await core.setKirim(db, a.id, "boss", true, "1450")).count, 1);
  assert.deepEqual([!!a.kirimAt, a.kirimById, a.kirimPrice, a.kirimSum], [true, "boss", 1450, 1450]);
  await core.setKirim(db, b.id, "boss", true, "12,505");
  assert.deepEqual([b.kirimPrice, b.kirimSum], [12.51, 25.02]);
  await core.setKirim(db, a.id, "boss", false);
  assert.deepEqual([a.kirimAt, a.kirimById, a.kirimPrice, a.kirimSum], [null, null, null, null]);
  await send("Br+15g havoli agrigat = 1ta\nImperial 10G E uzi = 3ta\nTohir aka oldi", true);
  assert.deepEqual(items.map(item => [item.qty, item.kirimAt, item.kirimPrice, item.kirimSum]), [[1, null, null, null], [3, null, null, null]]);
  const actions = await source("app/admin/(protected)/seh-kirim/actions.ts");
  assert.match(actions, /setKirim\(getDb\(\), text\(form, "id"\), user\.id, text\(form, "on"\) === "1", text\(form, "price"\), text\(form, "buyer"\)\)/);
  assert.match(await source("app/admin/(protected)/seh-kirim/kirim-form.tsx"), /<input name="price" type="text" inputMode="decimal"/);
  const page = await source("app/admin/(protected)/seh-kirim/page.tsx");
  assert.match(page, /query\(\{ view: "stat" \}\)[\s\S]*\{stat \? <>[\s\S]*<SehStats source=\{source\} period=\{search\.period \?\? "month"\} query=\{\{ src: tabKey, view: "stat"/);
});


test("kirim with a buyer: saved trimmed (≤120), empty → null, undo / a qty edit clear it, q finds it, kept on a same-qty edit", async () => {
  const { db, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  const send = (text, edit) => deliver(bot, { update_id: 1, [edit ? "edited_message" : "message"]: { message_id: 91, date: 1_795_000_000, ...(edit ? { edit_date: 1_795_000_100 } : {}), chat: { id: -4868250461 }, text } });
  await send("Br+15g havoli agrigat = 1ta\nImperial 10G E uzi = 2ta\nTohir aka oldi");
  const [a, b] = items;
  await core.setKirim(db, a.id, "boss", true, "100", "  Anvar Qo‘qon  ");
  await core.setKirim(db, b.id, "boss", true, "50", "   ");
  assert.deepEqual([a.buyer, a.kirimSum, b.buyer, b.kirimSum], ["Anvar Qo‘qon", 100, null, 100]);
  const rows = items.map(item => ({ ...item, message: { id: item.messageId, text: "" } }));
  assert.deepEqual(core.searchRows(rows, "anvar").map(item => item.id), [a.id]);
  await send("Br+15g havoli agrigat = 1ta\nImperial 10G E uzi = 3ta\nTohir aka oldi", true); // same qty keeps, a new qty drops
  assert.deepEqual(items.map(item => item.buyer), ["Anvar Qo‘qon", null]);
  await core.setKirim(db, items[0].id, "boss", false);
  assert.deepEqual([items[0].kirimAt, items[0].buyer], [null, null]);
  await core.setKirim(db, items[0].id, "boss", true, "1", "x".repeat(300));
  assert.equal(items[0].buyer.length, 120);
  assert.match(await source("app/admin/(protected)/seh-kirim/actions.ts"), /kirimPrice: null, kirimSum: null, buyer: null \} : \{\}\)/);
  assert.match(await source("app/admin/(protected)/seh-kirim/kirim-form.tsx"), /<input name="buyer" type="text"[^>]*list="sk-buyers" maxLength=\{120\}/);
  assert.match(await source("app/admin/(protected)/seh-kirim/export/route.ts"), /header: "Mijoz \/ izoh", key: "buyer"/);
  const form = await source("app/admin/(protected)/seh-kirim/kirim-form.tsx"), page = await source("app/admin/(protected)/seh-kirim/page.tsx");
  assert.match(form, /placeholder="Kimga sotildi yoki izoh"/);
  assert.match(form, /on \? <span className="sk-buyer">\{buyer \?\? who\.trim\(\)\}<\/span>/); // shown at once, before revalidation
  assert.match(page, /<th>\{tab\.who\}<\/th><th>Narx \(1 dona\)<\/th><th>Mijoz \/ izoh<\/th>/);
});

test("✓ dd.mm is a label (clicking it undoes nothing); ↺ undoes only after a confirm — kirim, chiqim and Naqd qaytarish", async () => {
  const form = await source("app/admin/(protected)/seh-kirim/kirim-form.tsx"), naqd = await source("app/admin/(protected)/hisobot/oy-yopish-client.tsx");
  assert.match(form, /<span className="sk-done" title=\{title\}>\{done \?\? "✓"\}<\/span>/);
  assert.doesNotMatch(form, /<button[^>]*className="sk-done"/);
  assert.match(form, /className="sk-undo"[\s\S]*?onClick=\{event => \{ if \(!confirm\(`\$\{name\} \$\{chiqim \? "chiqim" : "kirim"\}ini bekor qilasizmi\? Hisobotdan ham o‘chadi\.`\)\) event\.preventDefault\(\); \}\}>↺<\/button>/);
  assert.doesNotMatch(await source("app/admin/(protected)/seh-kirim/page.tsx"), /bosib bekor qilish/);
  assert.match(naqd, /onClick=\{\(\) => confirm\([^)]*\) && decide\(view, null\)\}>↺ qaytarish/);
});


test("classifyUnit: only the letter after the HP (G/Z), signs and brand ignored; HP-only motors; Bitzer none", () => {
  const cases = [
    ["Br-10g uzi", 10, "G", "KOMPRESSOR"], ["Br+20zhavoli agrigat", 20, "Z", "AGREGAT"], ["Br+5 g uzi", 5, "G", "KOMPRESSOR"],
    ["BR+15G HAVOLI AGRIGAT", 15, "G", "AGREGAT"], ["Imperial 7gE havoli agrigat fn 80", 7, "G", "AGREGAT"],
    ["Qora mator 3hp", 3, null, "QISM"], ["5hp mator", 5, null, "QISM"], ["Bitzer 4GE-23 havoli", null, null, "AGREGAT"],
    ["Br+10g risiviy ustida", 10, "G", "KOMPRESSOR"], ["Br 5 gaz", null, null, "QISM"],
    ["BR15G xavo", 15, "G", "AGREGAT"], ["BR 30Z xavo", 30, "Z", "AGREGAT"], ["BR20G havol", 20, "G", "AGREGAT"], ["BR15G xavo FN160", 15, "G", "AGREGAT"],
  ];
  for (const [name, motorHp, motorType, unitKind] of cases) assert.deepEqual(core.classifyUnit(name), { motorHp, motorType, unitKind }, name);
});

test("counted / isReturn: kompressorsiz, oil and \"$\" lines are not units; \"qaytarib oldim\" is a return", () => {
  for (const name of ["Br+10g havoli agrigat kompressorsiz", "Imperial 20g havoli kompresorsiz", "Agrigat 10g kompressor siz", "Suniso 3g", "3g yog'"]) assert.equal(core.countedName(name), false, name);
  for (const name of ["BR20G xavo Kompsiz", "BR20G xavo komp siz", "БР 20Г хаво компсиз", "20g havoli bez kompressor"]) assert.equal(core.countedName(name), false, name);
  assert.equal(core.countedName("Imperial 10G E uzi"), true);
  // A motor and a condenser on one line: one row, the motor (FN160 is no HP).
  const pair = core.parseText("BR15G xavo FN160=2ta\nTohir aka oldi", at("2026-11-20T06:00:00Z")).items.map(item => [item.qty, core.rowFields("SEH", item)]);
  assert.deepEqual(pair.map(([qty, fields]) => [qty, fields.motorHp, fields.motorType, fields.unitKind, fields.counted]), [[2, 15, "G", "AGREGAT", true]]);
  const priced = core.parseText("Imperial 10G E uzi = 1ta\n10G = 1450$\nTohir aka oldi", at("2026-11-20T06:00:00Z"));
  assert.deepEqual(priced.items.map(item => [item.name, item.counted]), [["Imperial 10G E uzi", true], ["10G", false]]);
  const back = core.parseText("Imperial 10G E uzi = 1ta\nTohir akadan qaytarib oldim", at("2026-11-20T06:00:00Z"));
  assert.deepEqual(back.items.map(item => [item.direction, item.person, item.isReturn]), [["IN", "Tohir aka", true]]);
  assert.equal(core.parseText("A1 = 1ta\nAbduvohit akadan oldim", at("2026-11-20T06:00:00Z")).items[0].isReturn, false);
  // Per line: only the row written with "qaytarib oldim" is a return; a "…dan qaytarib oldim:" header covers the rows under it until the next header.
  const sentAt = at("2026-11-20T06:00:00Z"), flags = parsed => parsed.items.map(item => [item.name, item.qty, item.direction, item.person, item.isReturn]);
  assert.deepEqual(flags(core.parseText("Tohir akaga\n20g havoli = 2ta\n10g uzi = 1ta qaytarib oldim", sentAt)), [["20g havoli", 2, "OUT", "Tohir aka", false], ["10g uzi", 1, "OUT", "Tohir aka", true]]);
  assert.deepEqual(flags(core.parseText("Tohir akadan qaytarib oldim:\n10g uzi = 1ta\n5z uzi = 2ta\nAli akaga\n20g havoli = 3ta", sentAt)), [["10g uzi", 1, "IN", "Tohir aka", true], ["5z uzi", 2, "IN", "Tohir aka", true], ["20g havoli", 3, "OUT", "Ali aka", false]]);
});

test("AI path: the same counted / isReturn as the rule reader (per line, \"$\" → not counted)", async () => {
  const text = "Tohir akaga\n20g havoli = 2ta\n10g uzi = 1ta qaytarib oldim\n10G = 1450$", sentAt = at("2026-11-20T06:00:00Z");
  const ai = [["20g havoli", 2], ["10g uzi", 1], ["10G", 1450]].map(([name, qty]) => ({ date: null, name, qty, unit: "dona", direction: "OUT", person: "Tohir aka" }));
  const parsed = await core.parseMessage(text, sentAt, async () => ai);
  assert.deepEqual(parsed.items.map(item => [item.name, item.counted, item.isReturn]), [["20g havoli", true, false], ["10g uzi", true, true], ["10G", false, false]]);
  assert.deepEqual(parsed.items.map(item => [item.counted, item.isReturn]), core.parseText(text, sentAt).items.map(item => [item.counted, item.isReturn]));
});

test("UCS parser: sections set direction + party, (name) → partyNote, qty*price, a lone price after a model → 1", async () => {
  const { parseUcs } = await import("../lib/seh-kirim/ucs.ts");
  const sentAt = at("2026-11-09T11:10:00Z"), pick = parsed => parsed.items.map(item => [item.direction, item.party, item.partyNote, item.name, item.qty, ...Object.values(core.ucsModel(item.name))]);
  const out = parseUcs("8 ноябрда:\nЭшободга бердик: (Адхамака)\nDD-160A=2*1581=3162\nDD-60A=1*670", sentAt);
  assert.equal(out.status, "OK");
  assert.deepEqual(pick(out), [["OUT", "DOKON", "Адхамака", "DD-160A", 2, "DD", 160, "A"], ["OUT", "DOKON", "Адхамака", "DD-60A", 1, "DD", 60, "A"]]);
  assert.equal(day(out.items[0].docDate), "2026-11-08");
  const into = parseUcs("Боситхонакадан келди:\nBR-5Z = 2*522", sentAt);
  assert.deepEqual(pick(into), [["IN", "BOSITXON", null, "BR-5Z", 2, null, null, null]]);
  assert.deepEqual(core.classifyUnit(into.items[0].name, "UCS"), { motorHp: 5, motorType: "Z", unitKind: "QISM" });
  assert.equal(parseUcs("DJ-85A=1220", sentAt).items[0].qty, 1);
  assert.deepEqual(["DD-60A=5", "DD-60A = 150", "DD-60A=200"].map(line => parseUcs(line, sentAt).items[0].qty), [5, 150, 1]); // prices are hundreds+
  assert.deepEqual(["ДД 160 А", "DD 160 A", "DD-160A", "FNV 2-40", "FN 80"].map(name => Object.values(core.ucsModel(name)).join(" ")), ["DD 160 A", "DD 160 A", "DD 160 A", "FNV 2 ", "FN 80 "]);
  const seh = parseUcs("Ikromjon: dilshot akadan oldim\nDJ 55 A = 1 та", sentAt);
  assert.deepEqual(seh.items.map(item => [item.direction, item.party, item.qty]), [["OUT", "SEH", 1]]);
  const back = parseUcs("Акрамжонакадан келди:\nКайтариш:\nDD 140 A = 1", sentAt);
  assert.deepEqual(back.items.map(item => [item.direction, item.party, item.isReturn]), [["IN", "AKRAMJON", true]]);
  // Through the webhook save: the UCS group uses this reader and stores family / party.
  const { db, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret", analyze: async () => { throw new Error("UCS never asks the AI"); } });
  await deliver(bot, update(-100, "Эшободга бердик: (Адхамака)\nDD-160A=2*1581=3162"));
  assert.deepEqual(items.map(item => [item.family, item.modelSize, item.modelVariant, item.party, item.partyNote, item.qty, item.counted]), [["DD", 160, "A", "DOKON", "Адхамака", 2, true]]);
});

test("history import: historical → already kirim (no price), pending count unchanged; re-import adds nothing; mark/renormalize idempotent", async () => {
  const { db, items } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  await deliver(bot, update(-4868250461, "A1 = 1ta\nTohir aka oldi", { message_id: 1 }));
  const pending = core.kirimCounts(items).pending;
  const entries = [{ source: "SEH", tgMessageId: 3_000_000_000, sentAt: "2025-03-01T08:00:00Z", text: "Br-10g uzi = 2ta\nTohir aka oldi" }, { source: "UCS", tgMessageId: 61, sentAt: "2025-03-02T08:00:00Z", text: "Эшободга бердик:\nDD-60A=1*670" }];
  assert.deepEqual(await bot.importHistory(entries, true), { added: 2, duplicate: 0, check: 0, invalid: 0 });
  assert.equal(core.kirimCounts(items).pending, pending);
  const old = items.filter(item => item.historical);
  assert.equal(old.length, 2);
  assert.ok(old.every(item => item.kirimAt && item.kirimById === null && item.kirimPrice === null));
  assert.deepEqual([old.find(item => item.source === "SEH").kirimAt.toISOString(), old.find(item => item.source === "SEH").motorHp], ["2025-03-01T08:00:00.000Z", 10]);
  const count = items.length;
  assert.deepEqual(await bot.importHistory(entries, true), { added: 0, duplicate: 2, check: 0, invalid: 0 });
  assert.equal(items.length, count);
  assert.deepEqual(counts(await bot.renormalize()), { reparsed: 0, renamed: 0, done: true });
  const actions = await source("app/admin/(protected)/seh-kirim/actions.ts");
  assert.match(actions, /SET "historical" = true, "kirimAt" = "docDate" WHERE "kirimAt" IS NULL AND "docDate" < \$\{until\} AND "messageId" IN \(SELECT id FROM "SehMessage" WHERE NOT void\)`/);
  assert.match(await source("app/admin/(protected)/seh-kirim/import-form.tsx"), /const BATCH = 100;[\s\S]*!confirm\([\s\S]*name="historical" defaultChecked/);
});

test("Hisobot Excel messages: no \"tekshirish\" mark and not counted as needing a check", async () => {
  assert.equal(core.needsCheck({ parseStatus: "CHECK", author: "Hisobot Excel" }), false);
  assert.equal(core.needsCheck({ parseStatus: "CHECK", author: "Ikromjon" }), true);
  assert.equal(core.needsCheck({ parseStatus: "OK", author: null }), false);
  const { db } = fakeDb(), bot = core.createSehBot({ db, secret: "s3cret" });
  const entry = { source: "SEH", tgMessageId: 9000000001, author: "Hisobot Excel", sentAt: "2026-11-21T08:47:00Z", text: "salom" };
  assert.deepEqual(await bot.importHistory([entry, { ...entry, tgMessageId: 60, author: "Ikromjon" }], true), { added: 2, duplicate: 0, check: 1, invalid: 0 });
  const page = await readFile(new URL("../app/admin/(protected)/seh-kirim/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /parseStatus === "CHECK"/);
});
