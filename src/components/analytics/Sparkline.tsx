"use client";
import { useState } from "react";

const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const dayLabel = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? `${Number(k.slice(8, 10))} ${MONTHS[Number(k.slice(5, 7)) - 1]}` : k);

/**
 * Мини-график в строке таблицы. С `labels` (YYYY-MM-DD по точкам) при наведении показывает дату и точное число.
 * `week` — точки по неделям («нед. с 3 ноя»), `unit` — подпись к числу.
 */
export function Sparkline({ values, width = 110, height = 28, labels, week, unit = "кликов" }: { values: number[]; width?: number; height?: number; labels?: string[]; week?: boolean; unit?: string }) {
  const [hv, setHv] = useState<number | null>(null);
  if (values.length < 2) return <span className="inline-block" style={{ width, height }} />;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (width - 2) + 1, height - 2 - (v / max) * (height - 5)] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${d} L${pts[pts.length - 1][0].toFixed(1)},${height} L${pts[0][0].toFixed(1)},${height} Z`;
  const interactive = !!labels && labels.length === values.length;
  const move = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * width;
    setHv(Math.max(0, Math.min(values.length - 1, Math.round(((x - 1) / (width - 2)) * (values.length - 1)))));
  };
  return (
    <span className="relative inline-block align-middle" style={{ width, height }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={`block overflow-visible ${interactive ? "cursor-crosshair" : ""}`} aria-hidden onMouseMove={interactive ? move : undefined} onMouseLeave={interactive ? () => setHv(null) : undefined}>
        <path d={area} fill="var(--viz-1)" opacity="0.12" />
        <path d={d} fill="none" stroke="var(--viz-1)" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
        {hv != null && (
          <>
            <line x1={pts[hv][0]} x2={pts[hv][0]} y1={0} y2={height} stroke="var(--color-muted)" strokeWidth="0.75" strokeDasharray="2 2" />
            <circle cx={pts[hv][0]} cy={pts[hv][1]} r="2.8" fill="var(--viz-1)" stroke="var(--color-surface)" strokeWidth="1.2" />
          </>
        )}
      </svg>
      {hv != null && interactive && (
        <span
          className="pointer-events-none absolute bottom-full z-20 mb-1.5 whitespace-nowrap rounded-lg bg-ink px-2 py-1 text-[11.5px] font-medium text-bg shadow-[var(--shadow-card)]"
          style={{ left: Math.min(Math.max(pts[hv][0], 30), width - 30), transform: "translateX(-50%)" }}
        >
          {week ? "нед. с " : ""}{dayLabel(labels![hv])}: <b className="tabular-nums">{values[hv].toLocaleString("ru-RU")}</b> {unit}
        </span>
      )}
    </span>
  );
}
