"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { delta, fmtInt } from "@/lib/analytics/format";
import { ago, fmtCtr, fmtPos, posDelta } from "@/lib/gsc/format";
import { Delta } from "@/components/analytics/Delta";
import { Sparkline } from "@/components/analytics/Sparkline";
import { PosDelta } from "./ScKpis";
import { TagEditor } from "./TagEditor";

export type ScSiteRow = {
  id: string;
  name: string;
  host: string;
  tags: string[];
  countries: string[];
  clicks: number;
  prevClicks: number | null;
  impressions: number;
  prevImpressions: number | null;
  ctr: number | null;
  position: number | null;
  prevPosition: number | null;
  spark: number[];
  discover: number;
  discoverImpr: number;
  news: number;
  newsImpr: number;
  indexed: number;
  total: number;
  lastPub: string | null;
  lastCrawl: string | null;
  backfilling: boolean;
  error: string | null;
};

type SortKey = "clicks" | "delta" | "impressions" | "ctr" | "position" | "indexed" | "name" | "lastPub";

/** Таблица сайтов Search Console: поиск, сортировка, мини-график, Discover/Новости, индексация, метки прямо в строке. */
export function ScSitesTable({ rows, qs, allTags }: { rows: ScSiteRow[]; qs: string; allTags: string[] }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("clicks");
  const [desc, setDesc] = useState(true);
  const [showImpr, setShowImpr] = useState(false);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const f = s ? rows.filter((r) => r.name.toLowerCase().includes(s) || r.host.includes(s) || r.tags.some((t) => t.toLowerCase().includes(s))) : rows.slice();
    const val = (r: ScSiteRow): number | string =>
      sort === "name" ? r.host || r.name
      : sort === "delta" ? delta(r.clicks, r.prevClicks) ?? -Infinity
      : sort === "position" ? (r.position ?? 999)
      : sort === "ctr" ? (r.ctr ?? -1)
      : sort === "indexed" ? (r.total ? r.indexed / r.total : -1)
      : sort === "lastPub" ? (r.lastPub ?? "")
      : r[sort];
    f.sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
    return f;
  }, [rows, q, sort, desc]);

  const th = (key: SortKey, label: string, right = true, cls = "") => (
    <th className={`${right ? "text-right" : ""} ${cls} cursor-pointer select-none hover:text-ink`} onClick={() => { if (sort === key) setDesc((v) => !v); else { setSort(key); setDesc(key !== "name" && key !== "position"); } }}>
      <span className="inline-flex items-center gap-1">{label}{sort === key && <svg width="9" height="9" viewBox="0 0 10 10" className={desc ? "rotate-180" : ""} aria-hidden><path d="M5 1l4 5H1z" fill="currentColor" /></svg>}</span>
    </th>
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input className="input !w-64 !py-2 sm:!text-[13.5px]" placeholder="Найти сайт или метку…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="help">{list.length} из {rows.length}</span>
        <label className="ml-auto inline-flex items-center gap-2 text-[13px] text-ink-2 cursor-pointer select-none">
          <input type="checkbox" checked={showImpr} onChange={(e) => setShowImpr(e.target.checked)} /> Показы
        </label>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              {th("name", "Сайт", false, "sticky left-0 z-10 !bg-[color-mix(in_oklab,var(--color-surface-2)_60%,var(--color-surface))]")}
              <th className="hidden md:table-cell"></th>
              {th("clicks", "Клики")}
              {th("delta", "Изменение")}
              {showImpr && th("impressions", "Показы")}
              {th("ctr", "CTR", true, "col-sm")}
              {th("position", "Позиция", true, "col-sm")}
              {th("indexed", "В индексе", true, "col-md")}
              {th("lastPub", "Публикация", true, "hidden lg:table-cell")}
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const pd = posDelta(r.position, r.prevPosition);
              return (
                <tr key={r.id}>
                  <td className="sticky left-0 z-[1] bg-surface max-w-[340px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link href={`/analytics/search/sites/${r.id}${qs ? `?${qs}` : ""}`} className="font-semibold hover:underline truncate">{r.name}</Link>
                      {r.discoverImpr > 0 && <span className="rounded-md bg-brand-soft px-1.5 py-px text-[11px] font-semibold text-warn" title={`Discover: ${fmtInt(r.discover)} кликов, ${fmtInt(r.discoverImpr)} показов`}>Discover {fmtInt(r.discover)}</span>}
                      {r.newsImpr > 0 && <span className="rounded-md bg-info-soft px-1.5 py-px text-[11px] font-semibold text-info" title={`Google Новости: ${fmtInt(r.news)} кликов, ${fmtInt(r.newsImpr)} показов`}>News {fmtInt(r.news)}</span>}
                      {r.backfilling && !r.error && <span className="help">загружается…</span>}
                      {r.error && <span className="text-[11.5px] font-semibold text-danger" title={r.error}>ошибка</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {r.name !== r.host && <span className="help truncate">{r.host}</span>}
                      <TagEditor siteId={r.id} tags={r.tags} allTags={allTags} />
                    </div>
                    <div className="help mt-0.5">публикация {ago(r.lastPub)} · сканирование {ago(r.lastCrawl)}{r.countries.length ? ` · ${r.countries.join(", ")}` : ""}</div>
                  </td>
                  <td className="hidden md:table-cell"><Sparkline values={r.spark} /></td>
                  <td className="text-right tabular-nums font-semibold">{fmtInt(r.clicks)}</td>
                  <td className="text-right"><Delta d={delta(r.clicks, r.prevClicks)} /></td>
                  {showImpr && <td className="text-right tabular-nums">{fmtInt(r.impressions)} <Delta d={delta(r.impressions, r.prevImpressions)} /></td>}
                  <td className="text-right tabular-nums col-sm">{fmtCtr(r.ctr)}</td>
                  <td className="text-right tabular-nums col-sm whitespace-nowrap">{fmtPos(r.position)} {pd != null && <PosDelta d={pd} size="sm" />}</td>
                  <td className="text-right tabular-nums col-md whitespace-nowrap">
                    {r.total ? <Link href={`/analytics/search/sites/${r.id}/indexation`} className="hover:underline">{fmtInt(r.indexed)} <span className="text-muted">/ {fmtInt(r.total)}</span></Link> : <span className="text-muted">—</span>}
                  </td>
                  <td className="text-right hidden lg:table-cell text-[13px] text-ink-2">{ago(r.lastPub)}</td>
                </tr>
              );
            })}
            {!list.length && <tr><td colSpan={9} className="text-center help py-6">Ничего не найдено</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
