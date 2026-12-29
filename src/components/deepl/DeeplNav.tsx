"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * С 29.12.2026 инструмент — «DeepL Keys»: реестр ключей, сайты, закономерности блокировок.
 * Страницы прежнего DeepL Articler (прогоны, новый прогон, промты, прокси, проверка) из меню убраны; код и данные остались.
 */
const ITEMS = [
  { href: "/discovery/deepl/keys", label: "Ключи" },
  { href: "/discovery/deepl/sites", label: "Сайты" },
  { href: "/discovery/deepl/patterns", label: "Закономерности" },
  { href: "/discovery/deepl/log", label: "Журнал и настройки" },
];

/** Подменю инструмента «DeepL Keys» (пилюли под шапкой портала). */
export function DeeplNav() {
  const pathname = usePathname();
  return (
    <div className="mb-5 flex flex-wrap items-center gap-1.5 border-b border-line pb-3">
      <span className="text-[13px] font-semibold text-muted mr-2">DeepL Keys</span>
      {ITEMS.map((it) => (
        <Link key={it.href} href={it.href} className={`tab ${pathname.startsWith(it.href) ? "active" : ""}`}>
          {it.label}
        </Link>
      ))}
    </div>
  );
}

export const JOB_TONE: Record<string, "neutral" | "ok" | "warn" | "danger" | "brand"> = {
  QUEUED: "neutral",
  RUNNING: "brand",
  DONE: "ok",
  FAILED: "danger",
  STOPPED: "warn",
};

export const ITEM_TONE: Record<string, "neutral" | "ok" | "warn" | "danger" | "brand"> = {
  pending: "neutral",
  processing: "brand",
  done: "ok",
  warning: "warn",
  error: "danger",
  stopped: "neutral",
};
