/** Дни дневника — строки YYYY-MM-DD по часовому поясу владельца (HlSettings.tz). */

export function ymdIn(tz: string, d: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }
}

export function timeIn(tz: string, d: Date): string {
  try {
    return new Intl.DateTimeFormat("ru-RU", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(d);
  } catch {
    return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Kyiv", hour: "2-digit", minute: "2-digit" }).format(d);
  }
}

export const isYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
export function fmtDay(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  return `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}, ${WD[d.getUTCDay()]}`;
}

export function isTz(tz: string): boolean {
  try { new Intl.DateTimeFormat("en-CA", { timeZone: tz }); return true; } catch { return false; }
}

/** Число для показа: без лишних нулей, запятая как в русском. */
export const num = (v: number | null | undefined, digits = 0) => (v == null ? "—" : v.toFixed(digits).replace(/\.0+$/, "").replace(".", ","));
