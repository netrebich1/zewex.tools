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

/** Чем добрать из еды: продукт, порция и сколько нутриента в ней (в единицах MICRO). Справочные значения типичного состава. */
export const MICRO_FOOD: Record<string, [string, number][]> = {
  vitD: [["скумбрия 100 г", 16], ["лосось 100 г", 11], ["сельдь 100 г", 5], ["2 яйца", 2]],
  vitC: [["красный сладкий перец 100 г", 128], ["киви 1 шт (75 г)", 70], ["апельсин 1 шт (130 г)", 70], ["клубника 100 г", 59]],
  b12: [["лосось 100 г", 3], ["говядина 100 г", 2.5], ["творог 100 г", 1], ["2 яйца", 1]],
  calcium: [["твёрдый сыр 30 г", 210], ["йогурт 150 г", 180], ["творог 100 г", 110], ["кунжут 10 г", 98]],
  iron: [["чечевица отварная 150 г", 5], ["говядина 100 г", 2.6], ["гречка отварная 200 г", 1.6]],
  magnesium: [["тыквенные семечки 30 г", 165], ["гречка отварная 200 г", 100], ["миндаль 30 г", 80], ["тёмный шоколад 70 % 20 г", 45]],
  potassium: [["картофель запечённый 200 г", 1070], ["фасоль отварная 150 г", 600], ["банан 1 шт (120 г)", 430], ["курага 30 г", 350]],
  zinc: [["говядина 100 г", 6], ["тыквенные семечки 30 г", 2.3], ["чечевица отварная 150 г", 1.9], ["твёрдый сыр 30 г", 1]],
  omega3: [["скумбрия 100 г", 2.5], ["лосось 100 г", 2.2], ["сельдь 100 г", 1.7], ["грецкие орехи 15 г", 1.4]],
};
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
