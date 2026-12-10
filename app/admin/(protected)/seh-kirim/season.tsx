// Ikromjon seh "📅 Mavsum" ("Claude outputs/Seh_motor_statistika_3yil.html", Mono Lime tokens): donuts per year, TOP-12 by year,
// month lines, season bars. Numbers: lib/seh-kirim/season.ts (pure, tested); motion: SeasonMotion (on entering the viewport).
import { getDb } from "@/lib/db";
import { loadSeason, MONTH, SEASONS, type SeasonMotor, type SeasonStats } from "@/lib/seh-kirim/season";
import { formatCount } from "@/components/ui/aurora";
import { SeasonMotion } from "./season-charts";
import "./stats.css";
import "./season.css";

const SHORT = ["Yan", "Fev", "Mar", "Apr", "May", "Iyun", "Iyul", "Avg", "Sen", "Okt", "Noy", "Dek"];
const C = 2 * Math.PI * 70;
const date = (day: string) => day.split("-").reverse().join(".");
/** Older years grey (the oldest darkest), the current year `now`. */
const tone = (at: number, count: number, now: string) => at === count - 1 ? now : `color-mix(in srgb, var(--mut) ${Math.round(45 + 55 * at / Math.max(1, count - 2))}%, transparent)`;

export async function SehSeason() {
  const stats = await loadSeason(getDb()), { years, yearRows, motors, partial } = stats, cur = years.at(-1)!;
  return <section className="sk-stats ss" aria-label="Mavsum">
    <header className="ss-head">
      <div><h2>Seh motorlari — <em>{years.length} yillik statistika</em></h2>
      <p>{date(stats.from)} – {date(stats.to)} · faqat motorlar (HP + G/Z, marka farqsiz)</p></div>
      <a className="btn-ghost" href="/admin/seh-kirim/season-export">📥 Excel</a>
    </header>

    <article className="st-card ss-card" data-card>
      <h3>Har yil — plyus va minus ulushi</h3><p className="ss-h">Yashil — plyusovoy (G), ko‘k — minusovoy (Z).</p>
      <div className="ss-dns">{yearRows.map(row => {
        const pct = (value: number) => row.total ? Math.round(value / row.total * 100) : 0;
        return <div key={row.year} className="ss-dn">
          <svg viewBox="0 0 200 200" role="img" aria-label={`${row.year}: ${formatCount(row.total)} motor`}>
            <circle cx="100" cy="100" r="70" className="ss-ring"/>
            {row.total > 0 && <circle cx="100" cy="100" r="70" className="ss-arc ss-az" strokeDasharray={C} strokeDashoffset={0} transform="rotate(-90 100 100)"/>}
            {row.total > 0 && <circle cx="100" cy="100" r="70" className="ss-arc ss-ag" strokeDasharray={C} strokeDashoffset={C * (1 - row.G / row.total)} transform="rotate(-90 100 100)"/>}
            <text x="100" y="98" className="ss-num" data-count={row.total}>{formatCount(row.total)}</text><text x="100" y="122" className="ss-unit">motor</text>
          </svg>
          <div className="ss-dl"><b>{row.year}</b><small>{row.period}</small>
            <p><span className="ss-g">● G {formatCount(row.G)} ({pct(row.G)}%)</span><br/><span className="ss-z">● Z {formatCount(row.Z)} ({pct(row.Z)}%)</span></p></div>
        </div>;
      })}</div>
    </article>

    <Table title="TOP-12 motor — yillar bo‘yicha" hint={years.length > 1 ? `O‘ngda: ${cur} yil ${cur - 1} ga nisbatan.` : ""} motors={motors.slice(0, 12)} stats={stats}/>

    <article className="st-card ss-card" data-card>
      <h3>Oyma-oy — ko‘tarilish va tushish</h3>
      <p className="ss-h">Har chiziq — bir yil.{partial && ` ${cur} ${MONTH[partial.month]} — ${partial.day} kunlik.`}</p>
      <Legend years={years} now="var(--G)"/>
      <Lines stats={stats}/>
    </article>
    <Seasons title="Fasllar — jami motor" hint={`Har faslda: ${years.join(" · ")}.`} values={stats.seasons} years={years} now="var(--G)"/>
    <Seasons title="Fasllar — minusovoy (Z)" hint="Minus motorlar qaysi faslda ko‘p ketadi." values={stats.seasonsZ} years={years} now="var(--Z)"/>
    {motors.length > 12 && <Table title="Qolgan motorlar" hint="TOP-12 dan keyingilar." motors={motors.slice(12)} stats={stats}/>}
    <SeasonMotion/>
  </section>;
}

function Legend({ years, now }: { years: number[]; now: string }) {
  return <p className="st-legend">{years.map((year, at) => <span key={year}><i style={{ background: tone(at, years.length, now) }}/>{year}</span>)}</p>;
}

