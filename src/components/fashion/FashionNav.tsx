"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [{ href: "/discovery/fashion", label: "Банк тем", exact: true }];

/** Подменю инструмента «Fashion генератор» (пилюли под шапкой портала). */
export function FashionNav() {
  const pathname = usePathname();
  return (
    <div className="mb-5 flex flex-wrap items-center gap-1.5 border-b border-line pb-3">
      <span className="text-[13px] font-semibold text-muted mr-2">Fashion генератор</span>
      {ITEMS.map((it) => {
        const active = it.exact ? pathname === it.href : pathname.startsWith(it.href);
        return (
          <Link key={it.href} href={it.href} className={`tab ${active ? "active" : ""}`}>
            {it.label}
          </Link>
        );
      })}
      <span className="tab opacity-50 cursor-not-allowed" title="Появится в следующей части">Запуски (скоро)</span>
    </div>
  );
}
