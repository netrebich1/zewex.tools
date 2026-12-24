/**
 * Fashion генератор: SEO-метрики готовой статьи (перенос тестового seo27.py) и проверка состава статьи.
 * Считает: главный ключ в H1 и в первых 100 словах, повторы главного ключа (всего и на 150 слов), заголовки секций с хвостом,
 * сколько разных хвостов вошло в текст, alt с ключом. Слова сравниваются по общему началу (падежи), слова фразы — в окне 7 слов.
 */
import type { Art, Keys } from "./engine/core";

const STOP = new Set(["на", "з", "із", "зі", "у", "в", "і", "й", "та", "для", "до", "як", "що", "за", "по", "під", "над", "при"]);
export const tok = (s: unknown): string[] => String(s ?? "").toLowerCase().replace(/-/g, " ").match(/[a-zа-яіїєґ'ʼ’]+/g) ?? [];

function eq(a: string, b: string): boolean {
  let n = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) break;
    n++;
  }
  return n >= Math.max(3, Math.min(a.length, b.length) - 2) && Math.abs(a.length - b.length) <= 4;
}

/** Сколько раз фраза встречается в тексте (слова фразы по порядку, в окне win слов). */
export function has(phrase: string, toks: string[], win = 7): number {
  const ps = tok(phrase).filter((w) => !STOP.has(w));
  if (!ps.length) return 0;
  let n = 0, i = 0;
  while (i < toks.length) {
    if (eq(toks[i], ps[0])) {
      const seg = toks.slice(i, i + win + ps.length);
      let j = 0, pos = 0;
      for (const x of ps) {
        let f = -1;
        for (let q = pos; q < seg.length; q++) if (eq(seg[q], x)) { f = q; break; }
        if (f < 0) break;
        pos = f + 1;
        j++;
      }
      if (j === ps.length) {
        n++;
        i += ps.length;
        continue;
      }
    }
    i++;
  }
  return n;
}

/** Заголовок содержит фразу: все её слова в любом порядке, с учётом падежа («френч квадрат» ↔ «Френч на квадратних нігтях»). */
function inHeading(phrase: string, heading: unknown): boolean {
  const hs = tok(heading), ps = tok(phrase).filter((w) => !STOP.has(w));
  return ps.length > 0 && ps.every((w) => hs.some((x) => eq(x, w)));
}

type Sec = { h2?: string; p?: string; alt?: string; caption?: string; tip?: unknown; ins?: { type?: string; text?: string; lead?: string; items?: string[] } };

export type SeoReport = {
  main: string; words: number; inH1: boolean; inFirst100: boolean; mainCount: number; per150: number;
  h2WithTail: number; sections: number; tailsUsed: number; tailsTotal: number; altWithKey: number;
  /** Состав: сколько порад и вставок, каких типов, какие поля пустые */
  tips: number; inserts: number; insertTypes: Record<string, number>; empty: string[];
};

export function seoReport(art: Art, keys: Keys | null, mainFallback: string): SeoReport {
  const secs = (art.w1?.sections ?? []) as Sec[];
  const w2 = (art.w2 ?? {}) as { h1?: string; tips_p?: string; tips_list?: string[]; outro?: string };
  const tipText = (s: Sec) => (s.tip && typeof s.tip === "object" ? String((s.tip as { text?: string }).text ?? "") : String(s.tip ?? ""));
  const body = [String(art.w1?.intro ?? ""), ...secs.map((s) => `${s.p ?? ""} ${tipText(s)} ${s.ins?.text ?? ""}`), String(w2.tips_p ?? ""), (w2.tips_list ?? []).join(" "), String(w2.outro ?? "")].join(" ");
  const T = tok(body);
  const main = keys?.main || mainFallback;
  const clean = keys?.clean ?? [];
  const mainCount = main ? has(main, T) : 0;
  const empty: string[] = [];
  if (!String(w2.h1 ?? "").trim()) empty.push("заголовок");
  if (!String(art.w1?.intro ?? "").trim()) empty.push("вступление");
  if (!String(w2.outro ?? "").trim()) empty.push("заключение");
  if (!String(w2.tips_p ?? "").trim() || (w2.tips_list ?? []).filter((x) => String(x).trim()).length < 4) empty.push("блок порад в конце");
  secs.forEach((s, i) => {
    for (const [f, name] of [["h2", "заголовок"], ["p", "абзац"], ["caption", "подпись"], ["alt", "alt"]] as const) if (!String(s[f] ?? "").trim()) empty.push(`секция ${i + 1}: ${name}`);
  });
  const insertTypes: Record<string, number> = {};
  for (const s of secs) if (s.ins?.type) insertTypes[s.ins.type] = (insertTypes[s.ins.type] ?? 0) + 1;
  return {
    main,
    words: T.length,
    inH1: !!main && has(main, tok(w2.h1)) > 0,
    inFirst100: !!main && has(main, tok(art.w1?.intro).slice(0, 100)) > 0,
    mainCount,
    per150: Math.round((mainCount / Math.max(T.length, 1)) * 150 * 100) / 100,
    // С 25.12.2026 порядок слов хвоста в заголовке не важен: в читаемой форме прилагательное встаёт перед существительным.
    h2WithTail: secs.filter((s) => [...clean, main].some((t) => t && inHeading(t, s.h2))).length,
    sections: secs.length,
    tailsUsed: clean.filter((t) => has(t, T) > 0).length,
    tailsTotal: clean.length,
    altWithKey: secs.filter((s) => !!main && has(main, tok(s.alt)) > 0).length,
    tips: secs.filter((s) => tipText(s).trim()).length,
    inserts: secs.filter((s) => s.ins?.type).length,
    insertTypes,
    empty,
  };
}
