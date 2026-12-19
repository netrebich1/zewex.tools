import { fmtInt } from "@/lib/analytics/format";
import { fmtDay } from "@/lib/analytics/period";

/**
 * Столбики по дням без клиентского JS (подсказка — title): сколько страниц Google просканировал / сколько опубликовано.
 * line — линия поверх (например, «в индексе» по снимкам), своя шкала справа.
 */
export function DayBars({ days, values, line, color = "var(--viz-1)", lineLabel, height = 120 }: { days: string[]; values: number[]; line?: Array<number | null>; color?: string; lineLabel?: string; height?: number }) {
  const W = 720;
  const H = height;
  const max = Math.max(1, ...values);
  const lmax = Math.max(1, ...(line ?? []).filter((v): v is number => v != null));
  const lmin = Math.min(lmax, ...(line ?? []).filter((v): v is number => v != null));
  const n = days.length || 1;
  const bw = W / n;
  const ly = (v: number) => 6 + (1 - (v - lmin * 0.98) / (lmax - lmin * 0.98 || 1)) * (H - 26);
  let d = "";
  let pen = false;
  (line ?? []).forEach((v, i) => {
    if (v == null) { pen = false; return; }
    d += `${pen ? "L" : "M"}${(i * bw + bw / 2).toFixed(1)},${ly(v).toFixed(1)} `;
    pen = true;
  });
  const every = Math.max(1, Math.ceil(n / 8));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full max-h-[220px]" role="img">
      {values.map((v, i) => {
        const h = (v / max) * (H - 22);
        return (
          <rect key={days[i]} x={i * bw + bw * 0.15} y={H - 18 - h} width={Math.max(1, bw * 0.7)} height={h} rx={Math.min(2, bw * 0.2)} fill={color} opacity={0.75}>
            <title>{`${fmtDay(days[i], true)}: ${fmtInt(v)}${line?.[i] != null ? ` · ${lineLabel ?? ""} ${fmtInt(line[i]!)}` : ""}`}</title>
          </rect>
        );
      })}
      {d && <path d={d} fill="none" stroke="var(--viz-2, #1baf7a)" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
      {days.map((day, i) => (i % every === 0 ? <text key={day} x={i * bw + bw / 2} y={H - 4} textAnchor="middle" fontSize="10" fill="var(--color-muted)">{fmtDay(day)}</text> : null))}
    </svg>
  );
}
