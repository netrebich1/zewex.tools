import { delta, fmtInt } from "@/lib/analytics/format";
import { fmtCtr, fmtPos, posDelta } from "@/lib/gsc/format";
import { ctrOf, posOf, type ScTotals } from "@/lib/gsc/query";
import { Delta } from "@/components/analytics/Delta";

export type ExtraTile = { label: string; value: string; hint?: string; d?: number | null; href?: string };

/** Клики, показы, CTR, позиция с изменением к сравнению + дополнительные плитки (индексация, Discover, Новости). */
export function ScKpis({ cur, prev, extra = [] }: { cur: ScTotals; prev: ScTotals | null; extra?: ExtraTile[] }) {
  const ctr = ctrOf(cur);
  const pctr = prev ? ctrOf(prev) : null;
  const pos = posOf(cur);
  const ppos = prev ? posOf(prev) : null;
  const pd = posDelta(pos, ppos);
  const tiles: Array<ExtraTile & { node?: React.ReactNode }> = [
    { label: "Клики", value: fmtInt(cur.clicks), d: delta(cur.clicks, prev?.clicks) },
    { label: "Показы", value: fmtInt(cur.impressions), d: delta(cur.impressions, prev?.impressions) },
    { label: "CTR", value: fmtCtr(ctr), d: ctr != null && pctr != null ? delta(ctr, pctr) : null, hint: "клики / показы" },
    { label: "Позиция", value: fmtPos(pos), node: pd != null ? <PosDelta d={pd} /> : null, hint: "средняя" },
    ...extra,
  ];
  return (
    <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${tiles.length > 6 ? "xl:grid-cols-7" : tiles.length > 4 ? "xl:grid-cols-6" : "xl:grid-cols-4"} mb-4`}>
      {tiles.map((t) => {
        const body = (
          <>
            <span className="text-[12.5px] font-semibold uppercase tracking-wider text-muted">{t.label}</span>
            <span className="kpi-value tabular-nums !text-[22px] sm:!text-[28px]">{t.value}</span>
            <span className="flex items-center gap-2 min-h-[20px]">
              {t.node ?? <Delta d={t.d ?? null} size="md" />}
              {t.hint && <span className="help truncate">{t.hint}</span>}
            </span>
          </>
        );
        return t.href ? <a key={t.label} href={t.href} className="kpi min-w-0 hover:border-ink/30 transition">{body}</a> : <div key={t.label} className="kpi min-w-0">{body}</div>;
      })}
    </div>
  );
}

/** Позиция: уменьшение — рост (зелёный). */
export function PosDelta({ d, size = "md" }: { d: number | null; size?: "sm" | "md" }) {
  if (d == null || Math.abs(d) < 0.05) return d == null ? null : <span className={`inline-flex rounded-md bg-ink/5 text-muted font-semibold tabular-nums ${size === "md" ? "px-1.5 py-0.5 text-[12.5px]" : "px-1 py-px text-[11.5px]"}`}>0</span>;
  const good = d < 0;
  return (
    <span className={`inline-flex items-center rounded-md font-semibold tabular-nums ${good ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger"} ${size === "md" ? "px-1.5 py-0.5 text-[12.5px]" : "px-1 py-px text-[11.5px]"}`}>
      {d > 0 ? "+" : "−"}{Math.abs(d).toFixed(1).replace(".", ",")}
    </span>
  );
}
