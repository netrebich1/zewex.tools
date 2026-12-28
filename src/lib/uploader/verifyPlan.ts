/**
 * Порядок проверок после заливки (владелец 28.12.2026): две проверки — через 2 ч и через 3,5 ч, пинов нет — через 4 ч файл
 * заливается заново. Раньше было каждые 30 минут до 2 ч: с 27.12 Pinterest создаёт пины через 3,5–10 ч после приёма файла,
 * и частые визиты ничего не давали. Время считается отдельно для каждого сайта — от его заливки, а не от конца запуска.
 * Чистые функции, без базы.
 */
export const CHECKS_MIN = [120, 210] as const;
export const REUPLOAD_AT_MIN = 240;
/** Соседние сайты берём в одну пачку: чей срок наступит в ближайшие 10 минут — тоже. */
export const GRACE_MIN = 10;
/** Проверка засчитывается за свой срок, если прошла не раньше чем за столько минут до него (GRACE_MIN + запас). */
const SLACK_MIN = 15;
const MIN = 60_000;

/**
 * Тест владельца на один день: первые `max` сайтов без пинов через 4 ч НЕ перезаливаем — увидим, помогает ли вторая заливка или
 * Pinterest создаёт пины сам. Сайты с нулём второй день подряд (дело в аккаунте) не берём. После этого дня не действует.
 */
export const HOLD_TEST = { day: "2026-12-29", max: 3, exclude: ["nestmood.com", "besttattoo.wiki"] };

export type VerifySite = {
  /** Конец последней заливки сайта в этом запуске, мс. */
  uploadedAt: number;
  /** Когда закончились визиты проверки (и неудачные тоже — иначе сбой профиля крутился бы без конца), мс. */
  checks: number[];
  /** Пины созданы (не меньше 90% файла) — проверять больше нечего. */
  ok: boolean;
  /** По сайту уже решено: перезалит или отмечен. */
  judged: boolean;
};
export type VerifyStep = { kind: "check" | "judge"; at: number } | null;

/** Что делать с сайтом дальше и когда: ещё одна проверка, решение о перезаливке или ничего. */
export function verifyStep(s: VerifySite): VerifyStep {
  if (s.ok || s.judged) return null;
  const last = Math.max(-1, ...s.checks.map((c) => (c - s.uploadedAt) / MIN));
  const next = CHECKS_MIN.find((m) => last < m - SLACK_MIN);
  return next ? { kind: "check", at: s.uploadedAt + next * MIN } : { kind: "judge", at: s.uploadedAt + REUPLOAD_AT_MIN * MIN };
}
export const isDue = (step: VerifyStep, now: number) => !!step && step.at <= now + GRACE_MIN * MIN;
