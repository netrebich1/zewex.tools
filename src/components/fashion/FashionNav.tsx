"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/discovery/fashion", label: "Сайты и прогоны", also: ["/discovery/fashion/sites", "/discovery/fashion/runs"] },
  { href: "/discovery/fashion/bank", label: "Банк тем", also: [] as string[] },
  { href: "/discovery/fashion/articles", label: "Все статьи", also: [] as string[] },
];

/** Подменю инструмента «Fashion генератор» (пилюли под шапкой портала). */
export function FashionNav() {
  const pathname = usePathname();
  return (
    <div className="mb-5 flex flex-wrap items-center gap-1.5 border-b border-line pb-3">
      <span className="text-[13px] font-semibold text-muted mr-2">Fashion генератор</span>
      {ITEMS.map((it) => {
        const active = it.href === "/discovery/fashion" ? pathname === it.href || it.also.some((x) => pathname.startsWith(x)) : pathname.startsWith(it.href);
        return (
          <Link key={it.href} href={it.href} className={`tab ${active ? "active" : ""}`}>
            {it.label}
          </Link>
        );
      })}
    </div>
  );
}
