// "Abdulvohid hisobot" 📊 Statistika ("Claude outputs/Hisobot_dashboard.html", Mono Lime tokens): numbers from lib/hisobot/stats.ts
// (pure, tested); SVG drawn here; motion: SeasonMotion (card enters the viewport → .on; stats.css animates, none for reduced motion).
import type { ReactNode } from "react";
import { MONTHS_LONG } from "@/lib/dashboard/format";
import { loadHisobot, loadPendingValue } from "@/lib/hisobot/queries";
import { compact, hisobotStats, monthName, type HisobotStats as Stats } from "@/lib/hisobot/stats";
import { formatCount } from "@/components/ui/aurora";
import { SeasonMotion } from "../seh-kirim/season-charts";
import "./stats.css";

type Params = { year?: string; compare?: string; from?: string; to?: string };
const SHORT = ["Yan", "Fev", "Mar", "Apr", "May", "Iyun", "Iyul", "Avg", "Sen", "Okt", "Noy", "Dek"];
const C = 2 * Math.PI * 70;
const COLORS = ["var(--lime)", "#38bdf8", "#f472b6", "#fb923c", "#a78bfa", "#4ade80"];
const mon = (ym: string) => Number(ym.slice(5)) - 1;
const short = (ym: string) => `${SHORT[mon(ym)]} ${ym.slice(2, 4)}`;
const yearParam = (value?: string) => /^\d{4}$/.test(value ?? "") ? Number(value) : undefined;
const monthParam = (value?: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? "") ? value : undefined;
/** 1 / 2 / 2.5 / 5 × 10ⁿ ≥ raw: axis steps. */
const nice = (raw: number) => { const power = 10 ** Math.floor(Math.log10(raw || 1)); return [1, 2, 2.5, 5, 10].map(step => step * power).find(step => step >= raw)!; };
/** Older years grey (the oldest darkest), the last year `now`. */
const tone = (at: number, count: number, now: string) => at === count - 1 ? now : `color-mix(in srgb, var(--mut) ${Math.round(45 + 55 * at / Math.max(1, count - 2))}%, transparent)`;
const arrow = (pct: number | null, good: boolean) => pct === null ? <span className="hs-mut">—</span> : <span className={(pct >= 0) === good ? "hs-up" : "hs-dn"}>{pct >= 0 ? "↑" : "↓"} {Math.abs(pct)}%</span>;
const Count = ({ value, pre = "" }: { value: number; pre?: string }) => <b data-count={Math.abs(value)} data-pre={pre}>{pre}{formatCount(Math.abs(value))}</b>;

