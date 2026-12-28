/**
 * Fashion генератор: состав статьи «q3» (27.12.2026). Перенос стенда качества текста (scripts zz-q3.ts, круги v2 и v3):
 * справка темы → план по одной из четырёх структур → проверка плана → названия, подписи и alt фото → текст →
 * выбор вступления → метатеги (поиск, Discover, соцсети) → вычитка языка → перепроверка правок.
 * Тексты заданий моделям, температуры и лимиты токенов — один в один со стендом: файл СОБРАН СКРИПТОМ build_engine.py
 * из исходника стенда, руками не правится (правка — в стенде или в скрипте сборки, затем пересборка).
 * Отличия от стенда:
 *  - нет файлов и общих переменных: «файлы» статьи и темы, вызов модели и журнал приходят в окружении шага
 *    (AsyncLocalStorage, см. steps.ts) — несколько статей пишутся одновременно и не мешают друг другу;
 *  - убраны судьи, сравнения и запуск пачек (это инструменты стенда);
 *  - год («2027») в заголовке, метатегах и один раз в тексте — только у тем с признаком year (сильные ВЧ-темы,
 *    слово владельца 27.12.2026); у остальных тем года нет нигде;
 *  - «тема-вещь» (правило владельца 25.12.2026: вещь первой, сразу за ней «з чим носити») не включает стили и поводы;
 *  - у названий, подписей и alt фото свой запасной вариант: в бою старых подписей, как на стенде, нет.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { AsyncLocalStorage } from "node:async_hooks";

const TERRA = "openai/gpt-6.1-terra@low";

/** Фото статьи для шагов состава: карточка зрения, поисковые фразы фото (шаг ключей). name, caption, alt на стенде были старыми подписями; в бою пусты. */
export type Q3Photo = { k: number; url: string; credit: string; card: unknown; caption: string; alt: string; name: string; by: string[] };
/** Факт банка, привязанный к фото k (после которого встанет в тексте). */
export type Q3Fact = { id: string; k: number; type: string; who: string; claim: string; url: string };
/** То, что на стенде возвращала функция load(art): данные статьи для всех шагов. */
export type Q3Load = { art: string; T: { brief: string }; a: { steps: any[] }; photos: Q3Photo[]; facts: Q3Fact[]; vertical: string; pro: string; prep: number; ctx: null; key: string; en: string; phrases: string[] };
/** Окружение шага: данные статьи, её «файлы» (имя → json), вызов модели («модель@уровень рассуждений»), журнал, признак года. */
export type Q3Env = {
  L: Q3Load; files: Map<string, any>; dirty: Set<string>;
  call: (modelSpec: string, system: string, user: any, maxTokens: number, temperature: number) => Promise<Res>;
  say: (s: string) => void; year: boolean;
};
const ALS = new AsyncLocalStorage<Q3Env>();
/** Выполняет шаг состава в окружении статьи. */
export function runQ3<T>(e: Q3Env, fn: () => Promise<T>): Promise<T> { return ALS.run(e, fn); }
const env = (): Q3Env => { const e = ALS.getStore(); if (!e) throw new Error("q3: шаг вызван вне окружения статьи"); return e; };
const yearOn = (): boolean => env().year;
/** Вид заголовка или метатега без года: у тем без признака year. */
const noYear = (s: string): string => s.replace(/ у 2027 році/g, "").replace(/ у 2027/g, "").replace(/ 2027/g, "");
const call = (_ctx: unknown, modelSpec: string, system: string, user: any, maxTokens: number, temperature: number): Promise<Res> => env().call(modelSpec, system, user, maxTokens, temperature);
const save = (f: string, o: unknown): void => { const e = env(); e.files.set(f, JSON.parse(JSON.stringify(o))); e.dirty.add(f); };
const read = (f: string): any => { const e = env(); if (!e.files.has(f)) throw new Error(`q3: нет данных «${f}»`); return JSON.parse(JSON.stringify(e.files.get(f))); };
const has = (f: string): boolean => env().files.has(f);
const load = async (_art: string): Promise<Q3Load> => env().L;
type L = Q3Load;

/* В бою у фото нет старых названий, подписей и alt (на стенде запасным было старое): запасной вариант собирается из ответа модели и фраз фото.
   На стенде запасной вариант понадобился 1 раз на 429 фото (название), подписям и alt — ни разу. */
const capLabelFb = (label: string, alt: string, caption: string, p: { k: number; by: string[] }, key: string, seen: Set<string>): string => {
  const base = label.replace(/\s*20\d\d/g, "").replace(/[?]/g, "").replace(/\s+/g, " ").trim();
  const tail = (alt || caption).replace(/[.]+$/, "").split(/\s+/).filter(Boolean);
  const cands = [base.split(" ").slice(0, 10).join(" "), ...p.by.slice(0, 2), tail.slice(0, 6).join(" "), base && tail.length ? `${base.split(" ").slice(0, 6).join(" ")}: ${tail.slice(-3).join(" ")}` : ""]
    .map((x) => x.trim().slice(0, 80)).filter((x) => x.split(" ").length >= 2 && x.toLowerCase() !== key.toLowerCase() && !/^(з чим|як |чи )/i.test(x) && !seen.has(x.toLowerCase()));
  return cands[0] ?? `${key.charAt(0).toUpperCase() + key.slice(1)}: варіант ${p.k}`;
};
const capCaptionFb = (caption: string, alt: string, label: string): string => {
  const t = (caption || alt || label).replace(/\s+/g, " ").trim(); const w = t.split(" ");
  const out = w.length > 28 ? w.slice(0, 28).join(" ").replace(/[,;:–-]+$/, "") : t;
  return /[.…]$/.test(out) ? out : `${out}.`;
};
const capAltFb = (alt: string, label: string): string => {
  const a = alt.replace(/^(фото|зображення|картинка)\S*\s*/i, "").replace(/\s*20\d\d/g, "").trim();
  return a ? (a.length <= 125 ? a : a.slice(0, 125).replace(/\s+\S*$/, "")) : label;
};

type Tpl = "ch" | "fl" | "pr" | "gd" | "ea" | "tp" | "oc" | "wh"; /* ea «каждое фото — свой H2», tp «топ редакции» (то же с номерами); oc «по случаю», wh «кому подойдёт» — разделы как у разбора */ const EA = (t: string) => t === "ea" || t === "tp"; const FL = (t: string) => t === "fl" || EA(t);
type Blocks = { summary: boolean; table: boolean; mistakes: boolean; closing: "para" | "list"; faq: number; notes?: number; outro?: boolean; sumPos?: "top" | "after1"; tablePos?: "mid" | "end"; tail?: number; sumN?: number; closeForm?: number; careQ?: number };
type LinkCand = { n: number; url: string; topic: string };
type Job = { art: string; v: string; tpl: Tpl | "auto"; brief?: string; track?: string; angle?: string; voice?: number; shape?: number; blocks?: Partial<Blocks>; h1p?: number; writer?: string; planner?: string; steps?: string[]; chain?: string; planFrom?: string; noWeak?: boolean; site?: string; adv?: "code" | "free"; reuse?: "free" | "fresh"; intro?: number; links?: LinkCand[]; capModel?: string; metaModel?: string; editModel?: string; seoForm?: number; ogForm?: number; cap?: string; force?: boolean; from?: string; tag?: string; pickModel?: string; rateModel?: string; vetModel?: string; vetKeep?: string };
/** Шаблон сайта: свой голос, свои структуры, свои блоки. A — «до неї щодня приходять із тими самими питаннями» (главы и пары); B — «практична рубрика» (список и разбор, всегда блок «Коротко» и чек-лист); C — микс всего.
 *  В версии 3 голоса «от первого лица» нет: без названного автора «я» читается как выдуманный опыт (аудит 27.12.2026). */
const SITES: Record<string, { voice: number[]; tpl: Tpl[]; h1p: number[]; blocks?: Partial<Blocks> }> = {
  A: { voice: [2], tpl: ["ch", "pr", "ch", "ea", "oc", "wh", "tp"], h1p: [0, 2, 3] },
  B: { voice: [3], tpl: ["fl", "gd", "ea", "oc", "wh", "tp"], h1p: [1, 4], blocks: { summary: true, closing: "list" } },
  C: { voice: [0, 2, 3], tpl: ["ch", "fl", "pr", "gd", "ea", "oc", "wh", "tp"], h1p: [0, 1, 2, 3, 4] },
};
function pickOf<T>(list: T[], seed: string): T { return list[hash(seed) % list.length]; }
type Res = { json: any; cost: number; sec: number; tin?: number; tout?: number };

const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const wc = (s: string) => String(s ?? "").split(/\s+/).filter(Boolean).length;
const arr = (x: any): any[] => (Array.isArray(x) ? x : []);

function loadBrief(stem: string) {
  const Bs = stem.split("+").map((p) => read(`${p}.json`)); const ideas: any[] = []; const seenId = new Set<string>();
  Bs.forEach((B, bi) => { const dm = new Map<string, any>(arr(B.doubt).map((d: any) => [String(d?.id), d])); for (const i of arr(B.ideas)) { if (!i || typeof i.id !== "string" || typeof i.claim !== "string") continue; const d = dm.get(i.id); if (d && d.level !== "overstated") continue; const id = seenId.has(i.id) ? `b${bi}_${i.id}` : i.id; seenId.add(id); ideas.push({ ...i, id, ...(d ? { caveat: String(d.why ?? "") } : {}) }); } });
  return { stem, angles: arr(Bs[0].angles), ideas, glossary: arr(Bs[0].glossary_uk), cost: Bs.reduce((x, B) => x + Number(B.cost ?? 0) + Number(B.verifyCost ?? 0), 0) };
}
const usageFile = (stem: string, track: string) => `usage-${stem}-${track}.json`;
function loadUsage(stem: string, track: string): { angles: string[]; ideas: Record<string, number>; arts: string[] } { return has(usageFile(stem, track)) ? read(usageFile(stem, track)) : { angles: [], ideas: {}, arts: [] }; }

function pickBlocks(seed: string, over?: Partial<Blocks>): Blocks {
  const h = hash(seed);
  /* версия 3: блоки упаковки не одинаковы от статьи к статье — меняются состав, число пунктов, место в статье и порядок концовки.
     Заметок 2-3 и вопросов 4-5: при 0-2 заметках и 3-4 вопросах статья проигрывала версии 2 по пользе (сравнение 27.12.2026: 0 побед из 32) */
  const b: Blocks = {
    summary: h % 5 < 3, table: (h >>> 3) % 2 === 0, mistakes: (h >>> 5) % 3 === 0, closing: (h >>> 7) % 2 === 0 ? "list" : "para", faq: [4, 5, 4, 5, 4, 4][(h >>> 9) % 6],
    notes: [3, 3, 2, 3][(h >>> 12) % 4], outro: (h >>> 14) % 2 === 0, sumPos: (h >>> 15) % 2 ? "top" : "after1", tablePos: (h >>> 16) % 2 ? "mid" : "end", tail: (h >>> 17) % 2, sumN: [3, 2, 4, 3][(h >>> 18) % 4], closeForm: (h >>> 20) % 3,
  };
  if (!b.table && !b.mistakes && !b.summary) b.table = true;
  return { ...b, ...(over ?? {}) };
}
/** Блоки для статьи по плану прошлой версии: состав (кратко, таблица, ошибки, вид концовки) берётся из плана, остальное — по правилам версии 3. */
function blocksV3(seed: string, planBlocks: Partial<Blocks>, over?: Partial<Blocks>): Blocks {
  const d = pickBlocks(seed);
  const p: Partial<Blocks> = { ...planBlocks };
  return { ...d, ...p, ...(over ?? {}) };
}

