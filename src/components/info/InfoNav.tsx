"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS: Array<{ href: string; label: string; exact?: boolean; count?: "review" }> = [
  { href: "/discovery/info", label: "Обзор", exact: true },
  { href: "/discovery/info/review", label: "Проверка", count: "review" },
  { href: "/discovery/info/scenarios", label: "Сценарии" },
  { href: "/discovery/info/journal", label: "Журнал" },
  { href: "/discovery/info/sites", label: "Сайты" },
  { href: "/discovery/info/runs/new", label: "Новый запуск" },
];

/** Подменю сервиса «Инфо-статьи» (пилюли под шапкой портала, как у Пинов и Статей). */
export function InfoNav({ counts }: { counts?: { review: number } | null }) {
  const pathname = usePathname();
  return (
    <div className="mb-5 flex flex-nowrap items-center gap-1.5 overflow-x-auto -mx-4 px-4 sm:flex-wrap sm:mx-0 sm:px-0 border-b border-line pb-3">
      <span className="text-[13px] font-semibold text-muted mr-2 shrink-0 whitespace-nowrap">Инфо-статьи</span>
      {ITEMS.map((it) => {
        const active = it.exact ? pathname === it.href : pathname.startsWith(it.href);
        const n = it.count && counts ? counts[it.count] : 0;
        return (
          <Link key={it.href} href={it.href} className={`tab shrink-0 whitespace-nowrap ${active ? "active" : ""}`}>
            {it.label}
            {n > 0 && <span className={`rounded-full px-1.5 text-[11.5px] font-semibold tabular-nums ${active ? "bg-bg/20" : "bg-brand-soft text-warn"}`}>{n}</span>}
          </Link>
        );
      })}
    </div>
  );
}