export async function HisobotStats({ params }: { params: Params }) {
  const [{ chain, cats }, pending] = await Promise.all([loadHisobot(), loadPendingValue()]);
  if (!chain.length) return <section className="hs" aria-label="Statistika"><p className="hs-empty">Hali hisobot yuklanmagan.</p></section>;
  const allYears = [...new Set(chain.map(month => Number(month.ym.slice(0, 4))))].reverse();
  const from = monthParam(params.from), to = monthParam(params.to);
  const stats = hisobotStats(chain, cats, { year: yearParam(params.year), compare: yearParam(params.compare), from, to }, pending);
  const { kpis, series, year } = stats, first = series[0], last = series.at(-1);

  return <section className="hs" aria-label="Statistika">
    <form className="hs-filter" action="/admin/hisobot">
      <input type="hidden" name="view" value="stats"/>
      <label className="on"><small>Yil</small><select name="year" defaultValue={year}>{allYears.map(item => <option key={item}>{item}</option>)}</select></label>
      <label><small>Taqqoslash</small><select name="compare" defaultValue={stats.compare}>{allYears.map(item => <option key={item}>{item}</option>)}</select></label>
      <label className="hs-range"><small>Davr</small><span>
        <input type="month" name="from" defaultValue={from ?? chain[0].ym} aria-label="Oydan"/>–<input type="month" name="to" defaultValue={to ?? chain.at(-1)!.ym} aria-label="Oygacha"/>
      </span></label>
      <button type="submit" className="btn-ghost">Ko‘rsatish</button>
    </form>

    {!last ? <p className="hs-empty">Bu davrda hisobot yo‘q.</p> : <>
      <div className="hs-kpis">
        <Kpi icon="M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4" label={`Astatka hozir · ${short(last.ym)}`} value={<Count value={kpis.astatka.value} pre={kpis.astatka.value < 0 ? "−" : ""}/>}>
          {arrow(kpis.astatka.pct, true)} <small>boshida {formatCount(kpis.astatka.start)}</small></Kpi>
        <Kpi icon="M12 19V5M5 12l7-7 7 7" label={`Kirim · ${year} (${kpis.kirim.months} oy)`} value={<Count value={kpis.kirim.value}/>}>
          <Versus flow={kpis.kirim} good/></Kpi>
        <Kpi icon="M12 5v14M5 12l7 7 7-7" label={`Chiqim · ${year} (${kpis.chiqim.months} oy)`} value={<Count value={kpis.chiqim.value}/>}>
          <Versus flow={kpis.chiqim} good={false}/></Kpi>
        <Kpi icon="M3 17l6-6 4 4 8-8M14 7h7v7" label="Eng katta o‘sish" value={kpis.best && kpis.best.delta > 0 ? <Count value={kpis.best.delta} pre="+"/> : <b>—</b>}>
          {kpis.best && kpis.best.delta > 0 && <span className="hs-up">{monthName(kpis.best.ym)}</span>}</Kpi>
        <Kpi icon="M3 7l6 6 4-4 8 8M14 17h7v-7" label="Eng katta tushish" value={kpis.worst && kpis.worst.delta < 0 ? <Count value={kpis.worst.delta} pre="−"/> : <b>—</b>}>
          {kpis.worst && kpis.worst.delta < 0 && <span className="hs-dn">{monthName(kpis.worst.ym)}</span>}</Kpi>
        <Kpi icon="M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM3 10h18M8 3v4M16 3v4" label="O‘sgan oylar" value={<b>{kpis.growth.count} / {kpis.growth.total}</b>}>
          <small>qolganlari — tushgan</small></Kpi>
        {kpis.pending && <Kpi icon="M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z" label="Kirim qilinmagan qiymati" value={<Count value={kpis.pending.value}/>}>
          <small>{kpis.pending.count} ta tovar{kpis.pending.priced < kpis.pending.count ? ` · ${kpis.pending.count - kpis.pending.priced} tasi narxsiz` : ""}</small></Kpi>}
      </div>

      <div className="hs-row hs-r1">
        <Card title="Astatka — oy oxiri qoldig‘i" hint={`${monthName(first.ym)} → ${monthName(last.ym)} · ${series.length} oy`}><Chain stats={stats}/></Card>
        <Card title={`Chiqim qayerga ketdi · ${year}`} red><Donut items={stats.donuts.chiqim} label={`Chiqim · ${year}`}/></Card>
      </div>
      <Card title="Har oy o‘sish va tushish" hint={<Legend items={[["var(--up)", "astatka o‘sdi"], ["var(--red)", "astatka tushdi"]]}/>}><Growth stats={stats}/></Card>
      <div className="hs-row hs-r1">
        <Card title="Kirim va chiqim — oyma-oy" hint={<Legend items={[["var(--lime)", "kirim"], ["var(--red)", "chiqim"]]}/>}><Pairs stats={stats}/></Card>
        <Card title={`Kirim qayerdan · ${year}`}><Donut items={stats.donuts.kirim} label={`Kirim · ${year}`}/></Card>
      </div>

      <div className="hs-row hs-r3">
        <Card title={`${year} — oyma-oy hisob`} hint="astatka + kirim − chiqim = qoldiq">
          <div className="hs-scroll"><table className="hs-table">
            <thead><tr><th>Oy</th><th className="r">Astatka</th><th className="r">Kirim</th><th className="r">Chiqim</th><th className="r">Qoldiq</th><th className="r">O‘zgarish</th></tr></thead>
            <tbody>{stats.table.map(month => <tr key={month.ym}>
              <th>{MONTHS_LONG[mon(month.ym)]}</th><td className="r">{formatCount(month.astatka)}</td>
              <td className="r hs-g">+{formatCount(month.kirim)}</td><td className="r hs-rd">−{formatCount(month.chiqim)}</td>
              <td className="r"><b>{formatCount(month.qoldiq)}</b></td>
              <td className={`r ${month.delta >= 0 ? "hs-up" : "hs-dn"}`}>{month.delta >= 0 ? "▲" : "▼"} {formatCount(Math.abs(month.delta))}</td>
            </tr>)}</tbody>
          </table></div>
        </Card>
        <div className="hs-stack">
          <ByYear title="Kirim — yillar bo‘yicha" stats={stats} side="kirim"/>
          <ByYear title="Chiqim — yillar bo‘yicha" stats={stats} side="chiqim"/>
        </div>
      </div>

      {stats.insights.length > 0 && <div className="hs-card hs-ins" data-card><h4>💡 Xulosalar</h4>
        {stats.insights.map(([icon, before, bold, after]) => <div key={bold}><span aria-hidden>{icon}</span><p>{before}<b>{bold}</b>{after}</p></div>)}
      </div>}
    </>}
    <SeasonMotion/>
  </section>;
}

