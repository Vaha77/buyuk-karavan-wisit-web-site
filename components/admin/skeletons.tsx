// Skeleton screens for loading.tsx: grey blocks shaped like each section (styles in feedback.css).
import type { CSSProperties, ReactNode } from "react";

function Sk({ w = "100%", h = 14, round = false, style }: { w?: number | string; h?: number; round?: boolean; style?: CSSProperties }) {
  return <span className={`sk${round ? " is-round" : ""}`} style={{ width: w, height: h, ...style }}/>;
}
const times = (count: number) => Array.from({ length: count }, (_, index) => index);

function Stats({ count, height = 92 }: { count: number; height?: number }) {
  return <div className="sk-grid">{times(count).map(index => <div key={index} className="sk-card" style={{ height, justifyContent: "center" }}><Sk w="55%" h={12}/><Sk w="40%" h={26}/></div>)}</div>;
}
function TableRows({ rows, columns = 6 }: { rows: number; columns?: number }) {
  return <div className="sk-table">{times(rows).map(row => <div key={row} className="sk-row" style={{ flexWrap: "nowrap", padding: "12px 0", borderBottom: "1px solid var(--bd)" }}>{times(columns).map(column => <Sk key={column} w={column === 1 ? "28%" : `${Math.max(8, 70 / columns)}%`} h={14}/>)}</div>)}</div>;
}
function Card({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div className="sk-card" style={style}>{children}</div>;
}

/** Dashboard "Seh zakazlari" block while its queries run (the rest of the dashboard is already shown). */
export function WorkshopSectionSkeleton() {
  return <div className="sk-page" role="status" aria-label="Seh zakazlari yuklanmoqda">
    <div style={{ display: "grid", gap: 8 }}><Sk w={180} h={20}/><Sk w="min(420px, 90%)" h={13}/></div>
    <Stats count={4}/>
    <div className="sk-split"><div className="sk-main"><Card style={{ height: 300 }}><Sk w={160} h={16}/><Sk h={230}/></Card></div><div className="sk-side"><Card style={{ height: 300 }}><Sk w={150} h={16}/>{times(6).map(index => <Sk key={index} w={`${92 - index * 12}%`} h={14}/>)}</Card></div></div>
    <div className="sk-split"><div className="sk-main"><Card><Sk w={180} h={16}/><TableRows rows={4} columns={4}/></Card></div><div className="sk-side"><Card><Sk w={130} h={16}/>{times(4).map(index => <Sk key={index} h={34}/>)}</Card></div></div>
    <span className="sr-only">Yuklanmoqda…</span>
  </div>;
}

/** One dashboard block while it streams in. */
export function BlockSkeleton({ height = 160 }: { height?: number }) {
  return <div className="sk-card" role="status" style={{ height }}><Sk w={160} h={16}/><Sk h={Math.max(14, height - 70)}/><span className="sr-only">Yuklanmoqda…</span></div>;
}
