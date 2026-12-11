// "Oy yopish" tab ("Claude outputs/oy_yopish.png" + "kassa_filtr.png"), Mono Lime tokens: Seh/UCS group ↔ kirim, the open items'
// questions, buyers, "Kimda ochiq qoldi", the kassa chiqim filter and "🔒 Oyni yopish". Data: lib/hisobot/queries.ts + sync.ts.
import type { ReactNode } from "react";
import { getDb } from "@/lib/db";
import { formatCount } from "@/components/ui/aurora";
import { DownloadButton } from "@/components/admin/feedback";
import { usd } from "@/lib/seh-kirim/price";
import { canClose, dateText } from "@/lib/hisobot/live";
import { getOyYopish } from "@/lib/hisobot/queries";
import { monthName } from "@/lib/hisobot/stats";
import { loadKassaMonth } from "@/lib/hisobot/sync";
import { sectionNames } from "./kassa-rules";
import { BuyerInput, CloseMonth, IssueCell, KassaFilter } from "./oy-yopish-client";
import "./oy-yopish.css";

function Kpi({ label, value, hint, tone }: { label: string; value: ReactNode; hint: ReactNode; tone?: "lime" | "warn" | "red" }) {
  return <div className={`oy-kpi${tone ? ` ${tone}` : ""}`}><small>{label}</small><b>{value}</b><span>{hint}</span></div>;
}

