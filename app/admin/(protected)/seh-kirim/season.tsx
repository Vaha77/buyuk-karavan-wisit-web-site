// Ikromjon seh "📅 Mavsum" ("Claude outputs/seh_mavsum_maket7.png"): a card per motor, each month the years side by side.
// Numbers: lib/seh-kirim/season.ts (pure, tested); motion: StatsMotion (bars grow, cards rise; off for reduced motion).
import Link from "next/link";
import { getDb } from "@/lib/db";
import { seasonStats, type SeasonMotor } from "@/lib/seh-kirim/season";
import { loadStats, statsPeriod, type StatsKind } from "@/lib/seh-kirim/stats";
import { formatCount } from "@/components/ui/aurora";
import { StatsMotion } from "./stats-charts";
import "./stats.css";
import "./season.css";

const SHORT = ["Yan", "Fev", "Mar", "Apr", "May", "Iyun", "Iyul", "Avg", "Sen", "Okt", "Noy", "Dek"];
const KINDS: Array<[StatsKind, string]> = [["all", "Hammasi"], ["AGREGAT", "Agregat"], ["KOMPRESSOR", "Kompressor"]];
// Older years grey, the oldest darkest; the current year coloured.
const grey = (at: number, count: number) => .3 + .5 * at / Math.max(1, count - 1);

export async function SehSeason({ kind: rawKind, all }: { kind?: string; all?: boolean }) {
  const kind: StatsKind = rawKind === "AGREGAT" || rawKind === "KOMPRESSOR" ? rawKind : "all";
  const now = new Date(), { rows } = await loadStats(getDb(), "SEH", statsPeriod({ period: "all" }, now));
  const { years, motors, other } = seasonStats(rows, now, kind), shown = all ? motors : motors.slice(0, 12);
  const href = (patch: Record<string, string | undefined>) => `/admin/seh-kirim?${new URLSearchParams(Object.entries({ src: "seh", view: "season", kind: kind === "all" ? undefined : kind, all: all ? "1" : undefined, ...patch }).filter((pair): pair is [string, string] => !!pair[1]))}`;

  return <section className="sk-stats ss" aria-label="Mavsum">
    <header className="ss-head">
      <div><h2>Qaysi motor — <em>qaysi oyda</em> ketadi</h2>
      <p>Har motor alohida, har oyda yillar yonma-yon ustun. Yillar ko‘paysa ustunlar qo‘shiladi.</p></div>
      <nav className="seg sk-seg" aria-label="Motor turi">{KINDS.map(([key, label]) => <Link key={key} href={href({ kind: key === "all" ? undefined : key })} className={key === kind ? "on" : ""} aria-current={key === kind ? "true" : undefined}>{label}</Link>)}</nav>
    </header>
    <p className="st-legend">{years.map((year, at) => at < years.length - 1 ? <span key={year}><i style={{ background: "var(--mut)", opacity: grey(at, years.length - 1) }}/>{year}</span>
      : <span key={year}><i className="g"/>{year} (G) <i className="z"/>{year} (Z)</span>)}</p>
    {shown.length ? <div className="ss-grid">{shown.map(motor => <Card key={motor.key} motor={motor} years={years}/>)}</div> : <p className="st-empty">Motor chiqmagan</p>}
    {motors.length > 12 && <Link className="btn-ghost ss-all" href={href({ all: all ? undefined : "1" })}>{all ? "Faqat TOP 12" : `Hammasini ko‘rsatish (${motors.length})`}</Link>}
    {other.length > 0 && <div className="st-card ss-other" data-card><h3>Bitzer va boshqa</h3><ul>{other.map(item => <li key={item.name}>{item.name} — <b>{formatCount(item.total)}</b></li>)}</ul></div>}
    <StatsMotion key={`${kind}-${all}`}/>
  </section>;
}

function Card({ motor, years }: { motor: SeasonMotor; years: number[] }) {
  const group = 30, bar = Math.min(8, 24 / years.length), base = 92, max = Math.max(1, ...motor.cells.flat()), cls = motor.type.toLowerCase();
  return <article className="st-card ss-card" data-card>
    <header><b className={`ss-name ${cls}`}>{motor.key}</b>
      <span>{years.map((year, at) => <span key={year} className={at === years.length - 1 ? "now" : ""}>{at ? " · " : ""}{year}: {formatCount(motor.yearTotals[at])}</span>)}</span></header>
    <svg className="ss-bars" viewBox={`0 0 ${12 * group} 110`} role="img" aria-label={`${motor.key}: ${years.map((year, at) => `${year} — ${formatCount(motor.yearTotals[at])} ta`).join(", ")}`}>
      {SHORT.map((label, month) => <g key={label} transform={`translate(${month * group + (group - bar * years.length) / 2} 0)`}>
        {years.map((year, at) => {
          const qty = motor.cells[at][month], height = qty / max * (base - 6), now = at === years.length - 1;
          return qty > 0 && <rect key={year} data-bar className={now ? cls : undefined} x={at * bar} y={base - height} width={Math.max(1, bar - 1)} height={height} rx="1.5" style={now ? undefined : { fill: "var(--mut)", opacity: grey(at, years.length - 1) }}>
            <title>{`${label} ${year} — ${formatCount(qty)} ta`}</title>
          </rect>;
        })}
        <text x={bar * years.length / 2} y={106}>{label}</text>
      </g>)}
    </svg>
    <footer><span>🔥 {motor.season[1]} {motor.season[0]}</span><span>eng ko‘p oy: <b>{SHORT[motor.month]}</b></span></footer>
  </article>;
}
