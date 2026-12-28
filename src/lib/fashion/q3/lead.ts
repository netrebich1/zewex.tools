/**
 * Fashion генератор, состав статьи «q3» (28.12.2026): вид верха статьи — вступление и блок «главное».
 * Замечание владельца: вступление одним абзацем и блок «Коротко» сразу за ним на каждой странице выдают шаблон.
 * Здесь верх статьи становится разным: вступление — один абзац или два; блок «главное» — список в рамке, одно
 * предложение в рамке, обычный абзац с выделенным словом, список после одного из первых разделов или вовсе без блока;
 * подпись блока тоже своя. Текст не переписывается: меняется только упаковка (деление вступления по границе
 * предложений, выбор одного пункта, место и подпись блока), поэтому вызовов модели нет.
 * Вид выбирается по id статьи (одна и та же статья всегда получает один вид), доли — свои у шаблона сайта.
 * Исходные пункты хранятся в `A.lead.orig`: повторный вызов собирает верх заново (вступление — из текущего текста).
 * Модуль без зависимостей: его подключают шаги статьи и разовые скрипты правки готовых статей.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

export type LeadSum = "list" | "line" | "plain" | "none";
export type LeadPlan = {
  v: 1;
  /** абзацев во вступлении */
  intro: 1 | 2;
  /** сколько предложений в первом абзаце (при двух абзацах) */
  cut: number;
  sum: LeadSum;
  pos: "top" | "after1" | null;
  label: string;
  orig: { summary: string[] | null };
};

