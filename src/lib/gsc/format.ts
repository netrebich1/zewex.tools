/** Форматирование для Search Console (годится и на клиенте). */
import { fmtInt } from "@/lib/analytics/format";

export const fmtCtr = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(v < 0.1 ? 2 : 1).replace(".", ",")} %`);
export const fmtPos = (v: number | null | undefined) => (v == null || !Number.isFinite(v) || v === 0 ? "—" : v.toFixed(1).replace(".", ","));
/** Изменение позиции: меньше — лучше, поэтому «−2,3» — рост. */
export function posDelta(cur: number | null, prev: number | null): number | null {
  if (cur == null || prev == null || !cur || !prev) return null;
  return cur - prev;
}
export const fmtDate = (d: Date | string | null | undefined, time = false) => {
  if (!d) return "—";
  const x = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(x.getTime())) return "—";
  return x.toLocaleString("ru-RU", time ? { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" } : { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "Europe/Kyiv" });
};
/** «3 дн назад», «сегодня» — для дат публикации и сканирования. */
export function ago(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const x = typeof d === "string" ? new Date(d) : d;
  const days = Math.floor((Date.now() - x.getTime()) / 86_400_000);
  if (days <= 0) return "сегодня";
  if (days === 1) return "вчера";
  if (days < 60) return `${days} дн назад`;
  return `${Math.round(days / 30)} мес назад`;
}
export const fmtN = fmtInt;
