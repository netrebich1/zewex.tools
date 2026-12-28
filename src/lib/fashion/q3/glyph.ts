/**
 * Fashion генератор, состав статьи «q3»: чистка написания готовой статьи перед вёрсткой, без вызова модели (28.12.2026).
 *  1) Буква-двойник из латиницы внутри украинского слова («труснiть», «овалi» с латинской i): модели изредка ставят
 *     латинскую букву, которая на вид не отличается от украинской. Читатель разницы не видит, а поисковик и проверка
 *     орфографии видят другое слово. Меняется только слово, где латинских букв меньше половины и все они — двойники
 *     (a c e i o p x y, A B C E H I K M O P T X). Части слова через дефис и апостроф проверяются отдельно, поэтому
 *     «V-подібний», «T-зона», «SPF-захист» и названия латиницей остаются как есть.
 *  2) Прямой апостроф между украинскими буквами («об'єм») → типографский («об’єм»): на странице один вид апострофа
 *     (шаги на GPT пишут типографский, автор текста на Claude иногда прямой).
 * Замер 28.12.2026 по 131 статье состава: буква-двойник в видимом тексте у 2 статей (автор текста Claude Sonnet и шаг
 * названий фото на GPT) — поэтому это общий проход по готовым блокам, а не правка задания одного шага.
 * Не трогаются адреса, имена файлов, источники фото и названия источников фактов.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

const TWIN: Record<string, string> = { a: "а", c: "с", e: "е", i: "і", o: "о", p: "р", x: "х", y: "у", A: "А", B: "В", C: "С", E: "Е", H: "Н", I: "І", K: "К", M: "М", O: "О", P: "Р", T: "Т", X: "Х" };
const RUN = /[A-Za-zА-Яа-яІіЇїЄєҐґ]+/g;
const APOS = /([А-Яа-яІіЇїЄєҐґ])['ʼ`](?=[А-Яа-яІіЇїЄєҐґ])/g;
const SKIP = new Set(["url", "file", "credit", "who"]);

export type GlyphFix = { twins: string[]; apos: number };

/** Одна строка: возвращает исправленный текст; в `log` — что заменено. */
export function glyphText(s: string, log?: GlyphFix): string {
  const out = s.replace(RUN, (w) => {
    if (!/[A-Za-z]/.test(w) || !/[А-Яа-яІіЇїЄєҐґ]/.test(w)) return w;
    const lat = w.match(/[A-Za-z]/g) ?? [];
    if (lat.length * 2 >= w.length || lat.some((c) => !TWIN[c])) return w;
    const fixed = w.replace(/[A-Za-z]/g, (c) => TWIN[c]);
    log?.twins.push(`${w} → ${fixed}`);
    return fixed;
  });
  return out.replace(APOS, (_m, a: string) => { if (log) log.apos++; return `${a}’`; });
}

/** Проход по блокам готовой статьи; меняет их на месте. */
export function fixGlyphs(A: any): GlyphFix {
  const log: GlyphFix = { twins: [], apos: 0 };
  const walk = (v: any): any => {
    if (typeof v === "string") return glyphText(v, log);
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = walk(v[i]); return v; }
    if (v && typeof v === "object") { for (const k of Object.keys(v)) if (!SKIP.has(k)) v[k] = walk(v[k]); return v; }
    return v;
  };
  if (Array.isArray(A?.blocks)) walk(A.blocks);
  return log;
}

/** Короткая запись для журнала шага; пустая строка — менять было нечего. */
export const glyphNote = (g: GlyphFix): string =>
  [
    g.twins.length ? `латинская буква в слове: исправлено ${g.twins.length} (${[...new Set(g.twins)].slice(0, 4).join(", ")})` : "",
    g.apos ? `апостроф приведён к одному виду: ${g.apos}` : "",
  ].filter(Boolean).join("; ");
