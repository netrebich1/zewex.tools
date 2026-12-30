import type { IconName } from "@/components/Icons";

/** Названия инструментов в интерфейсе: так их называют в работе (в базе они длиннее и частью по-английски). */
export const TOOL_SHORT: Record<string, string> = { pins: "Пины", articles: "Статьи", blog: "Блог", copy: "Мешап", uploader: "Заливка", projects: "Проекты", "pin-analytics": "Пин-аналитика", news: "Новости", info: "Инфо-статьи" };

/** Иконка инструмента: по одной на инструмент, чтобы пункт узнавался без чтения. */
export const TOOL_ICON: Record<string, IconName> = {
  projects: "folder", articles: "doc", copy: "copy", blog: "book", pins: "pin", uploader: "upload", "pin-analytics": "chart", keywords: "search",
  domains: "globe", deepl: "lang", news: "news", info: "book", social: "share", competitors: "target", finance: "wallet", tasks: "checklist", analytics: "trend", stylist: "hanger", servers: "server",
};

/** Раздел Pinterest идёт по ходу работы: сайт, статьи, пины, заливка. */
export const PIN_ORDER = ["projects", "articles", "copy", "blog", "pins", "uploader", "pin-analytics", "keywords"];
export function byWorkOrder<T extends { slug: string }>(sectionSlug: string, items: T[]): T[] {
  if (sectionSlug !== "pinterest") return items;
  const pos = (s: string) => { const i = PIN_ORDER.indexOf(s); return i < 0 ? 99 : i; };
  return [...items].sort((a, b) => pos(a.slug) - pos(b.slug));
}
