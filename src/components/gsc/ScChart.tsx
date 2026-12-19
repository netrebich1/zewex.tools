"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtCompact, fmtInt } from "@/lib/analytics/format";
import { pointLabel, type Grain } from "@/lib/analytics/period";
import { SC_METRICS, type ScMetric } from "@/lib/gsc/period";
import type { ScPoint } from "@/lib/gsc/query";

/**
 * График Search Console: клики по умолчанию (показы, CTR и позиция — переключателем, как в SERP Console),
 * сравнение пунктиром, у позиции ось перевёрнута (выше — лучше).
 */
export function ScChart({ cur, prev, grain, metric: initial = "clicks", prevLabel, height = 260 }: { cur: ScPoint[]; prev: ScPoint[] | null; grain: Grain; metric?: ScMetric; prevLabel?: string; height?: number }) {
  const [metric, setMetric] = useState<ScMetric>(initial);
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = height;
  const PAD = { l: 46, r: 12, t: 14, b: 28 };
  const iw = width - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const invert = metric === "position";
  const val = (p: ScPoint) => p[metric];
  // Позиция без показов — дырка, а не ноль.
  const a = cur.map((p) => (invert && !p.impressions ? null : val(p)));
  const b = prev ? prev.map((p) => (invert && !p.impressions ? null : val(p))) : null;
  const vals = [...a, ...(b ?? [])].filter((v): v is number => v != null);
  const max = Math.max(invert ? 2 : 1, ...vals);
  const min = invert ? Math.max(1, Math.floor(Math.min(...vals, max))) : 0;
  const ticks = useMemo(() => niceTicks(min, max), [min, max]);
  const top = ticks[ticks.length - 1] || max;
  const bottom = ticks[0] ?? 0;
  const n = a.length;
  const x = (i: number) => PAD.l + (n > 1 ? (i / (n - 1)) * iw : iw / 2);
  const y = (v: number) => {
    const t = (v - bottom) / (top - bottom || 1);
    return invert ? PAD.t + t * ih : PAD.t + ih - t * ih;
  };
  const line = (vs: Array<number | null>) => {
    let d = "";
    let pen = false;
    vs.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
      pen = true;
    });
    return d;
  };
  const area = !invert && n > 1 ? `${line(a)} L${x(n - 1).toFixed(1)},${y(bottom).toFixed(1)} L${x(0).toFixed(1)},${y(bottom).toFixed(1)} Z` : "";
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(3, Math.floor(iw / 90))));
  const fmt = (v: number | null) => (v == null ? "—" : metric === "ctr" ? `${v.toFixed(2).replace(".", ",")} %` : metric === "position" ? v.toFixed(1).replace(".", ",") : fmtInt(v));
  const sum = (ps: ScPoint[]) => {
    const c = ps.reduce((s, p) => s + p.clicks, 0);
    const im = ps.reduce((s, p) => s + p.impressions, 0);
    const pos = ps.reduce((s, p) => s + p.position * p.impressions, 0);
    return metric === "clicks" ? c : metric === "impressions" ? im : metric === "ctr" ? (im ? (c / im) * 100 : null) : im ? pos / im : null;
  };
  const total = sum(cur);
  const totalPrev = prev ? sum(prev) : null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = n > 1 ? Math.round(((e.clientX - rect.left - PAD.l) / iw) * (n - 1)) : 0;
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const hv = hover;
  const tipLeft = hv != null ? Math.min(Math.max(x(hv), 120), width - 120) : 0;
  const better = (cv: number, pv: number) => (invert ? cv <= pv : cv >= pv);

  return (
    <div ref={box} className="relative">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="inline-flex gap-1 rounded-xl bg-ink/5 p-1">
          {SC_METRICS.map((m) => (
            <button key={m.key} type="button" onClick={() => setMetric(m.key)} className={`rounded-lg px-3 py-1.5 text-[13.5px] font-semibold transition ${metric === m.key ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-muted hover:text-ink"}`}>{m.label}</button>
          ))}
        </div>
        <div className="flex items-center gap-4 text-[13px]">
          <span className="inline-flex items-center gap-1.5"><i className="inline-block h-[3px] w-4 rounded-full" style={{ background: "var(--viz-1)" }} /> <b className="tabular-nums">{fmt(total)}</b> <span className="text-muted">этот период</span></span>
          {prev && <span className="inline-flex items-center gap-1.5"><i className="inline-block h-0 w-4 border-t-2 border-dashed" style={{ borderColor: "var(--viz-prev)" }} /> <b className="tabular-nums">{fmt(totalPrev)}</b> <span className="text-muted">{prevLabel ?? "сравнение"}</span></span>}
          {invert && <span className="help">меньше — лучше</span>}
        </div>
      </div>
      {width === 0 ? <div style={{ height: H }} /> : (
        <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} className="block max-w-full select-none" style={{ touchAction: "pan-y" }}
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={(e) => { if (e.pointerType === "mouse") setHover(null); }} role="img" aria-label="График Search Console">
          <defs>
            <linearGradient id="scFill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--viz-1)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--viz-1)" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth="1" />
              <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--color-muted)" className="tabular-nums">{metric === "ctr" ? `${t}%` : fmtCompact(t)}</text>
            </g>
          ))}
          {cur.map((p, i) => (i % labelEvery === 0 || i === n - 1) && (n <= 40 || i % labelEvery === 0) ? (
            <text key={p.key} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fontSize="11" fill="var(--color-muted)">{pointLabel(p.key, grain)}</text>
          ) : null)}
          {area && <path d={area} fill="url(#scFill)" />}
          {b && n > 1 && <path d={line(b)} fill="none" stroke="var(--viz-prev)" strokeWidth="1.5" strokeDasharray="4 4" strokeLinejoin="round" />}
          {n > 1 ? <path d={line(a)} fill="none" stroke="var(--viz-1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /> : a[0] != null && <circle cx={x(0)} cy={y(a[0])} r="4" fill="var(--viz-1)" />}
          {hv != null && (
            <g>
              <line x1={x(hv)} x2={x(hv)} y1={PAD.t} y2={PAD.t + ih} stroke="var(--color-ink)" strokeOpacity="0.25" strokeWidth="1" />
              {b && b[hv] != null && <circle cx={x(hv)} cy={y(b[hv]!)} r="4" fill="var(--viz-prev)" stroke="var(--color-surface)" strokeWidth="2" />}
              {a[hv] != null && <circle cx={x(hv)} cy={y(a[hv]!)} r="4.5" fill="var(--viz-1)" stroke="var(--color-surface)" strokeWidth="2" />}
            </g>
          )}
        </svg>
      )}
      {hv != null && cur[hv] && (
        <div className="pointer-events-none absolute top-14 z-10 w-[230px] -translate-x-1/2 rounded-xl border border-line bg-surface p-3 text-[13px] shadow-[var(--shadow-pop)]" style={{ left: tipLeft }}>
          <div className="font-semibold mb-1.5">{pointLabel(cur[hv].key, grain, true)}</div>
          <div className="flex items-center justify-between gap-3"><span className="inline-flex items-center gap-1.5 text-ink-2"><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--viz-1)" }} />{SC_METRICS.find((m) => m.key === metric)?.label}</span><b className="tabular-nums">{fmt(a[hv])}</b></div>
          {metric !== "clicks" && <div className="flex items-center justify-between gap-3 text-muted"><span>Клики</span><span className="tabular-nums">{fmtInt(cur[hv].clicks)}</span></div>}
          {metric !== "impressions" && <div className="flex items-center justify-between gap-3 text-muted"><span>Показы</span><span className="tabular-nums">{fmtInt(cur[hv].impressions)}</span></div>}
          {b && prev && prev[hv]?.key && (
            <>
              <div className="mt-1 flex items-center justify-between gap-3 text-muted"><span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--viz-prev)" }} />{pointLabel(prev[hv].key, grain, true)}</span><span className="tabular-nums">{fmt(b[hv])}</span></div>
              {a[hv] != null && b[hv] != null && b[hv] !== 0 && (
                <div className="mt-1 text-right tabular-nums font-semibold" style={{ color: better(a[hv]!, b[hv]!) ? "var(--color-ok)" : "var(--color-danger)" }}>
                  {invert ? `${a[hv]! - b[hv]! > 0 ? "+" : ""}${(a[hv]! - b[hv]!).toFixed(1).replace(".", ",")}` : `${a[hv]! >= b[hv]! ? "+" : "−"}${Math.abs(((a[hv]! - b[hv]!) / b[hv]!) * 100).toFixed(0)} %`}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function niceTicks(min: number, max: number): number[] {
  const span = Math.max(max - min, 1e-9);
  const raw = span / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? pow * 10;
  const start = Math.floor(min / step) * step;
  const out: number[] = [];
  for (let v = start; v <= max + step * 0.999; v += step) out.push(Math.round(v * 1000) / 1000);
  if (out.length < 2) out.push(start + step);
  return out;
}
