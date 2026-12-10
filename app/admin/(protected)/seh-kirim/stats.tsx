// "📊 Statistika" of one tab (Seh or UCS): KPI cards, motors by HP and G/Z, daily flow. Hand-drawn SVG; motion in stats-charts.tsx.
import Link from "next/link";
import { getDb } from "@/lib/db";
import { statsRange, type Source, type StatsKind } from "@/lib/seh-kirim/core";
import { sehStats } from "@/lib/seh-kirim/queries";
import { formatCount, StatCounter } from "@/components/ui/aurora";
import { StatsMotion } from "./stats-charts";
import "./stats.css";

const MONTH_NAMES = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
const KINDS: Array<[StatsKind, string]> = [["all", "Hammasi"], ["AGREGAT", "Agregat"], ["KOMPRESSOR", "Kompressor"]];
const TYPE = { G: "Plyusovoy", Z: "Minusovoy" } as const;
const DAY = 86_400_000, TZ = 5 * 3_600_000;

/** `query` = the page's other search params (src, view, month…), kept in the period / kind links; `query.kind` = all|AGREGAT|KOMPRESSOR. */
export async function SehStats({ source, period, query = {} }: { source: Source; period: string; query?: Record<string, string> }) {
  const range = statsRange(period), kind: StatsKind = query.kind === "AGREGAT" || query.kind === "KOMPRESSOR" ? query.kind : "all";
  const stats = await sehStats(getDb(), { source, from: range.from, to: range.to, prevFrom: range.prevFrom, prevTo: range.prevTo, kind });
  const href = (patch: Record<string, string>) => `/admin/seh-kirim?${new URLSearchParams({ ...query, period: range.period, kind, ...patch })}`;
  const periods = [["month", MONTH_NAMES[range.month]], ["prev", MONTH_NAMES[(range.month + 11) % 12]], ["3m", "3 oy"], ["year", "Yil"]];
  const top = stats.top3[0], change = stats.kirimSum.change;

  // Every day of the period up to today (days without rows = 0).
  const last = range.until.getTime(), byDay = new Map(stats.daily.map(row => [row.day, row.qty]));
  const days: Array<{ day: string; qty: number }> = [];
  for (let time = range.from.getTime(); time < last; time += DAY) { const day = new Date(time + TZ).toISOString().slice(0, 10); days.push({ day, qty: byDay.get(day) ?? 0 }); }

  return <section className="sk-stats" aria-label="Statistika">
    <nav className="seg sk-seg sk-period" aria-label="Davr">{periods.map(([key, label]) => <Link key={key} href={href({ period: key })} className={key === range.period ? "on" : ""} aria-current={key === range.period ? "true" : undefined}>{label}</Link>)}</nav>
    <div className="st-kpis">
      <div className="st-kpi lime" data-card><small>Kirim qilingan summa</small><StatCounter value={stats.kirimSum.current} prefix="$"/>
        <span className="st-pill">{change === null ? "oldingi davrda kirim yo‘q" : `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}% oldingi davrga nisbatan`}</span></div>
      <div className="st-kpi" data-card><small>Sexdan chiqdi</small><p><StatCounter value={stats.out.qty}/> <i>dona</i></p><span>{stats.out.records} ta yozuv · {stats.out.names} xil tovar</span></div>
      <div className="st-kpi warn" data-card><small>Kirim kutilmoqda</small><StatCounter value={stats.pending.count}/><span>{stats.pending.value === null ? "taxminiy qiymat —" : <>taxminan <b>${formatCount(stats.pending.value)}</b> qiymatda</>}</span></div>
      <div className="st-kpi" data-card><small>Eng ko‘p ketgan motor</small>{top ? <><p className="st-motor">{top.hp} HP <em>{top.type}</em></p><span>{TYPE[top.type].toLowerCase()} · {formatCount(top.qty)} ta · marka farqsiz</span></> : <p className="st-motor">—</p>}</div>
    </div>

    <div className="st-grid">
      <div className="st-card" data-card>
        <header><h2>Motorlar — quvvat va tur bo‘yicha (marka farqsiz)</h2>
          <nav className="seg sk-seg" aria-label="Motor turi">{KINDS.map(([key, label]) => <Link key={key} href={href({ kind: key })} className={key === kind ? "on" : ""} aria-current={key === kind ? "true" : undefined}>{label}</Link>)}</nav></header>
        <p className="st-legend"><i className="g"/>Plyusovoy (G) <i className="z"/>Minusovoy (Z)</p>
        {stats.motors.length ? <MotorBars motors={stats.motors}/> : <p className="st-empty">Bu davrda motor chiqmagan</p>}
        {stats.top3.length > 0 && <ol className="st-top">{stats.top3.map((row, index) => <li key={`${row.hp}${row.type}`} className={index ? "" : "first"} data-top><small>{index + 1}-o‘rin · {TYPE[row.type]}</small><b>{row.hp}{row.type}</b> — {formatCount(row.qty)} ta</li>)}</ol>}
        {stats.other > 0 && <p className="st-other">Boshqa (Bitzer va b.) — <b>{formatCount(stats.other)} ta</b></p>}
      </div>
      <div className="st-card" data-card>
        <header><h2>Kunlik oqim — dona</h2></header>
        {stats.daily.length ? <DailyLine days={days}/> : <p className="st-empty">Bu davrda sexdan hech narsa chiqmagan</p>}
        <div className="st-kinds">
          <div><small>Agregat</small><StatCounter value={stats.kinds.AGREGAT}/></div>
          <div><small>Kompressor</small><StatCounter value={stats.kinds.KOMPRESSOR}/></div>
          <div><small>Ehtiyot qism</small><StatCounter value={stats.kinds.QISM}/></div>
        </div>
      </div>
    </div>
    <StatsMotion key={`${source}-${range.period}-${kind}`}/>
  </section>;
}

