// "💵 Naqd chiqim" tab ("Claude outputs/naqd_chiqim_maket.png"): every kassa chiqim of the month as a card, one click to the
// hisobot (lib/hisobot/sync.ts naqdDecide); decided-yes / rule entries not yet written are written on load (naqdAuto).
import { formatCount } from "@/components/ui/aurora";
import { getDb } from "@/lib/db";
import type { Actor } from "@/lib/hisobot/sync";
import { sectionChoices } from "@/lib/hisobot/kassa";
import { naqdAuto } from "@/lib/hisobot/sync";
import { sectionNames } from "./kassa-rules";
import { NaqdList } from "./oy-yopish-client";
import "./oy-yopish.css";

const sum = (values: Array<number | null>) => Math.round(values.reduce<number>((total, value) => total + (value ?? 0), 0) * 100) / 100;

export async function Naqd({ ym, user }: { ym: string; user: Actor }) {
  const db = getDb();
  const [year, month] = ym.split("-").map(Number), from = new Date(Date.UTC(year, month - 3, 1)).toISOString().slice(0, 7);
  const [kassa, all, recent, rules] = await Promise.all([naqdAuto(db, user, ym), sectionNames(), db.hisobotRow.findMany({
    where: { side: "CHIQIM", month: { ym: { gte: from, lte: ym } } }, orderBy: [{ month: { ym: "asc" } }, { position: "asc" }],
    select: { isSection: true, name: true, month: { select: { ym: true } } },
  }), db.hisobotKassaRule.findMany({ select: { categoryId: true } })]);
  const sections = sectionChoices(recent.map(row => ({ ym: row.month.ym, isSection: row.isSection, name: row.name })), ym, all);
  if (!kassa) return <p className="hb-panel hb-empty">Oy topilmadi.</p>;
  const { views } = kassa, uzs = sum(views.filter(view => view.currency === "UZS").map(view => view.amount)), written = views.filter(view => view.rowId);
  return <section className="oy" aria-label="Naqd chiqim">
    <header><p className="hb-sub">Kassadagi har bir naqd chiqim: sizning hisobotingizgami? Bitta bosish — qator darhol Oylik → CHIQIM’ga yoziladi.</p></header>
    <div className="oy-kpis">
      <div className="oy-kpi"><small>Kassada chiqim</small><b>{views.length} ta</b><span>{formatCount(uzs)} so‘m · ${formatCount(sum(views.map(view => view.usd)))}</span></div>
      <div className="oy-kpi warn"><small>⏳ Qaror kutyapti</small><b>{views.filter(view => view.status === "pending").length} ta</b><span>oy yopilmaydi</span></div>
      <div className="oy-kpi lime"><small>✓ Hisobotda</small><b>{written.length} ta · ${formatCount(sum(written.map(view => view.usd)))}</b><span>Oylik → CHIQIM</span></div>
      <div className="oy-kpi red"><small>✗ Meniki emas</small><b>{views.filter(view => view.status === "excluded").length} ta</b><span>hisobotga yozilmaydi</span></div>
    </div>
    <NaqdList ym={ym} rate={kassa.rate} closed={!!kassa.month.closedAt} sections={sections} rules={rules.map(rule => rule.categoryId)}
      views={views.map(view => ({ entryId: view.entryId, occurredAt: view.occurredAt, note: view.note, category: view.category, categoryId: view.categoryId, amount: view.amount, currency: view.currency, include: view.include, section: view.section, usd: view.usd, auto: view.auto, rowId: view.rowId, status: view.status }))}/>
  </section>;
}