/* ---------- Простое сравнение слов по основе: отбор фактов, проверка подписей и метатегов ---------- */
const STOPW = new Set("на з із зі для до у в та і й за по під від чи як що це або а але не при про над без між через щоб який яка яке які так же ж то все ще вже де коли".split(" "));
const ENDS = ["ями", "ами", "ові", "еві", "єві", "ого", "ому", "ими", "іми", "ої", "ою", "ею", "єю", "ій", "ий", "их", "іх", "им", "ім", "ах", "ях", "ом", "ем", "єм", "ів", "їв", "ам", "ям", "а", "я", "о", "е", "є", "и", "і", "ї", "у", "ю", "ь", "й"];
const stemOf = (w: string) => { const x = w.toLowerCase().replace(/[’'ʼ`]/g, "").replace(/ґ/g, "г"); for (const e of ENDS) if (x.endsWith(e) && x.length - e.length >= 3) return x.slice(0, -e.length); return x; };
const sameStem = (a: string, b: string) => { if (a === b) return true; const m = Math.min(a.length, b.length); if (m < 4) return false; let n = 0; while (n < m && a[n] === b[n]) n++; return n === m || (m >= 5 && n >= m - 1 && Math.abs(a.length - b.length) <= 1); };
const wordsOf = (t: string): string[] => String(t ?? "").match(/[A-Za-zА-Яа-яІіЇїЄєҐґ][A-Za-zА-Яа-яІіЇїЄєҐґ’'ʼ-]*/g) ?? [];
const stemsOf = (t: string): string[] => wordsOf(t).flatMap((w) => w.split("-")).filter((w) => w.length >= 3 && !STOPW.has(w.toLowerCase())).map(stemOf);
const hasStem = (s: string, list: string[]) => list.some((x) => sameStem(s, x));
const NICHE_WORDS = ["манікюр", "нігт", "образ", "волосс", "стрижк", "зачіск", "колір", "кольор", "одяг", "іде", "дизайн", "варіант", "фото"];
/** Собственные слова ключа: без общих слов ниши («манікюр», «образи», «волосся»). */
const ownStems = (key: string): string[] => { const all = stemsOf(key); const own = all.filter((s) => !hasStem(s, NICHE_WORDS)); return own.length ? own : all; };
/** Ключ целиком есть в тексте: все его слова (по основе) стоят подряд в любом падеже. */
function hasFullKey(text: string, key: string): boolean {
  const ks = stemsOf(key); if (!ks.length) return false; const ts = stemsOf(text);
  for (let i = 0; i + ks.length <= ts.length; i++) if (ks.every((k, j) => sameStem(k, ts[i + j]))) return true;
  return false;
}
const plural = (n: number, f: [string, string, string]) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? f[0] : a >= 2 && a <= 4 && (b < 12 || b > 14) ? f[1] : f[2]; };
const N_FORMS: Record<string, [string, string, string]> = { nails: ["дизайн", "дизайни", "дизайнів"], hairstyles: ["зачіска", "зачіски", "зачісок"], haircuts: ["варіант", "варіанти", "варіантів"], "hair-color": ["варіант", "варіанти", "варіантів"], outfits: ["образ", "образи", "образів"] };
const nForm = (vertical: string, n: number, key = "") => `${n} ${plural(n, /^образ/i.test(key.trim()) ? ["поєднання", "поєднання", "поєднань"] : N_FORMS[vertical] ?? ["варіант", "варіанти", "варіантів"])}`;
/** Тема, у которой ключ — вещь (правило владельца 25.12.2026): одежда и ключ не начинается со слова «образ». В заголовке и SEO-метатегах сразу за вещью идёт спрос «з чим носити». */
/** Не вещи (27.12.2026): стили, поводы, подборки образов, гардероб — у них спрос не «з чим носити». Проверено на 191 ключе одежды запуска: 180 вещей, 11 не вещей. */
const NOT_THING = /^(образ|стиль|що (одягнути|вдягнути|одягти|вдягти)|як (одягатися|вдягатися|носити)|з чим носити|капсул|стрітстайл|street|бізнес|діловий|ділові|вінтаж|смарт|базов|мода|тренд|аутфіт)|(^|\s)(стиль|стилі|гардероб|кежуал|casual|образи|образ|лук|луки|дрес-?код)(\s|$)/i;
const isThing = (vertical: string, key: string) => vertical === "outfits" && !NOT_THING.test(key.trim());
/** Хвост угла для заголовка темы-вещи (28.12.2026). Хвост в справке написан так, чтобы идти сразу за ключом («Футболка: яка модель вам пасує»), а в заголовке темы-вещи он встаёт после «N образів». Годится только «як …» через «і» («і як обрати довжину»): это обещание знания, оно не сужает набор фото. Вопросы с «чи» и «що», перечни, повтор «носити» и «образ», цифры в заголовок не идут: тогда заголовок без хвоста. */
const thingTail = (t: string): string => {
  const s = t.replace(/\s+/g, " ").trim().replace(/^./, (ch) => ch.toLowerCase());
  if (!s || /[,:;.!?–—\d]/.test(s) || /носи|образ/i.test(s) || /(^|\s)(чи|або|що|щоб|коли|де|чому|чим|чого|кому|кого|ким|хто|скільки|навіщо|куди)(\s|$)/i.test(s)) return "";
  if (/^як\s/i.test(s)) return ` і ${s}`;
  /* предложный хвост («з джинсами та штанами», «для офісу та виходу») в заголовок не идёт: он относит все N образов к части фото, */
  /* а фото статьи подобраны под тему целиком (28.12.2026: «16 образів з джинсами та штанами», а в статье ещё юбки, платья и шорты) */
  return "";
};

/* ---------- Справка темы: знания, углы, словарь; проверка второй моделью ---------- */
const BRIEF_SYS = (key: string, en: string, niche: string, nIdeas: number) => `You are a senior ${niche === "outfits" ? "fashion stylist and editor" : niche === "nails" ? "nail technician turned beauty editor" : niche === "hair-color" ? "hair colourist turned beauty editor" : "hairdresser and hair stylist turned beauty editor"} preparing a knowledge brief for the writers of a Ukrainian women's magazine.
Topic (search query): «${key}» (${en}).
The writers will produce several different photo-gallery articles on this topic. Every paragraph under a photo must teach the reader one thing she did not know before. Your brief is the only source of expertise they have, so thin or generic items make every article thin.

Return JSON with three fields.

"angles": 6 distinct editorial angles. An angle is a real decision problem of the reader that can organise a whole article (the way "high-waisted trousers chosen by torso length" organises an article about trousers). Each: {"id":"a1","problem":"one sentence in the reader's own terms","promise":"what she will be able to decide or do after reading","h1_tail_uk":"2-6 Ukrainian words that can follow the query in a headline"}.

"ideas": ${nIdeas} knowledge items. Each is ONE specific, non-obvious piece of practitioner know-how with its mechanism: what happens, why it happens (material, light, proportion, wear, technique), and what follows for the reader.
Each item must pass four tests: a working professional would nod; an average reader would not have guessed it; it can be checked in real life; it is about THIS topic, not about the niche in general.
Fields: {"id":"i01","kind":"mechanism|choice|mistake|wear|care|ask|test|fit","claim":"30-50 English words, plain declarative sentences that include the because","shows_when":"visible features of a photo that let a writer demonstrate this idea, comma-separated, or 'any'","angles":["a1","a3"]}
- kind: mechanism = why something looks the way it does; choice = how to pick between two options; mistake = a typical error and its fix; wear = how it changes over days or weeks; care = one home action with its measure; ask = exactly what to tell the professional and why that wording works; test = a quick check with a pass/fail sign; fit = who it suits or does not suit, and the precise swap.
- Spread: every angle gets at least ${Math.round(nIdeas / 5.3)} items; all eight kinds are used, none more than ${Math.round(nIdeas / 5.3)} times; shows_when covers the whole range of visible variation people search for (see the search phrases).
- No two items may rest on the same underlying fact.
Hard limits: no brands, prices, celebrities, runway shows, seasons or dates; nothing medical or about health; no judgement of anyone's looks; numbers only as practitioner rules of thumb (millimetres, layers, weeks, minutes) and only where the idea does not work without them. Do not invent statistics or studies.

"glossary_uk": 30 Ukrainian professional terms and natural collocations for this topic, each {"uk":"…","en":"…"}, exactly as a careful Ukrainian beauty or fashion editor writes them (no calques from Russian or English).`;
const STRICT_ADD = " Before answering, silently draft twice as many items and keep only those a reader could NOT guess without years of hands-on practice: drop definitions of terms, statements that two things simply look different, and generic advice. Every kept item must change what the reader does or asks for, and must name the physical or visual cause. Never invent numbers.";
const VERIFY_SYS = (key: string) => `You are a strict fact-checker with hands-on professional experience in the field of «${key}». Below are knowledge items written for magazine writers. Flag every item that a working professional would dispute: factually wrong, physically or technically implausible, true only in rare cases but stated as a rule, risky to follow, or medical. Do not flag items merely for being simple. Return only JSON: {"doubt":[{"id":"i07","why":"one short English sentence"}]} – an empty list if all are sound.`;
const VERIFY2_SYS = (key: string) => `You are a fact-checker with hands-on professional experience in the field of «${key}». Below are knowledge items written for magazine writers. Flag the items a working professional would dispute and grade each flag:
"wrong" – factually wrong, physically or technically implausible, risky to follow, medical, or a stated number or time span is clearly off;
"overstated" – holds as a common tendency and is a useful rule of thumb, but is stated as a rule without exceptions although exceptions are frequent.
Do not flag items merely for being simple. Do not flag a sound rule of thumb only because rare exceptions exist. Return only JSON: {"doubt":[{"id":"i07","level":"wrong","why":"one short English sentence naming what exactly does not hold"}]} – an empty list if all are sound.`;
const BORROW_SYS = (key: string, en: string, niche: string, nIdeas: number) => `You are a senior ${niche === "outfits" ? "fashion stylist and editor" : niche === "nails" ? "nail technician turned beauty editor" : niche === "hair-color" ? "hair colourist turned beauty editor" : "hairdresser and hair stylist turned beauty editor"} preparing a knowledge brief for the writers of a Ukrainian women's magazine.
Topic (search query): «${key}» (${en}).
You do not write the knowledge from scratch. Below are knowledge items from briefs on neighbouring topics of the same niche, written and checked by senior practitioners. Build the brief for THIS topic out of them.

Return JSON with three fields.

"angles": 6 distinct editorial angles for this topic. An angle is a real decision problem of the reader that can organise a whole article. Each: {"id":"a1","problem":"one sentence in the reader's own terms","promise":"what she will be able to decide or do after reading","h1_tail_uk":"2-6 Ukrainian words that can follow the query in a headline"}.

"ideas": up to ${nIdeas} knowledge items. Take a donor item only when its know-how is fully true for «${key}» without stretching: the same material, technique, proportion rule, physics of wear, care action or wording for the professional applies here. Restate it for this topic: name the things, shapes and visible signs of «${key}» instead of the donor topic's; keep the mechanism (the because) and every number exactly as given; add no new facts, numbers or claims. Skip donor items that are specific to the donor topic. Never take two items that rest on the same underlying fact.
Fields: {"id":"i01","from":"donor id","kind":"mechanism|choice|mistake|wear|care|ask|test|fit","claim":"30-50 English words, plain declarative sentences that include the because","shows_when":"visible features of a photo of «${key}» that let a writer demonstrate this idea, comma-separated, or 'any'","angles":["a1","a3"]}
Every angle needs at least 4 items; if the donors do not give enough for an angle, replace the angle with one the donors can support rather than invent knowledge.

"glossary_uk": 30 Ukrainian professional terms and natural collocations for this topic, each {"uk":"…","en":"…"}, exactly as a careful Ukrainian beauty or fashion editor writes them (no calques from Russian or English).`;
const EXT_SYS = (key: string, en: string, niche: string, nIdeas: number, tag: string) => `You are a senior ${niche === "outfits" ? "fashion stylist and editor" : niche === "nails" ? "nail technician turned beauty editor" : niche === "hair-color" ? "hair colourist turned beauty editor" : "hairdresser and hair stylist turned beauty editor"} extending a knowledge brief for the writers of a Ukrainian women's magazine.
Topic (search query): «${key}» (${en}).
The brief already has the angles and the knowledge items listed below. Writers have used most of them, so new articles on this topic start repeating each other. Write ${nIdeas} NEW knowledge items. Each must rest on an underlying fact that NONE of the existing items uses: other mechanisms, other typical mistakes, other quick checks, other wording for the professional, other situations of wear and care, other variants people search for (see the search phrases).
Each item is ONE specific, non-obvious piece of practitioner know-how with its mechanism: what happens, why it happens (material, light, proportion, wear, technique), and what follows for the reader. It must pass four tests: a working professional would nod; an average reader would not have guessed it; it can be checked in real life; it is about THIS topic, not about the niche in general. Match the depth of the existing items.
Fields: {"id":"${tag}01","kind":"mechanism|choice|mistake|wear|care|ask|test|fit","claim":"30-50 English words, plain declarative sentences that include the because","shows_when":"visible features of a photo that let a writer demonstrate this idea, comma-separated, or 'any'","angles":["a1","a3"]}
- kind: mechanism = why something looks the way it does; choice = how to pick between two options; mistake = a typical error and its fix; wear = how it changes over days or weeks; care = one home action with its measure; ask = exactly what to tell the professional and why that wording works; test = a quick check with a pass/fail sign; fit = who it suits or does not suit, and the precise swap.
- Use only the existing angle ids; every angle gets at least ${Math.max(3, Math.round(nIdeas / 8))} new items. At most ${Math.round(nIdeas / 6)} items of kind care or wear.
- ids go "${tag}01", "${tag}02" and so on.
Hard limits: no brands, prices, celebrities, runway shows, seasons or dates; nothing medical or about health; no judgement of anyone's looks; numbers only as practitioner rules of thumb and only where the idea does not work without them. Do not invent statistics or studies.
Return only JSON: {"ideas":[…]}`;
type BriefJob = { art: string; stem: string; model: string; strict?: boolean; example?: string; exampleN?: number; verifier?: string | null; nIdeas?: number; force?: boolean; extend?: string; tag?: string; reverify?: string; borrow?: string[]; levels?: boolean };
async function reVerify(j: BriefJob) {
  if (has(`${j.stem}.json`) && !j.force) { env().say(`[${j.stem}] перепроверка уже есть, пропуск`); return; }
  const Lx = await load(j.art); const B = read(`${j.reverify}.json`); const vm = j.verifier ?? "openai/gpt-6.1-terra";
  const v = await call(Lx.ctx, vm, VERIFY2_SYS(`${Lx.key} (${Lx.en})`), JSON.stringify(arr(B.ideas).map((i: any) => ({ id: i.id, claim: i.claim }))), 3000, 0.2);
  const d = arr(v.json.doubt); const wrong = d.filter((x: any) => x?.level !== "overstated").length;
  save(`${j.stem}.json`, { ...B, doubt_old: B.doubt, doubt: d, verifyCost: Number(B.verifyCost ?? 0) + v.cost, verifyModel: `${vm} (уровни)` });
  env().say(`[${j.stem}] перепроверка «${Lx.key}»: было под сомнением ${arr(B.doubt).length} из ${arr(B.ideas).length}; теперь неверно ${wrong}, с оговоркой ${d.length - wrong} | $${v.cost.toFixed(4)}`);
}
async function makeBorrow(j: BriefJob) {
  if (has(`${j.stem}.json`) && !j.force) { env().say(`[${j.stem}] справка уже есть, пропуск`); return; }
  const Lx = await load(j.art); const nIdeas = j.nIdeas ?? 36;
  const donors = arr(j.borrow).flatMap((st: string) => { const D = loadBrief(st); const key = String(read(`${st.split("+")[0]}.json`).key ?? st); return D.ideas.map((i: any) => ({ id: `${st.replace(/^brief-/, "")}:${i.id}`, topic: key, kind: i.kind, claim: i.claim })); });
  const user = `Search phrases people use around this topic (Ukrainian):\n${Lx.phrases.map((x) => `- ${x}`).join("\n")}\n\nNiche: ${Lx.vertical}.\n\nDONOR ITEMS:\n${JSON.stringify(donors)}\n\nReturn only JSON.`;
  const r = await call(Lx.ctx, j.model, BORROW_SYS(Lx.key, Lx.en, Lx.vertical, nIdeas), user, 8000, 0.5);
  const B: any = { key: Lx.key, model: j.model, borrow: j.borrow, donors: donors.length, cost: r.cost, sec: r.sec, tin: r.tin, tout: r.tout, ...r.json, doubt: [], verifyCost: 0, verifyModel: null };
  save(`${j.stem}.json`, B);
  const from: Record<string, number> = {}; for (const i of arr(B.ideas)) { const d = String(i?.from ?? "?").split(":")[0]; from[d] = (from[d] ?? 0) + 1; }
  env().say(`[${j.stem}] справка из прошлых «${Lx.key}»: доноров ${donors.length} знаний, взято ${arr(B.ideas).length} (${Object.entries(from).map(([k, v]) => `${k} ${v}`).join(", ")}), углов ${arr(B.angles).length} | ${j.model} $${r.cost.toFixed(4)} ${r.sec} с`);
}
async function makeExt(j: BriefJob) {
  if (has(`${j.stem}.json`) && !j.force) { env().say(`[${j.stem}] дополнение уже есть, пропуск`); return; }
  const Lx = await load(j.art); const nIdeas = j.nIdeas ?? 32; const Base = loadBrief(j.extend!); const tag = j.tag ?? "x";
  const user = `Search phrases people use around this topic (Ukrainian):\n${Lx.phrases.map((x) => `- ${x}`).join("\n")}\n\nEXISTING ANGLES:\n${JSON.stringify(Base.angles)}\n\nEXISTING ITEMS (do not reuse their underlying facts):\n${Base.ideas.map((i: any) => `- [${i.kind}] ${i.claim}`).join("\n")}\n\nReturn only JSON.${STRICT_ADD}`;
  const r = await call(Lx.ctx, j.model, EXT_SYS(Lx.key, Lx.en, Lx.vertical, nIdeas, tag), user, 7000, 0.7);
  const B: any = { key: Lx.key, model: j.model, extend: j.extend, cost: r.cost, sec: r.sec, tin: r.tin, tout: r.tout, angles: Base.angles, glossary_uk: Base.glossary, ideas: arr(r.json.ideas), doubt: [] };
  if (j.verifier) { try { const v = await call(Lx.ctx, j.verifier, VERIFY2_SYS(`${Lx.key} (${Lx.en})`), JSON.stringify(arr(B.ideas).map((i: any) => ({ id: i.id, claim: i.claim }))), 3000, 0.2); B.doubt = arr(v.json.doubt); B.verifyCost = v.cost; B.verifyModel = j.verifier; } catch (e: any) { B.verifyCost = e?.spent ?? 0; } }
  save(`${j.stem}.json`, B);
  env().say(`[${j.stem}] дополнение справки «${Lx.key}»: новых знаний ${arr(B.ideas).length} | ${j.model} $${r.cost.toFixed(4)} ${r.sec} с${j.verifier ? ` | проверка: под сомнением ${B.doubt.length}, $${Number(B.verifyCost ?? 0).toFixed(4)}` : ""}`);
}
async function makeBrief(j: BriefJob) {
  if (j.reverify) return reVerify(j);
  if (j.borrow) return makeBorrow(j);
  if (j.extend) return makeExt(j);
  if (has(`${j.stem}.json`) && !j.force) { env().say(`[${j.stem}] справка уже есть, пропуск`); return; }
  const Lx = await load(j.art); const nIdeas = j.nIdeas ?? 48;
  let ex = "";
  if (j.example) {
    const E = loadBrief(j.example); const pick = E.ideas.slice(0, j.exampleN ?? 16);
    ex = `\n\nREFERENCE. Below are items from a brief on a neighbouring topic written by a senior practitioner. Match their depth: each names a concrete physical or visual cause and a consequence the reader can act on. Do not copy them. You may carry over a piece of know-how only when it is equally true for «${Lx.key}», and then restate it for this topic with its own visible signs.\n${JSON.stringify(pick.map((i: any) => ({ kind: i.kind, claim: i.claim, shows_when: i.shows_when })))}`;
  }
  const user = `Search phrases people use around this topic (Ukrainian):\n${Lx.phrases.map((x) => `- ${x}`).join("\n")}\n\nNiche: ${Lx.vertical}. Return only JSON.${j.strict ? STRICT_ADD : ""}${ex}`;
  const r = await call(Lx.ctx, j.model, BRIEF_SYS(Lx.key, Lx.en, Lx.vertical, nIdeas), user, 9000, 0.7);
  const B: any = { key: Lx.key, model: j.model, example: j.example ?? null, cost: r.cost, sec: r.sec, tin: r.tin, tout: r.tout, ...r.json };
  const vm = j.verifier === null ? "" : j.verifier ?? (j.model.startsWith("openai/") ? "google/gemini-4-hydrogen@low" : "openai/gpt-6.1-terra");
  if (!vm) { B.doubt = []; B.verifyCost = 0; B.verifyModel = null; }
  else try { const v = await call(Lx.ctx, vm, (j.levels ? VERIFY2_SYS : VERIFY_SYS)(`${Lx.key} (${Lx.en})`), JSON.stringify(arr(B.ideas).map((i: any) => ({ id: i.id, claim: i.claim }))), 3000, 0.2); B.doubt = arr(v.json.doubt); B.verifyCost = v.cost; B.verifyModel = vm; }
  catch (e: any) { B.doubt = []; B.verifyCost = e?.spent ?? 0; B.verifyModel = `${vm} (сбой)`; }
  save(`${j.stem}.json`, B);
  env().say(`[${j.stem}] справка «${Lx.key}»: углов ${arr(B.angles).length}, знаний ${arr(B.ideas).length}, словарь ${arr(B.glossary_uk).length} | ${j.model} $${r.cost.toFixed(4)} ${r.sec} с | проверка ${vm}: под сомнением ${B.doubt.length}, $${Number(B.verifyCost).toFixed(4)}`);
}

/* ---------- План ---------- */
const H1_NOUNS: Record<string, string> = { nails: "дизайнів, ідей, варіантів", hairstyles: "зачісок, ідей, варіантів", haircuts: "стрижок, варіантів, ідей", "hair-color": "відтінків, варіантів, ідей", outfits: "образів, поєднань, ідей" };
const H1P = (n: number) => [
  `the query with a capital letter, then "2027", a colon, the angle in 2-5 words, then " – " and the number of photos (${n}) with a noun: «{Запит} 2027: {кут} – ${n} {іменник}»`,
  `the query with a capital letter, a colon, the number of photos (${n}) with a noun, "2027" and a short tail about the angle: «{Запит}: ${n} {іменник} 2027 {і як … / для … / за …}»`,
  `the query with a capital letter continued by a short phrase about the angle that attaches to it grammatically (a prepositional or attributive phrase such as «на короткі нігті», «для офісу», «під тон шкіри»; never a clause that starts with як, що, чому, коли), then a colon and the number of photos (${n}) with a noun and "2027": «{Запит} {для кого чи для чого}: ${n} {іменник} 2027»`,
  `the query with a capital letter, then "2027", a colon, the number of photos (${n}) with a noun, then «і» or «та» and one concrete thing the reader will be able to choose or do after reading (2-5 plain words taken from the promise of the angle): «{Запит} 2027: ${n} {іменник} і {що вона зможе}»`,
  `the query with a capital letter, then " – " and the number of photos (${n}) with a noun and "2027", then a colon and the angle in 2-5 plain words: «{Запит} – ${n} {іменник} 2027: {кут}»`,
];
/** Те же пять видов заголовка без года: у тем без признака year. */
const H1P_NY = (n: number) => [
  `the query with a capital letter, a colon, the angle in 2-5 words, then " – " and the number of photos (${n}) with a noun: «{Запит}: {кут} – ${n} {іменник}»`,
  `the query with a capital letter, a colon, the number of photos (${n}) with a noun and a short tail about the angle: «{Запит}: ${n} {іменник} {і як … / для … / за …}»`,
  `the query with a capital letter continued by a short phrase about the angle that attaches to it grammatically (a prepositional or attributive phrase such as «на короткі нігті», «для офісу», «під тон шкіри»; never a clause that starts with як, що, чому, коли), then a colon and the number of photos (${n}) with a noun: «{Запит} {для кого чи для чого}: ${n} {іменник}»`,
  `the query with a capital letter, a colon, the number of photos (${n}) with a noun, then «і» or «та» and one concrete thing the reader will be able to choose or do after reading (2-5 plain words taken from the promise of the angle): «{Запит}: ${n} {іменник} і {що вона зможе}»`,
  `the query with a capital letter, then " – " and the number of photos (${n}) with a noun, then a colon and the angle in 2-5 plain words: «{Запит} – ${n} {іменник}: {кут}»`,
];
const PHOTO_IDEA = `ONE idea id that this exact photo demonstrates: the card must visibly contain what the idea's shows_when asks for. "point": one English line naming the exact visible detail of this photo that proves the idea. If no unused idea honestly fits, set idea to null and write in "point" what visibly sets the photo apart from its neighbours. A photo idea must be of kind mechanism, choice, mistake, fit, ask or test (never care or wear) and should list the chosen angle; take an idea of another angle only when the photo shows it unmistakably`;
const H2_RULE = `Ukrainian, names the shared trait the way a reader would search or say it; use a search phrase from the list when it honestly matches. The full query may appear in at most two h2`;
const PLAN_TPL: Record<Tpl, string> = { ea: `STRUCTURE: flat list where EVERY photo is its own block with its own heading; no chapters, no grids.\n1. Order the photos from the most typical for the query to the most unusual so that neighbours differ visibly: never put two near-identical photos next to each other.\n2. Every photo gets ${PHOTO_IDEA}. Aim for an idea on at least 70% of photos.\nJSON of sections (a single section with all photos in the chosen order): "sections":[{"items":[{"k":1,"idea":"i03","point":""}]}]`, tp: `STRUCTURE: the editor's ranking; EVERY photo is its own numbered block, no chapters, no grids.\n1. Order the photos as a ranking for the chosen angle: first the option that solves the reader's task best and suits the most readers, last the most niche one; neighbours must differ visibly. It is the editor's own ranking, not popularity data.\n2. Every photo gets ${PHOTO_IDEA}. The "point" also says in a few words why this photo holds its place in the ranking (what it does better or for whom it is narrower). Aim for an idea on at least 70% of photos.\nJSON of sections (a single section with all photos in ranking order): "sections":[{"items":[{"k":1,"idea":"i03","point":""}]}]`, oc: `STRUCTURE: by occasion, {GDN} sections; each section is one real-life situation in which the reader would choose this, illustrated by its own photos.\n1. Each section gets "h2" (4-9 words, Ukrainian): names the situation the way a reader would say or search it (for the office, for a date, for a holiday trip, for every day, for a celebration, for a season); use a search phrase from the list when it honestly fits; the full query may appear in at most two h2. Take only situations that the photos of the section visibly suit; never invent a situation that no photo fits. The first section is the most common situation for this query.\n2. Each section gets "ideas": 3 idea ids (2 if a third does not fit; a fourth only when it is about this very situation), "k": the 2-5 photos that suit the situation best, and "point": one English line saying what on these photos makes them suit it. Every idea must matter in the situation of its own section; kinds care and wear are not allowed here. Every photo goes to exactly one section.\nJSON of sections: "sections":[{"h2":"","ideas":["i01","i02","i03"],"k":[1,4,9],"point":""}]`, wh: `STRUCTURE: by who it suits, {GDN} sections; each section is one type of reader, illustrated by the photos that suit her.\n1. Pick ONE dimension that the photos visibly differ in and that matters for the angle (nail length or shape; hair length, texture or base colour; skin tone; height or figure; age; lifestyle) and keep it through the whole article where the photos allow. Each section gets "h2" (4-9 words, Ukrainian): names the type the way a reader would say it about herself; use a search phrase from the list when it honestly fits; the full query may appear in at most two h2. The first section is the most common type.\n2. Each section gets "ideas": 3 idea ids (2 if a third does not fit; a fourth only when it is about this very type), "k": the 2-5 photos that suit this type best, and "point": one English line saying what on these photos makes them suit her. Every idea must explain what this type should choose, check or avoid; kinds care and wear are not allowed here. Every photo goes to exactly one section. Never judge a body or an age as a flaw.\nJSON of sections: "sections":[{"h2":"","ideas":["i01","i02","i03"],"k":[1,4,9],"point":""}]`,
  ch: `STRUCTURE: chapters.
1. Group the photos into 3-5 chapters (about one chapter per four photos). A chapter unites 2-6 photos that share a visible trait that matters for the angle; a chapter with a single photo is not allowed. Order chapters from the most typical for the query to the most unusual; inside a chapter put the clearest example first.
2. Every chapter gets "h2" (4-9 words; ${H2_RULE}) and "lead_ideas": 1-2 idea ids that explain the principle behind the whole group (2 only when the brief has plenty of ideas left for the photos). Each must be about something actually visible on the photos of this chapter and must list the chosen angle.
3. Every photo gets ${PHOTO_IDEA}. Aim for an idea on at least 60% of photos.
JSON of sections: "sections":[{"h2":"","lead_ideas":["i01","i02"],"items":[{"k":1,"idea":"i03","point":""}]}]`,
  fl: `STRUCTURE: flat list, one block per photo, no chapters.
1. Order the photos from the most typical for the query to the most unusual so that neighbours differ visibly: never put two near-identical photos next to each other.
2. Every photo gets ${PHOTO_IDEA}. Aim for an idea on at least 60% of photos.
JSON of sections (a single section with all photos in the chosen order): "sections":[{"items":[{"k":1,"idea":"i03","point":""}]}]`,
  pr: `STRUCTURE: pairs.
1. Split ALL photos into groups of two; a group of three is allowed at most twice; a single photo only if nothing compares with it. A pair is two photos worth comparing for the angle: the same thing done in two ways (two lengths, two shades, two shapes, two ways to wear it) or one technique on different input. Do not pair photos that look the same.
2. Every group gets "h2" (4-9 words; Ukrainian, names what is being compared the way a reader would search or say it; use a search phrase from the list when it honestly matches; the full query may appear in at most two h2), "ideas": 2 idea ids (1 only if nothing else honestly fits; a third only when it concerns the very same visible thing) and "point": one English line naming what exactly differs between the photos. The first idea must be about the very trait in which the photos of the group differ (or which they share), so that the difference between the photos proves it. Every other idea must be about something a reader sees on at least one photo of the group (its garment, shape, length, finish, technique or detail). Kinds care and wear are not allowed here. Never attach an idea whose subject is absent from the group.
3. Order groups from the most typical for the query to the most unusual.
JSON of sections: "sections":[{"h2":"","ideas":["i01","i02"],"k":[1,7],"point":""}]`,
  gd: `STRUCTURE: a guide of {GDN} sections; each section answers one question of the reader within the angle and is illustrated by its own photos.
1. Each section gets "h2" (5-10 words, Ukrainian): the reader's question or problem in her own words, as a natural question or a «як …» phrase; use a search phrase from the list when it honestly fits; the full query may appear in at most two h2. The first section answers the main intent of the query.
2. Each section gets "ideas": 4 idea ids (3 if a fourth does not fit), "k": the 2-5 photos that best illustrate the answer, and "point": one English line saying what on these photos illustrates the answer. Every idea must directly answer the question in the h2 of its own section: never park an idea in a section about something else. At least two ideas of a section must list the chosen angle; kinds care and wear are not allowed here. Every photo goes to exactly one section.
JSON of sections: "sections":[{"h2":"","ideas":["i01","i02","i03","i04"],"k":[1,4,9],"point":""}]`,
};
const PLAN_SYS = (key: string, n: number, allowed: string[], tpl: Tpl, B: Blocks, h1p: number, soft: boolean, vertical: string) => `You are the planning editor of a Ukrainian women's magazine. You plan one photo article for the search query «${key}» from ${n} already approved photos (described by cards) and a knowledge brief (angles and ideas).

ANGLE. Pick ONE angle from this list: ${allowed.join(", ")}. Take the one these particular photos can demonstrate best: count the photos whose card visibly matches the shows_when of an idea that lists the angle. The whole article is read through this angle.

${PLAN_TPL[tpl].replace("{GDN}", n >= 14 ? "5" : "4")}

EXTRA BLOCKS. An idea id may appear only once in the whole plan (sections and extra blocks together).${soft ? ' Ideas marked "used":true were already used in other articles on this topic. Prefer unused ideas everywhere; take a used idea only for a photo, group or block that no unused idea honestly fits.' : ""}
- "closing_ideas": 3 unused ids of kind test, choice or ask for the final practical block. Each must apply to what the photos of this article show: never bring in a technique, finish or garment that is absent from the photos. All three should belong to one situation of the reader (before the appointment or purchase, or at home before going out), so that the block reads as one sequence.${B.notes ? `
- "notes": ${B.notes === 1 ? "1 side note" : `${B.notes} side notes`}, each {"after_k": photo number, "idea": unused id of kind care or wear}. A note is a stand-alone practical remark placed after that photo, so the idea must be about the very thing that photo shows (its finish, length, fabric, shade or detail). If no care or wear idea is about something visible in these photos, return fewer notes or none.` : ""}${B.mistakes ? `
- "mistake_ideas": 3 unused ids of kind mistake that apply to what the photos of this article show.` : ""}

NEVER REFUSE. A plan is always possible. If a condition cannot be met in full, relax it yourself in this order: take an idea that does not list the chosen angle; take an idea marked used; give a block fewer ids than asked or leave its list empty; set a photo idea to null. Always return the complete plan with every photo placed in "sections". Never answer with an error or an explanation instead of the plan.

"h1" (Ukrainian, natural, no clickbait, at most 95 characters). Plain words only: no professional jargon that a reader would not understand without an explanation. The noun after the number must suit the topic – one of: ${H1_NOUNS[vertical] ?? "варіантів, ідей"}. Never two numbers side by side. The same plain-words rule holds for every "h2" you write: no «глибина бази», «об'єм кольору», «рух», «температура відтінку», «підворот», «укладка»; an h2 says in everyday words what the reader chooses or checks. Pattern: ${(yearOn() ? H1P(n) : H1P_NY(n))[h1p % 5]}.${yearOn() ? "" : " No year anywhere in the headline."}

Return only JSON: {"angle_id":"a1","h1":"","sections":[],"closing_ideas":[]${B.notes ? ',"notes":[{"after_k":3,"idea":"i07"}]' : ""}${B.mistakes ? ',"mistake_ideas":[]' : ""}}`;
const FILL_SYS = (key: string) => `You match photos of an article about «${key}» with knowledge ideas. Each unit is one photo card or a small group of cards. For each unit choose ONE idea whose subject (the garment, colour, shape, length, finish, technique or detail the idea is about) is visibly present in at least one card of the unit, so the writer can show the idea on these photos. An idea may be used for one unit only. If no idea honestly fits a unit, set idea to null. If a unit has "h2", the idea must also suit that heading, and it must not repeat what the unit already has ("has"). "point": one English line naming the exact visible detail that proves the idea. Return only JSON: {"units":[{"u":0,"idea":"i05","point":""}]}`;
const LEN_FULL = [50, 75, 90, 60, 80, 45, 70], LEN_PAIR = [90, 105, 115, 95, 110, 85, 100], LEN_PAIR1 = [60, 70, 55, 65], LEN_GUIDE = [0, 10, -5, 15, 5];

async function plan(job: Job, say: (s: string) => void, carry = 0, tries = 0): Promise<any> {
  const Lx = await load(job.art); const stem = job.brief ?? `brief-${Lx.T.brief}`; const Br = loadBrief(stem);
  const site = job.site ? SITES[job.site] : undefined;
  const tpl: Tpl = job.tpl === "auto" ? pickOf(site?.tpl ?? (["ch", "fl", "pr", "gd"] as Tpl[]), `${job.art}|${job.v}`) : job.tpl;
  const U = job.track ? loadUsage(stem, job.track) : { angles: [], ideas: {}, arts: [] };
  let allowed = Br.angles.map((a: any) => String(a.id)).filter((id: string) => !U.angles.includes(id)); if (!allowed.length) allowed = Br.angles.map((a: any) => String(a.id));
  if (job.angle) allowed = [job.angle];
  const soft = Object.keys(U.ideas).length > 0;
  let Bl = pickBlocks(`${job.art}|${job.v}`, { ...(site?.blocks ?? {}), ...(job.blocks ?? {}) });
  /* вид заголовка: по теме виды не повторяются, пока у сайта есть свободные (учёт общий для всей сети) */
  const h1List = site?.h1p ?? [0, 1, 2, 3, 4]; const h1Free = h1List.filter((x) => !arr((U as any).h1p).includes(x)); const h1p: number = job.h1p ?? pickOf(h1Free.length ? h1Free : h1List, `h1|${job.art}|${job.v}`);
  const kindOf = (id: string) => String(Br.ideas.find((i: any) => i.id === id)?.kind ?? "");
  const fresh = Br.ideas.filter((i: any) => !U.ideas[i.id]);
  const usedSorted: any[] = Br.ideas.filter((i: any) => U.ideas[i.id]).sort((a: any, b: any) => U.ideas[a.id] - U.ideas[b.id]);
  /* серия одной темы: reuse "free" (по умолчанию) — планировщик видит все знания, занятые помечены; "fresh" — только свежие, занятые подмешивает добор */
  const planIdeas: any[] = !soft ? Br.ideas : job.reuse !== "fresh" ? [...fresh, ...usedSorted] : fresh.length >= 26 ? fresh : [...fresh, ...usedSorted.slice(0, Math.max(0, 30 - fresh.length))];
  const allIdeas: any[] = !soft ? Br.ideas : [...planIdeas, ...usedSorted.filter((i: any) => !planIdeas.includes(i))];
  const reuseCap = 9999; let reused = 0;
  const user = `ANGLES:\n${JSON.stringify(Br.angles)}\n\nIDEAS:\n${JSON.stringify(planIdeas.map((i: any) => ({ id: i.id, kind: i.kind, claim: i.claim, shows_when: i.shows_when, angles: i.angles, ...(U.ideas[i.id] ? { used: true } : {}) })))}\n\nSEARCH PHRASES:\n${Lx.phrases.join("; ")}\n\nPHOTOS (k = photo number):\n${JSON.stringify(Lx.photos.map((p) => ({ k: p.k, card: p.card })))}`;
  let raw: any = null, cost = carry;
  for (let at = 1; at <= 3 && !raw; at++) {
    try {
      const r = await call(Lx.ctx, job.planner ?? TERRA, PLAN_SYS(Lx.key, Lx.photos.length, allowed, tpl, Bl, h1p, soft, Lx.vertical), at > 1 ? `${user}\n\nNOTE: the previous answer contained no usable plan. Return the complete plan now: relax the conditions as allowed, never refuse.` : user, 4500, 0.4); cost += r.cost;
      const got = new Set(arr(r.json?.sections).flatMap((s: any) => [...arr(s?.items).map((x: any) => (Array.isArray(x?.k) ? x.k[0] : x?.k)), ...arr(s?.k)]).map(Number));
      if (arr(r.json?.sections).length >= 1 && got.size >= Lx.photos.length * 0.7) raw = r.json; else say(`план: попытка ${at} негодна (разделов ${arr(r.json?.sections).length}, фото ${got.size} из ${Lx.photos.length}) | ответ: ${JSON.stringify(r.json).slice(0, 500)} | вход ${r.tin} выход ${r.tout}`);
    } catch (e: any) { cost += e?.spent ?? 0; say(`план: попытка ${at} сорвалась: ${String(e?.message ?? e).slice(0, 160)}`); }
  }
  if (!raw) throw new Error("план не построен за 3 попытки");
  const ids = new Set(allIdeas.map((i: any) => String(i.id))); const used = new Set<string>(); const seen = new Set<number>(); const log: string[] = [];
  const take = (id: any): string | null => { if (typeof id !== "string" || !ids.has(id) || used.has(id)) return null; if (U.ideas[id]) { if (reused >= reuseCap) return null; reused++; } used.add(id); return id; };
  const okK = (v: any): number[] => (Array.isArray(v) ? v : [v]).map(Number).filter((k) => Lx.photos.some((x) => x.k === k) && !seen.has(k));
  const sections: any[] = [];
  for (const s of arr(raw.sections)) {
    if (tpl === "ch" || FL(tpl)) {
      const lead = tpl === "ch" ? arr(s?.lead_ideas).map(take).filter(Boolean) : []; const units: any[] = [];
      for (const it of arr(s?.items)) {
        const k = okK(it?.k)[0]; if (k == null) continue; seen.add(k);
        let id = take(it?.idea); if (id && ["care", "wear"].includes(kindOf(id))) { used.delete(id); id = null; }
        units.push({ ks: [k], idea: id, point: String(it?.point ?? ""), form: id ? "full" : "short" });
      }
      if (units.length) sections.push({ h2: tpl === "ch" ? String(s?.h2 ?? "").trim() : "", lead, units });
    } else {
      const k = okK(s?.k); if (!k.length) continue; k.forEach((x) => seen.add(x));
      sections.push({ h2: String(s?.h2 ?? "").trim(), lead: [], units: [{ ks: k, ideas: arr(s?.ideas).filter((id: any) => !["care", "wear"].includes(kindOf(String(id)))).slice(0, tpl === "pr" ? 3 : 4).map(take).filter(Boolean), point: String(s?.point ?? ""), form: tpl === "pr" ? "group" : "guide" }] });
    }
  }
  if (!sections.length) throw new Error("в плане нет годных разделов");
  const lost = Lx.photos.filter((p) => !seen.has(p.k)).map((p) => p.k);
  if (lost.length) {
    log.push(`фото вне плана: ${lost.join(",")}`);
    for (const k of lost) {
      if (tpl === "ch" || FL(tpl)) sections[sections.length - 1].units.push({ ks: [k], idea: null, point: "", form: "short" });
      else [...sections].sort((a, b) => a.units[0].ks.length - b.units[0].ks.length)[0].units[0].ks.push(k);
    }
  }
  const closing = arr(raw.closing_ideas).map(take).filter(Boolean) as string[];
  const notes = arr(raw.notes).map((n: any) => ({ after_k: Number(n?.after_k), idea: take(n?.idea) })).filter((n: any) => n.idea && Lx.photos.some((p) => p.k === n.after_k)).slice(0, Bl.notes ?? 2);
  const table: string[] = [];
  const free = () => allIdeas.filter((i: any) => !used.has(i.id));
  let mistakes = Bl.mistakes ? (arr(raw.mistake_ideas).map(take).filter(Boolean) as string[]) : [];
  if (Bl.mistakes) for (const i of free()) { if (mistakes.length >= 3) break; if (i.kind === "mistake") mistakes.push(take(i.id)!); }
  if (Bl.mistakes && mistakes.length < 2) { mistakes.forEach((id) => used.delete(id)); mistakes = []; Bl = { ...Bl, mistakes: false }; log.push("ошибки сняты: мало идей"); }
  for (const i of free()) { if (closing.length >= 3) break; if (["test", "ask", "choice"].includes(i.kind)) closing.push(take(i.id)!); }
  /* добор мыслей: фото без мысли (главы, список) и группы без мысли (пары, разбор) */
  const flat = () => sections.flatMap((s) => s.units as any[]); const single = tpl === "ch" || FL(tpl);
  const nFull = () => flat().filter((u) => u.form === "full").length;
  const need = single ? flat().filter((u) => u.form === "short") : flat().filter((u) => u.ideas.length < (tpl === "pr" ? 2 : 3));
  const nGroupIdeas = () => flat().reduce((a: number, u: any) => a + arr(u.ideas).length, 0);
  if (need.length && (single ? nFull() < Math.ceil(Lx.photos.length * 0.6) : true)) {
    const okKind = free().filter((i: any) => !["care", "wear"].includes(i.kind));
    const pool = [...okKind.filter((i: any) => !U.ideas[i.id]).slice(0, 28), ...okKind.filter((i: any) => U.ideas[i.id]).sort((a: any, b: any) => U.ideas[a.id] - U.ideas[b.id]).slice(0, 14)]; const before = single ? nFull() : nGroupIdeas(); const cap = Math.ceil(Lx.photos.length * 0.67);
    const claimOf = (id: string) => String(Br.ideas.find((i: any) => i.id === id)?.claim ?? "");
    if (pool.length) {
      try {
        const fr = await call(Lx.ctx, job.planner ?? TERRA, FILL_SYS(Lx.key), JSON.stringify({ ideas: pool.map((i: any) => ({ id: i.id, claim: i.claim, shows_when: i.shows_when })), units: need.map((u, n) => ({ u: n, ...(single ? {} : { h2: sections.find((x) => x.units.includes(u))?.h2 ?? "", has: arr(u.ideas).map(claimOf) }), cards: u.ks.map((k: number) => Lx.photos.find((y) => y.k === k)?.card) })) }), 1800, 0.2); cost += fr.cost;
        for (const y of arr(fr.json?.units)) { const u = need[Number(y?.u)]; if (!u) continue; if (single && nFull() >= cap) break; const id = take(y?.idea); if (!id) continue; if (single) { u.idea = id; u.form = "full"; } else u.ideas.push(id); if (y?.point && (single || !u.point)) u.point = String(y.point); }
      } catch (e: any) { cost += e?.spent ?? 0; log.push("добор мыслей сорвался"); }
      log.push(single ? `добор: с мыслью было ${before}, стало ${nFull()}` : `добор: знаний в группах было ${before}, стало ${nGroupIdeas()}`);
    }
  }
  /* слабая тема: мысль получило меньше 40 % фото — структура «разбор», где знания не привязаны к одному фото */
  if (single && nFull() < Lx.photos.length * 0.5 && !job.noWeak) {
    const to: Tpl = "gd";
    if (tries < 1) { say(`план слабый (${tpl}): мысль у ${nFull()} фото из ${Lx.photos.length}, перехожу на структуру ${to === "gd" ? "«разбор»" : "«пары»"}`); return plan({ ...job, tpl: to }, say, cost, tries + 1); }
  }
  if (!single) for (const u of flat()) if (!u.ideas.length) { const f = free().filter((i: any) => !["care", "wear"].includes(i.kind) && arr(i.angles).includes(raw.angle_id))[0]; if (f) { u.ideas.push(take(f.id)); log.push(`группе ${u.ks.join("+")} мысль дал код`); } }
  if (tpl === "ch") for (const c of sections) { const fu = c.units.filter((x: any) => x.form === "full"), sh = c.units.filter((x: any) => x.form !== "full"); if (!fu.length || !sh.length) continue; const out: any[] = []; let left = sh.length; fu.forEach((x: any, i: number) => { out.push(x); const n = Math.ceil(left / (fu.length - i)); for (let j = 0; j < n && left > 0; j++) out.push(sh[sh.length - left--]); }); c.units = out; }
  const angle = Br.angles.find((a: any) => a.id === raw.angle_id) ?? Br.angles.find((a: any) => allowed.includes(a.id)) ?? Br.angles[0];
  let h1 = String(raw.h1 ?? "").trim(); const n = Lx.photos.length; const cap = Lx.key.charAt(0).toUpperCase() + Lx.key.slice(1);
  const tailA = String(angle?.h1_tail_uk ?? "").replace(/[:–—-]\s*$/, "").trim();
  if (isThing(Lx.vertical, Lx.key)) {
    /* правило владельца 25.12.2026: вещь первой, сразу за ней спрос «з чим носити» и число образов; хвост из угла — если помещается и по падежу продолжает «N образів» (thingTail) */
    const tT = thingTail(tailA); const a = yearOn() ? `${cap}: з чим носити у 2027 – ${nForm(Lx.vertical, n)}` : `${cap}: з чим носити – ${nForm(Lx.vertical, n)}`, b = yearOn() ? `${cap} 2027: з чим носити – ${nForm(Lx.vertical, n)}${tT}` : `${a}${tT}`, c = `${a}${tT}`;
    h1 = [h1p % 2 ? b : c, a].find((x) => x.length <= 95) ?? a; log.push("заголовок темы-вещи собран кодом");
  } else if (!(h1.toLowerCase().startsWith(Lx.key.toLowerCase()) && h1.includes(String(n)) && (yearOn() ? h1.includes("2027") : !/20\d\d/.test(h1)) && h1.length <= 95)) {
    const noun = h1.match(new RegExp(`${n}\\s+([^\\s\\d.,:;–]+)`))?.[1] ?? "ідей";
    log.push(`заголовок собран кодом (был: ${h1.slice(0, 70)})`); h1 = (yearOn() ? `${cap} 2027: ${tailA} – ${n} ${noun}` : `${cap}: ${tailA} – ${n} ${noun}`).replace(/:\s+–\s+/, ": ");
  } else h1 = cap + h1.slice(Lx.key.length);
  const P = { art: job.art, v: job.v, tpl, brief: stem, angle_id: angle.id, h1, sections, closing, notes, table, mistakes, blocks: Bl, h1p, cost, log, facts: [] as any[] };
  setWords(P);
  save(`p3-${job.art}-${job.v}.json`, P);
  if (job.track) { const U2 = loadUsage(stem, job.track); U2.angles.push(angle.id); (U2 as any).h1p = [...arr((U2 as any).h1p), h1p]; U2.arts.push(`${job.art}-${job.v}`); for (const id of used) U2.ideas[id] = (U2.ideas[id] ?? 0) + 1; save(usageFile(stem, job.track), U2); }
  say(`план ${tpl} | угол ${angle.id} | ${h1} | разделов ${sections.length} | ${single ? `с мыслью ${nFull()} из ${n}` : `групп ${flat().length}, без мысли ${flat().filter((u) => !u.ideas.length).length}`} | идей ${used.size} | блоки ${Bl.summary ? "кратко " : ""}${Bl.table ? "таблица " : ""}${Bl.mistakes ? "ошибки " : ""}${Bl.closing === "list" ? "чек-лист" : "итог"} | $${cost.toFixed(4)}${log.length ? ` | ${log.join("; ")}` : ""}`);
  return P;
}
function setWords(P: any) {
  let a = 0, b = 0, c = 0;
  for (const s of P.sections) for (const u of s.units) { delete u.words; if (u.form === "full") u.words = LEN_FULL[a++ % LEN_FULL.length]; else if (u.form === "group") { const k = arr(u.ideas).length; u.words = !k ? 35 : u.ks.length === 1 || k === 1 ? LEN_PAIR1[b++ % LEN_PAIR1.length] : LEN_PAIR[b++ % LEN_PAIR.length]; } else if (u.form === "guide") { const k = arr(u.ideas).length; u.words = k ? 35 + 40 * k + LEN_GUIDE[c++ % LEN_GUIDE.length] : 50; } }
}

/* ---------- Проверка плана по карточкам ---------- */
const CHECK_SYS = (key: string, tpl: Tpl) => `You audit the plan of a photo article about «${key}». Each item in "photos" pairs one photo card with one knowledge idea that the writer will explain under that photo.
ok = true when the idea applies to what the card shows: the garment, colour, shape, length, finish, technique or detail the idea is about is present in the card, so a reader looking at this photo would find the advice relevant. Advice about choosing, checking, fitting or ordering that kind of item counts as relevant.
ok = false only when the subject of the idea is absent from the card or contradicted by it (idea about ombre while the card shows one solid colour; idea about heels while the card shows flat sandals; idea about prints while the item is plain). When in doubt, true.
"facts": a sourced fact paired with a card. ok = true only if the fact is directly about «${key}» itself or about a thing clearly visible in the card and would help a reader choosing it; general household facts and facts about other things are false. A price is ok only when it is the price of exactly the thing named in the query, not of a neighbouring service or product.
"groups": ${tpl === "gd" ? `each item is one section of a guide: its question "h2", the cards of its photos and the numbered ideas the writer will use in the text of that section. For every idea: ok = true only if the idea directly helps to answer the question in h2. An idea about something else is false even when it is true and useful.` : `each item is a group of photo cards shown side by side under the heading "h2" and the numbered ideas the writer will explain in the text under these photos. For every idea: ok = true only if the subject of the idea (the garment, colour, shape, length, finish, technique or detail it is about) is visibly present in at least one card of the group, so that these photos demonstrate it. An idea about care, washing or storage, or about something absent from these cards, is false even when it is true and useful.`}
Return only JSON: {"photos":[{"k":1,"ok":true}],"groups":[{"g":0,"n":0,"ok":true}],"facts":[{"id":"f1","ok":true}]}`;
async function check(job: Job, say: (s: string) => void) {
  const Lx = await load(job.art); const P = read(`p3-${job.art}-${job.v}.json`); const Br = loadBrief(P.brief);
  const idea = (id: string) => String(Br.ideas.find((i: any) => i.id === id)?.claim ?? ""); const card = (k: number) => Lx.photos.find((x) => x.k === k)?.card;
  const units = (P.sections as any[]).flatMap((s) => s.units as any[]);
  const grouped = !(P.tpl === "ch" || FL(P.tpl));
  const user = JSON.stringify({ photos: units.filter((u) => u.form === "full" && u.idea).map((u) => ({ k: u.ks[0], idea: idea(u.idea), card: card(u.ks[0]) })), groups: grouped ? (P.sections as any[]).map((s, g) => ({ g, h2: s.h2, cards: s.units[0].ks.map(card), ideas: arr(s.units[0].ideas).map((id: string, n: number) => ({ n, idea: idea(id) })) })) : [], facts: Lx.facts.map((f) => ({ id: f.id, fact: f.claim, card: card(f.k) })) });
  const r = await call(Lx.ctx, TERRA.split("@")[0], CHECK_SYS(`${Lx.key} (${Lx.en})`, P.tpl), user, 1800, 0.1);
  const no = (a: any, f: (x: any) => boolean) => arr(a).some((x: any) => x?.ok === false && f(x)); const log: string[] = [];
  for (const u of units) if (u.form === "full" && no(r.json.photos, (y) => Number(y.k) === u.ks[0])) { log.push(`фото ${u.ks[0]}: мысль снята`); u.idea = null; u.form = "short"; }
  if (grouped) { let cut = 0; (P.sections as any[]).forEach((s, g) => { const u = s.units[0]; const keep = arr(u.ideas).filter((_: string, n: number) => !no(r.json.groups, (y) => Number(y.g) === g && Number(y.n) === n)); const fin = keep.length || P.tpl !== "gd" ? keep : arr(u.ideas).slice(0, 1); cut += arr(u.ideas).length - fin.length; u.ideas = fin; }); if (cut) log.push(`знаний снято с групп ${cut}`); }
  P.facts = Lx.facts.filter((f) => !no(r.json.facts, (y) => y.id === f.id)); if (P.facts.length < Lx.facts.length) log.push(`фактов снято ${Lx.facts.length - P.facts.length} из ${Lx.facts.length}`);
  setWords(P); P.checkCost = r.cost; P.checkLog = log; save(`p3-${job.art}-${job.v}.json`, P);
  say(`проверка плана: ${log.length ? log.join("; ") : "замечаний нет"} | фактов ${P.facts.length} | $${r.cost.toFixed(4)}`);
}

/* ---------- Текст ---------- */
const SAMPLES = {
  pants: `«Теракотові штани-кльош тримаються на широкому поясі, що лежить по спині без щілини, – із нього й починайте примірку. Високу посадку звикли оцінювати спереду, а підводить вона ззаду: якщо на стільці пояс відходить від спини, а спереду тисне, різниця між талією та стегнами в цій моделі не ваша. Накладні кишені тут пришито високо, на найопуклішій частині сідниць, тому лінія стегон здається вищою.»
«Защипи біля пояса придумано для тих, хто багато сидить. На бежевих широких штанах складки розкриваються, щойно ви сідаєте, і тканина не натягується на стегнах та животі.»`,
  skirt: `«Довгий атласний поділ темніє від першої ж калюжі, тому такі спідниці часто чекають у шафі до літа. Сіра спідниця з білими кедами на товстій підошві показує простий вихід: підошва піднімає край над тротуаром, і ходити можна швидко. А крізь світлий атлас проступає все: шви білизни, гумка, навіть край майки. Під молочну спідницю потрібна безшовна білизна тілесного відтінку, не біла.»
«Смарагдовий атлас блищить сильніше за сірий, і кожна складка на ньому помітна. Мініатюрним краще підкотити рукави жакета до середини передпліччя: так верх не з’їдає половину силуету.»`,
};
const INTRO_NAME = ["відповідь", "знання", "вибір", "звичка"];
const INTRO_FMT = [
  `перше речення прямо відповідає на запит: називає одну конкретну річ, яка вирішує вибір (не перелік і не «багато чинників»). Скажи це звичайною побудовою, з якої однозначно видно, що від чого залежить: «Помітність світлих пасом залежить від кольору основи», «Найбільше вигляд молочного манікюру змінює щільність кольору»; не «Помітність пасом визначає колір основи» і не «Молочний манікюр визначає щільність» (незрозуміло, що від чого). Не починай словами «У виборі» чи «Вибір». Друге – що виходить, коли її не врахувати, або чим різняться два найближчі варіанти: назви самі наслідки, без слів «інакше» та «по-різному»`,
  `перше речення – гачок: найнесподіваніше знання зі статті, сказане просто, як факт і одразу по суті, без підводки; це не очевидність на кшталт «вузька смужка займає менше місця, ніж широка». Друге пояснює, чому так`,
  `перше речення ставить поруч два варіанти, між якими вагаються найчастіше (з кута статті), і одразу каже, чим вони різняться на вигляд чи в носінні. Друге – за якою однією ознакою це вирішується; не починай його словом «Вибір», скажи прямо, на що дивитися`,
  `перше речення – те, що зазвичай роблять або обирають за звичкою (ідея про помилку зі статті), сказане безособово («До лоферів за звичкою беруть…», «Молочний відтінок зазвичай просять…»), без звертання на «ви» і без слів «часто думають», «багато хто вважає», «міф», «насправді», «помилково». Друге – що через це виходить і чому`,
];
const INTRO_END = [
  `Останнє речення – одна дія, з якої читачці почати вибір: у наказовому способі й із причиною; дієслово конкретне («прикладіть», «приміряйте», «порівняйте», «подивіться»), не «почніть»`,
  `Речення про варіанти стоїть у цьому вступі останнім і розповідним тоном каже, кому або для чого який із них, – своїми словами, без звороту «між ними обирають за»`,
  `Після пояснення вступ закінчується ще однією конкретною деталлю чи наслідком – без речення-обіцянки наприкінці`,
];
/* год во вступление не ставится: вступлений три, выбирает редактор, а год в первом предложении читался как вставка */
const YEAR_POS = ["у першому розділі, одразу після вступу", "у першому розділі, одразу після вступу", "у першому розділі, одразу після вступу"];
const YEAR_SAY = ["на 2027 рік", "у 2027 році", "у 2027-му"];
const FULL_RULE = `поле start каже, з чого почати. «деталь» – із видимої ознаки цього фото й одразу з того, що вона дає або змінює (це і є призначена ідея, сказана через фото). «думка» – із твердження знавчині (ідея своїми словами), а наступне речення показує його на цьому фото. «ситуація» – з того, між чим читачка вагається або що в неї зазвичай виходить не так (тільки з самої ідеї, без вигаданих сцен), далі причина й це фото як приклад. За будь-якого початку в абзаці названо щонайменше дві видимі ознаки саме цього фото (колір, форма, довжина, матеріал, деталь – із card), і думка стосується саме їх: дивлячись на фото, читачка бачить те, про що читає. Якщо в назві фото (name) є деталь – перлини, стрази, шорти, чубчик, – абзац говорить і про неї. Якщо ідея про розмову з майстринею або про перевірку, поясни, що саме в цьому варіанті її вимагає. Абзац не починається словами «Для такого», «Для такої», «Для таких», «Тут», «Цей», «Ця», «Ці».`;
const END_FREE = `Наприкінці, лише коли є що сказати по суті, – кому це пасує або що змінити під себе; інакше абзац закінчується на деталі.`;
const ENDP_FREE = `Наприкінці – кому який варіант обрати й чому, якщо причина є в ідеях (форма, довжина, тип, ситуація); інакше текст закінчується на деталі.`;
const LEN_RULE = `обсяг – приблизно стільки слів, скільки вказано в полі words цього фото, не коротше, ніж words мінус 8, тож абзаци виходять різної довжини`;
const BODY: Record<Tpl, string> = { ea: `- Кожне фото з плану – окремий блок зі своїм заголовком (його дає назва фото), під ним – text.\n  form = full (${LEN_RULE}): ${FULL_RULE} ${END_FREE}\n  form = short: два речення (25-40 слів) – чим цей варіант на вигляд відрізняється від сусідніх («деталь» у плані) і що це змінює в носінні чи вигляді. Без поради. Кожен такий текст побудований по-своєму й не починається зі слів «Тут», «Цей», «Ця», «Ці».`, tp: `- Це добірка редакції за місцями: фото йдуть у порядку плану, перше – найвдаліше для обраного кута. Кожне фото – окремий блок зі своїм заголовком (номер і назву ставить верстка, у тексті номер місця не пиши), під ним – text.\n  form = full (${LEN_RULE}): ${FULL_RULE} Одним реченням у будь-якому місці абзацу – чому цей варіант стоїть саме тут: що він дає краще за сусідні або кому він вужчий («деталь» у плані). ${END_FREE}\n  form = short: два речення (25-40 слів) – чим цей варіант на вигляд відрізняється від сусідніх («деталь» у плані) і що це змінює в носінні чи вигляді. Без поради. Кожен такий текст побудований по-своєму й не починається зі слів «Тут», «Цей», «Ця», «Ці».\n- Не посилайся на популярність, рейтинги, опитування чи кількість вподобань: це вибір редакції, і причина місця – лише те, що видно на фото, та ідея.`, oc: `- Кожен розділ – одна життєва ситуація із заголовка. У ньому paras: два або три абзаци (разом приблизно стільки слів, скільки вказано в полі words розділу). Перше речення першого абзацу – що саме в цій ситуації важить для вибору (вимога, обмеження або нагода), без переказу заголовка. Далі – «ідеї розділу» своїми словами, кожна один раз, і кожна прив’язана до ситуації. Приклади з фото вплітай у пояснення: два-три фото розділу, названі за видимою ознакою, і чому саме вони сюди пасують. Сцен із життя не вигадуй і не описуй, куди читачка йде: ситуацію названо в заголовку. Окремого абзацу з переліком того, що зображено, не роби.`, wh: `- Кожен розділ – один тип читачки із заголовка. У ньому paras: два або три абзаци (разом приблизно стільки слів, скільки вказано в полі words розділу). Перше речення першого абзацу – що цьому типу варто обрати або на що зважити, прямо й без переказу заголовка. Далі – «ідеї розділу» своїми словами, кожна один раз: чому так і що буде, якщо зробити інакше. Приклади з фото вплітай у пояснення: два-три фото розділу, названі за видимою ознакою, і чому вони пасують саме цьому типу. Про тіло, вік і зовнішність – лише нейтрально: не «недолік», не «приховати», не «проблемна зона». Окремого абзацу з переліком того, що зображено, не роби.`,
  ch: `- У кожному розділі спершу lead (45-75 слів; у першому розділі коротший, 30-45 слів, щоб перше фото стояло ближче до початку): принцип, який об’єднує фото розділу. Він спирається на «ідеї розділу». Про окремі фото в ньому не йдеться.
- Під кожним фото – text.
  form = full (${LEN_RULE}): ${FULL_RULE} ${END_FREE}
  form = short: одне-два речення (15-30 слів) – чим цей варіант на вигляд відрізняється від сусідніх у розділі («деталь» у плані) і що це змінює в носінні чи вигляді. Без поради. Кожен такий текст побудований по-своєму й не починається зі слів «Тут», «Цей», «Ця», «Ці».
- Фото з поля gallery розділу стоять наприкінці розділу добіркою без тексту: про них нічого не пиши.`,
  fl: `- Під кожним фото з плану – text (${LEN_RULE}): ${FULL_RULE} ${END_FREE}
- grids: для кожної сітки з плану – h2 (4-8 слів), який чесно називає, що об’єднує її фото, і text (40-60 слів, два-три речення): одним реченням – чим ці варіанти різняться на вигляд (за картками cards, без переліку всіх фото поспіль), далі – одна з «ідей на вибір» своїми словами: та, що стосується саме цих фото (кому який варіант обрати або що перевірити). Якщо жодна ідея цих фото не стосується, скажи, кому який із варіантів підійде за видимою ознакою.`,
  pr: `- Під кожною групою фото – text із двох абзаців, розділених порожнім рядком (один абзац, якщо в групі одна ідея). Перший абзац (55-75 слів): перше речення – думка знавчині, перша з «ідей групи» своїми словами, тобто знання, а не опис фото. Далі – як саме ці варіанти її показують і до чого це призводить на руці, у зачісці чи в образі. Кожен варіант називай за його видимою ознакою («молочний», «із заклепками», «довший»), а не за порядком і не словами «перший», «другий». Порівняння щоразу будуй інакше: то через спільне, то через те, що видно лише в одного з варіантів, то через наслідок у носінні; зворот «в одного …, а в другого …» – не частіше, ніж у кожній третій групі. Якщо в назві фото (name) є деталь, текст її згадує. Другий абзац (45-70 слів) – решта «ідей групи», кожна своїм реченням із причиною, з опорою на те, що видно хоча б в одного з варіантів. Думок поза «ідеями групи» не додавай. ${ENDP_FREE} Якщо «ідеї групи» порожні, напиши два-три речення: чим ці варіанти різняться на вигляд і що це змінює в носінні, без порад. Якщо в групі одне фото, пиши про нього так само, без порівняння.`,
  gd: `- У кожному розділі – paras: два або три абзаци (разом приблизно стільки слів, скільки вказано в полі words розділу). Перше речення першого абзацу – пряма відповідь на запитання із заголовка. Далі – причини («ідеї розділу» своїми словами, кожна ідея один раз). Приклади з фото вплітай у пояснення там, де вони доводять думку: два-три фото розділу, названі за видимою ознакою, і що саме на них видно з того, про що йдеться. Окремого абзацу з переліком того, що зображено, не роби.`,
};
const VOICES = [
  `- Так досвідчена {pro} пояснює подрузі: впевнено, предметно, з причиною. Кожне речення або повідомляє нове, або показує це на фото.`,
  `- Пишеш як редакторка практичної рубрики: стисло й по-діловому. Кожен абзац – одне правило або одна дія з причиною. Речення переважно короткі.`,
  `- Пишеш як {pro}, до якої щодня приходять із тими самими питаннями: спершу називаєш, що саме зазвичай іде не так або між чим читачка вагається (тільки з самої ідеї), потім – причину, потім – рішення. Тон спокійний і доброзичливий, без повчань.`,
  `- Пишеш так, як {pro} розповідає клієнтці під час роботи: просто й предметно, з причиною. Замість оцінних і загальних слів («сприймається», «враження», «гармонійно», «делікатно», «доречно», «виглядає стильно») називай фізичну дію чи наслідок: що з чим стикається, що куди зсувається, що за що чіпляється, що як відростає або стирається. Дієслова конкретні, іменники – назви речей, а не якостей.`,
];
const CLOSE_FORM = [
  `заголовок називає ситуацію, де й коли це роблять (у кріслі майстрині, у примірювальній, удома перед виходом)`,
  `заголовок – дія, яка об’єднує кроки, звичайними словами («Перевірте спідницю перед покупкою», «Перед записом на фарбування»), без дієприкметників на кшталт «перевірена», «узгоджений»`,
  `заголовок – коротке запитання, на яке відповідає блок`,
];
const LINK_RULE = `
ПОСИЛАННЯ
- У плані є «сусідні статті сайту»: номер і тема кожної. Постав у тексті від двох до чотирьох посилань на них, позначивши слова-посилання так: [[номер|слова]]. Слова-посилання – це два-чотири слова звичайного речення, які називають тему сусідньої статті в потрібному відмінку: «на [[3|коротких нігтях]] білий кінчик роблять вужчим». Серед них є головне слово теми. Одне слово – лише коли це назва речі з теми сусідньої статті («із сірим [[4|піджаком]]») і довше сказати було б неприродно. Це не ціле речення, не дієслово й не слова «тут», «стаття», «добірка».
- Посилання стоїть там, де тема сусідньої статті справді присутня: ця річ, деталь, форма чи довжина є на фото, про яке абзац, або в пораді, яку ти й так даєш (на фото чубчик – посилання на чубчик; у пораді джинси – посилання на джинси). Речення з посиланням потрібне статті й без посилання. Не пиши речень заради посилання й не порівнюй з іншою темою, щоб її згадати: без «так само», «такий самий», «схожий ефект дає», «як і в». Не згадуй «статтю», «добірку», «матеріал», не пиши «читайте», «докладніше», «дивіться», «перегукується», «окрема тема».
- На одну сусідню статтю – одне посилання; в одному абзаці – не більше одного. Посилання стоять в абзацах під фото, у вступних абзацах розділів, у заувагах, кроках і відповідях на запитання. У вступі, заголовках, «коротко», таблиці, фактах і завершальному реченні їх немає.
- Якщо тема сусідньої статті в тексті природно не згадується, посилання на неї не став: два доречні кращі за чотири натягнуті.
`;
const NUM_UK = ["", "один пункт", "два пункти", "три пункти", "чотири пункти"];
const WRITE_SYS = (Lx: L, angle: any, tpl: Tpl, Bl: Blocks, voice: number, sample: string, hasGrids: boolean, introFmts: number[], nLinks: number, nFacts: number, nNotes: number, yearPos: number, introEnd: number) => `Ти – ${Lx.pro} з багаторічною практикою і водночас редакторка українського жіночого видання. Пишеш статтю-добірку за запитом «${Lx.key}». Читачка прийшла з пошуку або зі стрічки рекомендацій: вона хоче побачити варіанти, обрати свій і зрозуміти, чому одні їй підійдуть, а інші ні.
Кут статті: ${angle.problem}
Після статті читачка вміє: ${angle.promise}

БУДОВА
${Bl.summary ? `
- summary: ${NUM_UK[Math.max(2, Math.min(4, Bl.sumN ?? 3))]} «коротко про головне», кожен на 10-18 слів: готове правило вибору або дія з причиною – найважливіше зі статті для тієї, хто далі не читатиме. Речень зі вступу не повторюй; пункти починаються по-різному й не всі з дієслова. Бери правила з розділів, а не з «ідей для завершення»: кроки наприкінці статті мають бути про інше.` : ""}
${BODY[tpl]}${nNotes ? `
- notes: окремі короткі зауваги (20-35 слів, одне-два речення) за «ідеєю зауваги» – самостійна практична підказка після вказаного фото, без посилання на фото й без слова «порада».` : ""}${nFacts ? `
- facts: для кожного поданого факту – одне речення на 18-35 слів, яке читається як звичайне речення статті: сам факт і хто це каже. Джерело вводь тим зворотом, який указано в полі «зворот» цього факту, у правильному відмінку; «за даними» – лише там, де є число. Окремо поле anchor: 2-5 слів поспіль, дослівно з цього речення, які називають, про що саме йдеться в джерелі (предмет, прийом, тенденцію); це не назва видання і не дієслово мовлення – на ці слова стане посилання. Якщо факт сам посилається ще на когось, залиш одне джерело. Числа, імена й назви – точно як у факті. Висновків і порад із факту не роби.` : ""}${Bl.table ? `
- table: таблиця-підсумок, за якою читачка обирає без читання всього тексту: h2 (4-8 слів, без слів «таблиця» та «як обрати»), head – три короткі назви стовпців, rows – п’ять або шість рядків. Рядок – один варіант або одна ситуація з цієї статті (форма, довжина, відтінок, фасон, тип волосся – те, між чим обирають за кутом статті). Другий стовпець – кому або коли це пасує, третій – на що зважати чи про що домовитися. У клітинці до 10 слів. Зміст – тільки з ідей плану, нічого нового й жодного «універсально» чи «пасує всім». Другий стовпець каже лише те, що прямо випливає з ідеї; якщо ідея – застереження чи умова, вона йде в третій стовпець, а не стає порадою «для кого».` : ""}${Bl.mistakes ? `
- mistakes: h2 (4-8 слів) та items за «ідеями про помилки», по одному пункту на ідею (16-28 слів): у чому помилка, чому вона псує справу і що зробити натомість.` : ""}
- faq_h2 (3-7 слів): заголовок блоку запитань, свій для цієї статті, з головним словом теми; не «Часті запитання» й не «Питання й відповіді».
- faq: ${Bl.faq} запитання й відповіді. Запитання – те, що читачка справді набирає в пошуку поруч із цим запитом: спирайся на «пошукові фрази» й формулюй природним питальним реченням. Не бери запитання, на яке вже відповіли вступ чи розділи. Запитання починаються по-різному: зі слова «Як» – щонайбільше одне, решта – «Чи», «Що», «Який», «Скільки», «Коли», «З чим». Відповідь 35-55 слів: перше речення – пряма відповідь (так чи ні, назва, число), далі причина. Зміст бери із «запасних ідей»; нових фактів не додавай.${Bl.careQ ? ` Одне або два запитання, не перші за порядком, – про носіння, зберігання чи догляд: зміст для них бери з «ідей про догляд і носіння». Це те, що читачка шукає вже після вибору.` : ""} Без слів «у статті» й «на фото».
${Bl.closing === "list" ? `- checklist: h2 (4-8 слів, без слова «поради») та items – від чотирьох до шести кроків за «ідеями для завершення», по порядку; ${CLOSE_FORM[(Bl.closeForm ?? 0) % 3]}. Кожен крок – 10-22 слова й містить причину; кроки починаються по-різному, не всі з наказового дієслова.` : `- closing_h2 і closing (90-130 слів): практичний блок за «ідеями для завершення» – конкретні дії по порядку, які читачка зробить перед записом чи покупкою; ${CLOSE_FORM[(Bl.closeForm ?? 0) % 3]} (4-8 слів, без слова «поради»).`}${Bl.outro ? `
- outro: одне-два речення: із чого читачці почати просто зараз – одна дія з причиною. Вступу не переказуй і підсумків не підбивай.` : ""}
- intros – ТРИ різні вступи до цієї статті, кожен на 45-70 слів (три-чотири речення). Пишеш їх ОСТАННІМИ, коли решта статті готова, і ставиш у JSON наприкінці. Редакторка залишить один, тому кожен готовий до друку, і всі три починаються по-різному. Кожен вступ робить три речі. Перша: відповідає на біду читачки з кута статті – прямо називає, що саме виходить не так і від чого, або що вирішує вибір, конкретними словами («холодний білий на теплій шкірі здається сірим», а не «відтінок може не підійти»). Друга: одне речення показує широту сторінки – називає два-три варіанти з цієї статті за видимою ознакою (те, між чим обирають за кутом статті) і каже, чим вони різняться або кому який. Варіанти тут – це види (фасон, форма, довжина, відтінок, фактура), а не окремі фото: «приталена, пряма й на запах», а не «чорна в рубчик і сіра з манжетами»; колір називай лише тоді, коли між кольорами й обирають. Так читачка з пошуку з перших рядків бачить відповідь на весь свій запит, а не на один окремий випадок. Третя: закінчується так, як сказано для цього вступу нижче. Гачок – знання з уже написаного, яке найбільше здивує читачку і прямо стосується того, що обіцяє заголовок h1 після назви теми; у трьох вступах це три різні знання, сказані простішими словами, ніж у розділах. Гачок не про один окремий випадок (одну форму, один фасон, один відтінок): якщо він такий, те саме або наступне речення ставить поруч інші варіанти. Ідею, що веде вбік від заголовка (догляд, білизна, інший декор, техніка), у вступ не бери.
${introFmts.map((f, i) => `  Вступ ${i + 1} – «${INTRO_NAME[f]}»: ${INTRO_FMT[f]}. ${INTRO_END[(introEnd + i) % 3]}.`).join("\n")}
  Для всіх трьох: запит у природній словоформі є в першому реченні, і воно читається гладко, без нагромадження уточнень. У вступі є щонайменше дві конкретні деталі (відтінок, матеріал, форма, довжина, фасон, тижні), а не загальні слова. Вступ читається без зусиль: слова, які читачка вживає сама, жодного фахового терміна (не «лінія усмішки», а «межа між основою та кінчиком»; не «союзка», а «верх туфлі»), речення до двадцяти слів, кожне зрозуміле з першого прочитання. Він говорить про те, що читачка обирає, бачить або носить сама – вигляд, колір, форму, довжину, посадку; техніку роботи майстрині (шари, лампу, інструменти, матеріали) у вступ не бери. Заборонено: присудок «буває» чи «бувають» у першому реченні; звороти «зважайте на», «має значення», «впливають», «важливі також», «нижче», «у цій статті», «розповімо», «зібрали», «ви зможете», «допоможе», «добірка», «знайдете», «на вас чекають», «ви обираєте»; рік; запитання до читачки; побутові сцени («коли ви застібаєте…»); анонс будови статті; порожнє останнє речення на кшталт «так легше визначитися»; порожні твердження «теж різняться», «виглядає по-різному», «інакше» – кажи, чим саме. «Залежить від» – лише з однією названою річчю («залежить від кольору основи»), не з переліком чинників.
${nLinks ? LINK_RULE : ""}
ГОЛОС
${VOICES[voice % VOICES.length].replace(/\{pro\}/g, Lx.pro)}
- Ідеї подано англійською. Це зміст, а не текст: скажи це українською так, як сказала б ${Lx.pro}, не перекладай дослівно. Терміни бери зі словника. Фаховий термін при першій згадці поясни в тому ж реченні трьома-шістьма простими словами або заміни побутовим словом: читачка не знає, що таке «лінія усмішки», «союзка» чи «філірування».
- Жива українська, якою розмовляють, а не переклад. Не вживай: «читається» і «зчитується» про вигляд (кажи «видно», «має вигляд»); «рух» про волосся чи тканину (кажи, що саме волосся робить: спадає, лягає хвилею, не лежить пласко); «температура» про відтінок (кажи «теплий», «холодний»); «глибина бази», «світлота», «об’єм кольору»; «результат» замість назви того, що вийде; «працює з», «працює на»; «прохід» про шар; «предмети» замість назви речі; «на відкритому повітрі» про фарбування; «білизна» про білий колір (кажи «білого кольору», «білішим»); «примірочна», «підворот», «укладка», «облягаючий»; «на вас чекають». Два вищі ступені поспіль не став. Дієприслівник стосується того, хто діє в головній частині речення.
- Підпис під фото (caption) уже перелічує, що на ньому видно. Не переказуй його: називай ті ознаки, яких стосується думка.
- Про видиме на фото – тільки те, що є в картці (card). Знання – тільки з ідей. Власних фактів, цифр, брендів, цін, імен не додавай. Про те, чого на фото не видно, не показано чи не можна розгледіти, не згадуй зовсім.
- Фото в статті – варіанти для вибору, а не приклади помилок. Якщо ідея про помилку, а фото показує саме такий випадок, не називай варіант невдалим: скажи, за якої умови він має добрий вигляд і що для цього зробити.
- Ідея з позначкою [НЕ ЗАВЖДИ: …] правдива як часте спостереження, а не як правило без винятків: подай її зі словом «часто», «здебільшого» чи «у багатьох випадках» і не стверджуй того, що заперечує позначка. Самої позначки в текст не переноси.
- Одна думка звучить один раз на всю статтю (виняток – гачок у вступі: він коротко називає те, що розділ пояснює докладно). Якщо про щось уже сказано вище, далі про це ані слова; summary й таблиця не повторюють одне одного: у summary – правила, у таблиці – варіанти.
- Стверджуй прямо. Зворот «не X, а Y» і слова «може», «зазвичай», «візуально», «акцент» вживай лише там, де без них речення стане неправдою; в одному реченні – не більше одного застереження. Слів «здатен», «здатна», «здатні» не вживай зовсім.
- Пораду давай прямо, дієсловом у наказовому способі, й одразу з причиною. Так закінчується приблизно кожен другий абзац; решта пояснює, як це влаштовано й чому так виглядає, і закінчується на спостереженні чи деталі. Слова «варто» та «слід» – щонайбільше двічі на статтю.
- Звертань до майстрині, перукарки чи продавчині («попросіть», «скажіть», «домовтеся», «уточніть», «погодьте», «замовте») – щонайбільше п’ять на всю статтю разом із кроками й відповідями, і те саме дієслово – не більше двох разів. У решті порад діє сама читачка («оберіть», «залиште», «перевірте», «приміряйте», «порівняйте») або речення просто пояснює, як влаштований варіант і що з нього випливає. У майстрині просять те, що має вийти («щоб кінчик не просвічував», «щоб пасма були тоншими»), а не те, як їй працювати: яким пензлем, скільки шарів і як перемішувати матеріал, вона знає сама. Якщо ідея про те, що робить майстриня, не підставляй «оберіть» чи «залиште» до назви її дії («оберіть ретельне вирівнювання» – так не кажуть): або опиши, як це роблять і що це дає («перед матовим топом поверхню вирівнюють, бо на ній видно кожну нерівність»), або скажи, що читачці перевірити самій після роботи.
- Порада на кшталт «оберіть те, що подобається» чи «залежно від того, що хочете бачити» заборонена: вона нічого не повідомляє. Так само – речення, що закінчується словами «інакше», «по-різному», «інший вигляд» без пояснення, як саме.
- Причину називай по-різному: підрядне «бо …» наприкінці поради – щонайбільше в кожній третій; в інших випадках причина йде окремим реченням перед порадою, після двокрапки або зі словами «тоді», «так», «через це».
- Деталь називай прямо («золотисті заклепки обходять кожен ніготь»), без вказівки «на фото»: слова «на фото» – щонайбільше двічі на статтю.
- Ритм живий: речення помітно різної довжини, і в кожному другому абзаці є коротке, до семи слів. Абзаци мають різну кількість речень – два, три, чотири, п’ять – без сталого малюнка. Кожне речення повідомляє щось конкретне: порожніх підсумків на кшталт «Різниця помітна», «Це відчутно щодня», «Форма визначає малюнок» не пиши. Двічі або тричі на статтю можна поставити запитання, яке читачка ставить собі сама, й одразу на нього відповісти.
${yearOn() ? `- Рік назви в тексті рівно один раз – ${YEAR_POS[yearPos % 3]}, словами «${YEAR_SAY[Math.floor(yearPos / 3) % 3]}» – як рік, на який читачка обирає, у реченні, яке потрібне й без нього; без слова «добірка» й без тверджень про моду й тренди, яких немає у фактах.` : `- Року в тексті не називай: жодного «2027» і жодного «цього року»; без слова «добірка» й без тверджень про моду й тренди, яких немає у фактах.`}
- На «ви», без «я» та «ми». Нічого медичного, жодних оцінок зовнішності. Коротке тире «–». Без окличних знаків.

Зразок щільності думки та ритму (інша тема; слів і побудови не копіюй):
${sample}

Поверни лише JSON: {${[
    Bl.summary ? `"summary":[""]` : "",
    tpl === "ch" ? `"chapters":[{"lead":"","photos":[{"k":1,"text":""}]}]` : FL(tpl) ? `"photos":[{"k":1,"text":""}]${hasGrids ? `,"grids":[{"h2":"","text":""}]` : ""}` : tpl === "pr" ? `"groups":[{"text":""}]` : `"sections":[{"paras":["",""]}]`,
    nNotes ? `"notes":[{"after_k":3,"text":""}]` : "",
    nFacts ? `"facts":[{"id":"f1","text":"","anchor":""}]` : "",
    Bl.table ? `"table":{"h2":"","head":["","",""],"rows":[["","",""]]}` : "",
    Bl.mistakes ? `"mistakes":{"h2":"","items":[""]}` : "",
    `"faq_h2":"","faq":[{"q":"","a":""}]`,
    Bl.closing === "list" ? `"checklist":{"h2":"","items":[""]}` : `"closing_h2":"","closing":""`,
    Bl.outro ? `"outro":""` : "",
    `"intros":["","",""]`,
  ].filter(Boolean).join(",")}} – розділи, групи й фото в тому самому порядку, що в плані.`;

const fixW = (t: string) => t.replace(/(^|[^а-яіїєґА-ЯІЇЄҐ’'])([зЗ])дат(ен|ний|на|не|ні)(?=\s+[а-яіїєґ’']+(?:ти|тися|тись)(?![а-яіїєґ]))/g, (_m: string, pre: string, z: string, end: string) => `${pre}${z === "З" ? (end === "ні" ? "Можуть" : "Може") : end === "ні" ? "можуть" : "може"}`);
const LINK_RE = /\[\[\s*(\d+)\s*\|\s*([^\]|]{2,80}?)\s*\]\]/g;
/** Текст без разметки ссылок: [[3|коротких нігтях]] → коротких нігтях. */
const unlink = (t: any): string => String(t ?? "").replace(/\[\[\s*\d+\s*\|\s*([^\]|]*?)\s*\]\]/g, "$1").replace(/\[\[|\]\]/g, "");
/** Отбор фактов кодом: факт должен быть о теме (слово ключа по основе) и без устаревшего года; не больше двух на статью. */
/* Чем ввести источник факта (29.12.2026): зворот назначается по номеру статьи, чтобы «Як пише …» не повторялось из статьи в статью. */
const FACT_TURNS = ["у … зазначають, що", "за спостереженням …,", "… звертає увагу на те, що", "як пояснюють у …,", "у … це розібрали докладно:", "… радить", "на думку редакції …,", "як пише …,", "у матеріалі … ідеться про те, що", "… нагадує, що"];
function factsOk(facts: any[], key: string): { keep: any[]; cut: string[] } {
  const own = ownStems(key); const keep: any[] = []; const cut: string[] = [];
  for (const f of facts) {
    const c = String(f?.claim ?? ""); const ss = stemsOf(c);
    if ((c.match(/20\d\d/g) ?? []).map(Number).some((y) => y < 2027)) { cut.push(`${f.id}: старый год`); continue; }
    if (!own.some((o) => hasStem(o, ss))) { cut.push(`${f.id}: не о теме`); continue; }
    if (keep.length >= 2) { cut.push(`${f.id}: третий лишний`); continue; }
    keep.push(f);
  }
  return { keep, cut };
}
async function write(job: Job, say: (s: string) => void) {
  const Lx = await load(job.art); const pf = job.planFrom ?? `${job.art}-${job.v}`; const P = read(has(`p3-${pf}.json`) ? `p3-${pf}.json` : `p2-${pf}.json`);
  const Br = loadBrief(P.brief); const tpl: Tpl = P.tpl; const seed = `${job.art}|${job.v}`; const site = job.site ? SITES[job.site] : undefined;
  const Bl: Blocks = blocksV3(seed, P.blocks ?? {}, { ...(site?.blocks ?? {}), ...(job.blocks ?? {}) });
  /* «Коротко» стоит сразу после вступления во всех структурах: судья отмечал это как удобство для пришедших из поиска, а обложку статьи тема сайта и так показывает над текстом */
  Bl.sumPos = "top" as Blocks["sumPos"];
  if (!arr(P.mistakes).length) Bl.mistakes = false;
  /* названия, подписи и alt фото — из шага cap, если он выполнен */
  const capStem = job.cap ?? `c3-${job.art}`; const C: any = has(`${capStem}.json`) ? read(`${capStem}.json`) : null; const cm = new Map<number, any>(arr(C?.photos).map((x: any) => [Number(x.k), x]));
  const ph = (k: number) => { const p = Lx.photos.find((x) => x.k === k)!; const c = cm.get(k); return c ? { ...p, name: String(c.label || p.name), caption: String(c.caption || p.caption), alt: String(c.alt || p.alt), file: String(c.file ?? "") } : { ...p, file: "" }; };
  const withCav = (i: any) => (i ? `${i.claim}${i.caveat ? ` [НЕ ЗАВЖДИ: ${i.caveat}]` : ""}` : "");
  const idea = (id: string) => withCav(Br.ideas.find((i: any) => i.id === id)); const kindOf = (id: string) => String(Br.ideas.find((i: any) => i.id === id)?.kind ?? "");
  const angle = Br.angles.find((x: any) => x.id === P.angle_id) ?? Br.angles[0];
  const sections = P.sections as any[]; const units = sections.flatMap((s) => s.units as any[]);
  const notesPlan = arr(P.notes).slice(0, Bl.notes ?? 2);
  const usedIds = new Set<string>([...sections.flatMap((s) => [...s.lead, ...s.units.flatMap((u: any) => [u.idea, ...arr(u.ideas)])]), ...P.closing, ...arr(P.table), ...arr(P.mistakes), ...notesPlan.map((n: any) => n.idea)].filter(Boolean));
  const U: any = job.track ? loadUsage(P.brief, job.track) : { angles: [], ideas: {}, arts: [] }; const sp = U.spare ?? {};
  const unused = Br.ideas.filter((i: any) => !usedIds.has(i.id) && !["care", "wear"].includes(i.kind)).sort((a: any, b: any) => (sp[a.id] ?? 0) - (sp[b.id] ?? 0) || (U.ideas[a.id] ?? 0) - (U.ideas[b.id] ?? 0));
  /* вступление: вид выбирает код (по теме виды не повторяются, пока есть свободные), «идеи для вступления» — свободные знания угла нужного рода */
  const hasMistake = [...usedIds].some((id) => kindOf(id) === "mistake"); const fmtOk = (f: number) => f !== 3 || hasMistake;
  const fmtFree = [0, 1, 2, 3].filter((x) => !arr(U.intro).includes(x) && fmtOk(x));
  const introAsked: number = job.intro ?? pickOf(fmtFree.length ? fmtFree : [0, 1, 2], `intro|${seed}`);
  const introFmt = fmtOk(introAsked) ? introAsked : 0; const introEnd = hash(`iend|${seed}`) % 3;
  /* вступлений три, разных видов: первое — вид по очереди темы, два других — остальные допустимые виды; лучшее выбирает шаг pick */
  const fmtRest = [0, 1, 2, 3].filter((x) => x !== introFmt && fmtOk(x)); const fmtRot = hash(`ifm|${seed}`) % fmtRest.length;
  const introFmts = [introFmt, ...fmtRest.slice(fmtRot), ...fmtRest.slice(0, fmtRot)].slice(0, 3);
  /* сетки фото в «списке» получают по две идеи на выбор из свободных знаний: текст сетки — не пересказ картинок */
  const nShort = tpl === "fl" ? units.filter((u) => u.form === "short").length : 0; const nGridIdeas = nShort >= 5 ? 4 : nShort ? 2 : 0;
  const gridIdeas = unused.slice(0, nGridIdeas); const spareIdeas = unused.slice(nGridIdeas, nGridIdeas + 10);
  /* уход и носка: в разделы и вступление не идут, но одна-две темы нужны в блоке вопросов (судьи: у версии 2 «ещё несколько практических советов» — хранение, проверка на просвет, обновление цвета) */
  const careIdeas = Br.ideas.filter((i: any) => !usedIds.has(i.id) && ["care", "wear"].includes(i.kind)).sort((a: any, b: any) => (sp[a.id] ?? 0) - (sp[b.id] ?? 0) || (U.ideas[a.id] ?? 0) - (U.ideas[b.id] ?? 0)).slice(0, 3);
  Bl.careQ = careIdeas.length; if (careIdeas.length) Bl.faq = Math.min(6, Bl.faq + 1);
  if (job.track) { const U2: any = loadUsage(P.brief, job.track); U2.spare = U2.spare ?? {}; for (const i of [...gridIdeas, ...spareIdeas, ...careIdeas]) U2.spare[i.id] = (U2.spare[i.id] ?? 0) + 1; U2.intro = [...arr(U2.intro), introFmt]; save(usageFile(P.brief, job.track), U2); }
  /* начало абзаца под фото задаёт код: деталь, думка, ситуація (ситуація — только для знаний о выборе, ошибке, посадке, разговоре с мастером) */
  const SEQ = ["деталь", "думка", "ситуація", "деталь", "думка", "деталь"]; let si = hash(seed) % SEQ.length;
  const startOf = (id: string) => { let s = SEQ[si++ % SEQ.length]; if (s === "ситуація" && !["choice", "mistake", "fit", "ask"].includes(kindOf(id))) s = "деталь"; return s; };
  const pu = (u: any) => { const p = ph(u.ks[0]); return { k: p.k, name: p.name, form: u.form, ...(u.form === "full" ? { words: u.words ?? 65, start: startOf(u.idea), "ідея": idea(u.idea) } : {}), "деталь": u.point, caption: p.caption, card: p.card }; };
  /* список: фото без мысли уходят в одну-две сетки (в версии 3 — с коротким текстом) */
  const fullU = units.filter((u) => u.form === "full"), shortU = units.filter((u) => u.form === "short");
  const grids: number[][] = tpl === "fl" && shortU.length ? (shortU.length >= 5 ? [shortU.slice(0, Math.ceil(shortU.length / 2)).map((u) => u.ks[0]), shortU.slice(Math.ceil(shortU.length / 2)).map((u) => u.ks[0])] : [shortU.map((u) => u.ks[0])]) : [];
  /* главы: два и больше фото без мысли в одной главе уходят в подборку без текста в конце главы */
  const chSplit = (s: any): { txt: any[]; gal: number[] } => { const sh = (s.units as any[]).filter((u) => u.form !== "full"); return sh.length >= 2 ? { txt: (s.units as any[]).filter((u) => u.form === "full"), gal: sh.map((u) => u.ks[0]) } : { txt: s.units as any[], gal: [] }; };
  const pk = (k: number) => ({ k, name: ph(k).name, caption: ph(k).caption, card: ph(k).card });
  const body: any = tpl === "ch" ? { chapters: sections.map((s) => { const c = chSplit(s); return { h2: s.h2, "ідеї розділу": s.lead.map(idea), photos: c.txt.map(pu), ...(c.gal.length ? { gallery: c.gal.map((k) => ph(k).name) } : {}) }; }) }
    : FL(tpl) ? { photos: (EA(tpl) ? units : fullU).map(pu), ...(grids.length ? { grids: grids.map((g, gi) => ({ "назви фото": g.map((k) => ph(k).name), cards: g.map((k) => ph(k).card), "ідеї на вибір": gridIdeas.slice(gi * 2, gi * 2 + 2).map(withCav) })) } : {}) }
    : tpl === "pr" ? { groups: sections.map((s) => ({ h2: s.h2, words: s.units[0].words, "ідеї групи": s.units[0].ideas.map(idea), "деталь": s.units[0].point, photos: s.units[0].ks.map(pk) })) }
    : { sections: sections.map((s) => ({ h2: s.h2, words: s.units[0].words, "ідеї розділу": s.units[0].ideas.map(idea), "деталь": s.units[0].point, photos: s.units[0].ks.map(pk) })) };
  const F = factsOk(arr(P.facts), Lx.key);
  const links = (arr(job.links) as LinkCand[]).slice(0, 10);
  const planOut = { h1: P.h1, ...body, ...(notesPlan.length ? { notes: notesPlan.map((n: any) => ({ after_k: n.after_k, "ідея зауваги": idea(n.idea) })) } : {}), "ідеї для завершення": P.closing.map(idea), ...(Bl.mistakes ? { "ідеї про помилки": P.mistakes.map(idea) } : {}), ...(F.keep.length ? { facts: F.keep.map((f: any) => ({ id: f.id, "джерело": f.who, "зворот": FACT_TURNS[hash(`turn|${seed}|${f.id}`) % FACT_TURNS.length], "факт": f.claim })) } : {}), "пошукові фрази": Lx.phrases, "запасні ідеї": spareIdeas.map(withCav), ...(careIdeas.length ? { "ідеї про догляд і носіння": careIdeas.map(withCav) } : {}), ...(links.length ? { "сусідні статті сайту": links.map((l) => ({ "номер": l.n, "тема": l.topic })) } : {}) };
  const sample = /спідниц|сукн/.test(Lx.key) ? SAMPLES.pants : /штан|джинс/.test(Lx.key) ? SAMPLES.skirt : hash(Lx.key) % 2 ? SAMPLES.pants : SAMPLES.skirt;
  const user = `СЛОВНИК:\n${Br.glossary.map((g: any) => `${g.uk} – ${g.en}`).join("\n")}\n\nПЛАН СТАТТІ:\n${JSON.stringify(planOut, null, 1)}`;
  const model = job.writer ?? TERRA; const yearPos = hash(`year|${seed}`) % 9;
  const voice = job.voice ?? (site ? pickOf(site.voice, `voice|${seed}`) : 0);
  const r = await call(Lx.ctx, model, WRITE_SYS(Lx, angle, tpl, Bl, voice, sample, grids.length > 0, introFmts, links.length, F.keep.length, notesPlan.length, yearPos, introEnd), user, 9000, 0.8);
  const W = r.json; const S = (x: any) => fixRu(fixW(String(x ?? "").trim()));
  /* сборка статьи в общий список блоков */
  const nums = (t: string): string[] => t.match(/\d+/g) ?? [];
  const after: Record<number, any[]> = {};
  for (const n of arr(W.notes).slice(0, notesPlan.length)) { const k = Number(n?.after_k); if (S(n?.text) && Lx.photos.some((p) => p.k === k)) (after[k] ??= []).push({ t: "note", text: S(n.text) }); }
  let fb = 0;
  for (const f of F.keep) { const t = S(arr(W.facts).find((x: any) => x?.id === f.id)?.text); const ok = !!t && nums(t).every((n) => nums(f.claim).includes(n)); if (!ok) fb++; (after[f.k] ??= []).push({ t: "fact", text: ok ? t : f.claim, who: f.who, url: f.url, anchor: ok ? S(arr(W.facts).find((x: any) => x?.id === f.id)?.anchor) : "", box: !ok || hash(`box|${seed}|${f.id}`) % 4 === 0 }); }
  const photo = (k: number) => { const p = ph(k); return { k, url: p.url, credit: p.credit, caption: p.caption, alt: p.alt, name: p.name, ...(p.file ? { file: p.file } : {}) }; };
  const extra = (ks: number[]) => ks.flatMap((k) => { const x = after[k] ?? []; delete after[k]; return x; });
  /* заметки и факты: не больше одной вставки на блок текста; лишние и «бесхозные» переезжают в свободные блоки */
  const slots: number[][] = tpl === "ch" ? sections.flatMap((s) => chSplit(s).txt.map((u: any) => [u.ks[0]])) : FL(tpl) ? (EA(tpl) ? units : fullU).map((u) => [u.ks[0]]) : sections.map((s) => s.units[0].ks as number[]);
  if (slots.length) {
    const bySlot: any[][] = slots.map((ks) => ks.flatMap((k) => after[k] ?? [])); const inSlots = new Set(slots.flat());
    const pool: any[] = Object.keys(after).map(Number).filter((k) => !inSlots.has(k)).flatMap((k) => after[k]);
    for (const b of bySlot) while (b.length > 1) pool.push(b.pop());
    for (const x of pool) { const emptyIdx = bySlot.map((b, i) => (b.length ? -1 : i)).filter((i) => i > 0); const to = emptyIdx.length ? emptyIdx[Math.floor(emptyIdx.length / 2)] : bySlot.reduce((best, b, i) => (b.length < bySlot[best].length ? i : best), bySlot.length - 1); bySlot[to].push(x); }
    for (const k of Object.keys(after)) delete after[Number(k)];
    slots.forEach((ks, i) => { if (bySlot[i].length) after[ks[0]] = bySlot[i]; });
  }
  const introCands: { fmt: number; text: string }[] = (arr(W.intros).length ? arr(W.intros) : [W.intro]).map((t: any, i: number) => ({ fmt: introFmts[i] ?? introFmt, text: unlink(S(typeof t === "string" ? t : t?.text)) })).filter((c: any) => c.text).slice(0, 3);
  const blocks: any[] = [{ t: "p", role: "intro", text: introCands[0]?.text ?? "" }]; let empty = 0;
  const sumBlock = Bl.summary && arr(W.summary).length ? [{ t: "summary", items: arr(W.summary).map(S).filter(Boolean).slice(0, 4) }] : [];
  if (Bl.sumPos !== "after1") blocks.push(...sumBlock);
  const tableBlock = Bl.table && W.table && arr(W.table.rows).length ? [{ t: "h2", text: S(W.table.h2) }, { t: "table", head: arr(W.table.head).map(S), rows: arr(W.table.rows).map((row: any) => arr(row).map(S)) }] : [];
  const nSec = FL(tpl) ? (EA(tpl) ? units : fullU).length : sections.length; const mid = Math.max(1, Math.floor(nSec / 2));
  /* «Коротко» после первого раздела (первое фото ближе к началу), таблица — в середине или в конце */
  const afterSec = (i: number) => { if (i === 0 && Bl.sumPos === "after1") blocks.push(...sumBlock); if (i + 1 === mid && Bl.tablePos !== "end") blocks.push(...tableBlock); };
  const para = (t: string, role = "body") => ({ t: "p", role, text: t });
  if (tpl === "ch") {
    sections.forEach((s, ci) => {
      blocks.push({ t: "h2", text: s.h2 }, para(S(W.chapters?.[ci]?.lead), "lead"));
      const c = chSplit(s);
      for (const u of c.txt) { const k = u.ks[0]; const tx = S(arr(W.chapters?.[ci]?.photos).find((x: any) => Number(x?.k) === k)?.text); if (!tx) empty++; blocks.push({ t: "h3", text: ph(k).name }, { t: "photo", ...photo(k) }, para(tx, u.form === "full" ? "body" : "short"), ...extra([k])); }
      if (c.gal.length) blocks.push({ t: c.gal.length === 2 ? "pair" : "grid", items: c.gal.map(photo) }, ...extra(c.gal));
      afterSec(ci);
    });
  } else if (FL(tpl)) {
    const gridBlock = (gi: number) => { if (!grids[gi]) return []; const g = arr(W.grids)[gi] ?? {}; const tx = S(g.text); if (!tx) empty++; return [{ t: "h2", text: S(g.h2) || "Ще кілька варіантів" }, ...(tx ? [para(tx, "grid")] : []), grids[gi].length === 1 ? { t: "photo", ...photo(grids[gi][0]) } : { t: grids[gi].length === 2 ? "pair" : "grid", items: grids[gi].map(photo) }, ...extra(grids[gi])]; };
    (EA(tpl) ? units : fullU).forEach((u, i) => {
      const k = u.ks[0]; const tx = S(arr(W.photos).find((x: any) => Number(x?.k) === k)?.text); if (!tx) empty++;
      blocks.push({ t: "h2", text: ph(k).name }, { t: "photo", ...photo(k) }, para(tx, u.form === "full" ? "body" : "short"), ...extra([k]));
      afterSec(i); if (i + 1 === mid && grids.length === 2) blocks.push(...gridBlock(0));
    });
    blocks.push(...gridBlock(grids.length === 2 ? 1 : 0));
  } else if (tpl === "pr") {
    sections.forEach((s, gi) => { const u = s.units[0]; const tx = S(arr(W.groups)[gi]?.text); if (!tx) empty++; blocks.push({ t: "h2", text: s.h2 }, u.ks.length === 1 ? { t: "photo", ...photo(u.ks[0]) } : { t: "pair", items: u.ks.map(photo) }, ...tx.split(/\n\s*\n/).map((t: string) => t.trim()).filter(Boolean).map((t: string) => para(t)), ...extra(u.ks)); afterSec(gi); });
  } else {
    sections.forEach((s, gi) => {
      const u = s.units[0]; const ps = arr(arr(W.sections)[gi]?.paras).map(S).filter(Boolean); if (!ps.length) empty++;
      const grid = { t: "grid", items: u.ks.map(photo) };
      /* в первом разделе фото стоят сразу под заголовком: читательница пришла смотреть варианты */
      blocks.push({ t: "h2", text: s.h2 }, ...(gi === 0 ? [grid, ...ps.map((t: string) => para(t))] : [...(ps[0] ? [para(ps[0])] : []), grid, ...ps.slice(1).map((t: string) => para(t))]), ...extra(u.ks));
      afterSec(gi);
    });
  }
  blocks.push(...Object.values(after).flat());
  if (Bl.tablePos === "end") blocks.push(...tableBlock);
  if (Bl.mistakes && W.mistakes && arr(W.mistakes.items).length) blocks.push({ t: "h2", text: S(W.mistakes.h2) }, { t: "list", items: arr(W.mistakes.items).map(S).filter(Boolean) });
  const closeBlock: any[] = Bl.closing === "list" && W.checklist && arr(W.checklist.items).length ? [{ t: "h2", text: S(W.checklist.h2) }, { t: "list", ordered: true, items: arr(W.checklist.items).map(S).filter(Boolean) }] : S(W.closing) ? [{ t: "h2", text: S(W.closing_h2) }, para(S(W.closing), "closing")] : [];
  const faq = arr(W.faq).map((x: any) => ({ q: S(x?.q), a: S(x?.a) })).filter((x: any) => x.q && x.a).slice(0, Math.max(3, Bl.faq));
  const faqBlock: any[] = faq.length ? [{ t: "h2", text: S(W.faq_h2) || ["Питання й відповіді", "Часті запитання", "Що ще запитують"][hash(`faq|${seed}`) % 3] }, { t: "faq", items: faq }] : [];
  /* порядок концовки меняется от статьи к статье: то шаги и вопросы, то вопросы и шаги */
  blocks.push(...(Bl.tail ? [...faqBlock, ...closeBlock] : [...closeBlock, ...faqBlock]));
  if (Bl.outro && S(W.outro)) blocks.push(para(S(W.outro), "outro"));
  /* ссылки: разметка автора остаётся только там, где ей можно стоять; одна на статью-цель и одна на абзац */
  const cand = new Map<number, LinkCand>(links.map((l) => [Number(l.n), l])); const linkLog: any[] = []; const seenT = new Set<number>();
  const fixLinks = (t: any, place: string, allowed: boolean): string => { let inPara = 0; return String(t ?? "").replace(LINK_RE, (_m: string, n: string, a: string) => { const c = cand.get(Number(n)); const anchor = String(a).trim(); const why = !c ? "нет такой статьи в списке" : !allowed ? `место: ${place}` : seenT.has(Number(n)) ? "вторая ссылка на ту же статью" : inPara ? "вторая ссылка в абзаце" : ""; linkLog.push({ n: Number(n), anchor, url: c?.url ?? "", topic: c?.topic ?? "", where: place, ok: !why, why }); if (why) return anchor; seenT.add(Number(n)); inPara++; return `[[${n}|${anchor}]]`; }).replace(/\[\[(?!\d+\|)|(?<!\|[^\]|]{1,80})\]\]/g, ""); };
  for (const b of blocks) {
    if (b.t === "p") b.text = fixLinks(b.text, b.role, ["lead", "body", "short", "closing", "grid"].includes(b.role));
    else if (b.t === "note") b.text = fixLinks(b.text, "note", true);
    else if (b.t === "fact") b.text = fixLinks(b.text, "fact", false);
    else if (b.t === "h2" || b.t === "h3") b.text = fixLinks(b.text, b.t, false);
    else if (b.t === "summary") b.items = b.items.map((x: string) => fixLinks(x, "summary", false));
    else if (b.t === "list") b.items = b.items.map((x: string) => fixLinks(x, "list", true));
    else if (b.t === "table") { b.head = b.head.map((x: string) => fixLinks(x, "table", false)); b.rows = b.rows.map((row: string[]) => row.map((x) => fixLinks(x, "table", false))); }
    else if (b.t === "faq") b.items = b.items.map((x: any) => ({ q: fixLinks(x.q, "faq-q", false), a: fixLinks(x.a, "faq", true) }));
  }
  const textAll = blocks.filter((b) => b.t === "p").map((b) => unlink(b.text)).join(" ");
  const everything = unlink(JSON.stringify(blocks.filter((b) => !["photo", "pair", "grid"].includes(b.t))));
  const capCost = Number(C?.cost ?? 0); const metaOld = arr(Lx.a.steps).filter((s: any) => s?.step === "meta").reduce((n: number, s: any) => n + Number(s?.cost ?? 0), 0);
  const A = { fmt: 2, ver: 3, art: job.art, v: job.v, tpl, key: Lx.key, vertical: Lx.vertical, phrases: Lx.phrases, nPhotos: Lx.photos.length, h1: P.h1, angle_id: P.angle_id, angle: angle.problem, promise: angle.promise, model, voice, adv: "free", site: job.site ?? null, introFmt, introAsked, introEnd, introFmts, introCands, yearPos, blocksCfg: Bl, plan: pf,
    cost: { prep: Lx.prep - metaOld, metaOld, plan: P.cost, check: P.checkCost ?? 0, cap: capCost, write: r.cost, meta: 0, edit: 0, total: Lx.prep - metaOld + P.cost + (P.checkCost ?? 0) + capCost + r.cost },
    brief: P.brief, briefCost: Br.cost, ideas: [...usedIds], sec: r.sec, tin: r.tin, tout: r.tout, links: linkLog, linkCands: links, factsCut: F.cut, blocks };
  save(`a3-${job.art}-${job.v}.json`, A);
  const okLinks = linkLog.filter((x) => x.ok).length;
  say(`текст ${tpl} | ${model} | вступ «${INTRO_NAME[introFmt]}»${introAsked !== introFmt ? " (замена вида)" : ""} | текст $${r.cost.toFixed(4)}, без справки и метатегов $${A.cost.total.toFixed(4)} | ${r.sec} с | слов в абзацах ${wc(textAll)} | пустых ${empty} | обращений к мастеру ${(everything.match(/(?<![а-яіїєґ])(попросіть|домовтеся|скажіть|уточніть|погодьте|замовте)(?![а-яіїєґ])/gi) ?? []).length} | «2027» в тексте ${(everything.match(/2027/g) ?? []).length} | фактов ${F.keep.length} (снято ${F.cut.length}), запасной ${fb} | вопросов ${faq.length} | ссылок ${okLinks}${linkLog.length > okLinks ? ` (снято ${linkLog.length - okLinks})` : ""}`);
}

/* ---------- Названия, подписи и alt фото (шаг cap): один дешёвый вызов на статью ---------- */
const LUNA = "openai/gpt-6-luna-pro";
const CAP_WHAT: Record<string, string> = { nails: "форма й довжина нігтів, кольори, покриття, декор", hairstyles: "що за зачіска, де вона розташована, колір волосся, видимі деталі", haircuts: "довжина, лінія зрізу, чубчик, колір і фактура волосся", "hair-color": "тон, де починається освітлення, довжина й фактура волосся", outfits: "речі, їхні кольори й довжина, взуття" };
const UKT: Record<string, string> = { а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "iu", я: "ia", "'": "", "’": "", "ʼ": "" };
const ukSlug = (s: string) => String(s ?? "").toLowerCase().replace(/зг/g, "zgh").split("").map((c) => UKT[c] ?? c).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const CAP_SYS = (key: string, vertical: string, n: number, maxKey: number) => `Ти – редакторка українського жіночого видання. Для кожного фото статті-добірки за запитом «${key}» напиши три короткі тексти. Спирайся тільки на картку фото (card): пиши лише про те, що видно.

label – назва фото, 3-8 слів: стоїть підзаголовком над фото і стає назвою файлу. Називає саме цей варіант за тим, чим він відрізняється від решти: колір, форма, довжина, деталь, річ у парі. Однина, якщо на фото один варіант («Каскад із чубчиком-шторкою», а не «Каскади…» чи «Образи з…»). Це не запитання й не пошукова фраза на кшталт «з чим носити …» чи «як обрати …». Якщо серед «фраз фото» є така, що чесно описує це фото, побудуй назву довкола її слів. Повний запит «${key}» у природній формі стоїть в одній-двох назвах на всю статтю (не більше ніж у ${maxKey}) – і завжди разом з ознакою, яка вирізняє це фото: сама назва теми без уточнення назвою не буває. В інших назвах тему називає одне її головне слово або вона зрозуміла з решти слів. Назва – граматично правильне словосполучення: «Перламутрові лусочки на мигдалі», а не «лусочки мигдалю»; «Овальні нігті з крапками», а не «овальний манікюр». Усі назви різні й побудовані по-різному. У кожній назві перевір рід і відмінок («широке золоте пасмо», а не «широка золота пасма»). Прийменник «на» – лише там, де так кажуть («на короткі нігті», «на середнє волосся»), а не «на довжині міні». Без року й без оцінних слів («стильний», «розкішний», «ідеальний»).

caption – підпис під фото, одне речення на 12-22 слова: ${CAP_WHAT[vertical] ?? "що саме на фото й чим воно відрізняється"}. Тільки видиме, без порад і оцінок; про те, чого на фото немає чи не видно («взуття за кадром», «обличчя не видно»), не згадуй зовсім. Підписи побудовані по-різному: з тієї самої ознаки (довжина, форма, назва речі) починається щонайбільше третина; решта – з кольору, з деталі чи декору, з прийменника «На…», «У…», «Із…». Одне й те саме дієслово чи зворот («мають», «вкриті», «образ із», «від коренів») – щонайбільше в кожному четвертому підписі. Складних слів із трьох частин через дефіс («молочно-блакитно-білий») не утворюй.

alt – текст замість фото для читання з екрана і для пошуку картинок, 6-13 слів, до 110 знаків, без крапки наприкінці: коротко, що на фото, називним реченням. Без слів «фото», «зображення», «картинка», без року. Приблизно в кожному третьому alt тему названо її головним словом у природній формі, в решті – ні. alt не повторює caption і не починається так само, як сусідні.

Усього фото: ${n}. Поверни лише JSON: {"photos":[{"k":1,"label":"","caption":"","alt":""}]} – для кожного фото, у поданому порядку.`;
async function cap(job: Job, say: (s: string) => void) {
  const stem = job.cap ?? `c3-${job.art}`;
  if (has(`${stem}.json`) && !job.force) { say(`названия, подписи и alt уже есть (${stem})`); return; }
  const Lx = await load(job.art); const n = Lx.photos.length; const maxKey = Math.max(2, Math.round(n * 0.15)); const model = job.capModel ?? LUNA;
  const user = JSON.stringify({ "запит": Lx.key, "пошукові фрази": Lx.phrases, photos: Lx.photos.map((p) => ({ k: p.k, card: p.card, "фрази фото": p.by.slice(0, 3) })) });
  const cl = (v: any) => String(v ?? "").replace(/—/g, "–").replace(/\s+/g, " ").trim();
  // Пустой по смыслу ответ не принимается (28.12.2026: модель вернула 50 токенов за 1,4 с, все 16 фото получили запасные названия
  // «…: варіант N», и статья с ними вышла на сайт). Если название и подпись пришли меньше чем для половины фото — один повтор
  // вызова; если и он пуст — ошибка шага: очередь повторит шаг позже, а статья с запасными подписями на сайт не уйдёт.
  const ask = () => call(Lx.ctx, model, CAP_SYS(Lx.key, Lx.vertical, n, maxKey), user, 500 + n * 160, 0.6);
  const mapOf = (x: any) => new Map<number, any>(arr(x?.json?.photos).map((y: any) => [Number(y?.k), y]));
  const fullOf = (m: Map<number, any>) => Lx.photos.filter((p) => cl(m.get(p.k)?.label) && cl(m.get(p.k)?.caption)).length;
  const need = Math.ceil(n / 2);
  let r = await ask(); let got = mapOf(r); let again = 0;
  if (fullOf(got) < need) {
    again = 1; const r2 = await ask(); const got2 = mapOf(r2); const spent = r.cost + r2.cost, took = r.sec + r2.sec;
    if (fullOf(got2) > fullOf(got)) got = got2;
    r = { ...r2, cost: spent, sec: took };
    if (fullOf(got) < need) throw new Error(`названия и подписи: модель дала ответ только для ${fullOf(got)} фото из ${n} (два вызова подряд)`);
  }
  const seen = new Set<string>(); let fbL = 0, fbC = 0, fbA = 0;
  const photos = Lx.photos.map((p) => {
    const g = got.get(p.k) ?? {}; const fb: string[] = [];
    let label = cl(g.label).replace(/[.!]+$/, ""); const lw = wc(label);
    const bare = hasFullKey(label, Lx.key) && stemsOf(label).length <= stemsOf(Lx.key).length;
    if (!(lw >= 2 && lw <= 10 && label.length <= 80 && !bare && !/[?]/.test(label) && !/^(з чим|як |чи )/i.test(label) && !/20\d\d/.test(label) && !seen.has(label.toLowerCase()))) { fb.push("label"); fbL++; label = bare ? `${label}: ${wordsOf(cl(g.alt)).slice(-4).join(" ")}` : p.name || capLabelFb(label, cl(g.alt), cl(g.caption), p, Lx.key, seen); }
    seen.add(label.toLowerCase()); label = label.charAt(0).toUpperCase() + label.slice(1);
    let caption = cl(g.caption); const UNSEEN = /не видно|за кадром|не потрапил|не показан|поза кадром/i;
    if (UNSEEN.test(caption)) caption = caption.split(/;\s*|,\s+а\s+/).filter((x: string) => !UNSEEN.test(x)).join("; ").replace(/[;,]\s*$/, "");
    const cw = wc(caption);
    if (!(cw >= 8 && cw <= 28)) { fb.push("caption"); fbC++; caption = p.caption || capCaptionFb(caption, cl(g.alt), label); } else if (!/[.…]$/.test(caption)) caption += ".";
    let alt = cl(g.alt).replace(/[.]+$/, ""); const aw = wc(alt);
    if (!(aw >= 4 && aw <= 16 && alt.length <= 125 && !/^(фото|зображення|картинка)/i.test(alt) && !/20\d\d/.test(alt) && alt.toLowerCase() !== caption.toLowerCase().replace(/[.]+$/, ""))) { fb.push("alt"); fbA++; alt = p.alt || capAltFb(alt, label); }
    return { k: p.k, label, caption, alt, file: `${ukSlug(label).slice(0, 70).replace(/-+$/, "")}-${hash(p.url).toString(16).slice(0, 6)}.jpg`, old: { name: p.name, caption: p.caption, alt: p.alt }, fb };
  });
  const keyIn = (t: string) => hasFullKey(t, Lx.key); const cnt = (f: (x: any) => boolean) => photos.filter(f).length;
  const lens = photos.map((x) => x.alt.length).sort((a, b) => a - b);
  const stats = { n, labelKey: cnt((x) => keyIn(x.label)), labelKeyOld: cnt((x) => keyIn(x.old.name)), altKey: cnt((x) => keyIn(x.alt)), altKeyOld: cnt((x) => keyIn(x.old.alt)), altLen: [lens[0], lens[Math.floor(lens.length / 2)], lens[lens.length - 1]], fb: { label: fbL, caption: fbC, alt: fbA } };
  save(`${stem}.json`, { art: job.art, key: Lx.key, vertical: Lx.vertical, model, cost: r.cost, sec: r.sec, photos, stats });
  say(`названия, подписи и alt: ${n} фото | ${model} $${r.cost.toFixed(4)} ${r.sec} с | ключ целиком в названиях ${stats.labelKey} (было ${stats.labelKeyOld}), в alt ${stats.altKey} (было ${stats.altKeyOld}) | alt ${stats.altLen.join("/")} зн. | запасных: названий ${fbL}, подписей ${fbC}, alt ${fbA}${again ? " | первый ответ был пустой, вызов повторён" : ""}`);
}

/* ---------- Метатеги: SEO (title, description) для поиска и карточка (og) для Discover и соцсетей ---------- */
const META_BAD = /(?<![а-яіїєґ])шок|не повірите|неймовірн|сенсац|вибух|лікує|лікуван|зміцню|оздоров|схудн|стрункіш|молодит|молодш|омолодж|приховує недолік|недолік\S* фігур|ідеальн|найкращ|бездоганн|100\s*%|гарантован|секрет|ось чому|здивуєт|один прийом|!|\?{2,}|[A-ZА-ЯІЇЄҐ]{5,}|…|\.\.\./;
const SEO_FORMS = (cap: string, form: string) => [
  `«${cap} 2027: ${form} і {одна конкретна користь зі статті, 2-4 слова}»`,
  `«${cap} 2027: {за чим обирати, 2-4 слова} – ${form}»`,
  `«${cap}: ${form} 2027 {для кого чи під що, 2-4 слова}»`,
  `«${cap} 2027 – ${form}: {дві ознаки, за якими різняться варіанти}»`,
  `«${cap} {коротке уточнення з кута, 2-3 слова, що продовжує запит без розділового знака: «за формою нігтів», «для різної довжини»}: ${form} 2027» – в усьому заголовку одна двокрапка`,
];
const SEO_FORMS_THING = (cap: string, form: string) => [
  `«${cap}: з чим носити у 2027 – ${form}»; якщо лишається місце, додай два-три слова про те, за чим різняться образи («за довжиною», «і посадка»)`,
  `«${cap} 2027: з чим носити – ${form} {хвіст 2-3 слова: за чим різняться образи або що ще є в статті – «за довжиною», «і посадка», «і догляд»}»`,
  `«${cap}: з чим носити у 2027 році, ${form} {хвіст 2-3 слова: за чим різняться образи або що ще є в статті – «за кроєм», «і пропорції», «і взуття»}»`,
]; /* хвост SEO-заголовка темы-вещи (28.12.2026): после числа образов годится «і …», «за …», «із різним …», «на щодень»; хвост, который называет одну вещь в паре или один случай («зі штанами», «для офісу», «на свято»), сужает обещание — фото подобраны под тему целиком */ const seoTailBad = (tail: string): boolean => { const x = tail.replace(/^[\s,–:]+/, "").trim().toLowerCase(); return !!x && !/^(і|й|та|за)\s/.test(x) && !/^на (щодень|кожен день)$/.test(x) && !/^(з|із|зі)\s+різн/.test(x); };
const OG_FORMS = (form: string) => [
  `тема, двокрапка й одне конкретне правило зі статті – що з чим поєднується або що що дає; кількість («${form}») – наприкінці через тире`,
  `кількість («${form}») і тема в родовому відмінку, двокрапка, далі два-три найбільш різні варіанти зі статті, названі за видимою ознакою (через кому або «від … до …»)`,
  `кількість («${form}») і тема, далі – для кого або на яку форму, довжину чи нагоду ці варіанти (з кута статті) і одна видима деталь, яку читачка впізнає без пояснень`,
  `тема з уточненням із кута (для кого, на яку довжину чи форму, під що), двокрапка, кількість («${form}») і що саме читачка зможе перевірити чи зробити`,
  `тема й кількість («${form}»), двокрапка, далі – за якою однією ознакою варіанти різняться і що від неї залежить`,
];
const META_SYS = (key: string, form: string, seoRule: string, ogRule: string, thing: boolean) => `Ти – SEO-редакторка й редакторка соцмереж українського жіночого видання. Перед тобою готова стаття-добірка: заголовок, кут, вступ, головні правила й підзаголовки. Напиши метадані. Усе – природною українською, коротке тире «–», без окличних знаків, без трьох крапок, без слів великими літерами.
Чесність понад усе: жодної обіцянки чи факту, якого немає в статті; нічого медичного; жодних оцінок зовнішності; без «найкращі», «ідеальні», «секрет», «ось чому», «ви здивуєтеся». Кількість у статті – рівно ${form}: іншого числа ніде не пиши. Прості слова: без фахових термінів, які читачка не зрозуміє без пояснення, і без слів «підворот», «укладка», «примірочна», «лук», «аутфіт», «база» про колір волосся.

1) seo_title – заголовок для пошуку Google, 48-60 знаків із пробілами. Будова: ${seoRule}. Запит «${key}» стоїть першим, дослівно, з великої літери; ${yearOn() ? "«2027» – рівно один раз" : "року немає ні в цьому заголовку, ні в жодному іншому полі"}. Спокійно, без гачків. Не повторює h1 слово в слово. Якщо не вміщується, скорочуй хвіст, а не запит.${thing ? " Хвіст після кількості не називає одну річ у парі («зі штанами», «із джинсами») і не одну нагоду («для офісу», «на свято»): образи в статті – з різними речами й на різні випадки." : ""}
2) seo_desc – опис для пошуку, 135-155 знаків. Перше речення – конкретна відповідь або правило зі статті: назви саму річ (форму, довжину, відтінок, тканину, дію), а не «корисні поради»; запит «${key}» у природній формі є в першому реченні${thing ? ", і з нього зрозуміло, з чим цю річ носити або поєднувати (звичайним реченням, без вставленої фрази «з чим носити:»)" : ""}. Друге речення – що всередині: кількість (${form}) і практичний блок (таблиця, кроки, запитання). Не починається тими самими словами, що seo_title. Без «у добірці», «підказки допоможуть», «дізнайтеся», «читайте», «у нашій статті».
3) og_title – заголовок картки для стрічки Google Discover і соцмереж, 60-90 знаків. Будова: ${ogRule}. Це ТВЕРДЖЕННЯ, не запитання. Із самого заголовка зрозуміло, що всередині: названо тему її словами – не вужче, ніж у h1 (якщо правило стосується одного варіанту, з заголовка видно, що варіантів багато), – і щонайменше дві конкретні речі зі статті (форму, відтінок, довжину, матеріал, деталь або дію), зрозумілі без фахових знань. Суті не приховуй і не перебільшуй. Заголовок звучить так, як його сказала б жива редакторка: спершу про що сторінка, потім подробиці; фахових слів («межа», «лінія усмішки», «основа», «фактура») на початку не став. Без присудків «бувають», «можуть бути», «впливають», «залежить»: назви, що саме що дає або з чим поєднується. Не закінчуй загальним хвостом на кшталт «і за чим обрати свій», «як обрати свою», «на будь-який смак». Інша побудова й інший початок, ніж у seo_title.
4) og_desc – опис картки, 95-140 знаків: одне-два речення звичайною розмовною мовою про те, що всередині: які саме варіанти читачка побачить (два-три, названі за видимою ознакою, яких немає в og_title) і яку одну практичну річ зрозуміє. Опис зрозумілий сам собою, без заголовка й без статті: це не вирвана зі статті інструкція («перевірте, чи…», «шукайте вузьке місце ноги») і не перелік термінів. Твердження, без запитань; og_title не переказує.
5) x_title – для картки X (Twitter), 45-70 знаків: розмовно, як підпис до допису, твердження з назвою теми; інші слова, ніж у двох попередніх заголовках.
6) x_desc – 80-125 знаків: що всередині, одним реченням.
Тільки JSON: {"seo_title":"","seo_desc":"","og_title":"","og_desc":"","x_title":"","x_desc":""}`;
const META_FIELDS = ["seo_title", "seo_desc", "og_title", "og_desc", "x_title", "x_desc"];
async function meta(job: Job, say: (s: string) => void) {
  const file = `${job.from ?? `a3-${job.art}-${job.v}`}.json`; const A = read(file); const Lx = await load(job.art);
  const n = Number(A.nPhotos); const thing = isThing(Lx.vertical, Lx.key); const h1Noun = String(A.h1).match(new RegExp(`(?<!\\d)${n}\\s+([а-яіїєґ’']{4,})`, "i"))?.[1]; const form = !thing && h1Noun && !/^фото/i.test(h1Noun) && !(/^образ/i.test(Lx.key) && /^образ/i.test(h1Noun)) ? `${n} ${h1Noun.toLowerCase()}` : nForm(Lx.vertical, n, Lx.key); const cap = Lx.key.charAt(0).toUpperCase() + Lx.key.slice(1); const seed = `${job.art}|${job.v}`;
  const sf = (thing ? SEO_FORMS_THING(cap, form) : SEO_FORMS(cap, form)).map((x) => (yearOn() ? x : noYear(x))); const of = OG_FORMS(form);
  const Um: any = job.track && A.brief ? loadUsage(A.brief, job.track) : {}; const freeOf = (len: number, used: any) => { const f = Array.from({ length: len }, (_x, i) => i).filter((i) => !arr(used).includes(i)); return f.length ? f : Array.from({ length: len }, (_x, i) => i); };
  const seoForm = job.seoForm != null ? job.seoForm % sf.length : pickOf(freeOf(sf.length, Um.seo), `seo|${seed}`); const ogForm = job.ogForm != null ? job.ogForm % of.length : pickOf(freeOf(of.length, Um.og), `og|${seed}`);
  if (job.track && A.brief) { const U2: any = loadUsage(A.brief, job.track); U2.seo = [...arr(U2.seo), seoForm]; U2.og = [...arr(U2.og), ogForm]; save(usageFile(A.brief, job.track), U2); }
  const B = A.blocks as any[]; const intro = unlink(B.find((b) => b.t === "p" && b.role === "intro")?.text).replace(/\s+/g, " ").trim();
  const sum = arr(B.find((b) => b.t === "summary")?.items).map(unlink); const h2 = B.filter((b) => b.t === "h2").map((b) => unlink(b.text)); const faqQ = arr(B.find((b) => b.t === "faq")?.items).map((x: any) => unlink(x.q));
  const user = `Головний запит: ${Lx.key}\nЗаголовок статті (h1): ${A.h1}\nКут статті: ${A.angle}\nПісля статті читачка вміє: ${A.promise ?? ""}\nВступ: ${intro}${sum.length ? `\nГоловні правила зі статті:\n${sum.map((x: string) => `- ${x}`).join("\n")}` : ""}\nПідзаголовки:\n${h2.map((x, i) => `${i + 1}. ${x}`).join("\n")}${faqQ.length ? `\nЗапитання, на які відповідає стаття:\n${faqQ.map((x: string) => `- ${x}`).join("\n")}` : ""}`;
  const model = job.metaModel ?? LUNA; const sys = META_SYS(Lx.key, form, sf[seoForm], of[ogForm], thing);
  const cl = (v: any) => String(v ?? "").replace(/—/g, "–").replace(/\s+/g, " ").replace(/^[«"“]+|[»"”]+$/g, "").trim();
  const own = ownStems(Lx.key); const topicIn = (t: string) => { const ss = stemsOf(t); return own.some((o) => hasStem(o, ss)); };
  const badNum = (s: string) => [...s.matchAll(/(?<![\d.,])\d{1,3}(?![\d.,])/g)].some((m) => Number(m[0]) >= 5 && Number(m[0]) <= 60 && Number(m[0]) !== n);
  const hasN = (s: string) => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(s); const firstN = (s: string, k: number) => wordsOf(s).slice(0, k).join(" ").toLowerCase(); const kw = wordsOf(Lx.key).length;
  const check = (j: Record<string, string>, soft = false): Record<string, string[]> => {
    const v: Record<string, string[]> = {}; const add = (f: string, m: string) => { (v[f] ??= []).push(m); };
    const st = j.seo_title, sd = j.seo_desc, ot = j.og_title, od = j.og_desc, xt = j.x_title, xd = j.x_desc;
    if (st.length < 40 || st.length > 62) add("seo_title", `довжина ${st.length}, треба 48-60`);
    if (!st.toLowerCase().startsWith(Lx.key.toLowerCase())) add("seo_title", "запит не стоїть першим дослівно");
    if (yearOn()) { if ((st.match(/2027/g) ?? []).length !== 1) add("seo_title", "«2027» має бути рівно один раз"); }
    else for (const [f, t] of [["seo_title", st], ["seo_desc", sd], ["og_title", ot], ["og_desc", od], ["x_title", xt], ["x_desc", xd]] as [string, string][]) if (/20\d\d/.test(String(t ?? ""))) add(f, "рік у цьому полі не потрібен");
    if (!hasN(st)) add("seo_title", `немає кількості ${form}`);
    if (st.toLowerCase() === String(A.h1).toLowerCase()) add("seo_title", "повторює h1 слово в слово");
    if ((st.match(/:/g) ?? []).length > 1) add("seo_title", "дві двокрапки: залиш одну");
    if (/^(різні|різноманітні) варіанти/i.test(ot)) add("og_title", "порожній початок «різні варіанти»: почни з теми або кількості");
    if (thing && !(st.toLowerCase().startsWith(`${Lx.key.toLowerCase()}: з чим носити`) || st.toLowerCase().startsWith(`${Lx.key.toLowerCase()} 2027: з чим носити`))) add("seo_title", "після запиту має стояти двокрапка і слова «з чим носити»: «Запит: з чим носити …» або «Запит 2027: з чим носити …»"); if (thing && seoTailBad(st.split(form)[1] ?? "")) add("seo_title", "хвіст після кількості називає одну річ у парі або одну нагоду, а образи в статті різні: напиши, за чим вони різняться («за довжиною», «і посадка»), або прибери хвіст");
    if (sd.length < 120 || sd.length > 160) add("seo_desc", `довжина ${sd.length}, треба 135-155`);
    if (!(soft ? topicIn(sd) : hasFullKey(sd, Lx.key))) add("seo_desc", `немає запиту «${Lx.key}» у природній формі`);
    if (firstN(sd, kw + 2) === firstN(st, kw + 2)) add("seo_desc", "починається тими самими словами, що seo_title");
    if (/у добірці|підказки допоможуть|дізнайтеся|читайте|у нашій статті/i.test(sd)) add("seo_desc", "заборонений зворот");
    if (ot.length < 55 || ot.length > 95) add("og_title", `довжина ${ot.length}, треба 60-90`);
    if (/\?/.test(ot)) add("og_title", "це запитання, а треба твердження");
    if (!topicIn(ot)) add("og_title", "тему не названо її словом");
    if (!hasN(ot)) add("og_title", `немає кількості ${form}`);
    if (firstN(ot, kw + 2) === firstN(st, kw + 2)) add("og_title", "початок такий самий, як у seo_title");
    if (/обрати (свій|свою|своє|свої)\s*$/i.test(ot)) add("og_title", "загальний хвіст «обрати свій»");
    if (od.length < 85 || od.length > 160) add("og_desc", `довжина ${od.length}, треба 95-140`);
    if (/\?/.test(od)) add("og_desc", "запитання");
    if (xt.length < 35 || xt.length > 72) add("x_title", `довжина ${xt.length}, треба 45-70`);
    if (/\?/.test(xt)) add("x_title", "запитання");
    if (xd.length < 70 || xd.length > 130) add("x_desc", `довжина ${xd.length}, треба 80-125`);
    for (const f of META_FIELDS) { const bad = j[f].match(META_BAD)?.[0]; if (bad) add(f, `заборонене: «${bad}»`); if (badNum(j[f])) add(f, `число, якого немає в статті (у статті рівно ${form})`); }
    return v;
  };
  const norm = (x: any): Record<string, string> => Object.fromEntries(META_FIELDS.map((f) => [f, cl(x?.[f])]));
  let cost = 0, sec = 0; const r1 = await call(Lx.ctx, model, sys, user, 900, 0.6); cost += r1.cost; sec += r1.sec;
  let J = norm(r1.json); let V = check(J); const firstBad = Object.keys(V); let retried = 0;
  /* до двух повторных попыток с перечнем нарушений: исправляются только названные поля */
  for (let t = 0; t < 2 && Object.keys(V).length; t++) {
    retried++; const bad = Object.keys(V);
    try {
      const r2 = await call(Lx.ctx, model, sys, `${user}\n\nТвоя попередня відповідь:\n${JSON.stringify(J)}\n\nПорушення, які треба виправити (інші поля поверни без змін; довжину рахуй у знаках із пробілами):\n${bad.map((f) => `- ${f} (зараз ${J[f].length} знаків): ${V[f].join("; ")}`).join("\n")}`, 900, 0.4); cost += r2.cost; sec += r2.sec;
      const J2 = norm(r2.json); const V2 = check(J2);
      for (const f of bad) if (J2[f] && (V2[f]?.length ?? 0) < V[f].length) J[f] = J2[f];
      V = check(J);
    } catch (e: any) { cost += e?.spent ?? 0; }
  }
  /* что не прошло и со второй попытки: мягкая проверка описания, затем запасной вариант кодом из заголовка и вступления */
  if (V.seo_desc?.length === 1 && /немає запиту/.test(V.seo_desc[0]) && !check(J, true).seo_desc) delete V.seo_desc;
  /* запасные тексты — только из целых предложений; если ни одно не помещается, берётся заголовок статьи */
  const whole = (s: string, max: number) => { let o = ""; for (const x of s.split(/(?<=[.!?])\s+/)) { if ((o ? o.length + 1 : 0) + x.length > max) break; o = o ? `${o} ${x}` : x; } return o || (String(A.h1).length <= max ? `${A.h1}.` : `${cap}: ${form}.`); };
  const tailFb = (() => { const t = String(A.h1).split(/[:–]/).map((x: string) => x.trim()).filter((x: string) => x && !x.toLowerCase().startsWith(Lx.key.toLowerCase()) && !/\d/.test(x))[0] ?? ""; return t && (yearOn() ? `${cap} 2027: ${form} – ${t}` : `${cap}: ${form} – ${t}`).length <= 60 ? ` – ${t}` : ""; })();
  const fbv: Record<string, string> = {
    seo_title: ((s: string) => (yearOn() ? s : noYear(s)))(thing ? `${cap}: з чим носити у 2027 – ${form}` : `${cap} 2027: ${form}${tailFb}`), seo_desc: `${whole(intro, 150 - form.length - 14)} Усередині – ${form}.`,
    og_title: String(A.h1).length <= 95 ? String(A.h1) : `${cap}${yearOn() ? " у 2027" : ""}: ${form}`, og_desc: whole(intro, 140), x_title: whole(String(A.h1), 70), x_desc: whole(intro, 125),
  };
  const fallback = Object.keys(V); for (const f of fallback) J[f] = fbv[f];
  A.meta = { seoTitle: J.seo_title, seoDesc: J.seo_desc, ogTitle: J.og_title, ogDesc: J.og_desc, xTitle: J.x_title, xDesc: J.x_desc, seoForm, ogForm, thing, model, cost, sec, firstBad, retried, fallback, why: V };
  A.cost.meta = cost; A.cost.total = Number(A.cost.total ?? 0) - Number(A.cost.metaDone ?? 0) + cost; A.cost.metaDone = cost;
  save(file, A);
  say(`метатеги | ${model} $${cost.toFixed(4)} ${sec} с | SEO-заголовок ${J.seo_title.length} зн. (вид ${seoForm}), описание ${J.seo_desc.length}, карточка ${J.og_title.length} (вид ${ogForm}) | с первого раза не прошли: ${firstBad.length ? firstBad.join(", ") : "нет"}${fallback.length ? ` | запасной вариант кодом: ${fallback.join(", ")}` : ""} | статья с метатегами $${A.cost.total.toFixed(4)}`);
}

/* ---------- Вычитка языка (шаг edit): редактор возвращает список точечных замен, код вносит только однозначные ---------- */
const EDIT_SYS = `Ти – літературна редакторка українського жіночого видання, носійка мови. Перед тобою текст статті, написаний авторкою, яка часом думає англійською. Знайди фрагменти, що звучать не по-українськи або незрозуміло: кальки з англійської та російської («читається» про вигляд, «рух» про волосся, «температура» про відтінок, «працює з», «результат» замість назви), русизми («примірочна», «підворот», «укладка», «облягаючий», «резинка»), дієприслівник із чужим підметом, два вищі ступені поспіль, слово в невластивому значенні, незграбний порядок слів, фаховий термін без пояснення, речення, яке нічого не повідомляє.
Для кожного дай точну заміну з тим самим змістом – так, як майстриня сказала б клієнтці. Фактів, чисел і порад не змінюй, нічого не додавай. Заміна називає той самий предмет, те саме місце й ту саму дію, що й фрагмент, і не повторює слів, які вже стоять поруч. Не чіпай того, що звучить природно, і позначок у подвійних квадратних дужках. Рядки, що починаються з «## », – заголовки розділів: у них виправляй лише мовну помилку чи незграбний зворот, слова теми залишай.
Поверни лише JSON: {"fixes":[{"from":"фрагмент із тексту дослівно, 3-14 слів","to":"заміна","why":"2-5 слів"}]} – зазвичай у такому тексті 10-20 таких місць: пройди його до кінця, абзац за абзацом, і не зупиняйся після перших знахідок. Не більше 25 виправлень.`;
async function edit(job: Job, say: (s: string) => void) {
  const src = job.from ?? `a3-${job.art}-${job.v}`; const A = read(`${src}.json`); const Lx = await load(job.art); const model = job.editModel ?? LUNA;
  const refs: { get: () => string; set: (s: string) => void; head?: boolean }[] = [];
  const photoNames = new Set<string>((A.blocks as any[]).flatMap((b) => (b.t === "photo" ? [b.name] : b.t === "pair" || b.t === "grid" ? arr(b.items).map((x: any) => x.name) : [])).map((x: any) => String(x ?? "").trim()));
  for (const b of A.blocks as any[]) {
    if ((b.t === "p" && b.role !== "intro") || b.t === "note") refs.push({ get: () => b.text, set: (s) => { b.text = s; } });
    else if ((b.t === "h2" || b.t === "h3") && !photoNames.has(String(b.text).trim())) refs.push({ get: () => b.text, set: (s) => { b.text = s; }, head: true });
    else if (b.t === "summary" || b.t === "list") (b.items as string[]).forEach((_x, i) => refs.push({ get: () => b.items[i], set: (s) => { b.items[i] = s; } }));
    else if (b.t === "faq") for (const x of b.items as any[]) { refs.push({ get: () => x.q, set: (s) => { x.q = s; } }); refs.push({ get: () => x.a, set: (s) => { x.a = s; } }); }
    else if (b.t === "table") (b.rows as string[][]).forEach((row, ri) => row.forEach((_c, ci) => refs.push({ get: () => b.rows[ri][ci], set: (s) => { b.rows[ri][ci] = s; } })));
  }
  const text = refs.map((x) => (x.head ? `## ${x.get()}` : x.get())).filter(Boolean).join("\n\n");
  const r = await call(Lx.ctx, model, EDIT_SYS, `Тема статті: ${Lx.key}\n\nТЕКСТ:\n${text}`, 2600, 0.2);
  const digits = (s: string) => (s.match(/\d+/g) ?? []).join(","); const fixes: any[] = []; let done = 0;
  for (const f of arr(r.json?.fixes).slice(0, 30)) {
    const from = String(f?.from ?? "").replace(/^#+\s*/, "").trim(), to = fixRu(String(f?.to ?? "").replace(/^#+\s*/, "").trim()); const row: any = { from, to, why: String(f?.why ?? ""), ok: false, skip: "" };
    const hits = refs.filter((x) => x.get().includes(from));
    if (!from || !to || from === to) row.skip = "пусто";
    else if (/[[\]|]/.test(from + to)) row.skip = "задета разметка ссылки";
    else if (to.length < from.length * 0.4 || to.length > from.length * 2.2) row.skip = "слишком другая длина";
    else if (digits(from) !== digits(to)) row.skip = "изменены числа";
    else if (/(?:іше|іший|іша|іші)\s+(?:менше|більше)(?![а-яіїєґ])/i.test(to)) row.skip = "два сравнения подряд";
    else if (hits.length !== 1 || hits[0].get().split(from).length !== 2) row.skip = hits.length ? "встречается не один раз" : "фрагмент не найден";
    else if (hits[0].head && ownStems(Lx.key).filter((k) => hasStem(k, stemsOf(hits[0].get()))).length > ownStems(Lx.key).filter((k) => hasStem(k, stemsOf(hits[0].get().replace(from, to)))).length) row.skip = "из заголовка пропало слово темы";
    else { hits[0].set(hits[0].get().replace(from, to)); row.ok = true; done++; }
    fixes.push(row);
  }
  A.edit = { model, cost: r.cost, sec: r.sec, fixes, done }; A.cost.edit = r.cost; A.cost.total = Number(A.cost.total ?? 0) + r.cost; const tag = job.tag ?? "e"; A.v = `${A.v}${tag}`;
  save(`${src}${tag}.json`, A);
  say(`вычитка языка | ${model} $${r.cost.toFixed(4)} ${r.sec} с | замен предложено ${fixes.length}, внесено ${done} | статья с вычиткой $${A.cost.total.toFixed(4)}`);
}

/* ---------- Частые русизмы: замена кодом (бесплатно), до редактора ---------- */
const RU_FIX: [RegExp, string][] = [
  [/(?<![а-яіїєґ])резинк(?=[аиуоі])/gi, "гумк"], [/(?<![а-яіїєґ])резинц(?=і)/gi, "гумц"], [/(?<![а-яіїєґ])резинок(?![а-яіїєґ])/gi, "гумок"],
  [/(?<![а-яіїєґ])облягаюч(?=[иаеіоу])/gi, "обтисл"],
  [/(?<![а-яіїєґ])примірочн(?=[аіоу])/gi, "примірювальн"],
  [/(?<![а-яіїєґ])підвернут(?=[иаеіоу])/gi, "підкочен"],
  [/(?<![а-яіїєґ])нарядніш(?=[иаеіоу])/gi, "ошатніш"],
];
/** Сохраняет заглавную первую букву слова при замене. */
const fixRu = (t: string): string => RU_FIX.reduce((s, [re, to]) => s.replace(re, (m: string) => (m[0] === m[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to)), String(t ?? ""));

/* ---------- Отбор вступления (шаг pick): автор пишет три вступления, код отсеивает нарушения, дешёвая модель выбирает лучшее ---------- */
const INTRO_BAN = /(?<![а-яіїєґ])(залежить від (?:багатьох|кількох|низки|різних)|(?:теж|також) різняться|по-різному|зважайте на|має значення|впливають|важливі також|нижче\s+(?:ми|у статті|в статті|розглянемо|покажемо|зібрано|наведено|йдеться)|у цій статті|розповімо|зібрали|ви зможете|допоможе|добірк|знайдете|на вас чекають|ви обираєте|2027)/i;
const PICK_SYS = (key: string) => `You are a senior editor of a Ukrainian women's online magazine who answers for traffic from Google Search and from the Google Discover feed. Below are the headline of a photo article for the query «${key}», what the article promises, and several candidate opening paragraphs written for it.
Pick the opening that is best on all of these together:
1) promise – it delivers on what the headline promises after the topic name (the angle), not on a side detail;
2) hook – its first sentence says something specific and new that a reader of the feed has not heard ten times; no general statement, no list of "factors";
3) search – a visitor from Google Search sees at once that the page answers the query: the topic is named in the first sentence and the paragraph tells what the choice turns on;
4) concrete – it names the concrete outcomes the reader fears or wants (which shade turns grey or yellow, which cut adds width, what exactly goes wrong) instead of saying that options «differ» or «look different»;
5) language – natural, plain Ukrainian: no calques, no stiff or tautological wording, every sentence clear on first reading. A first sentence in which it is unclear what determines what («Молочний манікюр визначає щільність кольору» instead of «У молочному манікюрі все вирішує щільність кольору») is a language error. An opening that points at single photos («між чорною сукнею в рубчик і сірою з манжетами») instead of naming kinds of the thing is weaker on search.
An opening with an awkward or unclear sentence loses to a clean one. Return only JSON: {"best":1,"second":2,"scores":[{"n":1,"promise":0,"hook":0,"search":0,"concrete":0,"lang":0}],"why":"one English sentence"} – scores from 1 to 5 for every candidate.`;
async function pick(job: Job, say: (s: string) => void) {
  const file = `${job.from ?? `a3-${job.art}-${job.v}`}.json`; const A = read(file); const Lx = await load(job.art);
  const cands: { fmt: number; text: string }[] = arr(A.introCands).filter((c: any) => c?.text);
  if (cands.length < 2) { say(`вступление: вариантов ${cands.length}, выбирать не из чего`); return; }
  const first = (t: string) => unlink(t).split(/(?<=[.!?])\s+/)[0] ?? ""; const own = ownStems(Lx.key);
  /* жёсткие проверки кодом: тема в первом предложении, без запрещённых оборотов и вопросов, длина */
  const flags = cands.map((c) => { const t = unlink(c.text); const bad: string[] = []; const w = wc(t);
    if (!own.some((s) => hasStem(s, stemsOf(first(t))))) bad.push("нет темы в первом предложении");
    const ban = t.match(INTRO_BAN)?.[0]; if (ban) bad.push(`запрещённое: «${ban}»`);
    if (/\?/.test(t)) bad.push("вопрос"); if (w < 38 || w > 80) bad.push(`длина ${w} слов`);
    return bad; });
  const okIdx = cands.map((_c, i) => i).filter((i) => !flags[i].length); const pool = okIdx.length ? okIdx : cands.map((_c, i) => i);
  let chosen = pool[0]; let cost = 0; let sec = 0; let J: any = null; const model = job.pickModel ?? LUNA;
  if (pool.length > 1) {
    try {
      const r = await call(Lx.ctx, model, PICK_SYS(`${Lx.key} (${Lx.en})`), `Headline: ${A.h1}\nThe article's angle: ${A.angle}\nAfter the article the reader can: ${A.promise ?? ""}\n\n${pool.map((i, n) => `=== OPENING ${n + 1} ===\n${unlink(cands[i].text)}`).join("\n\n")}`, 500, 0.1); cost = r.cost; sec = r.sec; J = r.json;
      const b = Number(J?.best); if (b >= 1 && b <= pool.length) chosen = pool[b - 1];
      /* при равных оценках (разница не больше одного балла) остаётся первый вариант — вид по очереди темы: так виды вступлений на сайте чередуются */
      const sum = (i: number) => { const s = arr(J?.scores).find((x: any) => pool[Number(x?.n) - 1] === i); return s ? ["promise", "hook", "search", "concrete", "lang"].reduce((x, k) => x + Number(s?.[k] ?? 0), 0) : -1; };
      if (chosen !== 0 && pool.includes(0) && sum(0) >= 0 && sum(chosen) >= 0 && sum(0) >= sum(chosen) - 1) chosen = 0;
    } catch (e: any) { cost += e?.spent ?? 0; }
  }
  const B = A.blocks as any[]; const ib = B.find((b) => b.t === "p" && b.role === "intro"); if (ib) ib.text = cands[chosen].text;
  A.introFmt = cands[chosen].fmt; A.introPick = { model, chosen, pool, flags, scores: J?.scores ?? null, second: J?.second != null && Number(J.second) >= 1 && Number(J.second) <= pool.length ? pool[Number(J.second) - 1] : null, why: J?.why ?? "", cost, sec };
  A.cost.pick = cost; A.cost.total = Number(A.cost.total ?? 0) + cost; save(file, A);
  say(`вступление: вариантов ${cands.length}, прошли проверку кодом ${okIdx.length}${flags.some((f) => f.length) ? ` (сняты: ${flags.map((f, i) => (f.length ? `${i + 1} – ${f.join(", ")}` : "")).filter(Boolean).join("; ")})` : ""} | выбран ${chosen + 1} («${INTRO_NAME[cands[chosen].fmt] ?? "?"}») | ${model} $${cost.toFixed(4)} ${sec} с`);
}

/* ---------- Перепроверка правок редактора (шаг vet): модель видит отрывок «до» и «после» целиком; код оставляет только правку,
   которая точно лучше и не меняет смысл, остальные откатывает к тексту автора ---------- */
const VET_SYS = (key: string) => `You are the final proofreader of a Ukrainian women's magazine, a native speaker with a perfect ear for natural modern Ukrainian. A junior editor proposed small edits to a photo article about «${key}». For each edit you get the passage BEFORE and AFTER the edit.
Junior editors often spoil a text: the replacement breaks agreement or leaves a pronoun or a relative clause without its noun, repeats a word that already stands nearby, drops or adds a detail, swaps a precise word for a vaguer or a different one, or turns a short natural phrase into a longer clumsy one. Read the whole AFTER passage as a reader would, not only the changed words.
Verdict for every edit:
- "better" – only when AFTER is clearly more natural or more correct Ukrainian than BEFORE, reads smoothly as a whole and says exactly the same thing;
- "same" – no real difference, a matter of taste;
- "worse" – AFTER is less natural, ungrammatical or unclear anywhere in the passage, repeats a nearby word, or it changes, loses or adds meaning.
"meaning": true when AFTER says something different from BEFORE, however slightly (an added or dropped detail, another object, place, degree or action).
When in doubt between "better" and "same", choose "same"; between "same" and "worse", choose "worse".
Return only JSON: {"items":[{"n":1,"v":"better","meaning":false,"why":"3-6 English words"}]} – one item for every edit, in the same order.`;
function editRefs(A: any): { get: () => string; set: (s: string) => void }[] {
  const refs: { get: () => string; set: (s: string) => void }[] = [];
  const photoNames = new Set<string>((A.blocks as any[]).flatMap((b) => (b.t === "photo" ? [b.name] : b.t === "pair" || b.t === "grid" ? arr(b.items).map((x: any) => x.name) : [])).map((x: any) => String(x ?? "").trim()));
  for (const b of A.blocks as any[]) {
    if ((b.t === "p" && b.role !== "intro") || b.t === "note") refs.push({ get: () => b.text, set: (s) => { b.text = s; } });
    else if ((b.t === "h2" || b.t === "h3") && !photoNames.has(String(b.text).trim())) refs.push({ get: () => b.text, set: (s) => { b.text = s; } });
    else if (b.t === "summary" || b.t === "list") (b.items as string[]).forEach((_x, i) => refs.push({ get: () => b.items[i], set: (s) => { b.items[i] = s; } }));
    else if (b.t === "faq") for (const x of b.items as any[]) { refs.push({ get: () => x.q, set: (s) => { x.q = s; } }); refs.push({ get: () => x.a, set: (s) => { x.a = s; } }); }
    else if (b.t === "table") (b.rows as string[][]).forEach((row, ri) => row.forEach((_c, ci) => refs.push({ get: () => b.rows[ri][ci], set: (s) => { b.rows[ri][ci] = s; } })));
  }
  return refs;
}
async function vet(job: Job, say: (s: string) => void) {
  const src = job.from ?? `a3-${job.art}-${job.v}`; const A = read(`${src}.json`); const Lx = await load(job.art); const model = job.vetModel ?? LUNA; const keepSame = job.vetKeep === "notworse";
  const refs = editRefs(A); const items: { f: any; ref: { get: () => string; set: (s: string) => void }; before: string; after: string }[] = [];
  for (const f of arr(A.edit?.fixes).filter((x: any) => x?.ok)) {
    const hits = refs.filter((x) => String(x.get() ?? "").includes(f.to));
    if (hits.length !== 1 || hits[0].get().split(f.to).length !== 2) { f.vet = "не найдена в тексте"; continue; }
    const T = hits[0].get(); const i = T.indexOf(f.to); let s = Math.max(0, i - 180), e = Math.min(T.length, i + f.to.length + 180);
    while (s > 0 && !/\s/.test(T[s - 1])) s--; while (e < T.length && !/\s/.test(T[e])) e++;
    const after = `${s > 0 ? "…" : ""}${T.slice(s, e)}${e < T.length ? "…" : ""}`; items.push({ f, ref: hits[0], after, before: after.replace(f.to, () => f.from) });
  }
  if (!items.length) { say("перепроверка правок: правок нет"); return; }
  const r = await call(Lx.ctx, model, VET_SYS(`${Lx.key} (${Lx.en})`), items.map((x, n) => `${n + 1}.\nBEFORE: ${unlink(x.before)}\nAFTER: ${unlink(x.after)}`).join("\n\n"), 2600, 0.1);
  let back = 0; const cnt: Record<string, number> = {};
  for (let n = items.length - 1; n >= 0; n--) {
    const it = items[n]; const j = arr(r.json?.items).find((y: any) => Number(y?.n) === n + 1); const v = String(j?.v ?? ""); const meaning = !!j?.meaning;
    it.f.vet = v || "нет оценки"; it.f.vetMeaning = meaning; it.f.vetWhy = String(j?.why ?? ""); cnt[it.f.vet] = (cnt[it.f.vet] ?? 0) + 1;
    const keep = !meaning && (v === "better" || (keepSame && v === "same"));
    if (keep) continue;
    const g = it.ref.get(); if (g.split(it.f.to).length !== 2) { it.f.vetBack = "не удалось откатить"; continue; }
    it.ref.set(g.replace(it.f.to, () => it.f.from)); it.f.ok = false; it.f.skip = `откат после перепроверки: ${it.f.vet}${meaning ? ", смысл" : ""}`; back++;
  }
  A.edit.done = arr(A.edit?.fixes).filter((x: any) => x?.ok).length; A.vet = { model, cost: r.cost, sec: r.sec, checked: items.length, back, keepSame };
  A.cost.vet = r.cost; A.cost.total = Number(A.cost.total ?? 0) + r.cost; const tag = job.tag ?? "v"; A.v = `${A.v}${tag}`; save(`${src}${tag}.json`, A);
  say(`перепроверка правок | ${model} $${r.cost.toFixed(4)} ${r.sec} с | проверено ${items.length}: лучше ${cnt.better ?? 0}, так же ${cnt.same ?? 0}, хуже ${cnt.worse ?? 0}, без оценки ${cnt["нет оценки"] ?? 0} | откат ${back}, осталось ${A.edit.done} | статья $${A.cost.total.toFixed(4)}`);
}

/* ---------- Что видит остальной код портала (steps.ts, html.ts) ---------- */
export { SITES, makeBrief, plan, check, cap, write, pick, meta, edit, vet, loadBrief, ukSlug, unlink, hash, wc, fixRu, isThing, stemsOf, hasStem, ownStems, LINK_RE };
export type { Job, Tpl, Blocks, LinkCand, BriefJob, Res };
