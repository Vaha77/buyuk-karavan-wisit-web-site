// "📊 Statistika" of one tab: Ikromjon seh (motors by HP + G/Z) or UCS (isparitel DD/DJ, kondensator FN/FNV).
// Numbers come from lib/seh-kirim/stats.ts (pure, tested); charts are hand-drawn SVG; motion in stats-charts.tsx.
import Link from "next/link";
import type { CSSProperties } from "react";
import { getDb } from "@/lib/db";
import type { Source } from "@/lib/seh-kirim/core";
import { change, FAMILIES, FAMILY_LABEL, loadStats, monthLabel, sehMotorStats, statsPeriod, topBuyers, ucsStats, type Line, type StatsKind } from "@/lib/seh-kirim/stats";
import { usd } from "@/lib/seh-kirim/price";
import { formatCount, StatCounter } from "@/components/ui/aurora";
import { StatsMotion } from "./stats-charts";
import "./stats.css";

const PERIODS = [["month", "Joriy oy"], ["prev", "Oldingi oy"], ["3m", "3 oy"], ["6m", "6 oy"], ["year", "Yil"], ["all", "Barchasi"]];
const KINDS: Array<[StatsKind, string]> = [["all", "Hammasi"], ["AGREGAT", "Agregat"], ["KOMPRESSOR", "Kompressor"]];
const VARIANTS = [["", "A/T birga"], ["A", "A"], ["T", "T"]];
const FAMILY_CLASS: Record<string, string> = { DD: "f1", DJ: "f2", FN: "f3", FNV: "f4" };
const TYPE = { G: "Plyusovoy", Z: "Minusovoy" } as const;
type Query = Record<string, string | undefined>;

/** `query` = the page's other search params (src, view, kind, variant, from, to), kept in every link; `period` = month|prev|3m|6m|year|all|range. */
export async function SehStats({ source, period, query = {} }: { source: Source; period: string; query?: Query }) {
  const range = statsPeriod({ period, from: query.from, to: query.to });
  const kind: StatsKind = query.kind === "AGREGAT" || query.kind === "KOMPRESSOR" ? query.kind : "all";
  const variant = query.variant === "A" || query.variant === "T" ? query.variant : undefined;
  const { rows, prev, months } = await loadStats(getDb(), source, range);
  const isRange = range.period === "range";
  const keep: Query = { ...query, period: range.period, from: isRange ? range.first! : undefined, to: isRange ? range.last : undefined };
  const params = (patch: Query) => new URLSearchParams(Object.entries({ ...keep, ...patch }).filter((pair): pair is [string, string] => !!pair[1]));
  const href = (patch: Query) => `/admin/seh-kirim?${params(patch)}`;

  return <section className="sk-stats" aria-label="Statistika">
    <div className="st-tools">
      <nav className="seg sk-seg st-period" aria-label="Davr">{PERIODS.map(([key, label]) => <Link key={key} href={href({ period: key, from: undefined, to: undefined })} className={key === range.period ? "on" : ""} aria-current={key === range.period ? "true" : undefined}>{label}</Link>)}</nav>
      <form className={`st-range${isRange ? " on" : ""}`} action="/admin/seh-kirim">
        {(["src", "view", "kind", "variant"] as const).map(key => query[key] && <input key={key} type="hidden" name={key} value={query[key]}/>)}
        <input type="hidden" name="period" value="range"/>
        <input type="month" name="from" defaultValue={months[0]} pattern="\d{4}-\d{2}" required aria-label="Oydan"/>
        <span aria-hidden>–</span>
        <input type="month" name="to" defaultValue={range.last} pattern="\d{4}-\d{2}" required aria-label="Oygacha"/>
        <button type="submit" className="btn-ghost">Ko‘rsatish</button>
      </form>
      <a className="btn-ghost st-xls" href={`/admin/seh-kirim/stats-export?${params({ view: undefined, kind: undefined, variant: undefined, src: source === "UCS" ? "ucs" : "seh" })}`}>📥 Statistika Excel</a>
    </div>
    <p className="st-span">{monthLabel(months[0])}{months.length > 1 ? ` – ${monthLabel(months.at(-1)!)}` : ""} · {months.length} oy</p>
    {source === "SEH" ? <SehView rows={rows} prev={range.prevFrom ? prev : null} prevMonths={range.prevMonths} months={months} kind={kind} href={href}/>
      : <UcsView rows={rows} months={months} variant={variant} href={href}/>}
    <Buyers rows={rows}/>
    <StatsMotion key={`${source}-${range.period}-${months[0]}-${months.length}-${kind}-${variant}`}/>
  </section>;
}