const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const arr = (x: any): any[] => (Array.isArray(x) ? x : []);
const plain = (t: unknown): string => String(t ?? "").replace(/\[\[\s*\d+\s*\|\s*([^\]|]*?)\s*\]\]/g, "$1");
const words = (t: string): string[] => plain(t).toLowerCase().match(/[a-zа-яіїєґ][a-zа-яіїєґ’'ʼ-]{3,}/g) ?? [];

/** Предложения абзаца. Граница — точка, знак вопроса или восклицания, за которыми идёт заглавная буква, кавычка, цифра или ссылка. */
export function leadSentences(t: string): string[] {
  return String(t ?? "").replace(/\s+/g, " ").trim().split(/(?<=[.!?…])\s+(?=[«„"[A-ZА-ЯІЇЄҐ\d])/u).map((x) => x.trim()).filter(Boolean);
}

/** Предложение опирается на предыдущее (связка в начале, «теж», «навпаки», «на ньому»): с него абзац начинать нельзя. */
const REF = /^(а|але|та|і|й|тому|тож|отже|це|цей|ця|ці|цього|цьому|цим|такий|така|таке|такі|так|там|тоді|тут|їх|їхній|їхня|їхнє|їхні|його|її|він|вона|воно|вони|ще|також|саме|втім|проте|однак|зате|інакше|натомість|водночас|крім того|до того ж|при цьому|у цьому|в цьому|у такому|в такому|із цим|з цим|через це|для цього|на цьому)(?=[\s,])/i;
const REF_IN = /(?<![а-яіїєґ’'])(теж|також|навпаки|натомість|на ньому|на ній|на них|під ним|під нею|під ними|у ньому|в ньому|у ній|в ній|у них|в них|з ним|з нею|з ними|до нього|до неї|до них)(?![а-яіїєґ’'])/i;
const dependent = (s: string): boolean => REF.test(s) || REF_IN.test(s.split(/\s+/).slice(0, 6).join(" "));

/** Доли видов блока «главное» у статей, где пункты есть: сайт B просит пункты у каждой статьи, A и C — примерно у 60 %. */
const SUM_SHARE: Record<string, Array<[LeadSum, "top" | "after1" | null, number]>> = {
  B: [["list", "top", 26], ["line", "top", 16], ["plain", "top", 16], ["list", "after1", 14], ["none", null, 28]],
  A: [["list", "top", 30], ["line", "top", 18], ["plain", "top", 18], ["list", "after1", 16], ["none", null, 18]],
};
/* Список — это «главное» статьи; одно предложение — это совет или наблюдение, а не итог, поэтому подписи у него другие. */
const LIST_LABELS: Record<string, string[]> = {
  top: ["Коротко", "Головне", "Коротко про головне", "Що варто запам’ятати", "Спершу головне"],
  after1: ["Що варто запам’ятати", "Головне", "Коротко про головне", "На що звернути увагу"],
};
const TIP_LABELS = ["Порада", "Зверніть увагу", "Практична порада"];
const KNOW_LABELS = ["Варто знати", "Майте на увазі", "Корисно знати"];
/** В пункте есть совет в повелительной форме («оберіть», «порівняйте», «перевірте»). */
const IMPER = /(?<![а-яіїєґ’'])[а-яіїєґ’']{2,}(?:айте|яйте|уйте|юйте|ійте|ийте|іть|їть|ьте|[бвгґджзклмнпрстфхцчшщ]те|айтеся|яйтеся|уйтеся|іться|ьтеся)(?![а-яіїєґ’'])/gi;
const NOT_IMPER = /^(просте|чисте|густе|жовте|товсте|пусте|часте|місте)$/i;
const isTip = (x: string): boolean => (plain(x).match(IMPER) ?? []).some((w) => !NOT_IMPER.test(w));
/** Совет с узким условием в начале («Для короткого тулуба…», «На кучерявому волоссі…»): наверху статьи лучше общий. */
const SCOPED = /^(для|на|під|до|якщо|у|в|із|з|при|коли)\s/i;

/** Куда и как делить вступление: [предложений в первом абзаце] или 0 — не делить. */
function cutOf(ss: string[], seed: string): number {
  const ok = (i: number) => i > 0 && i < ss.length && !dependent(ss[i]);
  if (ss.length >= 4) {
    const two = ok(2), one = ok(1) && ss[0].length >= 60;
    if (two && one) return hash(`cut|${seed}`) % 100 < 35 ? 1 : 2;
    return two ? 2 : one ? 1 : 0;
  }
  if (ss.length === 3) return ok(1) && ss[0].length >= 60 ? 1 : 0;
  return 0;
}

/** Один пункт для вида «одно предложение»: тот, что меньше всего повторяет вступление; для абзаца с выделенным словом — без двоеточия. */
function oneItem(items: string[], intro: string, noColon: boolean): string | null {
  const iw = new Set(words(intro));
  const pool = items.filter((x) => x.length >= 50 && x.length <= 190 && (!noColon || !/[:;]/.test(x)));
  if (!pool.length) return null;
  const score = (x: string) => { const w = words(x); return (w.length ? w.filter((y) => iw.has(y)).length / w.length : 1) + (SCOPED.test(plain(x).trim()) ? 0.2 : 0); };
  return [...pool].sort((p, q) => score(p) - score(q) || items.indexOf(p) - items.indexOf(q))[0];
}

const BOXES = new Set(["note", "fact", "table", "summary", "faq"]);

/**
 * Собирает верх статьи заново: вступление (один или два абзаца) и блок «главное» в выбранном виде и месте.
 * Меняет `A.blocks` и `A.lead`. `site` — шаблон сайта (A, B, C). Возвращает выбранный вид.
 */
export function shapeLead(A: any, seed: string, site: string): LeadPlan | null {
  const blocks = arr(A?.blocks);
  const i0 = blocks.findIndex((b) => b?.t === "p" && b.role === "intro");
  if (i0 < 0) return null;
  const prev = A.lead as LeadPlan | undefined;
  const intro2 = blocks.find((b) => b?.t === "p" && b.role === "intro2");
  const sumBlock = blocks.find((b) => b?.t === "summary");
  /* вступление — всегда из текущего текста (деление текст не меняет); пункты: из полного списка на странице, иначе из сохранённых */
  const intro = [blocks[i0].text, intro2?.text].map((x) => String(x ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
  const shown = sumBlock && (sumBlock.form ?? "list") === "list" ? arr(sumBlock.items).map((x) => String(x ?? "").trim()).filter(Boolean) : null;
  const items = shown ?? prev?.orig?.summary ?? (sumBlock ? arr(sumBlock.items).map((x) => String(x ?? "").trim()).filter(Boolean) : []);
  if (!intro) return null;

  /* вид блока «главное» */
  let sum: LeadSum = "none"; let pos: "top" | "after1" | null = null; let one: string | null = null;
  if (items.length) {
    const table = SUM_SHARE[site === "B" ? "B" : "A"]; let r = hash(`sum|${seed}`) % 100;
    for (const [s, p, w] of table) { if (r < w) { sum = s; pos = p; break; } r -= w; }
    if (sum === "plain") { one = oneItem(items, intro, true); if (!one) sum = "line"; }
    if (sum === "line") { one = oneItem(items, intro, false); if (!one) sum = "list"; }
    if (sum === "list" && items.length < 2) { sum = "line"; one = items[0]; pos = "top"; }
  }

  /* вступление: два абзаца реже, когда сразу за ним стоит список */
  const ss = leadSentences(intro);
  const want2 = hash(`intro|${seed}`) % 100 < (sum === "list" && pos === "top" ? 30 : 55);
  const cut = want2 ? cutOf(ss, seed) : 0;

  /* сборка */
  const rest = blocks.filter((b, i) => i !== i0 && !(b?.t === "p" && b.role === "intro2") && b?.t !== "summary");
  const head: any[] = cut
    ? [{ ...blocks[i0], text: ss.slice(0, cut).join(" ") }, { t: "p", role: "intro2", text: ss.slice(cut).join(" ") }]
    : [{ ...blocks[i0], text: intro }];
  const out: any[] = [...rest];
  const at = Math.min(i0, out.length);
  out.splice(at, 0, ...head);
  const last = at + head.length - 1;
  let where = -1;
  if (sum === "list" && pos === "after1") {
    /* после первого или второго раздела — там, где перед блоком не стоит другая рамка; иначе блок остаётся наверху */
    const h2 = out.map((b, i) => (b?.t === "h2" ? i : -1)).filter((i) => i > last);
    where = [h2[1], h2[2]].find((i) => i !== undefined && !BOXES.has(String(out[i - 1]?.t))) ?? -1;
    if (where < 0) pos = "top";
  }
  const listLabels = LIST_LABELS[pos === "after1" ? "after1" : "top"];
  const oneLabels = (() => { const set = isTip(String(one ?? "")) ? TIP_LABELS : KNOW_LABELS; return sum === "line" ? [...set, ""] : set; })();
  const label = sum === "none" ? "" : sum === "list" ? listLabels[hash(`label|${seed}`) % listLabels.length] : oneLabels[hash(`label|${seed}`) % oneLabels.length];
  if (sum !== "none") out.splice(where >= 0 ? where : last + 1, 0, { t: "summary", items: sum === "list" ? items : [String(one)], form: sum, label });
  const plan: LeadPlan = { v: 1, intro: cut ? 2 : 1, cut, sum, pos, label, orig: { summary: items.length ? items : null } };
  A.blocks = out; A.lead = plan;
  return plan;
}

/** Короткая запись вида для журнала шага и отчётов. */
export const leadNote = (p: LeadPlan | null): string => (!p ? "верх статьи не менялся" : `вступление: ${p.intro === 2 ? `2 абзаца (${p.cut}+…)` : "1 абзац"}; «главное»: ${p.sum === "none" ? (p.orig.summary?.length ? "без блока" : "нет пунктов") : `${p.sum === "list" ? "список" : p.sum === "line" ? "одно предложение в рамке" : "абзац с выделенным словом"}${p.pos === "after1" ? " после раздела" : ""}${p.label ? ` «${p.label}»` : ", без подписи"}`}`);