function Kpi({ icon, label, value, children }: { icon: string; label: string; value: ReactNode; children: ReactNode }) {
  return <div className="hs-card hs-kpi" data-card>
    <i className="hs-ic"><svg viewBox="0 0 24 24" aria-hidden><path d={icon}/></svg></i>
    <div><small>{label}</small>{value}<p>{children}</p></div>
  </div>;
}

function Versus({ flow, good }: { flow: Stats["kpis"]["kirim"]; good: boolean }) {
  return flow.compareValue === null ? <small>{flow.compare} bilan taqqoslab bo‘lmaydi</small> : <>{arrow(flow.pct, good)} <small>{flow.compare} shu {flow.months} oyga</small></>;
}

function Card({ title, hint, red, children }: { title: string; hint?: ReactNode; red?: boolean; children: ReactNode }) {
  return <article className="hs-card" data-card>
    <h3><i className={red ? "red" : undefined}/>{title}{hint && <small>{hint}</small>}</h3>
    {children}
  </article>;
}

function Legend({ items }: { items: Array<[string, string]> }) {
  return <span className="hs-leg">{items.map(([color, label]) => <span key={label}><i style={{ background: color }}/>{label}</span>)}</span>;
}

/** Month-end qoldiq, all months of the period; dashed line + year at each January. */
function Chain({ stats: { series } }: { stats: Stats }) {
  const values = series.map(month => month.qoldiq), lo = Math.min(...values), hi = Math.max(...values);
  const step = nice((hi - lo) / 3 || Math.abs(hi) / 3 || 1), bottom = Math.floor(lo / step) * step, top = Math.max(Math.ceil(hi / step) * step, bottom + step);
  const x = (at: number) => series.length > 1 ? 70 + at * 760 / (series.length - 1) : 450, y = (value: number) => 232 - (value - bottom) / (top - bottom) * 196;
  const points = series.map((month, at) => `${x(at)},${y(month.qoldiq)}`).join(" L");
  // first, last, every Yanvar / Iyul — dropping one that would touch the previous label (the last always stays)
  const marks = series.map((_, at) => at).filter(at => at === 0 || at === series.length - 1 || mon(series[at].ym) % 6 === 0)
    .reduce<number[]>((kept, at) => at === series.length - 1 ? [...kept.filter(prev => x(at) - x(prev) >= 60), at] : !kept.length || x(at) - x(kept.at(-1)!) >= 60 ? [...kept, at] : kept, []);
  const labels = marks.map(at => <text key={at} className="hs-ax" x={x(at)} y="258">{short(series[at].ym)}</text>);
  const pill = (at: number) => <g className="hs-dot"><rect x={Math.min(Math.max(x(at) - 40, 2), 818)} y={y(series[at].qoldiq) - 36} width="80" height="24" rx="7"/>
    <text x={Math.min(Math.max(x(at), 42), 858)} y={y(series[at].qoldiq) - 19}>{compact(series[at].qoldiq)}</text></g>;
  return <div className="hs-scroll"><svg className="hs-chart" viewBox="0 0 900 266" style={{ minWidth: 640 }} role="img" aria-label={`Astatka: ${series.map(month => `${short(month.ym)} ${compact(month.qoldiq)}`).join(", ")}`}>
    <defs><linearGradient id="hs-gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--lime)" stopOpacity=".32"/><stop offset="1" stopColor="var(--lime)" stopOpacity="0"/></linearGradient></defs>
    {Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, at) => bottom + at * step).map(value => <g key={value} className="hs-grid">
      <line x1="70" x2="830" y1={y(value)} y2={y(value)}/><text x="62" y={y(value) + 4}>{compact(value)}</text></g>)}
    {series.map((month, at) => at > 0 && mon(month.ym) === 0 && <g key={month.ym} className="hs-year">
      <line x1={x(at)} x2={x(at)} y1="20" y2="232"/><text x={x(at) + 5} y="30">{month.ym.slice(0, 4)}</text></g>)}
    {labels}
    <path className="hs-area" d={`M${points} L${x(series.length - 1)},232 L${x(0)},232 Z`} fill="url(#hs-gr)"/>
    <path className="hs-ln" d={`M${points}`}/>
    {series.map((month, at) => <circle key={month.ym} className="hs-dot" cx={x(at)} cy={y(month.qoldiq)} r="3.5"/>)}
    {pill(0)}{series.length > 1 && pill(series.length - 1)}
  </svg></div>;
}

