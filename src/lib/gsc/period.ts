/**
 * Периоды Search Console. Даты Google — по Тихоокеанскому времени; данные досчитываются ~2 суток,
 * поэтому готовые периоды заканчиваются позавчера (кроме «Вчера» — там цифры ещё растут).
 * Чистые функции: и сервер, и клиент.
 */
import { addDays, addYears, allowedGrains, autoGrain, daysBetween, isDate, todayIn, type Compare, type Grain } from "@/lib/analytics/period";

export type ScPreset = "1d" | "7d" | "28d" | "3m" | "6m" | "12m" | "16m" | "custom";
export type ScMetric = "clicks" | "impressions" | "ctr" | "position";

export const SC_PRESETS: Array<{ key: ScPreset; label: string; days: number }> = [
  { key: "1d", label: "Вчера", days: 1 },
  { key: "7d", label: "7 дней", days: 7 },
  { key: "28d", label: "28 дней", days: 28 },
  { key: "3m", label: "3 мес", days: 91 },
  { key: "6m", label: "6 мес", days: 182 },
  { key: "12m", label: "12 мес", days: 365 },
  { key: "16m", label: "16 мес", days: 485 },
];
export const SC_METRICS: Array<{ key: ScMetric; label: string }> = [
  { key: "clicks", label: "Клики" },
  { key: "impressions", label: "Показы" },
  { key: "ctr", label: "CTR" },
  { key: "position", label: "Позиция" },
];
export const SC_DEFAULT_PRESET: ScPreset = "28d";
/** Часовой пояс дат Search Console. */
export const SC_TZ = "America/Los_Angeles";

export type ScRange = {
  preset: ScPreset;
  from: string;
  to: string;
  prev: { from: string; to: string } | null;
  compare: Compare;
  grain: Grain;
  grainManual: boolean;
  metric: ScMetric;
  days: number;
};

/** «Сегодня» Search Console (Тихоокеанское время). */
export const scToday = () => todayIn(SC_TZ);

export function parseScRange(params: Record<string, string | string[] | undefined>, today = scToday()): ScRange {
  const get = (k: string) => (Array.isArray(params[k]) ? (params[k] as string[])[0] : (params[k] as string | undefined));
  let preset = (get("p") as ScPreset) || SC_DEFAULT_PRESET;
  const earliest = addDays(today, -485);
  let from: string;
  let to: string;
  const f = get("from");
  const t = get("to");
  if (preset === "custom" || (isDate(f) && isDate(t) && !SC_PRESETS.some((p) => p.key === preset))) {
    preset = "custom";
    to = isDate(t) ? t : addDays(today, -2);
    from = isDate(f) ? f : addDays(to, -27);
    if (from > to) [from, to] = [to, from];
    if (from < earliest) from = earliest;
    if (to > today) to = today;
  } else {
    const p = SC_PRESETS.find((x) => x.key === preset) ?? SC_PRESETS.find((x) => x.key === SC_DEFAULT_PRESET)!;
    preset = p.key;
    to = p.key === "1d" ? addDays(today, -1) : addDays(today, -2);
    from = addDays(to, -(p.days - 1));
  }
  const days = daysBetween(from, to) + 1;
  const cmpRaw = get("cmp");
  const compare: Compare = cmpRaw === "none" || cmpRaw === "year" ? cmpRaw : "prev";
  let prev = compare === "none" ? null : compare === "year" ? { from: addYears(from, -1), to: addYears(to, -1) } : { from: addDays(from, -days), to: addDays(from, -1) };
  // Сравнение за пределами 16 месяцев данных не имеет.
  if (prev && prev.to < earliest) prev = null;
  const gRaw = get("g") as Grain | undefined;
  const allowed: Grain[] = allowedGrains(days).filter((g) => g !== "hour");
  const grainManual = !!gRaw && allowed.includes(gRaw);
  const auto = autoGrain(days);
  const grain = grainManual ? gRaw! : allowed.includes(auto) ? auto : allowed[0] ?? "day";
  const mRaw = get("m") as ScMetric | undefined;
  const metric: ScMetric = mRaw && SC_METRICS.some((m) => m.key === mRaw) ? mRaw : "clicks";
  return { preset, from, to, prev, compare, grain, grainManual, metric, days };
}

export function scRangeParams(r: ScRange): Record<string, string> {
  const o: Record<string, string> = {};
  if (r.preset === "custom") {
    o.p = "custom";
    o.from = r.from;
    o.to = r.to;
  } else if (r.preset !== SC_DEFAULT_PRESET) o.p = r.preset;
  if (r.compare !== "prev") o.cmp = r.compare;
  if (r.grainManual) o.g = r.grain;
  if (r.metric !== "clicks") o.m = r.metric;
  return o;
}
