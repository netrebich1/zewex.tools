/**
 * Fashion генератор: языки (страны). Один список на весь раздел: что нужно языку, чтобы на нём писать, и что из этого готово.
 * Язык считается готовым, когда есть все пять частей «пакета языка»:
 *  1) ключи тем с частотой (таблица FashionKey, scripts/fashion/import-keys.ts);
 *  2) подсказки Google на языке страны (параметры ниже — готовы для всех языков списка);
 *  3) промпты ниш на языке (engine/cfg.ts — сейчас только украинский: правила автора, порад, вставок, заголовков, метатегов);
 *  4) банки образцов и фактов на языке (FASHION_BANK_DIR/<язык>/<ниша>/…; украинский лежит в корне папки) и словарь ошибок языка;
 *  5) проверка носителем или судьями на тестовых статьях.
 * Украинский готов. Для остальных код принимает язык в запросах подсказок и в таблице ключей, но прогон не запускается, пока
 * его пакет не отмечен готовым в списке ниже: новый язык добавляется файлами пакета, без переделки конвейера.
 */
export type Lang = {
  code: string; label: string; country: string;
  /** Параметры подсказок Google: язык интерфейса, страна, буквы для перебора «ключ + буква». */
  suggest: { hl: string; gl: string; abc: string };
  /** Что уже готово из пакета языка (для экрана запуска). */
  parts: { keys: boolean; prompts: boolean; banks: boolean; checked: boolean };
};

export const LANGS: Lang[] = [
  { code: "uk", label: "Украинский", country: "Украина", suggest: { hl: "uk", gl: "ua", abc: "абвгдежзіклмнопрстуфхцчшя" }, parts: { keys: true, prompts: true, banks: true, checked: true } },
  { code: "cs", label: "Чешский", country: "Чехия", suggest: { hl: "cs", gl: "cz", abc: "abcdefghijklmnoprstuvzčřšž" }, parts: { keys: true, prompts: false, banks: false, checked: false } },
  { code: "es", label: "Испанский", country: "Испания", suggest: { hl: "es", gl: "es", abc: "abcdefghijlmnopqrstuvz" }, parts: { keys: false, prompts: false, banks: false, checked: false } },
  { code: "fr", label: "Французский", country: "Франция", suggest: { hl: "fr", gl: "fr", abc: "abcdefghijlmnopqrstuv" }, parts: { keys: false, prompts: false, banks: false, checked: false } },
  { code: "pl", label: "Польский", country: "Польша", suggest: { hl: "pl", gl: "pl", abc: "abcdefghijklłmnoprsśtuwzż" }, parts: { keys: false, prompts: false, banks: false, checked: false } },
];
export const langOf = (code: string | null | undefined): Lang => LANGS.find((l) => l.code === code) ?? LANGS[0];
export const langReady = (l: Lang): boolean => l.parts.keys && l.parts.prompts && l.parts.banks && l.parts.checked;
/** Чего языку не хватает до запуска — коротко, для списка языков в форме прогона. */
export function langMissing(l: Lang): string {
  const m = [!l.parts.keys && "ключей с частотой", !l.parts.prompts && "промптов на языке", !l.parts.banks && "банков образцов и словаря", !l.parts.checked && "проверки на тестовых статьях"].filter(Boolean);
  return m.length ? `нет ${m.join(", ")}` : "";
}
