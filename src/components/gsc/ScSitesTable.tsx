"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { delta, fmtInt } from "@/lib/analytics/format";
import { ago, fmtCtr, fmtPos, posDelta } from "@/lib/gsc/format";
import { Delta } from "@/components/analytics/Delta";
import { Sparkline } from "@/components/analytics/Sparkline";
import { PosDelta } from "./ScKpis";
import type { ScSiteDates } from "@/lib/gsc/dates";
import { SiteDates } from "./SiteDates";
import { TagEditor } from "./TagEditor";
import { NoteEditor, type SiteMark } from "./NoteEditor";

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
  /** Последний день с показами в Discover / Google Новостях (за 16 мес), YYYY-MM-DD */
  discoverLast: string | null;
  newsLast: string | null;
  /** Последние 24 часа данных Search Console и 24 часа до них */
  c24: number | null;
  i24: number | null;
  c24prev: number | null;
  i24prev: number | null;
  until24: string | null;
  /** Пометка: на паузе (строка красная) и комментарий */
  paused: boolean;
  note: string;
  /** Регистрация домена, первая статья, первый день в Search Console */
  dates: ScSiteDates | null;
  /** Страниц перевода (/ru/…) и сколько из них переведены не полностью */
  trTotal: number;
  trBad: number;
};

const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const until = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" }) : "");

/** Метка Discover / Google Новости: яркая — был в периоде (с кликами), бледная — был раньше (с датой). */
function SourceBadge({ label, clicks, impr, last, tone }: { label: string; clicks: number; impr: number; last: string | null; tone: "discover" | "news" }) {
  const bright = tone === "discover" ? "bg-brand-soft text-warn" : "bg-info-soft text-info";
  if (impr > 0) return <span className={`rounded-md px-1.5 py-px text-[11px] font-semibold ${bright}`} title={`${label} за период: ${fmtInt(clicks)} кликов, ${fmtInt(impr)} показов${last ? ` · последний раз ${dm(last)}` : ""}`}>{label} {fmtInt(clicks)}</span>;
  if (last) return <span className="rounded-md border border-dashed border-line px-1.5 py-px text-[11px] font-semibold text-muted" title={`${label}: в этом периоде нет, последний раз ${dm(last)}`}>{label} · {dm(last)}</span>;
  return null;
}

type SortKey = "clicks" | "delta" | "impressions" | "ctr" | "position" | "indexed" | "name" | "lastPub" | "c24" | "i24";

