"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

const GA_ITEMS = [
  { href: "/analytics", label: "Обзор", exact: true },
  { href: "/analytics/pages", label: "Страницы" },
  { href: "/analytics/settings", label: "Настройки" },
];
const SC_ITEMS = [
  { href: "/analytics/search", label: "Обзор", exact: true },
  { href: "/analytics/search/queries", label: "Запросы и страницы" },
  { href: "/analytics/search/tags", label: "Метки" },
  { href: "/analytics/search/countries", label: "Страны" },
  { href: "/analytics/search/deindexed", label: "Выпали из индекса" },
  { href: "/analytics/search/translation", label: "Перевод" },
  { href: "/analytics/search/settings", label: "Настройки" },
];
/** Параметры периода и фильтров, которые переносятся между экранами одного источника. */
const KEEP = ["p", "from", "to", "cmp", "g", "m", "group", "tag", "country"];

/**
 * Подменю инструмента «Трафик сайтов»: два источника — Google Analytics и Search Console.
 * Выбранный период сохраняется при переходе между вкладками одного источника.
 */
export function AnalyticsNav() {
  const pathname = usePathname();
  const sp = useSearchParams();
  const search = pathname.startsWith("/analytics/search");
  const qs = new URLSearchParams();
  for (const k of KEEP) {
    const v = sp.get(k);
    if (v) qs.set(k, v);
  }
  const q = qs.toString();
  const items = search ? SC_ITEMS : GA_ITEMS;
  return (
    <div className="mb-5 border-b border-line pb-3">
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold text-muted mr-1">Трафик сайтов</span>
        <div className="inline-flex gap-1 rounded-xl bg-ink/5 p-1">
          <Link href="/analytics/search" className={`rounded-lg px-3 py-1.5 text-[13.5px] font-semibold transition ${search ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-muted hover:text-ink"}`}>Search Console</Link>
          <Link href="/analytics" className={`rounded-lg px-3 py-1.5 text-[13.5px] font-semibold transition ${!search ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-muted hover:text-ink"}`}>Google Analytics</Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((it) => {
          const active = it.exact ? pathname === it.href : pathname.startsWith(it.href);
          const href = it.href.endsWith("/settings") || !q ? it.href : `${it.href}?${q}`;
          return <Link key={it.href} href={href} className={`tab ${active ? "active" : ""}`}>{it.label}</Link>;
        })}
      </div>
    </div>
  );
}
