import { cleanMicro, isQuality, type Quality } from "./nutrients";

/**
 * Справочник своих продуктов и добавок (HlSettings.catalog): постоянные значения для того, что владелец ест и принимает регулярно.
 * Модель одну и ту же еду в разные дни оценивает по-разному; для строки справочника числа считаются от веса, а не моделью.
 * Сам справочник — личные данные, лежит только в базе (заполняет scripts/health/catalog.ts).
 */

export type CatalogItem = {
  /** Название для показа */
  name: string;
  kind: "food" | "supplement";
  /** Все эти куски должны встретиться в названии записи (нижний регистр, ё→е); варианты одного куска через «|» */
  match: string[];
  /** Ни один из этих кусков встретиться не должен («сух», «жарен») */
  not?: string[];
  /** На что даны значения: на 100 г/мл или на одну штуку (капсулу, таблетку, мерную ложку) */
  per: "100" | "unit";
  kcal?: number; protein?: number; fat?: number; carbs?: number;
  sugar?: number; fastCarbs?: number; fiber?: number; satFat?: number; proteinFull?: number;
  quality?: Quality;
  micro?: Record<string, number>;
  /** Откуда значения: «с упаковки», «справочные» */
  src?: string;
  note?: string;
};

const NUMS = ["kcal", "protein", "fat", "carbs", "sugar", "fastCarbs", "fiber", "satFat", "proteinFull"] as const;
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const r1 = (x: number) => Math.round(x * 10) / 10;

export function cleanCatalog(v: unknown): CatalogItem[] {
  if (!Array.isArray(v)) return [];
  const out: CatalogItem[] = [];
  for (const raw of v as Record<string, unknown>[]) {
    if (!raw || typeof raw !== "object") continue;
    const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 120) : "";
    const match = Array.isArray(raw.match) ? raw.match.filter((x): x is string => typeof x === "string" && x.trim().length >= 3).map((x) => norm(x.trim())) : [];
    if (!name || !match.length) continue;
    const it: CatalogItem = { name, match, kind: raw.kind === "supplement" ? "supplement" : "food", per: raw.per === "unit" ? "unit" : "100" };
    if (Array.isArray(raw.not)) it.not = raw.not.filter((x): x is string => typeof x === "string" && x.trim().length >= 2).map((x) => norm(x.trim()));
    for (const k of NUMS) { const x = raw[k]; if (typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 2000) it[k] = x; }
    if (isQuality(raw.quality)) it.quality = raw.quality;
    const micro = cleanMicro(raw.micro);
    if (micro) it.micro = micro;
    if (typeof raw.src === "string") it.src = raw.src.trim().slice(0, 60);
    if (typeof raw.note === "string") it.note = raw.note.trim().slice(0, 300);
    out.push(it);
  }
  return out;
}

type Entry = {
  kind: string; title: string; amount: number | null; unit: string | null;
  kcal: number | null; protein: number | null; fat: number | null; carbs: number | null;
  sugar: number | null; fastCarbs: number | null; fiber: number | null; satFat: number | null; proteinFull: number | null;
  quality: string | null; micro: unknown;
};

export function findInCatalog(catalog: CatalogItem[], e: { kind: string; title: string }): CatalogItem | null {
  const t = norm(e.title);
  const eats = e.kind === "food" || e.kind === "drink";
  // Блюдо из нескольких продуктов («гречка с курицей», «чай с мёдом») по строке одного продукта не считаем.
  const mixed = eats && /(^|\s)(с|со|и)\s/.test(t);
  return catalog.find((c) => (c.kind === "supplement" ? e.kind === "supplement" : eats && !mixed) && c.match.every((m) => m.split("|").some((v) => v.trim() && t.includes(v.trim()))) && !(c.not ?? []).some((m) => t.includes(m))) ?? null;
}

/**
 * Значения записи по справочнику или null, если строки нет либо количество не подходит
 * (для «на 100» нужны граммы или миллилитры, для «на штуку» — штуки; у добавки без количества берётся одна штука).
 */
export function fromCatalog(catalog: CatalogItem[], e: Entry): { item: CatalogItem; set: Partial<Record<(typeof NUMS)[number], number>> & { title?: string; quality?: Quality; micro?: Record<string, number> } } | null {
  const item = findInCatalog(catalog, e);
  if (!item) return null;
  const unit = norm(e.unit ?? "");
  let k: number | null = null;
  if (item.per === "100") { if (e.amount != null && e.amount > 0 && (unit === "г" || unit === "мл")) k = e.amount / 100; }
  else if (unit === "" || unit.startsWith("шт") || unit.startsWith("капс") || unit.startsWith("таб") || unit.startsWith("порц")) k = e.amount != null && e.amount > 0 ? e.amount : 1;
  if (k == null || k > 50) return null;
  const set: Partial<Record<(typeof NUMS)[number], number>> & { title?: string; quality?: Quality; micro?: Record<string, number> } = {};
  if (item.kind === "food") for (const n of NUMS) { const v = item[n]; if (v != null) set[n] = r1(v * k); }
  // Добавка всегда записывается под одним названием из справочника: иначе «витамин д 1000 IU» и «витамин D3 1000 МЕ» идут в источниках двумя строками.
  if (item.kind === "supplement") set.title = item.name;
  if (item.quality) set.quality = item.quality;
  if (item.micro) { const m: Record<string, number> = {}; for (const [key, v] of Object.entries(item.micro)) m[key] = Math.round(v * k * 100) / 100; set.micro = m; }
  return { item, set };
}