const monthLabel = (ym: string, at: number) => at === 0 || mon(ym) % 6 === 0 ? `${SHORT[mon(ym)]}’${ym.slice(2, 4)}` : SHORT[mon(ym)];

/** Astatka change per month: green up / red down from the zero line, value on each bar. */
function Growth({ stats: { series } }: { stats: Stats }) {
  const width = Math.max(1000, series.length * 48 + 40), step = (width - 40) / series.length, bar = Math.min(40, step * .8);
  const max = Math.max(1, ...series.map(month => Math.abs(month.delta))), h = (value: number) => Math.max(1, Math.abs(value) / max * 86);
  return <div className="hs-scroll"><svg className="hs-chart" viewBox={`0 0 ${width} 226`} style={{ minWidth: width * .72 }} role="img" aria-label={`O‘sish va tushish: ${series.map(month => `${short(month.ym)} ${compact(month.delta)}`).join(", ")}`}>
    <line className="hs-zero" x1="20" x2={width - 10} y1="104" y2="104"/>
    {series.map((month, at) => {
      const cx = 30 + at * step + step / 2, up = month.delta >= 0;
      return <g key={month.ym}>
        <rect className={`hs-bar ${up ? "hs-bu" : "hs-bd"}`} x={cx - bar / 2} y={up ? 104 - h(month.delta) : 104} width={bar} height={h(month.delta)} rx="4" style={{ animationDelay: `${at * .03}s` }}/>
        <text className={`hs-val ${up ? "hs-up" : "hs-dn"}`} x={cx} y={up ? 98 - h(month.delta) : 118 + h(month.delta)}>{up ? "+" : ""}{compact(month.delta)}</text>
        <text className={`hs-ax${mon(month.ym) === 0 ? " on" : ""}`} x={cx} y="220">{monthLabel(month.ym, at)}</text>
      </g>;
    })}
  </svg></div>;
}

