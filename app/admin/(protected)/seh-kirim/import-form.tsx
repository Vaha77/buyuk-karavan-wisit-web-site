"use client";
import { useState } from "react";
import { importHistoryBatchAction, markHistoricalAction } from "./actions";

const BATCH = 100;

/** "Telegram tarixini yuklash": the JSON file is read here and sent 100 messages at a time, with the progress shown. */
export function HistoryImport() {
  const [status, setStatus] = useState(""), [busy, setBusy] = useState(false);
  async function upload(form: HTMLFormElement) {
    const data = new FormData(form), file = data.get("file"), historical = data.get("historical") === "on";
    let entries: unknown;
    try { entries = file instanceof File && file.size ? JSON.parse(await file.text()) : null; } catch { entries = null; }
    if (!Array.isArray(entries)) { setStatus("Fayl JSON ro‘yxat emas."); return; }
    setBusy(true);
    const total = { added: 0, duplicate: 0, check: 0, invalid: 0 };
    try {
      for (let start = 0; start < entries.length; start += BATCH) {
        setStatus(`Yuklanmoqda: ${start} / ${entries.length}…`);
        const result = await importHistoryBatchAction(entries.slice(start, start + BATCH), historical);
        for (const key of Object.keys(total) as Array<keyof typeof total>) total[key] += result[key];
      }
      setStatus(`Tarix: ${total.added} qo‘shildi, ${total.duplicate} dublikat, ${total.check} tekshirish kerak${total.invalid ? `, ${total.invalid} noto‘g‘ri yozuv` : ""}.`);
    } catch {
      setStatus(`Xato: ${total.added + total.duplicate} ta xabardan keyin to‘xtadi — qayta yuklang (dublikatlar o‘tkazib yuboriladi).`);
    } finally { setBusy(false); }
  }
  async function mark(form: HTMLFormElement) {
    const before = String(new FormData(form).get("before") ?? "");
    if (!before || !confirm(`${before} gacha bo‘lgan kirim qilinmagan yozuvlar tarixiy (kirim qilingan) deb belgilansinmi?`)) return;
    setBusy(true);
    try { setStatus(`${await markHistoricalAction(before)} ta yozuv tarixiy deb belgilandi.`); }
    catch { setStatus("Xato — qayta urinib ko‘ring."); }
    finally { setBusy(false); }
  }
  return <>
    <form className="sk-edit" onSubmit={event => { event.preventDefault(); void upload(event.currentTarget); }}>
      <label>Telegram tarixini yuklash (JSON: source, tgMessageId, author, sentAt, text) <input type="file" name="file" accept=".json,application/json" required/></label>
      <label><input type="checkbox" name="historical" defaultChecked/> Eski yozuvlar — kirim qilingan deb belgilansin</label>
      <button type="submit" disabled={busy}>Yuklash</button>
    </form>
    <form className="sk-edit" onSubmit={event => { event.preventDefault(); void mark(event.currentTarget); }}>
      <label><input type="date" name="before" required aria-label="Sana"/> gacha bo‘lgan kirim qilinmaganlarni tarixiy deb belgilash</label>
      <button type="submit" disabled={busy}>Belgilash</button>
    </form>
    {status && <p className="sk-note" role="status">{status}</p>}
  </>;
}
