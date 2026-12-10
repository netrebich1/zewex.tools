/**
 * Сезонность страницы по её адресу и ключу — чтобы спад «праздник прошёл» или «сезон кончился» не попадал в работу
 * (владелец 10.12.2026: «в просадку не брать праздники… если спадает из-за сезонности — просчитать, чтобы не создавало мусор;
 * Winter должен расти — с ним работать»).
 *
 * Тема ищется по словам в пути страницы и ключе: праздник (точная дата на ближайший год) или время года.
 * Состояние на сегодня:
 *   in     — сезон идёт, спрос должен держаться или расти: спад настоящий, страницу берём в работу;
 *   fading — сезон на исходе (до праздника осталось мало дней / последние недели времени года): спад естественный;
 *   past   — праздник или сезон прошёл;
 *   off    — до сезона ещё далеко.
 * Спад при fading / past / off считается сезонным — рекомендацию «обновить пины» не даём.
 * Праздник: «в сезоне» с PRE_DAYS дней до даты и до `fade` дней до неё (ближе к дате Pinterest уже не ищет идеи — их ищут заранее).
 * Время года: «в сезоне» с 45 дней до его начала и до 45 дней до конца; последние 45 дней — на исходе.
 * Пороги — оценка, а не измерение (годовой истории трафика по страницам у нас нет); правятся здесь.
 */

export type SeasonState = "in" | "fading" | "past" | "off";
export type Season = { label: string; state: SeasonState; note: string };

const PRE_DAYS = 90;
const DAY = 86_400_000;
const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

/** n-й день недели месяца (wd: 0 — воскресенье … 6 — суббота). */
const nthWeekday = (y: number, m: number, wd: number, n: number) => {
  const first = new Date(utc(y, m, 1)).getUTCDay();
  return utc(y, m, 1 + ((wd - first + 7) % 7) + (n - 1) * 7);
};
/** Пасха (западная), алгоритм Гаусса–Мееуса. */
const easter = (y: number) => {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(y, month, day);
};
const thanksgiving = (y: number) => nthWeekday(y, 11, 4, 4);

type Holiday = { label: string; re: RegExp; date: (y: number) => number; fade: number };
/** fade — за сколько дней до даты спрос на идеи уже уходит (оценка). Порядок важен: первый совпавший. */
const HOLIDAYS: Holiday[] = [
  { label: "Christmas", re: /\b(christmas|xmas|advent|santa|grinch|nutcracker|gingerbread|reindeer)\b/, date: (y) => utc(y, 12, 25), fade: 18 },
  { label: "New Year", re: /\b(new years?( eve)?|nye)\b/, date: (y) => utc(y, 12, 31), fade: 5 },
  { label: "Halloween", re: /\b(halloween|spooky|witch(y|es)?|pumpkin carving|jack o lantern)\b/, date: (y) => utc(y, 10, 31), fade: 7 },
  { label: "Thanksgiving", re: /\b(thanksgiving|friendsgiving)\b/, date: thanksgiving, fade: 7 },
  { label: "Black Friday", re: /\b(black friday|cyber monday)\b/, date: (y) => thanksgiving(y) + DAY, fade: 3 },
  { label: "Valentine's Day", re: /\b(valentines?|galentines?)\b/, date: (y) => utc(y, 2, 14), fade: 7 },
  { label: "St. Patrick's Day", re: /\b(st patricks?|saint patricks?|shamrock)\b/, date: (y) => utc(y, 3, 17), fade: 5 },
  { label: "Mardi Gras", re: /\bmardi gras\b/, date: (y) => easter(y) - 47 * DAY, fade: 5 },
  { label: "Easter", re: /\beaster\b/, date: easter, fade: 7 },
  { label: "Cinco de Mayo", re: /\bcinco de mayo\b/, date: (y) => utc(y, 5, 5), fade: 5 },
  { label: "Mother's Day", re: /\bmothers? day\b/, date: (y) => nthWeekday(y, 5, 0, 2), fade: 7 },
  { label: "Father's Day", re: /\bfathers? day\b/, date: (y) => nthWeekday(y, 6, 0, 3), fade: 7 },
  { label: "Prom", re: /\b(prom|homecoming)\b/, date: (y) => utc(y, 5, 15), fade: 14 },
  { label: "Graduation", re: /\bgraduation\b/, date: (y) => utc(y, 6, 10), fade: 14 },
  { label: "4th of July", re: /\b(4th of july|fourth of july|july 4(th)?|independence day|memorial day)\b/, date: (y) => utc(y, 7, 4), fade: 7 },
  { label: "Back to School", re: /\b(back to school|first day of school)\b/, date: (y) => utc(y, 9, 5), fade: 10 },
];

type TimeOfYear = { label: string; re: RegExp; start: [number, number]; days: number };
/** Времена года: начало (месяц, день) и длина в днях. */
const SEASONS: TimeOfYear[] = [
  { label: "Winter", re: /\b(winter|snow(y|fall)?)\b/, start: [12, 1], days: 90 },
  { label: "Spring", re: /\bspring\b/, start: [3, 1], days: 92 },
  { label: "Summer", re: /\b(summer|beach|vacation)\b/, start: [6, 1], days: 92 },
  { label: "Fall", re: /\b(fall|autumn)\b/, start: [9, 1], days: 91 },
];
const SEASON_EDGE = 45;

const dd = (ms: number) => new Date(ms).toISOString().slice(8, 10) + "." + new Date(ms).toISOString().slice(5, 7);

/** Сезонность по тексту (путь страницы + ключ) на день `today` (YYYY-MM-DD); null — тема не сезонная. */
export function seasonOf(text: string, today: string): Season | null {
  const s = ` ${(text || "").toLowerCase().replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
  const now = Date.parse(`${today}T00:00:00Z`);
  const y = new Date(now).getUTCFullYear();
  for (const h of HOLIDAYS) {
    if (!h.re.test(s)) continue;
    // Ближайшая дата: в этом году, если ещё не прошла, иначе сравниваем «только что прошёл» и «следующий».
    const cur = h.date(y), next = cur >= now ? cur : h.date(y + 1), prev = cur >= now ? h.date(y - 1) : cur;
    const left = Math.round((next - now) / DAY), ago = Math.round((now - prev) / DAY);
    if (left <= h.fade) return { label: h.label, state: "fading", note: `${h.label}: до праздника ${left} дн — спрос уходит` };
    if (left <= PRE_DAYS) return { label: h.label, state: "in", note: `${h.label}: сезон идёт, до праздника ${left} дн` };
    if (ago <= 60) return { label: h.label, state: "past", note: `${h.label}: прошёл ${ago} дн назад (${dd(prev)})` };
    return { label: h.label, state: "off", note: `${h.label}: не сезон, до праздника ${left} дн` };
  }
  for (const t of SEASONS) {
    if (!t.re.test(s)) continue;
    // Ближайшее окно сезона: начало в прошлом году, этом или следующем.
    for (const yy of [y - 1, y, y + 1]) {
      const start = utc(yy, t.start[0], t.start[1]), end = start + t.days * DAY;
      if (now < start - SEASON_EDGE * DAY || now > end) continue;
      const toEnd = Math.round((end - now) / DAY);
      if (toEnd <= SEASON_EDGE) return { label: t.label, state: "fading", note: `${t.label}: сезон на исходе, осталось ${toEnd} дн` };
      return { label: t.label, state: "in", note: now < start ? `${t.label}: сезон начинается через ${Math.round((start - now) / DAY)} дн` : `${t.label}: сезон идёт` };
    }
    return { label: t.label, state: "off", note: `${t.label}: не сезон` };
  }
  return null;
}