/** Kirim (lime) and chiqim (red) side by side per month. */
function Pairs({ stats: { series } }: { stats: Stats }) {
  const width = Math.max(900, series.length * 30 + 60), step = (width - 60) / series.length, bar = Math.min(16, step * .4);
  const tick = nice(Math.max(1, ...series.flatMap(month => [month.kirim, month.chiqim])) / 2), y = (value: number) => 214 - value / (tick * 2) * 190;
  return <div className="hs-scroll"><svg className="hs-chart" viewBox={`0 0 ${width} 244`} style={{ minWidth: width * .7 }} role="img" aria-label={`Kirim / chiqim: ${series.map(month => `${short(month.ym)} ${compact(month.kirim)} / ${compact(month.chiqim)}`).join(", ")}`}>
    {[0, 1, 2].map(at => <g key={at} className="hs-grid"><line x1="54" x2={width - 6} y1={y(at * tick)} y2={y(at * tick)}/><text x="48" y={y(at * tick) + 4}>{compact(at * tick)}</text></g>)}
    {series.map((month, at) => {
      const cx = 58 + at * step + step / 2;
      return <g key={month.ym}>
        <rect className="hs-bar hs-bk" x={cx - bar - 1} y={y(month.kirim)} width={bar} height={214 - y(month.kirim)} rx="2" style={{ animationDelay: `${at * .02}s` }}/>
        <rect className="hs-bar hs-bc" x={cx + 1} y={y(month.chiqim)} width={bar} height={214 - y(month.chiqim)} rx="2" style={{ animationDelay: `${at * .02 + .05}s` }}/>
        {(at === 0 || at === series.length - 1 || mon(month.ym) % 6 === 0) && <text className="hs-ax" x={cx} y="236">{short(month.ym)}</text>}
      </g>;
    })}
  </svg></div>;
}

function Donut({ items, label }: { items: Stats["donuts"]["kirim"]; label: string }) {
  const total = items.reduce((sum, item) => sum + item.total, 0);
  if (!total) return <p className="hs-empty">Ma’lumot yo‘q</p>;
  const starts = items.map((_, at) => items.slice(0, at).reduce((sum, item) => sum + item.total, 0) / total * C);
  const color = (item: { category: string }, at: number) => item.category === "Boshqalar" ? "var(--dim)" : COLORS[at % COLORS.length];
  return <div className="hs-dwrap">
    <svg viewBox="0 0 200 200" className="hs-dsv" role="img" aria-label={`${label}: ${items.map(item => `${item.category} ${item.pct}%`).join(", ")}`}>
      <circle cx="100" cy="100" r="70" className="hs-ring"/>
      {items.map((item, at) => {
        const length = item.total / total * C, offset = starts[at];
        return item.total > 0 && <circle key={item.category} cx="100" cy="100" r="70" className="hs-arc" stroke={color(item, at)} strokeDasharray={`${Math.max(0, length - 2)} ${C}`} strokeDashoffset={-offset} transform="rotate(-90 100 100)" style={{ transitionDelay: `${at * .12}s` }}/>;
      })}
      <text x="100" y="94" className="hs-dl">{label}</text><text x="100" y="120" className="hs-dt">{compact(total)}</text>
    </svg>
    <ul className="hs-dleg">{items.map((item, at) => <li key={item.category}><i style={{ background: color(item, at) }}/>{item.category}<b>{compact(item.total)}</b><em>{item.pct}%</em></li>)}</ul>
  </div>;
}

function ByYear({ title, stats: { byYear }, side }: { title: string; stats: Stats; side: "kirim" | "chiqim" }) {
  const rows = byYear[side], years = byYear.years, max = Math.max(1, ...rows.flatMap(row => row.totals)), now = side === "kirim" ? "var(--lime)" : "var(--red)";
  return <article className="hs-card" data-card>
    <h3><i className={side === "chiqim" ? "red" : undefined}/>{title}<small>{side === "kirim" ? years.map(item => item.months < 12 ? `${item.year} (${item.months} oy)` : item.year).join(" · ") : `TOP-${rows.length}`}</small></h3>
    {rows.length ? <div className="hs-scroll"><table className="hs-table">
      <thead><tr><th/>{years.map(item => <th key={item.year}>{item.year}</th>)}{years.length > 1 && <th className="r">{String(years.at(-2)!.year).slice(2)}→{String(years.at(-1)!.year).slice(2)}</th>}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.category}>
        <th>{row.category === byYear.other ? `${row.category} ${side}` : row.category}</th>
        {row.totals.map((total, at) => <td key={at}><span className="hs-hb"><i style={{ width: `${Math.max(0, total) / max * 100}%`, background: tone(at, years.length, now) }}/></span><b>{total ? compact(total) : "—"}</b></td>)}
        {years.length > 1 && <td className="r">{arrow(row.change, side === "kirim")}</td>}
      </tr>)}</tbody>
    </table></div> : <p className="hs-empty">Ma’lumot yo‘q</p>}
  </article>;
}
