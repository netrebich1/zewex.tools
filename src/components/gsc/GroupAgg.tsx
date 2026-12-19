import Link from "next/link";
import { delta, fmtInt } from "@/lib/analytics/format";
import { fmtCtr, fmtPos, posDelta } from "@/lib/gsc/format";
import { ctrOf, posOf, SC_ZERO, type ScSiteStats, type ScTotals } from "@/lib/gsc/query";
import { Delta } from "@/components/analytics/Delta";
import { PosDelta } from "./ScKpis";

export type AggGroup = { key: string; label: string; siteIds: string[]; href: string };

const add = (a: ScTotals, b: ScTotals): ScTotals => ({ clicks: a.clicks + b.clicks, impressions: a.impressions + b.impressions, posSum: a.posSum + b.posSum });

/** Метки или страны: число сайтов, суммы кликов и показов за период и изменение. Сайт с двумя метками считается в обеих. */
export function GroupAgg({ groups, stats, title }: { groups: AggGroup[]; stats: Map<string, ScSiteStats>; title: string }) {
  const rows = groups.map((g) => {
    let cur = SC_ZERO;
    let prev: ScTotals | null = null;
    for (const id of g.siteIds) {
      const s = stats.get(id);
      if (!s) continue;
      cur = add(cur, s.cur);
      if (s.prev) prev = add(prev ?? SC_ZERO, s.prev);
    }
    return { ...g, cur, prev };
  }).sort((a, b) => b.cur.clicks - a.cur.clicks);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>{title}</th>
            <th className="text-right">Сайтов</th>
            <th className="text-right">Клики</th>
            <th className="text-right">Изменение</th>
            <th className="text-right">Показы</th>
            <th className="text-right col-sm">Изменение</th>
            <th className="text-right col-sm">CTR</th>
            <th className="text-right col-sm">Позиция</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const pd = posDelta(posOf(r.cur), r.prev ? posOf(r.prev) : null);
            return (
              <tr key={r.key}>
                <td><Link href={r.href} className="font-semibold hover:underline">{r.label}</Link></td>
                <td className="text-right tabular-nums">{r.siteIds.length}</td>
                <td className="text-right tabular-nums font-semibold">{fmtInt(r.cur.clicks)}</td>
                <td className="text-right"><Delta d={delta(r.cur.clicks, r.prev?.clicks)} /></td>
                <td className="text-right tabular-nums">{fmtInt(r.cur.impressions)}</td>
                <td className="text-right col-sm"><Delta d={delta(r.cur.impressions, r.prev?.impressions)} /></td>
                <td className="text-right tabular-nums col-sm">{fmtCtr(ctrOf(r.cur))}</td>
                <td className="text-right tabular-nums col-sm whitespace-nowrap">{fmtPos(posOf(r.cur))} {pd != null && <PosDelta d={pd} size="sm" />}</td>
              </tr>
            );
          })}
          {!rows.length && <tr><td colSpan={8} className="text-center help py-6">Пусто</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