/** Two bars per HP (G lime, Z blue), the value above each; wide sets scroll inside the card. */
function MotorBars({ motors }: { motors: Array<{ hp: number; G: number; Z: number }> }) {
  const group = 64, bar = 22, base = 190, top = 24, width = motors.length * group, max = Math.max(...motors.flatMap(row => [row.G, row.Z]), 1);
  return <div className="st-scroll"><svg className="st-bars" viewBox={`0 0 ${width} 220`} style={{ minWidth: Math.max(280, motors.length * 44) }} role="img" aria-label={motors.map(row => `${row.hp} HP: G ${row.G}, Z ${row.Z}`).join("; ")}>
    {motors.map((row, index) => <g key={row.hp} transform={`translate(${index * group + (group - 2 * bar - 4) / 2} 0)`}>
      {(["G", "Z"] as const).map((type, side) => {
        const height = row[type] / max * (base - top), x = side * (bar + 4);
        return row[type] > 0 && <g key={type}>
          <rect data-bar className={type === "G" ? "g" : "z"} x={x} y={base - height} width={bar} height={height} rx="5"/>
          <text data-val x={x + bar / 2} y={base - height - 6}>{formatCount(row[type])}</text>
        </g>;
      })}
      <text className="st-hp" x={bar + 2} y={212}>{row.hp} HP</text>
    </g>)}
  </svg></div>;
}

/** Area + line of the daily qty; about six dd.mm ticks. */
function DailyLine({ days }: { days: Array<{ day: string; qty: number }> }) {
  const width = 600, height = 200, pad = 12, max = Math.max(...days.map(row => row.qty), 1), step = days.length > 1 ? (width - 2 * pad) / (days.length - 1) : 0;
  const points = days.map((row, index) => [pad + index * step, height - pad - row.qty / max * (height - 2 * pad)] as const);
  const line = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const tick = Math.max(1, Math.ceil(days.length / 6));
  return <>
    <svg className="st-line" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`Kunlik oqim: ${days.length} kun, eng ko‘pi ${formatCount(max)} dona`}>
      <defs><linearGradient id="st-area-g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopOpacity=".35"/><stop offset="1" stopOpacity="0"/></linearGradient></defs>
      {[.25, .5, .75].map(part => <line key={part} className="st-gridline" x1="0" x2={width} y1={height * part} y2={height * part}/>)}
      <path data-area d={`${line} L${points.at(-1)![0].toFixed(1)} ${height} L${pad} ${height} Z`} fill="url(#st-area-g)"/>
      <path data-line d={line} pathLength={1} className="st-path"/>
    </svg>
    <p className="st-ticks">{days.filter((_, index) => index % tick === 0).map(row => <span key={row.day}>{row.day.slice(8, 10)}.{row.day.slice(5, 7)}</span>)}</p>
  </>;
}
