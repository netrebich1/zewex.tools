"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { fmtInt } from "@/lib/analytics/format";
import { fmtCtr, fmtPos } from "@/lib/gsc/format";

export type LiveItem = { key: string; label?: string; clicks: number; impressions: number; ctr: number; position: number; href?: string; drill?: string };
type Sort = "clicks" | "impressions" | "ctr" | "position" | "key";

/** Таблица разреза Search Console: поиск, сортировка, «показать ещё», доля кликов полосой. */
export function LiveTable({ rows, title, keyLabel, initial = 25, searchable = true, link = false, drillLabel }: { rows: LiveItem[]; title?: string; keyLabel: string; initial?: number; searchable?: boolean; link?: boolean; drillLabel?: string }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("clicks");
  const [desc, setDesc] = useState(true);
  const [limit, setLimit] = useState(initial);
  const max = Math.max(1, ...rows.map((r) => r.clicks));
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const f = s ? rows.filter((r) => (r.label ?? r.key).toLowerCase().includes(s)) : rows.slice();
    f.sort((a, b) => {
      const x = sort === "key" ? (a.label ?? a.key) : a[sort];
      const y = sort === "key" ? (b.label ?? b.key) : b[sort];
      return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1);
    });
    return f;
  }, [rows, q, sort, desc]);
  const th = (k: Sort, label: string, right = true, cls = "") => (
    <th className={`${right ? "text-right" : ""} ${cls} cursor-pointer select-none hover:text-ink`} onClick={() => { if (sort === k) setDesc((v) => !v); else { setSort(k); setDesc(k !== "key" && k !== "position"); } }}>
      <span className="inline-flex items-center gap-1">{label}{sort === k && <svg width="9" height="9" viewBox="0 0 10 10" className={desc ? "rotate-180" : ""} aria-hidden><path d="M5 1l4 5H1z" fill="currentColor" /></svg>}</span>
    </th>
  );
  return (
    <div>
      {(searchable || title) && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {title && <span className="font-semibold">{title}</span>}
          {searchable && rows.length > 10 && <input className="input !w-56 !py-1.5 sm:!text-[13px]" placeholder="Найти…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(initial); }} />}
          <span className="help ml-auto">{fmtInt(list.length)}{list.length !== rows.length ? ` из ${fmtInt(rows.length)}` : ""}</span>
        </div>
      )}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              {th("key", keyLabel, false)}
              {th("clicks", "Клики")}
              {th("impressions", "Показы")}
              {th("ctr", "CTR", true, "col-sm")}
              {th("position", "Позиция", true, "col-sm")}
            </tr>
          </thead>
          <tbody>
            {list.slice(0, limit).map((r) => (
              <tr key={r.key}>
                <td className="max-w-[420px]">
                  <div className="relative">
                    <i className="absolute inset-y-0 left-0 -z-0 rounded bg-[var(--viz-1)] opacity-[0.07]" style={{ width: `${(r.clicks / max) * 100}%` }} />
                    <span className="relative">
                      {link ? <a href={r.key} target="_blank" rel="noreferrer" className="hover:underline break-all text-[13px]">{r.label ?? r.key}</a> : <span className="break-words">{r.label ?? r.key}</span>}
                      {r.drill && <Link href={r.drill} className="ml-2 help hover:underline whitespace-nowrap">{drillLabel ?? "подробнее"} →</Link>}
                    </span>
                  </div>
                </td>
                <td className="text-right tabular-nums font-semibold">{fmtInt(r.clicks)}</td>
                <td className="text-right tabular-nums">{fmtInt(r.impressions)}</td>
                <td className="text-right tabular-nums col-sm">{fmtCtr(r.ctr)}</td>
                <td className="text-right tabular-nums col-sm">{fmtPos(r.position)}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={5} className="text-center help py-5">Нет данных за период</td></tr>}
          </tbody>
        </table>
      </div>
      {list.length > limit && (
        <div className="mt-2 flex gap-2">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setLimit((l) => l + 100)}>Показать ещё {Math.min(100, list.length - limit)}</button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setLimit(list.length)}>Все ({fmtInt(list.length)})</button>
        </div>
      )}
    </div>
  );
}
