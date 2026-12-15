/** Общие мелочи экранов «CRM Pinterest»: числа, проценты, цвета изменений. Без серверных зависимостей — годится и клиенту. */
export const nf = (n: number) => Math.round(n).toLocaleString("ru-RU");
export const usd = (n: number) => `$${n.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const dm = (s: string) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}` : "—");
const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
export const wd = (s: string) => (s ? WD[new Date(Date.parse(`${s}T12:00:00Z`)).getUTCDay()] : "");
export const pctOf = (cur: number | null, prev: number | null): number | null => (cur == null || prev == null || prev <= 0 ? null : Math.round(((cur - prev) / prev) * 100));
export const pctText = (p: number | null) => (p == null ? "" : `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`);
/** Изменение меньше 5 % считаем «без изменений» — серым, чтобы цвет оставался сигналом. */
export const pctTone = (p: number | null) => (p == null || Math.abs(p) < 5 ? "text-muted" : p > 0 ? "text-ok" : "text-danger");
export const TEAM_NAME: Record<string, string> = { zewex: "Zewex", pinora: "PinOra", wexora: "WexOra" };