export async function OyYopish({ ym }: { ym: string }) {
  const db = getDb();
  const [oy, kassa, previousOpen, sections, month] = await Promise.all([getOyYopish(ym), loadKassaMonth(db, ym), db.hisobotMonth.count({ where: { ym: { lt: ym }, closedAt: null } }), sectionNames(), db.hisobotMonth.findUnique({ where: { ym }, select: { closedById: true } })]);
  if (!kassa) return <p className="hb-empty">Oy topilmadi.</p>;
  const closedAt = kassa.month.closedAt, closedBy = closedAt && month?.closedById ? (await db.adminUser.findUnique({ where: { id: month.closedById }, select: { name: true } }))?.name : null;
  const check = canClose({ closed: !!closedAt, previousOpen: previousOpen > 0, kassa: kassa.views });
  const { SEH, UCS } = oy.kpis, name = monthName(ym);

  return <section className="oy" aria-label="Oy yopish">
    <header><h2>Oy yopish — <em>{name}</em></h2><p className="hb-sub">Guruhda chiqqan har bir tovar ↔ siz kirim qilganingiz. Farq bo‘lsa — oy yopilmaydi, savol beriladi.</p></header>

    <div className="oy-kpis">
      <Kpi label="Guruhda chiqdi (Seh + UCS)" value={formatCount(SEH.outQty + UCS.outQty)} hint={`dona · ${SEH.messages + UCS.messages} xabar · Seh ${formatCount(SEH.outQty)} · UCS ${formatCount(UCS.outQty)}`}/>
      <Kpi label="✓ Kirim qilindi" tone="lime" value={formatCount(SEH.doneQty + UCS.doneQty)} hint="dona · hisobotda"/>
      <Kpi label="⏳ Kirim qilinmadi" tone="warn" value={formatCount(SEH.pendingQty + UCS.pendingQty)} hint="dona · javob kutilmoqda"/>
      <Kpi label="✏ Guruhda tahrir / o‘chirish" tone="red" value={SEH.edited + UCS.edited + SEH.deleted + UCS.deleted} hint={`${SEH.edited + UCS.edited} tahrir · ${SEH.deleted + UCS.deleted} o‘chirish — bot xabar bergan`}/>
    </div>

    <div className="oy-cols">
      <article className="oy-card">
        <h3>⏳ Kirim qilinmaganlar — savol</h3>
        <p className="hb-sub">Kim chiqargan, kim olgan (guruh matnidan), qachon. Har biriga holat qo‘yiladi.</p>
        {oy.pending.length ? <div className="hb-wrap"><table className="hb-table oy-table">
          <thead><tr><th>Guruh sanasi</th><th>Nomi</th><th className="r">Soni</th><th>Chiqargan</th><th>Olgan (guruhda)</th><th>Holat</th></tr></thead>
          <tbody>{oy.pending.map(item => <tr key={item.id}>
            <td className="hb-date">{dateText(item.groupDate).slice(0, 5)}{item.carried && <small className="hb-note">oldingi oydan</small>}</td>
            <td>{item.name}<small className="hb-note">{item.source}{item.kind === "CHIQIM" ? " · ⏳ Chiqim qilinmagan" : item.kind === "FILTER" ? " · ? Filtr kutyapti" : ""}</small></td>
            <td className="r">{formatCount(item.qty)}</td><td>{item.author ?? "—"}</td><td>{item.receiver ?? "—"}</td>
            <td><IssueCell id={item.id} status={item.status} note={item.note} days={item.days}/></td>
          </tr>)}</tbody>
        </table></div> : <p className="hb-empty">Hammasi kirim qilingan ✓</p>}
      </article>

      <article className="oy-card">
        <h3>👤 Kimda ochiq qoldi</h3>
        <p className="hb-sub">Oy oxiri suhbat uchun</p>
        {oy.holders.length ? <ul className="oy-holders">{oy.holders.map(item => <li key={item.holder}>{item.holder}<b>{item.count} ta · {formatCount(item.qty)} dona</b></li>)}</ul> : <p className="hb-empty">Hech kimda ochiq yo‘q</p>}
        {oy.pendingValue.count > 0 && <p className="hb-note">Taxminiy qiymati: {usd(oy.pendingValue.value)} ({oy.pendingValue.priced} / {oy.pendingValue.count} tasi narxli)</p>}
        <div className="oy-btns">
          <CloseMonth ym={ym} closed={!!closedAt} ok={check.ok}/>
          <DownloadButton href={`/admin/hisobot/export?ym=${ym}&list=pending`} className="btn-ghost" label="📥 Ro‘yxat (Excel)" fallbackName={`oy-yopish-${ym}.xlsx`}/>
        </div>
        {closedAt ? <p className="oy-closed">🔒 Yopilgan: {dateText(closedAt)}{closedBy ? ` · ${closedBy}` : ""}</p>
          : !check.ok && <ul className="oy-reasons">{check.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
        <p className="hb-note">Yopilganda: {name} hisoboti qulflanadi. Ochiq qolganlar keyingi oy ro‘yxatiga o‘tadi — kirim qilinsa, keyingi oy hisobotiga eski sana bilan yoziladi.</p>
      </article>
    </div>

    {oy.noBuyer.length > 0 && <article className="oy-card oy-yellow">
      <h3>Kirim qilingan, lekin Kimga yozilmagan · {oy.noBuyer.length}</h3>
      <div className="hb-wrap"><table className="hb-table oy-table">
        <thead><tr><th>Guruh sanasi</th><th>Nomi</th><th className="r">Soni</th><th className="r">Narx</th><th>Kimga / izoh</th></tr></thead>
        <tbody>{oy.noBuyer.map(item => <tr key={item.id}>
          <td className="hb-date">{dateText(item.groupDate).slice(0, 5)}</td><td>{item.name}<small className="hb-note">{item.source}</small></td>
          <td className="r">{formatCount(item.qty)}</td><td className="r hb-money">{usd(item.price)}</td><td><BuyerInput id={item.id}/></td>
        </tr>)}</tbody>
      </table></div>
    </article>}

    <KassaFilter ym={ym} name={name} rate={kassa.rate} closed={!!closedAt} sections={sections}
      views={kassa.views.map(view => ({ entryId: view.entryId, occurredAt: view.occurredAt, note: view.note, category: view.category, amount: view.amount, currency: view.currency, include: view.include, section: view.section, text: view.text, usd: view.usd, auto: view.auto, rowId: view.rowId, status: view.status }))}/>
  </section>;
}