type Rows = Awaited<ReturnType<typeof loadStats>>["rows"];
const pctOf = (part: number, total: number) => total ? Math.round(part / total * 100) : 0;
const seg = (items: string[][], current: string, href: (key: string) => string, label: string) =>
  <nav className="seg sk-seg" aria-label={label}>{items.map(([key, text]) => <Link key={key} href={href(key)} className={key === current ? "on" : ""} aria-current={key === current ? "true" : undefined}>{text}</Link>)}</nav>;

function SehView({ rows, prev, prevMonths, months, kind, href }: { rows: Rows; prev: Rows | null; prevMonths: string[]; months: string[]; kind: StatsKind; href: (patch: Query) => string }) {
  const seh = sehMotorStats(rows, months, kind), before = prev && sehMotorStats(prev, prevMonths, kind).total, delta = before === null ? null : change(seh.total, before);
  const top = seh.top && { hp: parseInt(seh.top.key), type: seh.top.key.slice(-1) as "G" | "Z", qty: seh.top.total };
  return <>
    <div className="st-kpis">
      <div className="st-kpi lime" data-card><small>Jami motor</small><StatCounter value={seh.total}/>
        <span className="st-pill">{before === null ? "butun davr" : delta === null ? "oldingi davrda yo‘q" : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)}% oldingi davrga nisbatan`}</span></div>
      {(["G", "Z"] as const).map(type => <div key={type} className="st-kpi" data-card><small>{TYPE[type]} ({type})</small>
        <p><StatCounter value={seh[type]}/> <i>{pctOf(seh[type], seh.total)}%</i></p>
        <span className="st-meter"><i data-hbar className={type.toLowerCase()} style={{ width: `${pctOf(seh[type], seh.total)}%` }}/></span></div>)}
      <div className="st-kpi" data-card><small>Eng ko‘p ketgan motor</small>{top ? <><p className="st-motor">{top.hp} HP <em>{top.type}</em></p><span>{TYPE[top.type].toLowerCase()} · {formatCount(top.qty)} ta · marka farqsiz</span></> : <p className="st-motor">—</p>}</div>
    </div>

    <div className="st-grid">
      <div className="st-card" data-card>
        <header><h2>Motorlar — quvvat va tur bo‘yicha (marka farqsiz)</h2>{seg(KINDS, kind, key => href({ kind: key === "all" ? undefined : key }), "Motor turi")}</header>
        <p className="st-legend"><i className="g"/>Plyusovoy (G) <i className="z"/>Minusovoy (Z)</p>
        {seh.bars.length ? <MotorBars motors={seh.bars}/> : <p className="st-empty">Bu davrda motor chiqmagan</p>}
      </div>
      <div className="st-card" data-card>
        <header><h2>Plyusovoy va minusovoy — oyma-oy</h2></header>
        <p className="st-legend"><i className="g"/>G <i className="z"/>Z</p>
        <Lines months={months} series={[{ cls: "g", label: "G", values: seh.plusMinus.G }, { cls: "z", label: "Z", values: seh.plusMinus.Z }]}/>
      </div>
    </div>

    <div className="st-card" data-card>
      <header><h2>Har oy TOP-3</h2></header>
      <div className="st-scroll"><table className="st-table">
        <thead><tr><th>Oy</th><th>1-o‘rin</th><th>2-o‘rin</th><th>3-o‘rin</th><th className="r">G</th><th className="r">Z</th><th className="r">Jami</th></tr></thead>
        <tbody>{seh.monthly.map(month => <tr key={month.month}><th scope="row">{monthLabel(month.month)}</th>
          {[0, 1, 2].map(place => <td key={place}>{month.top[place] ? <><b>{month.top[place].label}</b> — {formatCount(month.top[place].qty)} ta</> : "—"}</td>)}
          <td className="r">{formatCount(month.G)}</td><td className="r">{formatCount(month.Z)}</td><td className="r"><b>{formatCount(month.total)}</b></td></tr>)}</tbody>
      </table></div>
    </div>

    <div className="st-card" data-card>
      <header><h2>Motor × oy</h2></header>
      {seh.heat.length ? <Heatmap lines={seh.heat} months={months} jami={seh.jami} label="Motor"/> : <p className="st-empty">Bu davrda motor chiqmagan</p>}
    </div>

    <div className="st-grid half">
      <div className="st-card" data-card><header><h2>Bitzer va boshqa (HP yozilmagan)</h2></header><Totals lines={seh.bitzer}/></div>
      <div className="st-card" data-card><header><h2>Boshqa N HP (G/Z harfsiz)</h2></header><Totals lines={seh.otherHp}/></div>
    </div>
  </>;
}

function UcsView({ rows, months, variant, href }: { rows: Rows; months: string[]; variant?: "A" | "T"; href: (patch: Query) => string }) {
  const ucs = ucsStats(rows, months, variant);
  return <>
    <div className="st-kpis">
      {FAMILIES.map(family => <div key={family} className="st-kpi" data-card><small><i className={`st-dot ${FAMILY_CLASS[family]}`}/>{FAMILY_LABEL[family]}</small>
        <StatCounter value={ucs.families[family]}/><span>{pctOf(ucs.families[family], ucs.total)}% · jami {formatCount(ucs.total)} ta</span></div>)}
    </div>

    <div className="st-grid">
      <div className="st-card" data-card>
        <header><h2>UCS’dan berildi — oyma-oy</h2></header>
        <p className="st-legend">{FAMILIES.map(family => <span key={family}><i className={FAMILY_CLASS[family]}/>{family}</span>)}</p>
        {ucs.total ? <Stacked months={months} lines={ucs.monthly}/> : <p className="st-empty">Bu davrda UCS’dan olinmagan</p>}
      </div>
      <div className="st-card" data-card>
        <header><h2>Kimga berildi</h2></header>
        {ucs.parties.length ? <HBars lines={ucs.parties}/> : <p className="st-empty">—</p>}
      </div>
    </div>

    <div className="st-card" data-card>
      <header><h2>TOP modellar</h2>{seg(VARIANTS, variant ?? "", key => href({ variant: key || undefined }), "Model harfi")}</header>
      {ucs.top.length ? <HBars lines={ucs.top} family/> : <p className="st-empty">—</p>}
    </div>

    <div className="st-card" data-card>
      <header><h2>Model × oy{variant ? ` (${variant})` : " (A/T birga)"}</h2></header>
      {ucs.heat.length ? <Heatmap lines={ucs.heat} months={months} jami={ucs.jami} label="Model"/> : <p className="st-empty">—</p>}
    </div>

    <div className="st-card" data-card>
      <header><h2>UCS’ga kelgan (bizdan): motor, resiver, ventilyator</h2></header>
      {ucs.came.length ? <Heatmap lines={ucs.came} months={months} label="Nomi"/> : <p className="st-empty">Bu davrda UCS’ga hech narsa ketmagan</p>}
    </div>
  </>;
}

/** "Kimga ko‘p sotildi": TOP-5 buyers of the period (qty, $ of their kirim). */
function Buyers({ rows }: { rows: Rows }) {
  const top = topBuyers(rows);
  return <div className="st-card" data-card>
    <header><h2>Kimga ko‘p sotildi</h2></header>
    {top.length ? <div className="st-scroll"><table className="st-table st-buyers">
      <thead><tr><th>Mijoz</th><th className="r">Soni</th><th className="r">Summa</th></tr></thead>
      <tbody>{top.map(item => <tr key={item.buyer}><td className="st-who">{item.buyer}</td><td className="r">{formatCount(item.qty)} ta</td><td className="r">{usd(item.sum)}</td></tr>)}</tbody>
    </table></div> : <p className="st-empty">Bu davrda mijoz yozilmagan</p>}
  </div>;
}

/** Name × month table; the cell's lime gets stronger with the count; wide ones scroll inside the card (first column sticks). */
function Heatmap({ lines, months, jami, label }: { lines: Line[]; months: string[]; jami?: Line; label: string }) {
  const max = Math.max(1, ...lines.flatMap(line => line.cells));
  const cell = (value: number, key: number) => <td key={key} className={value / max > .55 ? "hi" : undefined} style={value > 0 ? { "--h": `${Math.round(10 + value / max * 90)}%` } as CSSProperties : undefined}>{value ? formatCount(value) : ""}</td>;
  return <div className="st-scroll"><table className="st-heat">
    <thead><tr><th>{label}</th>{months.map(month => <th key={month}>{monthLabel(month)}</th>)}<th>Jami</th></tr></thead>
    <tbody>{lines.map(line => <tr key={line.key}><th scope="row">{line.label}</th>{line.cells.map(cell)}<td className="st-sum">{formatCount(line.total)}</td></tr>)}</tbody>
    {jami && <tfoot><tr><th scope="row">Jami</th>{jami.cells.map((value, key) => <td key={key}>{value ? formatCount(value) : ""}</td>)}<td className="st-sum">{formatCount(jami.total)}</td></tr></tfoot>}
  </table></div>;
}

function Totals({ lines }: { lines: Line[] }) {
  if (!lines.length) return <p className="st-empty">Yo‘q</p>;
  return <div className="st-scroll"><table className="st-table"><tbody>{lines.map(line => <tr key={line.key}><td>{line.label}</td><td className="r"><b>{formatCount(line.total)}</b> ta</td></tr>)}</tbody></table></div>;
}

/** Horizontal bars (party, model); `family` colours a model by its DD/DJ/FN/FNV. */
function HBars({ lines, family }: { lines: Line[]; family?: boolean }) {
  const max = Math.max(1, ...lines.map(line => line.total));
  return <ul className="st-hbars">{lines.map(line => <li key={line.key}>
    <span>{line.label}</span>
    <i><b data-hbar className={family ? FAMILY_CLASS[line.key.split(" ")[0]] : "f1"} style={{ width: `${Math.max(0, line.total) / max * 100}%` }}/></i>
    <em>{formatCount(line.total)}</em>
  </li>)}</ul>;
}

/** Two bars per HP (G lime, Z blue), the value above each. */
function MotorBars({ motors }: { motors: Array<{ hp: number; G: number; Z: number }> }) {
  const group = 64, bar = 22, base = 190, top = 24, width = motors.length * group, max = Math.max(...motors.flatMap(row => [row.G, row.Z]), 1);
  return <div className="st-scroll"><svg className="st-bars" viewBox={`0 0 ${width} 220`} style={{ minWidth: Math.max(280, motors.length * 44) }} role="img" aria-label={motors.map(row => `${row.hp} HP: G ${row.G}, Z ${row.Z}`).join("; ")}>
    {motors.map((row, index) => <g key={row.hp} transform={`translate(${index * group + (group - 2 * bar - 4) / 2} 0)`}>
      {(["G", "Z"] as const).map((type, side) => {
        const height = Math.max(0, row[type]) / max * (base - top), x = side * (bar + 4);
        return row[type] > 0 && <g key={type}>
          <rect data-bar className={type === "G" ? "g" : "z"} x={x} y={base - height} width={bar} height={height} rx="5"/>
          <text data-val x={x + bar / 2} y={base - height - 6}>{formatCount(row[type])}</text>
        </g>;
      })}
      <text className="st-hp" x={bar + 2} y={212}>{row.hp} HP</text>
    </g>)}
  </svg></div>;
}

/** One stacked bar per month (DD, DJ, FN, FNV from the bottom), the month total above. */
function Stacked({ months, lines }: { months: string[]; lines: Line[] }) {
  const group = 48, bar = 28, base = 190, top = 22;
  const totals = months.map((_, at) => lines.reduce((total, line) => total + Math.max(0, line.cells[at]), 0)), max = Math.max(1, ...totals);
  return <div className="st-scroll"><svg className="st-bars" viewBox={`0 0 ${months.length * group} 220`} style={{ minWidth: Math.max(280, months.length * 38) }} role="img" aria-label={months.map((month, at) => `${monthLabel(month)}: ${lines.map(line => `${line.key} ${line.cells[at]}`).join(", ")}`).join("; ")}>
    {months.map((month, at) => {
      let y = base;
      const parts = lines.map((line, index) => { const height = Math.max(0, line.cells[at]) / max * (base - top); y -= height; return height > 0 && <rect key={line.key} className={`f${index + 1}`} x={0} y={y} width={bar} height={height}/>; });
      return <g key={month} transform={`translate(${at * group + (group - bar) / 2} 0)`}>
        <g data-bar>{parts}</g>
        {totals[at] > 0 && <text data-val x={bar / 2} y={y - 6}>{formatCount(totals[at])}</text>}
        <text className="st-hp" x={bar / 2} y={212}>{monthLabel(month)}</text>
      </g>;
    })}
  </svg></div>;
}

/** Monthly lines (G lime, Z blue); one month is not a line, so it shows the numbers. */
function Lines({ months, series }: { months: string[]; series: Array<{ cls: string; label: string; values: number[] }> }) {
  if (months.length < 2) return <div className="st-kinds">{series.map(item => <div key={item.cls}><small>{item.label}</small><StatCounter value={item.values[0] ?? 0}/></div>)}</div>;
  const width = 600, height = 200, pad = 12, max = Math.max(1, ...series.flatMap(item => item.values)), step = (width - 2 * pad) / (months.length - 1);
  const path = (values: number[]) => values.map((value, at) => `${at ? "L" : "M"}${(pad + at * step).toFixed(1)} ${(height - pad - Math.max(0, value) / max * (height - 2 * pad)).toFixed(1)}`).join(" ");
  const tick = Math.max(1, Math.ceil(months.length / 6));
  return <>
    <svg className="st-line" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={series.map(item => `${item.label}: ${months.map((month, at) => `${monthLabel(month)} ${item.values[at]}`).join(", ")}`).join("; ")}>
      {[.25, .5, .75].map(part => <line key={part} className="st-gridline" x1="0" x2={width} y1={height * part} y2={height * part}/>)}
      {series.map(item => <path key={item.cls} data-line d={path(item.values)} pathLength={1} className={`st-path ${item.cls}`}/>)}
    </svg>
    <p className="st-ticks">{months.filter((_, at) => at % tick === 0).map(month => <span key={month}>{monthLabel(month)}</span>)}</p>
  </>;
}