/** Таблица сайтов Search Console: поиск, сортировка, мини-график, Discover/Новости, индексация, метки прямо в строке. */
export function ScSitesTable({ rows, qs, allTags, sparkKeys, sparkWeek }: { rows: ScSiteRow[]; qs: string; allTags: string[]; sparkKeys?: string[]; sparkWeek?: boolean }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("clicks");
  const [desc, setDesc] = useState(true);
  const [showImpr, setShowImpr] = useState(false);
  const [marks, setMarks] = useState<Record<string, SiteMark>>({});
  const markOf = (r: ScSiteRow): SiteMark => marks[r.id] ?? { paused: r.paused, note: r.note };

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
      : sort === "c24" ? (r.c24 ?? -1)
      : sort === "i24" ? (r.i24 ?? -1)
      : r[sort];
    f.sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
    return f;
  }, [rows, q, sort, desc]);

  const th = (key: SortKey, label: string, right = true, cls = "") => (
    <th className={`${right ? "text-right" : ""} ${cls} cursor-pointer select-none whitespace-nowrap hover:text-ink`} onClick={() => { if (sort === key) setDesc((v) => !v); else { setSort(key); setDesc(key !== "name" && key !== "position"); } }}>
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
              {th("c24", "Клики 24 ч", true, "border-l border-line")}
              {th("i24", "Показы 24 ч")}
              {th("ctr", "CTR", true, "col-sm")}
              {th("position", "Позиция", true, "col-sm")}
              {th("indexed", "В индексе", true, "col-md")}
              {th("lastPub", "Публикация", true, "hidden lg:table-cell")}
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const pd = posDelta(r.position, r.prevPosition);
              const m = markOf(r);
              return (
                <tr key={r.id} className={m.paused ? "!bg-danger-soft/60" : ""}>
                  <td className={`sticky left-0 z-[1] max-w-[340px] ${m.paused ? "bg-danger-soft shadow-[inset_3px_0_0_var(--color-danger)]" : "bg-surface"}`}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link href={`/analytics/search/sites/${r.id}${qs ? `?${qs}` : ""}`} className="font-semibold hover:underline truncate">{r.name}</Link>
                      <SourceBadge label="Discover" clicks={r.discover} impr={r.discoverImpr} last={r.discoverLast} tone="discover" />
                      <SourceBadge label="News" clicks={r.news} impr={r.newsImpr} last={r.newsLast} tone="news" />
                      {m.paused && <span className="rounded-md bg-danger px-1.5 py-px text-[11px] font-semibold text-white" title="Сайт на паузе: не публикуем, статистика собирается">на паузе</span>}
                      {r.backfilling && !r.error && <span className="help">загружается…</span>}
                      {r.error && <span className="text-[11.5px] font-semibold text-danger" title={r.error}>ошибка</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {r.name !== r.host && <span className="help truncate">{r.host}</span>}
                      <TagEditor siteId={r.id} tags={r.tags} allTags={allTags} />
                      <NoteEditor siteId={r.id} mark={m} onSaved={(x) => setMarks((p) => ({ ...p, [r.id]: x }))} />
                    </div>
                    {m.note && <div className={`mt-1 text-[12px] leading-snug ${m.paused ? "text-danger" : "text-ink-2"}`}>{m.note}</div>}
                    {r.dates && <div className="mt-0.5"><SiteDates d={r.dates} /></div>}
                    <div className="help mt-0.5">публикация {ago(r.lastPub)} · сканирование {ago(r.lastCrawl)}{r.countries.length ? ` · ${r.countries.join(", ")}` : ""}
                      {r.trTotal > 0 && <> · <Link href={`/analytics/search/sites/${r.id}/translation`} className={r.trBad ? "font-semibold text-danger hover:underline" : "hover:underline"} title="Проверка перевода страниц /ru/…">{r.trBad ? `перевод: ${fmtInt(r.trBad)} с проблемами` : "перевод ✓"}</Link></>}
                    </div>
                  </td>
                  <td className="hidden md:table-cell"><Sparkline values={r.spark} labels={sparkKeys} week={sparkWeek} /></td>
                  <td className="text-right tabular-nums font-semibold">{fmtInt(r.clicks)}</td>
                  <td className="text-right"><Delta d={delta(r.clicks, r.prevClicks)} /></td>
                  {showImpr && <td className="text-right tabular-nums">{fmtInt(r.impressions)} <Delta d={delta(r.impressions, r.prevImpressions)} /></td>}
                  <td className="text-right tabular-nums whitespace-nowrap border-l border-line" title={r.until24 ? `24 часа до ${until(r.until24)} (Киев); 24 часа до этого: ${fmtInt(r.c24prev ?? 0)} кликов` : "ещё не считали"}>
                    {r.c24 == null ? <span className="text-muted">—</span> : <><span className="font-semibold">{fmtInt(r.c24)}</span> <Delta d={r.c24prev == null ? null : delta(r.c24, r.c24prev)} /></>}
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap" title={r.until24 ? `24 часа до ${until(r.until24)} (Киев); 24 часа до этого: ${fmtInt(r.i24prev ?? 0)} показов` : "ещё не считали"}>
                    {r.i24 == null ? <span className="text-muted">—</span> : fmtInt(r.i24)}
                  </td>
                  <td className="text-right tabular-nums col-sm whitespace-nowrap">{fmtCtr(r.ctr)}</td>
                  <td className="text-right tabular-nums col-sm whitespace-nowrap">{fmtPos(r.position)} {pd != null && <PosDelta d={pd} size="sm" />}</td>
                  <td className="text-right tabular-nums col-md whitespace-nowrap">
                    {r.total ? <Link href={`/analytics/search/sites/${r.id}/indexation`} className="hover:underline">{fmtInt(r.indexed)} <span className="text-muted">/ {fmtInt(r.total)}</span></Link> : <span className="text-muted">—</span>}
                  </td>
                  <td className="text-right hidden lg:table-cell text-[13px] text-ink-2">{ago(r.lastPub)}</td>
                </tr>
              );
            })}
            {!list.length && <tr><td colSpan={11} className="text-center help py-6">Ничего не найдено</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
