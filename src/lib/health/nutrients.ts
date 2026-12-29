/**
 * Качество еды в дневнике «Здоровья»: что модель оценивает сверх калорий и БЖУ.
 * Все значения — оценка по типичному составу продуктов, а не лабораторный замер.
 */

/** Микроэлементы: ключ в HlEntry.micro, единица, суточный ориентир для взрослого мужчины. limit — это потолок, а не цель. */
export const MICRO = [
  { key: "vitD", name: "Витамин D", unit: "мкг", norm: 15 },
  { key: "vitC", name: "Витамин C", unit: "мг", norm: 90 },
  { key: "b12", name: "Витамин B12", unit: "мкг", norm: 2.4 },
  { key: "calcium", name: "Кальций", unit: "мг", norm: 1000 },
  { key: "iron", name: "Железо", unit: "мг", norm: 8 },
  { key: "magnesium", name: "Магний", unit: "мг", norm: 420 },
  { key: "potassium", name: "Калий", unit: "мг", norm: 3400 },
  { key: "zinc", name: "Цинк", unit: "мг", norm: 11 },
  { key: "omega3", name: "Омега-3", unit: "г", norm: 1.6 },
  { key: "sodium", name: "Натрий (соль)", unit: "мг", norm: 2300, limit: true },
] as const;
export type MicroKey = (typeof MICRO)[number]["key"];
export const MICRO_KEYS = MICRO.map((m) => m.key) as readonly string[];

/** Класс продукта: цельная еда, обработанная, сладости и фастфуд. */
export const QUALITY = { whole: "Цельная еда", processed: "Обработанная", junk: "Сладости и фастфуд" } as const;
export type Quality = keyof typeof QUALITY;
export const isQuality = (v: unknown): v is Quality => typeof v === "string" && v in QUALITY;

/** Откуда взят вес порции. */
export const BASIS = { weighed: "вес назван", label: "с упаковки", photo: "оценка по фото", typical: "обычная порция" } as const;
export type Basis = keyof typeof BASIS;
export const isBasis = (v: unknown): v is Basis => typeof v === "string" && v in BASIS;

/** Привести произвольный объект к { ключ: число } только по известным микроэлементам. */
export function cleanMicro(v: unknown): Record<string, number> | null {
  if (!v || typeof v !== "object") return null;
  const out: Record<string, number> = {};
  for (const k of MICRO_KEYS) {
    const x = (v as Record<string, unknown>)[k];
    const n = typeof x === "string" ? Number(x.replace(",", ".")) : typeof x === "number" ? x : NaN;
    if (Number.isFinite(n) && n > 0 && n < 100_000) out[k] = Math.round(n * 100) / 100;
  }
  return Object.keys(out).length ? out : null;
}
