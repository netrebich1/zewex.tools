"use client";

import { useRef, useState } from "react";

export type Series = { name: string; color: string; values: (number | null)[] };
type Props = {
  /** Подписи точек по оси X (уже готовые: «28.12» или «нед. с 22.12») */
  labels: string[];
  /** Столбцы; несколько рядов складываются в один столбец */
  bars?: Series[];
  /** Цвет столбца по точкам (для статуса) — только когда ряд один */
  barColors?: (string | null)[];
  lines?: Series[];
  refs?: { value: number; label: string }[];
  unit?: string;
  digits?: number;
  height?: number;
  /** Нижняя граница оси; по умолчанию 0. "auto" — от минимума данных (для веса, пульса). */
  min?: number | "auto";
  max?: number;
  /** Дополнительные строки подсказки по точкам (например, из каких продуктов набралось) */
  notes?: (string[] | null | undefined)[];
};

const W = 900;
const PAD = { l: 40, r: 12, t: 10, b: 22 };

function nice(max: number): number {
  if (max <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  const n = max / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/** График по дням или неделям: столбцы (в том числе составные), линии и опорные уровни на одной оси. Подсказка при наведении. */
export function Chart({ labels, bars = [], barColors, lines = [], refs = [], unit = "", digits = 0, height = 190, min = 0, max, notes }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const n = labels.length;
  const sums = labels.map((_, i) => bars.reduce((x, s) => x + (s.values[i] ?? 0), 0));
  const all = [...sums.filter((_, i) => bars.some((s) => s.values[i] != null)), ...lines.flatMap((s) => s.values.filter((v): v is number => v != null)), ...refs.map((r) => r.value)];
  if (!all.length) return <p className="help py-6 text-center">Нет данных за период.</p>;
  const lo = min === "auto" ? Math.floor(Math.min(...all) - (Math.max(...all) - Math.min(...all)) * 0.15 - 0.5) : min;
  const hi = max ?? (min === "auto" ? Math.ceil(Math.max(...all) + (Math.max(...all) - Math.min(...all)) * 0.15 + 0.5) : nice(Math.max(...all) * 1.02));
  const H = height;
  const pw = W - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const step = pw / n;
  const bw = Math.max(1.5, Math.min(22, step - (step > 6 ? 2 : 0.6)));
  const x = (i: number) => PAD.l + step * i + step / 2;
  const y = (v: number) => PAD.t + ph - ((v - lo) / (hi - lo || 1)) * ph;
  const fmt = (v: number) => v.toLocaleString("ru-RU", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => lo + (hi - lo) * t);
  const every = Math.max(1, Math.ceil(n / 9));
  const legend = [...bars, ...lines];

  const onMove = (e: React.MouseEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.floor((px - PAD.l) / step);
    setHover(i >= 0 && i < n ? i : null);
  };

  return (
    <div>
      {legend.length > 1 && (
        <div className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
          {bars.map((s) => <span key={s.name} className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span>)}
          {lines.map((s) => <span key={s.name} className="inline-flex items-center gap-1.5"><i className="inline-block h-0.5 w-4" style={{ background: s.color }} />{s.name}</span>)}
        </div>
      )}
      <div ref={box} className="relative" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img">
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity={i === 0 ? 0.25 : 0.08} />
              <text x={PAD.l - 6} y={y(t) + 3.5} textAnchor="end" fontSize="10.5" fill="currentColor" fillOpacity="0.55">{fmt(t)}</text>
            </g>
          ))}
          {labels.map((l, i) => (i % every === 0 ? <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10.5" fill="currentColor" fillOpacity="0.55">{l}</text> : null))}
          {hover != null && <rect x={PAD.l + step * hover} y={PAD.t} width={step} height={ph} fill="currentColor" fillOpacity="0.07" />}
          {labels.map((_, i) => {
            let base = lo;
            return bars.map((s, k) => {
              const v = s.values[i];
              if (v == null || v <= 0) return null;
              const y0 = y(base), y1 = y(base + v);
              base += v;
              const top = k === bars.length - 1 || bars.slice(k + 1).every((o) => !(o.values[i] ?? 0));
              const hgt = Math.max(0.5, y0 - y1 - (top ? 0 : 1));
              const rr = top ? Math.min(3, bw / 2, hgt) : 0;
              return <path key={`${i}-${k}`} d={`M${x(i) - bw / 2},${y0} v${-(hgt - rr)} q0,${-rr} ${rr},${-rr} h${bw - 2 * rr} q${rr},0 ${rr},${rr} v${hgt - rr} z`} fill={(bars.length === 1 && barColors?.[i]) || s.color} />;
            });
          })}
          {refs.map((r) => (
            <g key={r.label}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(r.value)} y2={y(r.value)} stroke="currentColor" strokeOpacity="0.5" strokeDasharray="4 4" />
              <text x={W - PAD.r} y={y(r.value) - 4} textAnchor="end" fontSize="10.5" fill="currentColor" fillOpacity="0.7">{r.label}</text>
            </g>
          ))}
          {lines.map((s) => {
            const pts = s.values.map((v, i) => (v == null ? null : ([x(i), y(v)] as const)));
            const segs: string[] = [];
            let cur = "";
            pts.forEach((p) => { if (!p) { if (cur) segs.push(cur); cur = ""; } else cur += `${cur ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`; });
            if (cur) segs.push(cur);
            const dots = pts.filter(Boolean).length <= 45;
            return (
              <g key={s.name}>
                {segs.map((d, i) => <path key={i} d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
                {pts.map((p, i) => (p && (dots || i === hover) ? <circle key={i} cx={p[0]} cy={p[1]} r={i === hover ? 4.5 : 3} fill={s.color} stroke="var(--chart-surface, #fff)" strokeWidth="1.5" /> : null))}
              </g>
            );
          })}
        </svg>
        {hover != null && (
          <div className="pointer-events-none absolute top-0 z-10 min-w-[130px] max-w-[300px] rounded-md border border-line/70 bg-[var(--chart-tip,#fff)] px-2.5 py-1.5 text-[12px] text-[#191919] shadow-md" style={hover > n / 2 ? { right: `${100 - ((PAD.l + step * hover) / W) * 100 + 1}%` } : { left: `${((PAD.l + step * (hover + 1)) / W) * 100 + 1}%` }}>
            <p className="mb-0.5 font-medium">{labels[hover]}</p>
            {legend.every((s) => s.values[hover] == null) && <p className="opacity-60">нет данных</p>}
            {legend.map((s) => (s.values[hover] == null ? null : (
              <p key={s.name} className="flex items-center justify-between gap-3 tabular-nums">
                <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: (bars.length === 1 && bars[0] === s && barColors?.[hover]) || s.color }} />{s.name}</span>
                <b>{fmt(s.values[hover] as number)}{unit ? ` ${unit}` : ""}</b>
              </p>
            )))}
            {bars.length > 1 && sums[hover] > 0 && <p className="mt-0.5 flex justify-between gap-3 border-t border-black/10 pt-0.5 tabular-nums"><span>Всего</span><b>{fmt(sums[hover])}{unit ? ` ${unit}` : ""}</b></p>}
            {notes?.[hover]?.length ? <div className="mt-1 border-t border-black/10 pt-1 leading-snug">{notes[hover]!.map((t, i) => <p key={i} className={t.endsWith(":") ? "mt-0.5 font-medium" : "opacity-80"}>{t}</p>)}</div> : null}
          </div>
        )}
      </div>
    </div>
  );
}
