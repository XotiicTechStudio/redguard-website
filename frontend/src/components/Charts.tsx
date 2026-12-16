import { useState } from "react";
import { dateOnly } from "../lib/format";

/* Colours checked against the panel (#1B090D): enough contrast, and told apart by the gap, the legend and the table as well. */
const GOOD = "#2fa66a", BAD = "#ff1738";
interface Day { day: string; ok: number; bad: number }

function niceMax(value: number) {
  if (value <= 4) return 4;
  const size = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 4, 5, 8, 10].map((n) => n * size).find((n) => n >= value)!;
}

/** Operations per day, successful and failed stacked. */
export function DailyChart({ days }: { days: Day[] }) {
  const [active, setActive] = useState<number | null>(null), [table, setTable] = useState(false);
  const W = 720, H = 220, left = 34, bottom = 24, top = 10, max = niceMax(Math.max(...days.map((d) => d.ok + d.bad)));
  const band = (W - left) / days.length, bar = Math.min(16, band - 4), y = (v: number) => top + (H - top - bottom) * (1 - v / max), base = y(0);
  const column = (x: number, from: number, to: number, round: boolean) => {          // rounded at the data end, square at the baseline
    const r = round ? Math.min(4, from - to, bar / 2) : 0;
    return `M${x} ${from}V${to + r}Q${x} ${to} ${x + r} ${to}H${x + bar - r}Q${x + bar} ${to} ${x + bar} ${to + r}V${from}Z`;
  };
  const shown = active === null ? null : days[active];
  return <figure className="m-0">
    <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-mute">
      <span className="inline-flex items-center gap-2"><i aria-hidden className="size-2.5 rounded-full" style={{ background: GOOD }} />Successful</span>
      <span className="inline-flex items-center gap-2"><i aria-hidden className="size-2.5 rotate-45" style={{ background: BAD }} />Failed or refused</span>
      <button type="button" className="ml-auto min-h-8 underline decoration-line-strong underline-offset-4 hover:text-bone" onClick={() => setTable(!table)}>{table ? "Show chart" : "Show table"}</button>
    </div>
    {table ? <div className="max-h-56 overflow-y-auto"><table className="num w-full border-collapse text-right"><thead className="sticky top-0 bg-panel text-mute"><tr><th className="py-1 text-left font-medium">Day (UTC)</th><th className="font-medium">Successful</th><th className="font-medium">Failed</th></tr></thead>
      <tbody>{[...days].reverse().map((d) => <tr key={d.day} className="border-t border-line"><td className="py-1 text-left">{dateOnly(d.day)}</td><td>{d.ok}</td><td>{d.bad}</td></tr>)}</tbody></table></div>
    : <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`Operations per day over the last ${days.length} days. Use the table for exact numbers.`} onPointerLeave={() => setActive(null)}>
        {[0, max / 2, max].map((v) => <g key={v}><line x1={left} x2={W} y1={y(v)} y2={y(v)} stroke={v ? "#351016" : "#5a1a24"} strokeWidth="1" /><text x={left - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#a58d92" className="num">{v}</text></g>)}
        {days.map((d, i) => {
          const x = left + i * band + (band - bar) / 2, split = y(d.ok), gap = d.ok && d.bad ? 2 : 0;
          return <g key={d.day} opacity={active === null || active === i ? 1 : 0.4}>
            {d.ok > 0 && <path d={column(x, base, split, !d.bad)} fill={GOOD} />}
            {d.bad > 0 && <path d={column(x, split - gap, Math.min(y(d.ok + d.bad), split - gap - 2), true)} fill={BAD} />}
            <rect x={left + i * band} y={0} width={band} height={H} fill="transparent" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
          </g>;
        })}
        {days.map((d, i) => (i === 0 || i === days.length - 1 || i === Math.floor(days.length / 2)) && <text key={d.day} x={left + i * band + band / 2} y={H - 6} fontSize="11" fill="#a58d92"
          textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}>{i === days.length - 1 ? "Today" : dateOnly(d.day).replace(/, \d+$/, "")}</text>)}
      </svg>
      {shown && active !== null && <div className="pointer-events-none absolute top-0 z-10 rounded-md border border-line-strong bg-ink px-3 py-2 text-[12px] shadow-xl"
        style={{ left: `${((left + (active + 0.5) * band) / W) * 100}%`, transform: `translateX(${active > days.length / 2 ? "calc(-100% - 10px)" : "10px"})` }}>
        <p className="m-0 mb-1 font-semibold">{dateOnly(shown.day)}</p><p className="num m-0 text-mute"><span className="font-semibold text-bone">{shown.ok}</span> successful</p><p className="num m-0 text-mute"><span className="font-semibold text-bone">{shown.bad}</span> failed or refused</p></div>}
    </div>}
  </figure>;
}

/** A ranked list. The number is at the tip of every bar, so it needs no axis. */
export function Ranking({ items, empty }: { items: { key: string; label: string; value: number }[]; empty: string }) {
  if (!items.length) return <p className="m-0 py-6 text-center text-mute">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value));
  return <ul className="m-0 grid list-none gap-3 p-0">{items.map((i) => <li key={i.key}><span className="mb-1 block truncate" title={i.label}>{i.label}</span>
    <span className="flex items-center gap-2"><span className="h-2.5 rounded-r-[4px] bg-blood" style={{ width: `max(3px, calc((100% - 4rem) * ${i.value / max}))` }} /><span className="num font-semibold">{i.value.toLocaleString("en")}</span></span></li>)}</ul>;
}