function Table({ title, hint, motors, stats: { years, yearRows } }: { title: string; hint: string; motors: SeasonMotor[]; stats: SeasonStats }) {
  return <article className="st-card ss-card" data-card>
    <h3>{title}</h3>{hint && <p className="ss-h">{hint}</p>}
    {motors.length ? <div className="ss-scroll"><table className="ss-table">
      <thead><tr><th>Motor</th>{yearRows.map(row => <th key={row.year}>{row.year}{row.months ? ` (${row.months} oy)` : ""}</th>)}{years.length > 1 && <th>{years.at(-2)}→{years.at(-1)}</th>}</tr></thead>
      <tbody>{motors.map(motor => {
        const max = Math.max(1, ...motor.totals), now = `var(--${motor.type})`;
        return <tr key={motor.key}>
          <th className={`ss-${motor.type.toLowerCase()}`}>{motor.key}</th>
          {motor.totals.map((qty, at) => <td key={at}><span className="ss-hb"><i style={{ width: `${Math.max(0, qty) / max * 100}%`, background: tone(at, years.length, now) }}/></span><b>{formatCount(qty)}</b></td>)}
          {years.length > 1 && <td className="ss-tr">{motor.change === "yangi" ? <span className="ss-up">yangi</span> : motor.change > 0 ? <span className="ss-up">▲ {motor.change}%</span> : motor.change < 0 ? <span className="ss-down">▼ {-motor.change}%</span> : "="}</td>}
        </tr>;
      })}</tbody>
    </table></div> : <p className="st-empty">Motor chiqmagan</p>}
  </article>;
}

const x = (month: number) => 50 + month * 900 / 11;
function Lines({ stats: { years, months } }: { stats: SeasonStats }) {
  const step = Math.max(10, Math.ceil(Math.max(0, ...months.flat().map(value => value ?? 0)) / 40) * 10), y = (value: number) => 286 - value / (step * 4) * 252;
  return <svg className="ss-chart" viewBox="0 0 1000 320" role="img" aria-label={`Oyma-oy motorlar: ${years.join(", ")}`}>
    <defs><linearGradient id="ss-gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--lime)" stopOpacity=".28"/><stop offset="1" stopColor="var(--lime)" stopOpacity="0"/></linearGradient></defs>
    {[0, 1, 2, 3, 4].map(at => <g key={at} className="ss-grid"><line x1="50" x2="950" y1={y(at * step)} y2={y(at * step)}/><text x="40" y={y(at * step) + 4}>{at * step}</text></g>)}
    {SHORT.map((label, month) => <text key={label} x={x(month)} y="310" className="ss-mon">{label}</text>)}
    {months.map((values, at) => {
      // Runs of months with data; a month without data breaks the line.
      const runs = values.reduce<Array<Array<[number, number]>>>((list, value, month) => { if (value === null) return list; if (values[month - 1] == null) list.push([]); list.at(-1)!.push([month, value]); return list; }, []);
      const line = runs.map(run => `M${run.map(([month, value]) => `${x(month)},${y(value)}`).join("L")}`).join(""), now = at === years.length - 1;
      return <g key={years[at]} style={{ color: tone(at, years.length, "var(--Gt)") }}>
        {now && <path className="ss-area" d={runs.map(run => `M${x(run[0][0])},286L${run.map(([month, value]) => `${x(month)},${y(value)}`).join("L")}L${x(run.at(-1)![0])},286Z`).join("")} fill="url(#ss-gr)"/>}
        <path className="ss-ln" d={line} strokeWidth={now ? 4 : 2.5}/>
        {runs.flat().map(([month, value]) => <g key={month} className="ss-dot"><circle cx={x(month)} cy={y(value)} r="4.5"/><text x={x(month)} y={y(value) - 10}>{formatCount(value)}</text></g>)}
      </g>;
    })}
  </svg>;
}

function Seasons({ title, hint, values, years, now }: { title: string; hint: string; values: Array<Array<number | null>>; years: number[]; now: string }) {
  const max = Math.max(1, ...values.flat().map(value => value ?? 0)), bar = Math.min(44, (220 - 8 * (years.length - 1)) / years.length), width = years.length * (bar + 8) - 8;
  return <article className="st-card ss-card" data-card>
    <h3>{title}</h3><p className="ss-h">{hint}</p>
    <svg className="ss-chart" viewBox="0 0 1000 280" role="img" aria-label={`${title}: ${SEASONS.map((season, at) => `${season[0]} ${values[at].map(value => formatCount(value ?? 0)).join("/")}`).join(", ")}`}>
      {SEASONS.map((season, at) => <g key={season[0]}>
        {values[at].map((value, year) => {
          if (value === null) return null;
          const left = 125 + at * 250 - width / 2 + year * (bar + 8), height = Math.max(0, value) / max * 200, last = year === years.length - 1;
          return <g key={year}>
            <rect className="ss-bar" x={left} y={230 - height} width={bar} height={height} rx="6" fill={tone(year, years.length, now)} style={{ animationDelay: `${(at * years.length + year) * .07}s` }}/>
            <text className={`ss-val${last ? " now" : ""}`} x={left + bar / 2} y={222 - height}>{formatCount(value)}</text>
          </g>;
        })}
        <text className="ss-season" x={125 + at * 250} y="262">{season[1]} {season[0]}</text>
      </g>)}
    </svg>
  </article>;
}
