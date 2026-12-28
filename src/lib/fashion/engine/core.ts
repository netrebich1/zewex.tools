/**
 * Fashion генератор: движок статьи (итоговый вариант тестов «KMVS», 24.12.2026). Перенос тестового конвейера
 * ga-test27-add.ts + проверки словарём из ga-test14.ts: тексты промптов, температуры, лимиты токенов и порядок сообщений —
 * один в один с тестом (файл собран скриптом из исходников теста, формулировки руками не правятся — только после новых тестов).
 * Отличия от теста: нет файлов и глобальных переменных — всё, что шаги читали с диска (фото, признаки, знания, план, ключи,
 * банки, словарь ошибок), приходит в объекте Engine; срок годности цен считается от сегодняшней даты.
 * Цепочка на статью: stepTag → stepKnow → stepPlan → stepKeys (или stepPlanKeys → stepHeads) → nDraft → codeCheck → nTips → nIns → blockCheck → keyFix.
 * Правки 25.12.2026 по разбору статей боя (замер «до / после» на 4 темах: цифры — в комментарии к ESTIMATE_TEXT_USD в article.ts): заголовки секций отдельным
 * шагом по раскладке кода (stepHeads); действие «проверки перед выходом» назначает код, автор получает список уже использованных
 * бытовых ситуаций; описания ходов абзаца переформулированы, образцы хода — без первого лица и с разными сценами; проверка кодом
 * ловит повтор ситуации, название хода в тексте и первое лицо; главный ключ доводится до 4–8 упоминаний (keyFix).
 * В перенесённом коде много `any`: это разбор ответов моделей и записей банков (json без схемы), как в тесте.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { countForm, isThingKey, type NCfg, type NTopic } from "./cfg";
import { has, tok } from "../seo";
import { ANGLES_VS, ANGLE_SYS, angleFlags, angleTask, dropTwins, isQuestionKey, isReversed, secondForm, vsOpeners, type AnglePlan, type Freq } from "./angles";
import { KB_SYS, kbFlags } from "./kb";
import { TEXT_V2, adviceV2, authorV2, introV2, tipsV2 } from "./v2";

export const LP = "openai/gpt-6-luna-pro";
export const L6 = "openai/gpt-6-luna";
export const STRONG = "openai/gpt-6.1-terra";
export const TERRA26 = "openai/gpt-6.1-terra";
/** Флаги автора итогового варианта: K — правила, M — ход абзаца + 2 образца, V — обсяг и роль, S — SEO-добавка и заголовки с хвостами. */
export const VARIANT = "KMVS";
const NVAR = VARIANT;

export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } };
export type CallResult = { json: any; cost: number; sec: number; /** часть расхода, которую повтор шага поднимет из учёта пакетов Claude (FashionBatch), а не оплатит заново */ replay?: number };
/** Вызов модели: (модель, system, user, max tokens, температура, рассуждения, слот) — та же сигнатура, что callJson в тесте. */
/** think: строка — уровень рассуждений модели ("low" и т. п., состав статьи «q3»); без неё рассуждения выключены. */
export type CallJson = (model: string, system: string, user: string | ContentPart[], maxTokens: number, temperature: number, think?: boolean | string, slot?: "text_main" | "vision") => Promise<CallResult>;

export type Ph20 = { k: number; id: string; sha?: string; url: string; sourceDomain: string; creditName?: string; creditUrl?: string; card?: Record<string, unknown>; visionCost?: number; /** расширенная карточка слоя базы знаний (engine/kb.ts) */ kb?: Record<string, unknown> };
export type Plan20 = {
  angle: string; h1_angle: string; h1_plain: string; intro_scene: string; order: number[];
  photos: Array<{ k: number; h2: string; question: string; insight?: number }>;
  groups: Array<{ h2: string; idea: string; photos: number[] }>;
  tips: Array<{ id: number; text: string; photos: number[] }>; tips_h2: string; tips_points: string[]; cost: number;
};
export type KnowItem = { id: number; text: string };
export type Keys = { main: string; general: string[]; by: Record<string, string[]>; clean: string[]; h2?: Record<string, string>; cost?: number };
export type KeysRaw = { key: string; seeds: string[]; tails: Array<{ q: string; n: number }> };
export type Step = { step: string; model: string; cost: number; sec: number };
export type Art = { w1: any; w2: any; cost: number; sec: number; steps: Step[] };
export type Gloss = { items: GlossItem[]; euphony: { rules: Array<{ re: string; to: string }> } };

export type Engine = {
  niche: string; cfg: NCfg; t: NTopic;
  ps: Ph20[]; tags: any[]; know: KnowItem[]; plan: Plan20; keys: Keys | null;
  call: CallJson;
  /** Банк вставок или порад ниши (bank-<имя>.json), записи с оценкой от 4 */
  bank: (f: string) => any[];
  facts: () => any[];
  live: () => any[];
  gloss: Gloss;
  /** Сегодня, YYYY-MM-DD: факты о ценах с истёкшим сроком не берём */
  today: string;
  /** Раскладка «углов» по блокам (engine/angles.ts, рубильник FASHION_ANGLES); нет — движок работает по-старому. */
  angles?: AnglePlan | null;
  /** Частоты поисковых фраз темы (Google Украина), если собраны: порядок ключей в заголовках, вторая форма, вопросы. */
  freq?: Freq;
};

const clone = (a: Art): Art => JSON.parse(JSON.stringify(a));
const arr = (x: any): string[] => (Array.isArray(x) ? x : x ? [x] : []).map(String);
const rnd26 = (seed: number, i: number) => { const x = Math.sin(seed * 9973 + i * 7919) * 10000; return x - Math.floor(x); };
const srcName26 = (f: any): string => String(f?.source_name ?? "").split(/\s[—–-]\s|\s\(/)[0].trim();
export const insPlain = (x: any): string => (x?.type === "checklist" ? `${x.lead} ${(x.items ?? []).map((s: string, i: number) => `${i + 1}) ${s}`).join(" ")}` : String(x?.text ?? ""));
export const cardText = (p: { card?: Record<string, unknown> }) => Object.entries(p.card ?? {}).filter(([, v]) => v && (!Array.isArray(v) || v.length)).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join("; ") : v}`).join("\n");
const card20 = (ps: Ph20[], k: number) => cardText(ps[k - 1]);
const numKeys = (o: any): Record<string, any> => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [String(k).replace(/\D/g, ""), v]));

// --- признаки фото (nTag) ---
export async function stepTag(E: Pick<Engine, "cfg" | "ps" | "call">): Promise<{ cost: number; sec: number; photos: any[] }> {
  const ps = E.ps; const cfg = E.cfg;
  const fmt = `{"photos":[{"k":1,${cfg.tag_keys.map((k) => `"${k}":[]`).join(",")}}]}`;
  const r = await E.call(L6, `You tag ${cfg.tag_what} photo cards for a retrieval system. For each card return tags using ONLY values from this vocabulary (several values per key allowed, only what the card actually states as visible):\n${cfg.tag_vocab}\nJSON only: ${fmt}`, ps.map((p) => `CARD ${p.k}\n${card20(ps, p.k)}`).join("\n\n"), 6000, 0.1);
  return { cost: r.cost, sec: r.sec, photos: r.json?.photos ?? [] };
}

// --- знания по теме (nKnow): одни на все статьи темы ---
export async function stepKnow(E: Pick<Engine, "cfg" | "t" | "call">): Promise<{ cost: number; sec: number; items: KnowItem[] }> {
  const cfg = E.cfg, t = E.t;
  const r = await E.call(STRONG, `You are ${cfg.know_role}. Write 30 non-obvious, practical observations about ${t.know_about} that you tell clients in the chair. Each one: 25-40 words, plain English, names the cause and ONE concrete action, check or measure. Cover different aspects: ${cfg.know_aspects}. No brands, prices, seasons, years. No medical or treatment claims, no promises about health of nails, hair or skin. Nothing curious or risky; only things that really work.\nJSON only: {"items":[{"id":1,"text":""}]}`, `Topic: ${t.en}`, 5000, 0.7);
  return { cost: r.cost, sec: r.sec, items: r.json?.items ?? [] };
}

// --- план: порядок фото и заголовки секций (nPlan) ---
// Текст промпта плана один для обоих вариантов подготовки; `seo` — добавка слитого шага «план + ключи» (stepPlanKeys).
const nForm = (cfg: NCfg, N: number) => `${N} ${cfg.unit_forms ? countForm(N, cfg.unit_forms) : cfg.unit_gen_pl}`;
/** Число в заголовке статьи равно числу секций: чужое число (модель иногда пишет привычные «20») заменяется на N с верной формой слова. */
export function fixCount(h: string, cfg: NCfg, N: number): string {
  const t = String(h ?? ""); const nums = [...t.matchAll(/(?<![\d.,])\d{1,3}(?![\d.,])/g)].filter((m) => Number(m[0]) >= 5 && Number(m[0]) <= 60);
  if (nums.length !== 1 || Number(nums[0][0]) === N) return t;
  const f = cfg.unit_forms; const at = nums[0].index ?? 0; const rest = t.slice(at + nums[0][0].length);
  const m = f ? new RegExp(`^(\\s+)(${f.join("|")})(?![а-яіїєґ])`, "i").exec(rest) : null;
  return t.slice(0, at) + (m && f ? `${N}${m[1]}${countForm(N, f)}${rest.slice(m[0].length)}` : `${N}${rest}`);
}
const planSys = (cfg: NCfg, t: NTopic, N: number, seo?: { rules: string; format: string }) => `Ти – шеф-редакторка українського жіночого видання ${cfg.mag} й ${cfg.pract}. Плануєш вічнозелену статтю-добірку за ключем «${t.key}» на ${N} наявних фото (картки нижче, англійською). Природна українська, тільки коротке тире «–». Жодної пори року, брендів, цін.

1) angle – ОДНА конкретна проблема читачки, навколо якої можна збудувати всю статтю і яку справді видно на цих фото.
2) h1_angle – заголовок на 55-75 знаків: «${t.key}» у природному відмінку, «2027», кут і кількість ${cfg.unit_gen_pl} (${N}; пиши «${nForm(cfg, N)}»). h1_plain – нейтральний заголовок на 55-75 знаків без кута: «${t.key_cap} 2027» + кількість ${cfg.unit_gen_pl} + предметний хвіст (${t.h1_tail}). Без першої особи, без кліше «на кожен день», «на всі випадки».
3) intro_scene – одна побутова мить (одне речення), з якої видно проблему. Без пори року.
4) photos – для КОЖНОГО фото: k (номер); h2 – жива назва на 4-9 слів (${cfg.h2_rule}; усі побудовані по-різному${seo ? "; заголовки з пошуковими фразами – за правилами блоку SEO нижче" : ""}); question – одне справжнє запитання читачки, на яке це фото відповідає («чи можна…», «що робити, якщо…», «як не…»), усі запитання різні; insight – номер спостереження з довідки, яке найкраще лягає САМЕ на це фото (кожен номер не більше одного разу; якщо доречного немає – 0).
5) order – усі номери фото в РЕДАКТОРСЬКОМУ порядку (${cfg.order_rule}).
${TEXT_V2 ? "Якщо кілька фото майже однакові, їхні заголовки h2 мусять різнитися ознакою, якої немає в сусідів (довжина, фактура, база, де починається деталь): два заголовки з тими самими трьома словами поспіль не допускаються. Назва теми «${t.key}» (цілком або без одного слова) стоїть щонайбільше в ${Math.max(2, Math.round(N / 4))} заголовках h2; решта заголовків називають лише те, чим фото відрізняється від інших (довжина, форма, фактура, деталь, річ): тему читачка вже знає з назви статті.\n" : ""}6) tips_h2 – назва практичного блоку наприкінці (живе речення); tips_points – 4 короткі пункти: ${cfg.points_hint}.
${seo ? seo.rules : ""}Тільки JSON: ${seo ? seo.format : `{"angle":"","h1_angle":"","h1_plain":"","intro_scene":"","photos":[{"k":1,"h2":"","question":"","insight":0}],"order":[1],"tips_h2":"","tips_points":[""]}`}`;
/**
 * Заголовок статьи одежды, когда ключ темы — вещь: вещь первой, дальше спрос «з чим носити» и число образов. Собирает код (две
 * формы по очереди), а не модель: порядок «вещь → спрос → число» важен для поиска, и модель его не держала.
 */
export function thingH1(cfg: NCfg, t: NTopic, N: number): string {
  const a = `${t.key_cap}: з чим носити у 2027 – ${nForm(cfg, N)}`;
  const b = `${t.key_cap} 2027: з чим носити – ${nForm(cfg, N)} ${String(t.h1_tail ?? "").trim()}`.trim();
  return N % 2 === 0 && t.h1_tail && b.length <= 75 ? b : a;
}
function planFix(E: Pick<Engine, "cfg" | "ps"> & { t?: NTopic }, json: any, cost: number): Plan20 {
  const cfg = E.cfg, ps = E.ps;
  if (!json || typeof json !== "object") throw new Error("план: модель не вернула JSON");
  const p = json as Plan20; const all = ps.map((x) => x.k);
  p.photos = all.map((k) => (p.photos ?? []).find((x) => Number(x.k) === k) ?? { k, h2: `${cfg.unit} ${k}`, question: "", insight: 0 });
  const so = new Set<number>();
  p.order = (p.order ?? []).map(Number).filter((k) => all.includes(k) && !so.has(k) && (so.add(k), true));
  for (const k of all) if (!so.has(k)) p.order.push(k);
  p.groups = []; p.tips = []; p.cost = cost;
  p.h1_plain = fixCount(p.h1_plain, cfg, all.length); p.h1_angle = fixCount(p.h1_angle, cfg, all.length);
  if (E.t && isThingKey(cfg, E.t)) p.h1_plain = thingH1(cfg, E.t, all.length);
  return p;
}
export async function stepPlan(E: Pick<Engine, "cfg" | "t" | "ps" | "know" | "call">, model: string = STRONG): Promise<{ plan: Plan20; sec: number }> {
  const cfg = E.cfg, t = E.t; const ps = E.ps, N = ps.length; const kn = E.know;
  const cards = ps.map((p) => `ФОТО ${p.k}\n${card20(ps, p.k)}`).join("\n\n");
  const r = await E.call(model, planSys(cfg, t, N),
    `Довідка (англійською):\n${kn.map((k) => `${k.id}. ${k.text}`).join("\n")}\n\n${cards}`, 7000, 0.6);
  return { plan: planFix(E, r.json, r.cost), sec: r.sec };
}

// --- план и ключи одним вызовом (подготовка «db» и «db-cheap», 24.12.2026) ---
// Модель сразу получает подсказки Google и пишет заголовки секций с хвостами. Правила про ключи перенесены дословно из
// stepKeys (nKeysMake); изменён только пункт 5: заголовок пишется сразу, а не переписывается из готового.
const PLAN_SEO_RULES = (key: string, en: string, N: number) => `
SEO (extra fields of the same JSON). You are also an SEO editor for a Ukrainian women's magazine. The article is a photo roundup (${N} photos, one section each) for the main query «${key}» (${en}). You get raw Google autocomplete suggestions (Ukrainian) and the photo cards. Tasks:
1) main: the main query in its natural readable Ukrainian form (lowercase, no year).
2) clean: up to 30 suggestions that are informational/visual intents an ideas-roundup can satisfy (shapes, lengths, colours, hair types, occasions, age, «ідеї», «фото», «як зробити», «кому підходить»). Drop: brands, shops, prices, cities, «купити», video/courses, other languages, typos (fix obvious spelling), near-duplicates, anything about men/kids unless the cards show them, seasons, holidays.
3) general: 4 natural Ukrainian NOUN PHRASES (readable word order, nominative, e.g. «французький манікюр», «короткий боб із чубчиком») that are other common names of the whole topic – for the intro. No «фото», «це», «як», «ідеї», «варіанти», «види».
4) by: for EACH card id (the photo number), 0-2 items from clean that are literally TRUE for what the card shows (e.g. «френч на короткі нігті» only if nails are short). If nothing is true – empty list. Do not force. Try to use different items across cards; an item may repeat on at most 3 cards.
5) h2 of each photo (field «h2» in «photos»): if the card has a true item in «by», write the heading so that it naturally contains that search phrase in READABLE Ukrainian form (natural word order and correct case/agreement: «рваний боб стрижка» → «Рваний боб…», «стрижка боб каре потилиця» → «Боб-каре з короткою потилицею»), keeping the detail that distinguishes this card from the others. If nothing is true – write the heading without a search phrase. Max 60 characters, no colon, no year, no «фото/ідеї/варіанти». Each search phrase in at most ONE heading; the exact main query in at most 2 headings; all ${N} headings must differ and must read like a magazine, not like a keyword list.
`;
const PLAN_SEO_FORMAT = `{"angle":"","h1_angle":"","h1_plain":"","intro_scene":"","main":"","clean":[""],"general":[""],"by":{"1":[""]},"photos":[{"k":1,"h2":"","question":"","insight":0}],"order":[1],"tips_h2":"","tips_points":[""]}`;
export async function stepPlanKeys(E: Pick<Engine, "cfg" | "t" | "ps" | "know" | "call">, raw: KeysRaw, model: string): Promise<{ plan: Plan20; keys: Keys; sec: number }> {
  const cfg = E.cfg, t = E.t; const ps = E.ps, N = ps.length; const kn = E.know;
  const tails: string[] = raw.tails.slice(0, 140).map((x) => x.q);
  const cards = ps.map((p) => `ФОТО ${p.k}\n${card20(ps, p.k)}`).join("\n\n");
  const r = await E.call(model, planSys(cfg, t, N, { rules: PLAN_SEO_RULES(raw.key, t.en, N), format: PLAN_SEO_FORMAT }),
    `Довідка (англійською):\n${kn.map((k) => `${k.id}. ${k.text}`).join("\n")}\n\nSUGGESTIONS:\n${tails.join("\n")}\n\n${cards}`, 9000, 0.5);
  const j = r.json ?? {};
  const keys: Keys = { main: String(j.main ?? "").trim(), general: arr(j.general), by: numKeys(j.by), clean: arr(j.clean), cost: 0 };
  const plan = planFix(E, r.json, r.cost);
  for (const f of ["main", "clean", "general", "by"]) delete (plan as any)[f];
  // Правило «без двоеточия и года» дожимаем кодом: у отдельного шага ключей такой заголовок отбрасывался, здесь заменить его нечем.
  for (const x of plan.photos) x.h2 = String(x.h2 ?? "").replace(/\s*:\s*/g, " – ").replace(/\s*\b20\d\d\b/g, "").replace(/\s+/g, " ").trim();
  keys.h2 = Object.fromEntries(plan.photos.map((x) => [String(x.k), String(x.h2 ?? "")]));
  return { plan, keys, sec: r.sec };
}

/** v2: сколько заголовков статьи могут нести название темы (полный ключ или ключ без одного слова). */
const headCap = (N: number) => Math.max(3, Math.round(N * 0.25));
/** «Почти главный ключ» в строке: все содержательные слова ключа, кроме самое большее одного (но не меньше двух). */
const nearMainOf = (main: string) => { const mw = contentWords(main); const need = Math.max(2, mw.length - 1); return (q: string): boolean => { const w = tok(q); return mw.length >= 2 ? mw.filter((m) => w.some((x) => wEq(x, m))).length >= need : mw.length === 1 && w.some((x) => wEq(x, mw[0])) && false; }; };
// --- хвосты ключей: из сырых подсказок Google отобрать уместные и разложить по фото (nKeysMake) ---
export async function stepKeys(E: Pick<Engine, "t" | "ps" | "plan" | "call">, raw: KeysRaw, model: string = TERRA26): Promise<{ keys: Keys; sec: number }> {
  const t = E.t; const p = E.plan, ps = E.ps;
  const tails: string[] = raw.tails.slice(0, 140).map((x) => x.q);
  const cards = p.order.map((k: number) => `K${k}: ${p.photos[k - 1].h2} | ${card20(ps, k)}`).join("\n");
  const sys = `You are an SEO editor for a Ukrainian women's magazine. The article is a photo roundup (${ps.length} photos, one section each) for the main query «${raw.key}» (${t.en}). You get raw Google autocomplete suggestions (Ukrainian) and the photo cards. Tasks:
1) main: the main query in its natural readable Ukrainian form (lowercase, no year).
2) clean: up to 30 suggestions that are informational/visual intents an ideas-roundup can satisfy (shapes, lengths, colours, hair types, occasions, age, «ідеї», «фото», «як зробити», «кому підходить»). Drop: brands, shops, prices, cities, «купити», video/courses, other languages, typos (fix obvious spelling), near-duplicates, anything about men/kids unless the cards show them, seasons, holidays.
3) general: 4 natural Ukrainian NOUN PHRASES (readable word order, nominative, e.g. «французький манікюр», «короткий боб із чубчиком») that are other common names of the whole topic – for the intro. No «фото», «це», «як», «ідеї», «варіанти», «види».
4) by: for EACH card id, 0-2 items from clean that are literally TRUE for what the card shows (e.g. «френч на короткі нігті» only if nails are short). If nothing is true – empty list. Do not force. Try to use different items across cards; an item may repeat on at most 3 cards.
5) h2: for EACH card id, the section heading. You are given the current heading. If the card has a true item in «by», rewrite the heading so that it naturally contains that search phrase in READABLE Ukrainian form (natural word order and correct case/agreement: «рваний боб стрижка» → «Рваний боб…», «стрижка боб каре потилиця» → «Боб-каре з короткою потилицею»), keeping the detail that distinguishes this card from the others. If nothing is true – return the current heading unchanged. Max 60 characters, no colon, no year, no «фото/ідеї/варіанти». Each search phrase in at most ONE heading; the exact main query in at most 2 headings;${TEXT_V2 ? ` in total at most ${headCap(ps.length)} headings may contain two or more words of the main query «${raw.key}» – when the current heading has no such words, do not add them, and prefer search phrases that name a variant (shape, length, colour, detail) over phrases that only repeat the main query;` : ""} all ${ps.length} headings must differ and must read like a magazine, not like a keyword list.
JSON only: {"main":"","clean":[""],"general":[""],"by":{"1":[""]},"h2":{"1":""}}`;
  const r = await E.call(model, sys, `SUGGESTIONS:\n${tails.join("\n")}\n\nCARDS (id: current heading | card):\n${cards}`, 4500, 0.2);
  if (!r.json || typeof r.json !== "object") throw new Error("ключи: модель не вернула JSON");
  const j = r.json; j.cost = r.cost; j.by = numKeys(j.by); j.h2 = numKeys(j.h2);
  // v2: потолок заголовков с «почти главным ключом» (26.12.2026: «каскад на середнє волосся» стоял в 12 заголовках из 15). Сверх потолка
  // возвращается заголовок плана, если в нём названия темы нет; первыми остаются заголовки, где оно пришло с поисковой фразой.
  if (TEXT_V2) {
    const near = nearMainOf(String(j.main || raw.key)); const cap = headCap(ps.length); let n = 0;
    const withBy = (k: number) => arr(j.by?.[String(k)]).some((q) => near(q));
    for (const k of [...p.order].sort((a: number, b: number) => Number(withBy(b)) - Number(withBy(a)))) {
      const h = String(j.h2?.[String(k)] ?? ""); if (!near(h)) continue;
      const planH = String(p.photos[k - 1]?.h2 ?? "");
      if (n >= cap && planH.length >= 12 && !near(planH)) j.h2[String(k)] = planH; else n++;
    }
  }
  return { keys: j as Keys, sec: r.sec };
}

// --- заголовки секций отдельным шагом (25.12.2026) ---
// В бою слитый план на luna-pro писал заголовки по правилу плана («форма, довжина, колір бази й головна деталь») и не ставил
// в них хвосты: подсказки до модели доходили (keys.by заполнен), но два правила про заголовки в одном промпте спорили, и
// дешёвая модель выполняла первое — 0 заголовков с хвостом из 20, все на один шаблон «X із Y та Z». Теперь заголовки пишет
// отдельный короткий вызов, а раскладку делает код: какой хвост какой карточке (каждый хвост — в одном заголовке, только из
// правдивых для карточки keys.by, около половины секций), где нужно слово темы без хвоста и какой будет конструкция (по кругу).
/** Учёт бытовых ситуаций (меню сцен автору, запрет третьего повтора, адресная замена). FASHION_SITS=off — рубильник без правки кода. */
const SITS_ON = process.env.FASHION_SITS !== "off";
const HEAD_SHAPES = [
  "спершу назва варіанта, далі одна деталь через «із», «з» чи «на»",
  "спершу найпомітніша деталь, назва варіанта – наприкінці",
  "коротко: 3-5 слів, без переліку деталей",
  "дві частини через «і» або «та», без прийменника «із»",
  "назва варіанта з одним прикметником і коротке уточнення без дієслова",
  "через «на»: на якій довжині, формі чи фактурі це зроблено (лише з картки)",
];
const HEAD_BAD = /фото|ідеї|ідей|варіант|купити|ціна|відео|20\d\d|:/i;
const HEAD_SKIP = new Set(["on_topic", "problem", "not_visible", "hands", "view", "details"]);
const HEAD_GENERIC = /^(нігт|волосс|колір|кольор|зачіск|стрижк|манікюр|дизайн|відтін|образ|одяг|аутфіт)/;
const HEAD_FUNC = new Set(["із", "з", "зі", "та", "і", "й", "на", "для", "у", "в", "без", "до", "від", "біля", "під", "над", "по"]);
const contentWords = (s: string) => tok(s).filter((w) => !HEAD_FUNC.has(w) && w.length > 1);
const wEq = (a: string, b: string) => { let n = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) { if (a[i] !== b[i]) break; n++; } return n >= Math.max(3, Math.min(a.length, b.length) - 2) && Math.abs(a.length - b.length) <= 4; };
/** Все слова фразы есть в заголовке (в любом порядке, с учётом падежа): «френч квадрат» ↔ «Френч на квадратних нігтях». */
export const headHas = (phrase: string, heading: string): boolean => { const hw = tok(heading); const pw = contentWords(phrase); return pw.length > 0 && pw.every((w) => hw.some((x) => wEq(x, w))); };
/** Каркас заголовка — служебные слова по порядку («із|та»): по нему видно однотипные заголовки. */
export const headSkeleton = (heading: string): string => tok(heading).filter((w) => HEAD_FUNC.has(w)).map((w) => (w === "з" || w === "зі" ? "із" : w === "і" || w === "й" ? "та" : w === "в" ? "у" : w)).join("|");
export type HeadStats = { tails: number; withTail: number; topicWord: number; sameShape: number; kept: number };
export function headStats(h2: string[], keys: Pick<Keys, "main" | "clean"> | null, fallbackMain: string): { withTail: number; topicWord: number; sameShape: number } {
  const main = keys?.main || fallbackMain; const tails = [...(keys?.clean ?? []), main].filter(Boolean); const mw0 = contentWords(main); const mwS = mw0.filter((w) => !HEAD_GENERIC.test(w)); const mw = mwS.length ? mwS : mw0;
  const sk: Record<string, number> = {}; for (const h of h2) { const s = headSkeleton(h); sk[s] = (sk[s] ?? 0) + 1; }
  return {
    withTail: h2.filter((h) => tails.some((t) => headHas(t, h))).length,
    topicWord: h2.filter((h) => { const hw = tok(h); return mw.some((w) => hw.some((x) => wEq(x, w) || (x.length >= 4 && w.length >= 4 && x.slice(0, 3) === w.slice(0, 3)))); }).length,
    sameShape: Math.max(0, ...Object.values(sk)),
  };
}
export async function stepHeads(E: Pick<Engine, "cfg" | "t" | "ps" | "plan" | "call">, keys: Keys, model: string, an = 1, freq: Freq | null = null): Promise<{ h2: Record<string, string>; cost: number; sec: number; stats: HeadStats; note: string }> {
  const t = E.t; const p = E.plan, ps = E.ps; const order = p.order; const N = order.length; const main = String(keys.main || t.key).trim();
  const norm = (q: string) => contentWords(q).join(" ");
  // Слой углов (freq задан): вопросы («з чим носити …», «як називаються …») уходят в блок «Питання й відповіді», перестановка
  // главного ключа («джинси широкі») — только в описание; остальные хвосты идут в заголовки по убыванию частоты.
  const fq = (q: string) => freq?.find((x) => x.q.trim().toLowerCase() === q.toLowerCase())?.n ?? 0;
  const cand0 = (k: number) => arr(keys.by?.[String(k)]).map((q) => q.trim()).filter((q) => q && q.length <= 48 && !HEAD_BAD.test(q));
  const cand = (k: number) => (freq ? cand0(k).filter((q) => !isQuestionKey(q) && !isReversed(q, String(keys.main || E.t.key))).map((q, j) => ({ q, j })).sort((a, b) => fq(b.q) - fq(a.q) || a.j - b.j).map((x) => x.q) : cand0(k));
  // хвосты: около половины секций, каждый хвост один раз; хвостов с полным главным ключом — с потолком (иначе 20 заголовков «… мідний колір волосся»)
  // Текст v2 (26.12.2026): полный главный ключ — не больше чем в 4 заголовках (было до 9: «карамельний колір волосся» стоял в 12 из 15).
  const mainWords = contentWords(main).length; const withMainCap = TEXT_V2 ? Math.min(4, Math.round(N * 0.25)) : mainWords >= 3 ? 6 : mainWords === 2 ? 9 : N; const target = Math.round(N * 0.55);
  // v2: «почти главный ключ» — в заголовке два и больше слов главного ключа (или все, кроме одного): «каскад на середнє волосся» при
  // ключе «каскадні стрижки на середнє волосся» стоял в 12 заголовках из 15, хотя полный ключ был только в двух.
  const mainCW = contentWords(main); const nearNeed = Math.max(2, mainCW.length - 1);
  const nearMain = (q: string) => { if (!TEXT_V2 || mainCW.length < 2) return headHas(main, q); const w = tok(q); return mainCW.filter((m) => w.some((x) => wEq(x, m))).length >= nearNeed; };
  const used = new Set<string>(); const tail: Record<number, string> = {}; let withMain = 0;
  for (const k of [...order].sort((a, b) => cand(a).length - cand(b).length || order.indexOf(a) - order.indexOf(b))) {
    if (Object.keys(tail).length >= target) break;
    const c = cand(k).find((q) => !used.has(norm(q)) && (!nearMain(q) || withMain < withMainCap));
    if (!c) continue;
    tail[k] = c; used.add(norm(c)); if (nearMain(c)) withMain++;
  }
  // слово темы без хвоста: чтобы хвост или слово темы были примерно в двух третях заголовков (в теме с бедными подсказками — основной способ)
  // Слой углов: главный ключ целиком — в двух заголовках, вторая по частоте форма — в одном (если их там ещё нет).
  if (freq) {
    const freeK = () => order.filter((k) => !tail[k]); const sf = secondForm(freq, main);
    for (let j = 0; withMain < 2 && freeK().length > 2 && j < 2; j++) { const fk = freeK(); const k = fk[Math.floor(((j * 2 + 1) * fk.length) / 4) % fk.length]; tail[k] = main; withMain++; }
    if (sf && !Object.values(tail).some((q) => headHas(sf, q)) && freeK().length > 2) { const fk = freeK(); tail[fk[(an * 3 + 1) % fk.length]] = sf; }
  }
  const rest = order.filter((k) => !tail[k]); const needWord = Math.max(0, Math.round(N * (TEXT_V2 ? 0.45 : 0.7)) - Object.keys(tail).length); const word = new Set<number>();
  for (let j = 0; j < rest.length && word.size < needWord; j++) word.add(rest[Math.floor((j * rest.length) / Math.max(needWord, 1)) % rest.length]);
  const shapes = E.cfg.head_shapes?.length ? E.cfg.head_shapes : HEAD_SHAPES;
  const shortCard = (k: number) => Object.entries(ps[k - 1].card ?? {}).filter(([key, v]) => !HEAD_SKIP.has(key) && v && !Array.isArray(v)).slice(0, 4).map(([key, v]) => `${key}: ${String(v).slice(0, 170)}`).join("; ");
  // Карточки модель получает под номерами 1..N подряд, а не под номерами фото: при номерах вразброс (порядок плана) дешёвая модель
  // часть заголовков отдавала по месту в списке, часть по номеру фото — заголовок уезжал к чужой карточке (замер 25.12.2026).
  const line = (k: number, i: number, n: number) => `${n} | зараз: «${p.photos[k - 1].h2}» | ${tail[k] ? `фраза: «${tail[k]}»` : word.has(k) ? "слово теми" : "вільно"} | будова: ${shapes[(i * 5 + an) % shapes.length]} | картка: ${shortCard(k)}`;
  const sys = `You are an SEO editor and headline writer for a Ukrainian women's magazine. The article is a photo roundup (${N} photos, one section each) for the main query «${main}» (${t.en}). For every card you get: the current section heading, a task, a construction and a short card (what the photo really shows). Write a new Ukrainian heading for EVERY card.
Tasks:
- «фраза: …» – the heading must naturally contain this Google search phrase in READABLE Ukrainian form: natural word order, correct case and agreement («рваний боб стрижка» → «Рваний боб…», «френч квадрат» → «Френч на квадратних нігтях», «стрижка боб каре потилиця» → «Боб-каре з короткою потилицею»). Every content word of the phrase stays (its form may change; an adjective goes before its noun: «кольоровий френч», not «френч кольоровий»), and the heading adds the one detail that distinguishes this card from the others. If the phrase contradicts the card (the phrase says oval and the card says almond, the phrase says short and the card says long), drop the phrase and treat the card as «слово теми».
- «слово теми» – no search phrase: the heading contains one word of the topic name «${main}» or its close derivative in a natural form (not the whole query) plus the distinguishing detail.
- «вільно» – no search phrase and no topic word needed: name the variant by what is visible.${TEXT_V2 ? ` Such a heading must NOT contain the words of the topic name «${main}»: the reader already knows the topic, so name only what makes this card different from the others (length, shape, texture, detail, item).` : ""}
Construction («будова»): build the heading the way the card's line says, so that neighbouring headings are built differently. No more than three headings of the article may share one pattern (for example «X із Y та Z»).
Rules for all headings: only what the card shows – do not add shapes, colours, lengths, hair types, techniques or occasions that are not in the card; 25-60 characters; no colon, no year, no «фото», «ідеї», «варіанти»; no evaluative words («стильний», «трендовий», «розкішний», «ідеальний»); no verbs about decoration («прикрашає», «доповнює», «сяє», «виблискує», «поєднує») – a heading is a noun phrase without a dash; inside a search phrase you may change the case so that it fits the heading («френч на гострих нігтях», not «у френчі на гострі нігті»); a capital letter only at the start; all headings differ; they read like a magazine, not like a keyword list. The full main query «${main}» appears in at most 2 headings unless it is part of the given phrase.${TEXT_V2 ? ` Outside the given phrases a heading contains at most ONE word of «${main}»: two or more words of the topic name in a heading are allowed only where the given phrase has them.` : ""}${E.cfg.head_add ?? ""}
JSON only: {"h2":{"1":""}} – keys are card numbers.`;
  const headFix = (h: string) => (E.cfg.head_fix ?? []).reduce((q, [re, to]) => q.replace(new RegExp(re), to), h).replace(/^Образ з (?=[зсшщ][^аеиіоуяюєї\s])/, "Образ зі ").replace(/^Образ з (?![зсшщ])/, "Образ із ");
  const clean = (h: unknown) => headFix(String(h ?? "").replace(/—/g, "–").replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim());
  // без тире (заголовок из двух половин «X – Y» читается как список ключей) и без одного слова дважды («Тупий зріз і боб із тупим
  // зрізом»); повтор слова допустим, только если он есть в самой поисковой фразе («короткий боб із короткою потилицею»)
  const dupWord = (q: string) => { const w = contentWords(q).filter((x) => x.length >= 4); return w.some((a, i) => w.some((b, jj) => jj > i && wEq(a, b))); };
  const nicheBad = E.cfg.head_bad ? new RegExp(E.cfg.head_bad, "i") : null;
  const okHead = (h: string, k: number) => h.length >= 12 && h.length <= 64 && !HEAD_BAD.test(h) && !nicheBad?.test(h) && !/[–-]\s/.test(h) && (!dupWord(h) || (!!tail[k] && dupWord(tail[k])));
  const h2: Record<string, string> = {}; let cost = 0, sec = 0; const seen = new Set<string>();
  // v2: заголовки-близнецы («…з тонкими пасмами» дважды): то, что остаётся от заголовка без слов темы, не повторяется.
  const mainW = contentWords(main); const restOf = (h: string) => (TEXT_V2 ? contentWords(h).filter((w) => !mainW.some((m) => wEq(m, w))).map((w) => w.slice(0, 5)).sort().join(" ") : "");
  const put = (k: number, h: string) => { const old = h2[String(k)]; if (old) { seen.delete(old.toLowerCase()); const ro = restOf(old); if (ro) seen.delete(`~${ro}`); } h2[String(k)] = h; seen.add(h.toLowerCase()); const rn = restOf(h); if (rn) seen.add(`~${rn}`); };
  const twin = (h: string) => { const r0 = restOf(h); return !!r0 && seen.has(`~${r0}`); };
  // сколько принятых заголовков уже несут «почти главный ключ»; сверх потолка такой заголовок без назначенной фразы не принимается
  let nearN = 0; const nearOver = (h: string, k: number) => TEXT_V2 && nearMain(h) && !(tail[k] && nearMain(tail[k])) && nearN >= withMainCap;
  const count = (h: string) => { if (TEXT_V2 && nearMain(h)) nearN++; };
  const r = await E.call(model, sys, `CARDS:\n${order.map((k, i) => line(k, i, i + 1)).join("\n")}`, Math.max(2200, 110 * N), 0.4);
  cost += r.cost; sec += r.sec;
  const got = numKeys(r.json?.h2);
  // Материал, которого нет ни в карточке, ни в названии темы, из заголовка убирается (cfg.card_words): «Темна шкіряна плісирована спідниця» → «Темна плісирована спідниця».
  const cardAll = (k: number) => Object.entries(ps[k - 1]?.card ?? {}).filter(([key]) => key !== "not_visible").map(([, v]) => (Array.isArray(v) ? v.join(" ") : String(v ?? ""))).join(" ") + " " + t.en;
  const dropUnseen = (h: string, k: number) => {
    let q = h;
    for (const [uk, en] of E.cfg.card_words ?? []) if (!new RegExp(en, "i").test(cardAll(k))) q = q.replace(new RegExp(`(^|\\s)(?:${uk})[а-яіїєґ'’ʼ]*(?=\\s)`, "gi"), "$1").replace(/\s+/g, " ").trim();
    return q === h ? h : q.charAt(0).toUpperCase() + q.slice(1);
  };
  order.forEach((k, i) => { const h = dropUnseen(clean(got[String(i + 1)]), k); if (okHead(h, k) && !seen.has(h.toLowerCase()) && !twin(h) && !nearOver(h, k)) { put(k, h); count(h); } });
  // один повтор только для карточек, где хвост не встал или заголовок не прошёл проверку
  const miss = order.filter((k) => !h2[String(k)] || (tail[k] && !headHas(tail[k], h2[String(k)])));
  if (miss.length >= 2) {
    const others = order.filter((k) => !miss.includes(k) && h2[String(k)]).map((k) => `- ${h2[String(k)]}`).join("\n") + (TEXT_V2 && nearN >= withMainCap ? `\n\nThe topic name already stands in enough headings: in the new headings do not use more than one word of «${main}» unless the given phrase contains them.` : "");
    const r2 = await E.call(model, sys, `These headings are already written (do not repeat their pattern or wording):\n${others}\n\nWrite headings only for these cards; where a phrase is given, every content word of it must be in the heading:\nCARDS:\n${miss.map((k, n) => line(k, order.indexOf(k), n + 1)).join("\n")}`, 1200, 0.4);
    cost += r2.cost; sec += r2.sec;
    const j2 = numKeys(r2.json?.h2);
    miss.forEach((k, n) => { const h = dropUnseen(clean(j2[String(n + 1)]), k); if (okHead(h, k) && !seen.has(h.toLowerCase()) && (!twin(h) || !h2[String(k)]) && !nearOver(h, k) && (!tail[k] || headHas(tail[k], h) || !h2[String(k)])) { if (h2[String(k)] && TEXT_V2 && nearMain(h2[String(k)])) nearN--; put(k, h); count(h); } });
  }
  let kept = 0; for (const k of order) if (!h2[String(k)]) { h2[String(k)] = clean(p.photos[k - 1].h2).replace(/\s*:\s*/g, " – "); kept++; }
  const list = order.map((k) => h2[String(k)]); const hs = headStats(list, keys, t.key);
  const stats: HeadStats = { tails: Object.keys(tail).length, withTail: order.filter((k) => tail[k] && headHas(tail[k], h2[String(k)])).length, topicWord: hs.topicWord, sameShape: hs.sameShape, kept };
  return { h2, cost, sec, stats, note: `заголовки: хвост назначен ${stats.tails} секциям, встал в ${stats.withTail}; со словом темы ${stats.topicWord} из ${N}; одинаковых по конструкции не больше ${stats.sameShape}${kept ? `; оставлено из плана ${kept}` : ""}` };
}

// --- автор (nDraft): каркас сборки Z2, флаги варианта — VARIANT ---
function nLivePick(E: Engine, bank: any[], tg: any, used: Set<string>, seed: number, i: number, n: number): any[] {
  const out: any[] = []; const moves = new Set<string>();
  const sc = bank.filter((b) => !used.has(b.id)).map((b, j) => ({ b, s: (Object.keys(b.tags ?? {}).length ? nScore(E, b, tg, []) : 0.8) + rnd26(seed, i * 700 + j) * 1.2 })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  for (const x of sc) { if (out.length >= n) break; if (moves.has(x.b.move)) continue; moves.add(x.b.move); out.push(x.b); used.add(x.b.id); }
  return out;
}
const N_LIVE_SYS = `

ЖИВІ ФРАЗИ-ЗРАЗКИ. Біля кожної секції є кілька фраз із редакційного банку – так говорить майстриня з клієнткою вголос. Це планка голосу, а не матеріал: тему й факти бери тільки з картки.
- У кожному абзаці щонайменше одне речення такого ґатунку: мить у русі, чесний наслідок за годину чи тиждень, відчуття в руці, мірка через тіло, коротке тверде слово.
- Зразків не переписуй і не перефразовуй: жодних чотирьох слів поспіль зі зразка, і не бери зі зразка предмет, якого немає в картці.
- Одне влучне дієслово про поведінку речі чи матеріалу («атлас любить прилипати») дозволено не частіше ніж у кожному четвертому абзаці.`;
const N_MOVES: Record<string, string> = { scene: "мить у русі чи побуті: що відбувається, коли людина йде, сідає, миє руки, вдягається", after: "чесний наслідок: що буде за годину, ввечері, за тиждень чи три", sense: "відчуття: вага, звук, дотик, як лежить у руці", thing: "поведінка речі чи матеріалу, названа одним влучним дієсловом", admit: "скажи прямо, що в цьому варіанті незручно або потребує клопоту, – без вступних слів, можна з легкою іронією", measure: "точна мірка через тіло чи предмет поруч – і навіщо вона", punch: "речення на 4-9 слів, яке твердо щось стверджує про цей варіант, і одразу за ним пояснення чому – без вступу перед ним", voice: "пряме звертання до читачки на «ви», як майстриня каже клієнтці в кріслі: запитання або застереження; без «я» і без розповіді про себе" };
const N_MOVE_SYS = `

ХІД АБЗАЦУ. Біля кожної секції названо «хід» і дано два зразки цього ходу з редакційного банку (вони про інші випадки – це форма, а не зміст). Одне речення абзацу збудуй цим ходом – про те, що є в картці, своїми словами; воно може стояти будь-де, найкраще першим або останнім. Якщо хід не лягає на картку правдиво – візьми інший із сусідньої секції. Зі зразків не бери ні слів підряд (жодних чотирьох поспіль), ні предметів. Опис ходу – вказівка тобі, а не текст: його слів у речення не перенось і не став перед думкою назву прийому з двокрапкою чи тире – одразу кажи саму думку. У зразках майстриня іноді говорить про себе; ти від першої особи не пишеш.`;
// Первое лицо вне прямой речи в «ялинках»: выдуманный опыт авторки запрещён правилом владельца (25.12.2026).
const FIRST_RE = /(?<![а-яіїєґ'’ʼ-])(я|мені|мене|мною|мій|моя|моє|мої|моїх|моїм|моїми|моєму|моєї|мою|раджу|пораджу|помітила|помічаю|зауважила|зауважу|скажу|вважаю|люблю|на мій погляд|як на мене)(?![а-яіїєґ'’ʼ-])/i;
// Зачин-ярлык: название «хода» абзаца, вынесенное в текст («Чесний мінус:», «Коротке тверде правило:», «Орієнтир простий –»). Собрано по 27 статьям замера.
const LABEL_RE = /^(?:(?:єдин\S+|це|ще\s+одн\S+|невелик\S+|маленьк\S+|коротк\S+|прост\S+|чесн\S+|тверд\S+|головн\S+|практичн\S+)\s+){0,3}(?:мінус|порада|правило|твердження|застереження|перевірка|орієнтир|спостереження|висновок|нюанс|хитрість|питання|запитання|деталь|дрібниця|річ)(?:\s+[^\s:–—]+){0,3}\s*(?::|\s[–—])|^чесно\s*(?::|,|\s[–—])/i;
const noQuotes = (t: string) => t.replace(/«[^»]*»/g, (m) => " ".repeat(m.length));
/** Предложения текста с позициями; прямая речь в «ялинках» по желанию заглушается пробелами (позиции те же). */
function sentences(t0: string, mute = false): string[] {
  const t = mute ? noQuotes(t0) : t0; const out: string[] = [];
  for (const m of t.matchAll(/[^.!?…]+(?:[.!?…]+|$)/g)) { const s = t0.slice(m.index, m.index + m[0].length).trim(); if (s) out.push(s); }
  return out;
}
const firstPerson = (t: string): string[] => sentences(t, true).filter((s) => FIRST_RE.test(noQuotes(s)));
const labelOpeners = (t: string): string[] => sentences(t).filter((s) => LABEL_RE.test(s));
/** Бытовые ситуации ниши, которые есть в тексте (по словарю cfg.sits). */
export function sitsIn(cfg: NCfg, t: string): string[] {
  const low = String(t ?? "").toLowerCase();
  return (cfg.sits ?? []).filter(([, re]) => new RegExp(re).test(low)).map(([name]) => name);
}
/** Метрики повторов и стиля статьи (для заметки шага и замеров): максимум абзацев с одной ситуацией, ярлыки ходов, первое лицо. */
export function styleStats(cfg: NCfg, a: Art): { sitMax: number; sitTop: string; sits: Record<string, number>; labels: number; first: number } {
  const secs: any[] = a.w1?.sections ?? []; const sits: Record<string, number> = {};
  for (const s of secs) for (const n of sitsIn(cfg, s.p)) sits[n] = (sits[n] ?? 0) + 1;
  const top = Object.entries(sits).sort((x, y) => y[1] - x[1])[0];
  const all = [String(a.w1?.intro ?? ""), ...secs.flatMap((s) => [String(s.p ?? ""), String(s.tip ?? ""), s.ins?.fact ? "" : String(s.ins?.text ?? "")]), String(a.w2?.tips_p ?? ""), String(a.w2?.outro ?? "")];
  return { sitMax: top?.[1] ?? 0, sitTop: top?.[0] ?? "", sits, labels: all.reduce((n, t) => n + labelOpeners(t).length, 0), first: all.reduce((n, t) => n + firstPerson(t).length, 0) };
}
const N_DICT_SYS = `

МОВА КАРТКИ. Картки написані англійською – не перекладай їхні слова дослівно. Спершу уяви, як це назвала б українська майстриня клієнтці, і пиши так:
- «appears raised / raised-looking» → якщо об'єм не підтверджено, про об'єм мовчи; якщо підтверджено – «об'ємний декор», «випуклий малюнок»;
- «full / blunt ends» → «густі кінчики», «рівний зріз»; «choppy layers» → «рвані пасма»; «wispy» → «легкий, проріджений»;
- «lift» → «освітлити»; «warmth» → «теплий відтінок» або прямо «жовтий», «рудий»; «brown base» → «каштанове волосся», а не «коричнева основа»;
- «reads as» → «здається», «має вигляд»; «sits» → «лежить», «закріплений», «розташований»; «length» про волосся → «волосся», «пасма» («якщо волосся тонке», а не «якщо довжина тонка»);
- «parting» → «проділ»: проділ «роблять», «зміщують», «переносять», а не «розділяють».
Читачка не знає про картку й знімок: жодних слів «фото», «знімок», «картка», «опис», «ракурс», жодних «не видно», «не вгадати», «неможливо визначити» – чого не знаєш, про те мовчи. Не описуй, яке щось «на дотик», якщо цього немає в картці.`;
const N_SEO_SYS = (main: string) => `

ПОШУК. Заголовки секцій уже містять фрази, якими цю тему шукають у Google, – заголовків не змінюй і дослівно в абзаці не повторюй.
- Головна назва теми «${main}» – дослівно один раз у першому або другому реченні вступу і ще раз у висновку. Крім того, в одному-двох абзацах кожної частини статті (не більше) назви тему цими самими словами у відмінку, якого вимагає речення. У решті абзаців називай варіант своїми словами; граматика завжди важливіша за точність фрази. Слів «фото», «ідеї», «варіанти» як частини назви в речення не вставляй.
- alt: приблизно в кожному другому alt назви тему її головним словом у природній словоформі; усі alt різні, без року.`;

/** Приёмы-проверки и обстоятельства, которые автор любит повторять из абзаца в абзац: что из них уже есть в тексте. */
const DEVICES: Array<[string, RegExp]> = [
  ["«перед виходом із салону / з дому»", /перед виходом/i], ["оцінка біля вікна чи за денного світла", /біля вікна|денн\S+ світл/i], ["дзеркало (зокрема друге)", /дзеркал/i],
  ["порівняння з бровою", /бров/i], ["зібрати волосся у хвіст для перевірки", /зберіть[^.]{0,30}хвіст/i], ["тестове пасмо чи покриття на одному нігті", /тестов|на одному нігті|окремому пасмі/i],
  ["набрати текст чи надрукувати для перевірки довжини", /набр\S+ [^.]{0,20}(рядк|текст|повідомл)|друку/i], ["присісти, нахилитися чи підняти руки в примірювальній", /присядьте|нахиліться|підніміть руки/i],
  ["палітра чи зразок, прикладені до волосся або шкіри", /палітр|прикла\S+ зраз/i], ["фото майстрові", /покажіть[^.]{0,20}фото/i],
];
export const usedDevices = (text: string): string[] => DEVICES.filter(([, re]) => re.test(text)).map(([name]) => name);

export async function nDraft(E: Engine, an = 1): Promise<Art> {
  const cfg = E.cfg, t = E.t; const p = E.plan, ps = E.ps; const kn = E.know;
  const V = NVAR; const live = V.includes("L") ? E.live() : []; const liveUsed = new Set<string>(); const tagsAll = E.tags; const keys = V.includes("S") ? E.keys : null;
  const ang = E.angles ?? null;
  const liveBy: Record<number, any[]> = {}; const liveM = V.includes("M") ? E.live() : []; const sysAdd = (live.length ? N_LIVE_SYS : "") + (liveM.length ? N_MOVE_SYS : "") + (V.includes("D") ? N_DICT_SYS : "") + (keys ? N_SEO_SYS(keys.main) + (cfg.seo_add ?? "") : "") + (ang ? ANGLE_SYS : "") + (ang?.kb ? KB_SYS : "");
  const order = p.order; const nParts = 2, per = Math.ceil(order.length / nParts);
  // «12-14 конкретних порад» в правилах автора рассчитаны на 20 секций: при другом числе секций — те же 60–70 %.
  // Текст v2 (FASHION_TEXT=v2, см. v2.ts): короткие правила автора, меньше заданий на абзац. Под слоем углов не действует.
  const v2 = TEXT_V2 && !ang; const tipsKind = v2 ? tipsV2(an) : null;
  const authorSys = v2 ? authorV2(cfg.author_sys(t)) : order.length === 20 ? cfg.author_sys(t) : cfg.author_sys(t).replace("12-14 конкретних порад", `${Math.round(order.length * 0.6)}-${Math.round(order.length * 0.7)} конкретних порад`);
  const paras: any[] = []; let intro = "", last: any = {}, cost = 0, sec = 0, prev = ""; const liveSits = new Set<string>(); let checkN = 0; const vsTaken = new Set<string>(); let vsCost = 0;
  for (let part = 0; part < nParts; part++) {
    const chunk = order.slice(part * per, (part + 1) * per); if (!chunk.length) continue;
    const tasks: string[] = [], fields: string[] = [];
    if (part === 0) { tasks.push(`intro – один абзац на ${v2 ? "80-110" : "65-85"} слів: ${v2 ? introV2(cfg, t, an) : cfg.intro_task(t)}; містить «${keys?.main ?? t.key}» і «${cfg.year}»${keys?.general?.length ? `; якщо лягає природно, вжий у вступі ще одну назву: ${keys.general.slice(0, 2).map((x) => `«${x}»`).join(" або ")}` : ""}`); fields.push(`"intro":""`); }
    tasks.push(`по абзацу на кожен ${cfg.unit_low} нижче, ${ang ? "обсяг і кут кожного вказано біля секції" : v2 ? "70-100 слів кожен" : `${cfg.para_len} кожен`}, у цьому порядку; до кожного caption (підпис: одне речення на 12-22 слова, лише видиме: ${cfg.caption_what}) та alt (8-14 слів)`); fields.push(ang ? `"sections":[{"caption":"","alt":"","p":"","steps":[]}]` : `"sections":[{"caption":"","alt":"","p":""}]`);
    if (part === nParts - 1) {
      if (tipsKind) { tasks.push(`підсумковий блок на тему «${tipsKind}»: tips_h2 – його назва (живе речення на 4-9 слів, без двокрапки й року); tips_p – абзац на 40-60 слів; tips_list – 4 пункти по 12-22 слова, кожен – одна конкретна думка, яка випливає з написаного вище, без нових фактів`); fields.push(`"tips_h2":"","tips_p":"","tips_list":["","","",""]`); }
      else { tasks.push(`tips_p – абзац на 40-60 слів до блоку «${p.tips_h2}»; tips_list – 4 пункти по 12-22 слова: ${(p.tips_points ?? []).join(" | ")}`); fields.push(`"tips_p":"","tips_list":["","","",""]`); }
      tasks.push(`outro – 2-3 речення, 35-55 слів, містить «${cfg.year}» один раз${keys ? `, і «${keys.main}» один раз` : ""}`); fields.push(`"outro":""`);
    }
    const nK = 4;
    const knowTxt = kn.length ? `${cfg.know_title(t)} (англійською; це знання, а не план – візьми ${nK}-${nK + 1} спостереження на цю частину статті, лише туди, де воно справді стосується того, що є в картці, і перекажи по-своєму):\n${kn.map((k) => `- ${k.text}`).join("\n")}\n\n` : "";
    const h2at = (kk: number) => { const h = String(keys?.h2?.[String(kk)] ?? "").trim(); return h.length >= 12 && h.length <= 72 && !/20\d\d|:/.test(h) ? h : p.photos[kk - 1].h2; };
    // Пробная ветка «verbalized sampling»: первые предложения обычных блоков выбираются отдельным вызовом из редких вариантов.
    let vsFirst: Record<number, string> = {};
    if (ang && ANGLES_VS) {
      const bl = chunk.map((k, i) => ({ k, s: ang.slots[part * per + i], n: i + 1 })).filter((x) => x.s && x.s.voice === "none" && x.s.form === "para" && x.s.angle !== "check");
      const vr = await vsOpeners(E.call, LP, authorSys, bl.map((x) => ({ n: x.n, head: h2at(x.k), card: card20(ps, x.k), task: angleTask(x.s, E.niche, "", "").split("\n")[0].replace(/^[^:]+:\s*/, ""), opener: x.s.opener ?? "" })), vsTaken);
      vsFirst = vr.first; cost += vr.cost; sec += vr.sec; vsCost += vr.cost;
    }
    const body = chunk.map((k, i) => {
      const ii = part * per + i; const slot = ang?.slots[ii] ?? null;
      const moveText = (m: string) => cfg.moves?.[m] ?? (m === "voice" && cfg.voice_as ? N_MOVES[m].replace("майстриня каже клієнтці в кріслі", cfg.voice_as) : N_MOVES[m]);
      const mvs = Object.keys(N_MOVES).filter((m) => !(V.includes("D") && m === "sense") && !((ang || v2) && m === "voice")); const mv = mvs[(ii * 3 + an * 5) % mvs.length];
      const LEN = [55, 85, 65, 95, 50, 75], ROLE = ["спостереження і одна порада", "одна порада з поясненням, чому вона працює", "застереження і що зробити натомість", "порівняння з попереднім варіантом і одна порада", "дві короткі поради"];
      const vline = V.includes("V") ? `\nобсяг: близько ${LEN[(ii + an) % LEN.length]} слів; роль абзацу: ${ROLE[(ii * 2 + an) % ROLE.length]}` : "";
      // Образцы хода: без первого лица (в банке «voice» майстриня говорит про себе — автор переносил «я» в текст) и с разными
      // бытовыми сценами: образец со сценой, которая в образцах этой статьи уже была, берём только если других нет.
      const pickM = () => {
        const pool = liveM.filter((b) => b.move === mv && !liveUsed.has(b.id) && !firstPerson(String(b.text)).length).map((b, j) => ({ b, s: rnd26(an * 31 + 5, ii * 700 + j) })).sort((a, b) => b.s - a.s).map((x) => x.b);
        const fresh = pool.filter((b) => !sitsIn(cfg, b.text).some((n) => liveSits.has(n)));
        const got = (SITS_ON ? [...fresh, ...pool.filter((b) => !fresh.includes(b))] : pool).slice(0, 2);
        for (const b of got) for (const n of sitsIn(cfg, b.text)) liveSits.add(n);
        return got;
      };
      const lv = V.includes("M") ? pickM() : live.length ? nLivePick(E, live, tagsAll.find((x) => Number(x.k) === k) ?? {}, liveUsed, an * 31 + 5, ii, 4) : []; liveBy[k] = lv; for (const b of lv) liveUsed.add(b.id);
      const h2of = (kk: number) => { const h = String(keys?.h2?.[String(kk)] ?? "").trim(); return h.length >= 12 && h.length <= 72 && !/20\d\d|:/.test(h) ? h : p.photos[kk - 1].h2; };
      const acts = cfg.check_acts ?? [];
      // Бытовая сцена на выбор: код раздаёт сцены из словаря ниши по кругу (каждая — не больше чем в двух абзацах), чтобы автор не
      // брал одну и ту же «клавиатуру» в восьми секциях и при этом не оставался без сцен совсем (замер 25.12.2026: при одном запрете
      // сцен в статье становилось втрое меньше, судьи снижали «живость»; при сцене в каждом абзаце автор притягивал её силой, судьи
      // снижали «пользу»). Сцену получает каждый третий абзац; абзацам с проверкой она не даётся — там уже есть действие.
      const scenes = SITS_ON ? cfg.scenes ?? [] : [];
      const sn = Math.floor(ii / 3) * 2 + an * 3;
      const sceneLine = scenes.length >= 6 && ii % 3 === 1 ? `\nпобутова сцена на вибір (бери лише якщо вона прямо пов’язана з тим, що є в картці, – довжиною, формою, деталлю – і дає читачці практичний висновок; зв’язок натягнутий – не бери жодної й напиши абзац без неї): ${scenes[sn % scenes.length]}; ${scenes[(sn + 1) % scenes.length]}` : "";
      const checkLine = acts.length ? cfg.check.replace(/\([^)]*\)/, `(${acts[((slot ? checkN : Math.floor(ii / 3)) + an) % acts.length]})`) + "; речення з перевіркою почни інакше, ніж в інших абзацах" : cfg.check;
      if (slot) {
        // Слой углов: вместо роли и проверки в каждом третьем абзаце — угол, форма, зачин и голос, назначенные кодом. «Ход» с образцами
        // остаётся у обычных абзацев; у блоков с голосом, коротких и списком его нет (два задания на два предложения мешают друг другу).
        if (slot.angle === "check") checkN++;
        const plain = slot.voice === "none" && slot.form === "para";
        const lvA = plain && V.includes("M") ? lv : []; liveBy[k] = lvA;
        const shapeA = lvA.length && !ang?.kb ? `\nхід абзацу (вказівка тобі, у текст її слова не йдуть): ${moveText(mv)}\nзразки ходу (про інше; не переписуй):\n${lvA.map((b) => `- ${b.text}`).join("\n")}` : "";
        return `${cfg.unit} ${i + 1} (заголовок секції: «${h2of(k)}»)\n${card20(ps, k)}\n${angleTask(slot, E.niche, checkLine, ii > 0 ? h2of(order[ii - 1]) : "", vsFirst[i + 1])}${shapeA}${plain && ii % 3 === 1 && !ang?.kb ? sceneLine : ""}`;
      }
      const shape = V.includes("M") ? `\nхід абзацу (вказівка тобі, у текст її слова не йдуть): ${moveText(mv)}\nзразки ходу (про інше; не переписуй):\n${lv.map((b) => `- ${b.text}`).join("\n")}` : V.includes("R") ? "" : `\nзачин абзацу: ${cfg.opens[(ii * 3 + an) % cfg.opens.length]}\nфінал абзацу: ${cfg.ends[((ii + 1) * 3 + an) % cfg.ends.length]}`;
      // v2: ход с образцами — в каждом втором абзаце, проверка — в трёх абзацах на 20 секций, без «роли» и сцены на выбор.
      if (v2) return `${cfg.unit} ${i + 1} (заголовок секції: «${h2of(k)}»)\n${card20(ps, k)}${ii % 2 === 0 && lv.length ? shape : ""}${ii % 7 === 3 ? `\n${checkLine}` : ii % 3 === 1 ? `\nадресна порада (одне речення в цьому абзаці): ${adviceV2(cfg, ii, an)}` : ""}${ii % 5 !== 0 ? "\nпочаток абзацу: не з прийменника «На» і не з того слова, яким починається заголовок секції" : ""}`;
      return `${cfg.unit} ${i + 1} (заголовок секції: «${h2of(k)}»)\n${card20(ps, k)}${shape}${vline}${ii % 3 === 0 ? `\n${checkLine}` : ""}${sceneLine}` + (lv.length && !V.includes("M") ? `\nживі фрази-зразки (не переписуй):\n${lv.map((b) => `- ${b.text}`).join("\n")}` : "");
    }).join("\n\n");
    // Учёт использованного: что из бытовых ситуаций уже было в написанной части (считает код по словарю ниши).
    const usedSits: Record<string, number> = {}; for (const s of paras) for (const n of sitsIn(cfg, s.p)) usedSits[n] = (usedSits[n] ?? 0) + 1;
    const twice = Object.entries(usedSits).filter(([, n]) => n >= 2).map(([n]) => n);
    const usedTxt = !SITS_ON || ang?.kb || v2 ? "" : `\nПобутові ситуації з життя читачки (що вона робить руками, з одягом, удома, на роботі, надворі) доречні там, де картка справді дає для них підставу, – приблизно в кожному другому абзаці: на них видно, як поводиться варіант. Вони різні: одна й та сама ситуація чи перевірка – щонайбільше у двох абзацах усієї статті.${part > 0 && twice.length ? ` У написаній частині вже двічі були (тут їх не згадуй зовсім): ${twice.join("; ")}.` : ""}\n`;
    // v2: приёмы-проверки, которые уже были в написанной части, во второй части не повторяются («перед виходом із салону» ×4, «біля вікна» ×4).
    const devUsed = v2 && part > 0 ? usedDevices(paras.map((x) => String(x.p ?? "")).join(" ")) : [];
    const devTxt = devUsed.length ? `\nЦі прийоми вже були в написаній частині – у нових абзацах їх не вживай зовсім: ${devUsed.join("; ")}.\n` : "";
    const startsTxt = (ang || v2) && part > 0 ? `\nПерші слова вже написаних абзаців (так нові абзаци не починай): ${paras.map((x) => String(x.p ?? "").split(/\s+/).slice(0, 3).join(" ")).join(" | ")}\n` : "";
    const user = `Заголовок статті: ${p.h1_plain}\n` + (part > 0 ? `\nПопередню частину вже написано – продовжуй тим самим голосом, не повторюй її зворотів, зачинів і думок:\n${prev}\n` : "") + startsTxt + devTxt + usedTxt + `\nНапиши:\n${tasks.map((x, i) => `${i + 1}) ${x};`).join("\n")}\n\n${knowTxt}${body}\n\nТільки JSON: {${fields.join(",")}} – ${chunk.length} секцій.`;
    // Ответ автора проверяем по содержанию, а не только по числу секций: модель изредка отдаёт подпись и абзац отдельными
    // элементами (замер 25.12.2026: в 1 статье из 16 у десяти секций абзац или подпись были пустыми). Такие куски склеиваем,
    // не вышло — один повтор вызова, потом ошибка шага (очередь повторит).
    const fullSec = (s: any) => `${s?.p ?? ""} ${Array.isArray(s?.steps) ? s.steps.join(" ") : ""}`.trim().split(/\s+/).length >= (ang ? 14 : 20) && String(s?.caption ?? "").trim().length >= 10;
    const glue = (ss: any[]) => {
      const out: any[] = []; let cur: any = null;
      for (const s of ss) {
        if (!s || typeof s !== "object") continue;
        const clash = cur && ["p", "caption"].some((f) => String(cur[f] ?? "").trim() && String(s[f] ?? "").trim());
        if (!cur || clash) { if (cur) out.push(cur); cur = { ...s }; } else cur = { ...cur, ...Object.fromEntries(Object.entries(s).filter(([, v]) => String(v ?? "").trim())) };
      }
      if (cur) out.push(cur); return out;
    };
    let j: any = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await E.call(LP, authorSys + sysAdd, user, 1500 + chunk.length * 900, 0.9);
      cost += r.cost; sec += r.sec; j = r.json;
      let ss: any[] = Array.isArray(j?.sections) ? j.sections : [];
      if (ss.length > chunk.length && ss.some((s) => !fullSec(s))) ss = glue(ss);
      if (ss.length >= chunk.length && ss.slice(0, chunk.length).every(fullSec)) { j.sections = ss; break; }
      if (attempt === 1) throw new Error(`часть ${part + 1}: секций ${ss.length} из ${chunk.length} либо пустые абзацы или подписи`);
    }
    if (part === 0) intro = String(j.intro ?? "");
    // Список шагов остаётся только у блока-инструкции и только полноценный (3–5 непустых пунктов); иначе поле убирается.
    if (ang) chunk.forEach((_k, i) => { const s2 = j.sections[i]; const st = (Array.isArray(s2.steps) ? s2.steps : []).map((x: any) => String(x ?? "").replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean); if (ang.slots[part * per + i]?.form === "list" && st.length >= 3 && st.length <= 5) s2.steps = st; else delete s2.steps; });
    chunk.forEach((k, i) => paras.push({ ...j.sections[i], k, h2: keys?.h2?.[String(k)] && String(keys.h2[String(k)]).length >= 12 && String(keys.h2[String(k)]).length <= 72 && !/20\d\d|:/.test(String(keys.h2[String(k)])) ? String(keys.h2[String(k)]).trim() : p.photos[k - 1].h2, first: true }));
    last = j; prev = [intro, ...paras.map((x) => x.p ?? "")].join("\n");
  }
  const w4 = (x: string) => { const w = x.toLowerCase().replace(/[^a-zа-яіїєґ'ʼ’ -]/gi, " ").split(/\s+/).filter(Boolean); const o = new Set<string>(); for (let q = 0; q + 4 <= w.length; q++) o.add(w.slice(q, q + 4).join(" ")); return o; };
  let copied = 0; for (const s of paras) { const mine = w4(String(s.p ?? "")); for (const b of liveBy[s.k] ?? []) if ([...w4(b.text)].some((g) => mine.has(g))) { copied++; break; } }
  return { w1: { intro, sections: paras }, w2: { sections: [], tips_p: last.tips_p, tips_list: last.tips_list, outro: last.outro, h1: p.h1_plain, hyp: VARIANT, ...(tipsKind && /^.{10,90}$/.test(String(last.tips_h2 ?? "").trim()) && !/[:!]|20\d\d/.test(String(last.tips_h2)) ? { tips_h2: String(last.tips_h2).trim().replace(/\.$/, "") } : {}) }, cost, sec, steps: [{ step: `автор${V ? ` вариант ${V}` : ""}${live.length || liveM.length ? `, абзацев с куском образца: ${copied}` : ""}${ang ? `; ${ang.note}${vsCost ? `; первые предложения отдельным вызовом $${vsCost.toFixed(4)}` : ""}` : ""}`, model: LP, cost, sec }] };
}

// --- подбор по признакам: общий для порад, вставок и фактов ---
/** Одежда: признак-вид даёт и признак-род («skirt-midi» → «skirt»), в банке фактов встречаются оба. */
const GENERIC_RE = /^(skirt|jeans|trousers|dress|boots)-/;
const withGeneric = (cfg: NCfg, have: string[]): string[] => (cfg.tag_generic ? [...have, ...have.filter((h) => GENERIC_RE.test(h)).map((h) => h.split("-")[0])] : have);
export function nScore(E: Pick<Engine, "cfg" | "t">, b: any, tg: any, strict: string[]): number {
  const cfg = E.cfg; const imp: Record<string, string[]> = E.t.implied ?? {}; let s = 0, miss = false, hard = false, any = false;
  for (const key of Object.keys(cfg.w_tag)) {
    const want = arr(b.tags?.[key]); if (!want.length) continue; any = true;
    const have = withGeneric(cfg, [...arr(tg[key]), ...arr(imp[key])]); const hit = want.filter((w) => have.includes(w)).length;
    if (hit) { s += cfg.w_tag[key] * Math.min(hit, 2); hard = true; }
    else if (strict.includes(key)) miss = true;
  }
  if (!any && b.type && ["price", "care", "lifespan", "expert"].includes(b.type)) return 1.5; // факт без признаков – общий для ниши
  return miss || !hard || s < cfg.min ? 0 : s;
}
export type NIns = { type: string; item: any; ex: any[] };
export function nLayout(E: Engine, seed: number, target: number, ban: Set<string>, nRefs = 4, tipsN = 6): { tipIdx: Set<number>; refs: Record<number, any[]>; bt: Record<number, any>; plan: Record<number, NIns> } {
  const cfg = E.cfg; const order = E.plan.order; const tags = E.tags; const tOf = (k: number) => tags.find((x) => Number(x.k) === k) ?? {};
  const used = new Set<string>(ban); const moveN: Record<string, number> = {};
  // порады: шесть на статью, по nRefs примеров банка на каждую (в бою два, см. BLOCKS_SLIM)
  const tipsBank = E.bank("tips"); const tipIdx = new Set<number>(); const refs: Record<number, any[]> = {}; const bt: Record<number, any> = {};
  const tryTip = (i: number) => {
    const tg = tOf(order[i]);
    const sc = tipsBank.filter((b) => !used.has(b.id) && (moveN[b.move] ?? 0) < 2).map((b, j) => ({ b, s: nScore(E, b, tg, cfg.strict) + rnd26(seed, i * 500 + j) * 0.9 })).filter((x) => x.s >= cfg.min).sort((a, b) => b.s - a.s).slice(0, nRefs).map((x) => x.b);
    if (sc.length < 2) return false;
    for (const b of sc) used.add(b.id); moveN[sc[0].move] = (moveN[sc[0].move] ?? 0) + 1;
    tipIdx.add(i); refs[order[i]] = sc; bt[order[i]] = sc[0]; return true;
  };
  let last = -3; for (let i = 0; i < order.length && tipIdx.size < tipsN; i++) { if (i - last < 3) continue; if (tryTip(i)) last = i; }
  for (let i = 0; i < order.length && tipIdx.size < tipsN; i++) { if (tipIdx.has(i) || tipIdx.has(i - 1) || tipIdx.has(i + 1)) continue; tryTip(i); }
  // Добор до шести (24.12.2026): в узкой теме подходящих образцов мало (мідний колір: ~16 записей банка на всю статью, по 4 на пораду —
  // хватало на четыре порады). Берём лучшие по счёту из оставшихся: без порога cfg.min, а записи без строгих признаков
  // (общие для ниши: відростання, вимивання тону) тоже годятся. Запись с чужим строгим признаком (інша база, інша форма) не берём.
  const looseTip = (i: number) => {
    const tg = tOf(order[i]); const imp: Record<string, string[]> = E.t.implied ?? {};
    const sc = tipsBank.filter((b) => !used.has(b.id) && (moveN[b.move] ?? 0) < 3).map((b, j) => {
      let s = 0, strictTags = 0, strictHit = 0;
      for (const key of Object.keys(cfg.w_tag)) {
        const want = arr(b.tags?.[key]); if (!want.length) continue;
        const have = withGeneric(cfg, [...arr(tg[key]), ...arr(imp[key])]); const hit = want.filter((w) => have.includes(w)).length;
        if (cfg.strict.includes(key)) { strictTags++; if (hit) strictHit++; }
        s += cfg.w_tag[key] * Math.min(hit, 2);
      }
      const ok = strictTags ? strictHit > 0 : true;
      return { b, s: ok ? s + (strictTags ? 0 : 0.5) + rnd26(seed, i * 500 + j) * 0.9 : -1 };
    }).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, nRefs).map((x) => x.b);
    if (sc.length < 2) return false;
    for (const b of sc) used.add(b.id); moveN[sc[0].move] = (moveN[sc[0].move] ?? 0) + 1;
    tipIdx.add(i); refs[order[i]] = sc; bt[order[i]] = sc[0]; return true;
  };
  for (let i = 0; i < order.length && tipIdx.size < tipsN; i++) { if (tipIdx.has(i) || tipIdx.has(i - 1) || tipIdx.has(i + 1)) continue; looseTip(i); }
  // вставки: типы по очереди, не рядом одинаковые, не три блока подряд
  const banks: Record<string, any[]> = {}; for (const f of cfg.ins_pract) banks[f] = E.bank(f);
  const facts = E.facts().filter((f) => !(f.type === "price" && f.expires && f.expires < E.today)); const fType = (f: any) => (f.type === "lifespan" ? "care" : f.type);
  const q0 = cfg.ins_queue; const queue = [...q0.slice(seed % q0.length), ...q0.slice(0, seed % q0.length)];
  const plan: Record<number, NIns> = {}; const cnt: Record<string, number> = {};
  const has = (i: number) => tipIdx.has(i) || plan[i] !== undefined; const typeAt = (i: number) => (tipIdx.has(i) ? "tip" : plan[i]?.type);
  let total = 0;
  for (let round = 0; round < 2 && total < target; round++) {
    for (const ty of queue) {
      if (total >= target) break;
      const max = ty === "price" ? 1 : round + 1; if ((cnt[ty] ?? 0) >= max) continue;
      const isP = cfg.ins_pract.includes(ty); const pool = isP ? banks[ty] : facts.filter((f) => fType(f) === ty);
      let best: { i: number; s: number; item: any } | null = null;
      for (let i = 0; i < order.length; i++) {
        if (has(i) || typeAt(i - 1) === ty || typeAt(i + 1) === ty) continue;
        if ((has(i - 1) && has(i - 2)) || (has(i + 1) && has(i + 2)) || (has(i - 1) && has(i + 1))) continue;
        const tg = tOf(order[i]);
        pool.forEach((b, j) => {
          if (used.has(b.id)) return;
          const s0 = nScore(E, b, tg, isP ? cfg.strict : cfg.strict_fact); if (!s0) return;
          // цена премиум-сегмента — после массового и среднего (как в тесте одежды)
          const s = (s0 + (b.geo === "UA" ? 1 : 0)) * (b.type === "price" && /prem|lux/i.test(String(b.segment ?? "")) ? 0.45 : 1) + rnd26(seed, i * 1000 + j) * 2.6;
          if (!best || s > best.s) best = { i, s, item: b };
        });
      }
      if (!best) continue;
      const bb = best as { i: number; s: number; item: any }; let ex: any[] = [];
      if (isP) {
        const tg = tOf(order[bb.i]);
        ex = banks[ty].filter((b) => !used.has(b.id)).map((b, j) => ({ b, s: nScore(E, b, tg, cfg.strict) + rnd26(seed, j) * 0.9 })).filter((x) => x.s >= cfg.min).sort((a, b) => b.s - a.s).slice(0, nRefs).map((x) => x.b);
        if (ex.length < 2) continue;
        for (const b of ex) { used.add(b.id); ban.add(b.id); }
      } else { used.add(bb.item.id); ban.add(bb.item.id); }
      plan[bb.i] = { type: ty, item: bb.item, ex }; cnt[ty] = (cnt[ty] ?? 0) + 1; total++;
    }
  }
  return { tipIdx, refs, bt, plan };
}
export const nLayoutStr = (E: Pick<Engine, "plan">, L: ReturnType<typeof nLayout>) => E.plan.order.map((_k, i) => (L.tipIdx.has(i) ? "TIP" : L.plan[i] ? `${L.plan[i].type}:${L.plan[i].item.id}` : "·")).join(" | ");

/**
 * Сколько материала получает сильная модель на порады и вставки. Замер «до 4 центов» 25.12.2026 (8 статей, три судьи по блокам,
 * два круга, оценки язык / факты / живость / польза): «как было» (4 образца банка на блок, порады в плане статьи целиком) —
 * порады 7,2 / 8,2 / 6,5 / 6,5, вставки из практики 8,0 / 7,9 / 6,8 / 6,7; «сжато» (2 образца, порады в плане началом) —
 * порады 7,9 / 8,4 / 7,2 / 7,0, вставки из практики 8,0 / 8,2 / 7,0 / 6,7. Вход модели 14,9 → 11,5 тыс. токенов на статью.
 * Дешёвая модель (gpt-6-luna-pro, gpt-5.6-luna) на этих шагах судьями отклонена: польза и верность фактам ниже на 0,6–2 балла.
 */
export type BlockOpts = { refs: number; slim: boolean };
export const BLOCKS_V1: BlockOpts = { refs: 4, slim: false };
export const BLOCKS_SLIM: BlockOpts = { refs: 2, slim: true };
const headWords = (t: string, n: number) => { const w = String(t ?? "").split(/\s+/).filter(Boolean); return w.length > n ? `${w.slice(0, n).join(" ")}…` : w.join(" "); };

export async function nTips(E: Engine, a0: Art, bt: Record<number, any>, refs: Record<number, any[]>, o: BlockOpts = BLOCKS_V1): Promise<Art> {
  const cfg = E.cfg; const a = clone(a0); const ps = E.ps; const secs: any[] = a.w1.sections;
  const target = secs.map((s, i) => ({ s, i })).filter((x) => bt[x.s.k]); if (!target.length) return a;
  const outline = `ВСТУП: ${a.w1.intro}\n\nСЕКЦІЇ СТАТТІ ПО ПОРЯДКУ:\n${secs.map((s, i) => `${i + 1}. ${s.h2}`).join("\n")}`;
  const body = target.map((x) => `### s${x.i + 1} «${x.s.h2}»\nКАРТКА:\n${card20(ps, x.s.k)}\nАБЗАЦ РЕДАКТОРКИ: ${x.s.p}\n${(refs[x.s.k] ?? []).slice(0, o.refs).map((b) => `ЗРАЗОК (${b.trick}): ${b.text}`).join("\n")}`).join("\n\n");
  const user = `${outline}\n\n${cfg.units_upper}, ДО ЯКИХ ПОТРІБНА ПОРАДА:\n\n${body}\n\nТільки JSON: {"tips":[{"id":"s1","tip":""}]} – ${target.length} записів.`;
  const r = await E.call(TERRA26, cfg.tips_sys, user, Math.max(1900, 320 * target.length), 0.8); let n = 0;
  for (const t of (r.json?.tips ?? []) as any[]) { const s = secs[Number(String(t.id).replace("s", "")) - 1]; if (s && t.tip) { s.tip = String(t.tip); n++; } }
  a.cost += r.cost; a.sec += r.sec; a.steps.push({ step: `порады сильной моделью (${n} из ${target.length})`, model: TERRA26, cost: r.cost, sec: r.sec });
  return a;
}
export async function nIns(E: Engine, a0: Art, plan: Record<number, NIns>, o: BlockOpts = BLOCKS_V1): Promise<Art> {
  const cfg = E.cfg; const a = clone(a0); const ps = E.ps; const secs: any[] = a.w1.sections;
  const idx = Object.keys(plan).map(Number).filter((i) => secs[i]).sort((x, y) => x - y); if (!idx.length) return a;
  const outline = `ВСТУП: ${a.w1.intro}\n\nСЕКЦІЇ СТАТТІ ПО ПОРЯДКУ:\n${secs.map((s, i) => `${i + 1}. ${s.h2}${s.tip ? `\n   (уже є порада: ${o.slim ? headWords(s.tip, 14) : s.tip})` : ""}`).join("\n")}`;
  const body = idx.map((i) => {
    const p = plan[i], s = secs[i]; const f = p.item;
    const src = cfg.ins_pract.includes(p.type)
      ? p.ex.slice(0, o.refs).map((b) => `ЗРАЗОК: ${b.format === "checklist" ? `${b.lead} | ${(b.items ?? []).join(" | ")}` : b.text}`).join("\n")
      : `ФАКТ: ${f.claim_uk}\nджерело: ${srcName26(f)}${f.type === "price" ? `; ${cfg.price_who ?? "салон"}: ${f.who}` : f.type === "expert" ? `; експерт: ${f.who}` : ""}; коли: ${f.when}`;
    return `### s${i + 1} «${s.h2}» – ТИП: ${p.type} «${cfg.ins_names[p.type]}»\nКАРТКА:\n${card20(ps, s.k)}\nАБЗАЦ: ${s.p}\n${src}`;
  }).join("\n\n");
  const user = `${outline}\n\n${cfg.units_upper}, ДО ЯКИХ ПОТРІБНА ВСТАВКА:\n\n${body}\n\nТільки JSON: {"ins":[{"id":"s1","text":"","lead":"","items":[]}]} – ${idx.length} записів; для checklist заповни lead та items, для решти – text.`;
  const r = await E.call(TERRA26, o.refs === 4 ? cfg.ins_sys : cfg.ins_sys.replace("чотири записи редакційного банку", "записи редакційного банку"), user, Math.max(2800, 470 * idx.length), 0.8);
  const g = E.gloss; const rules: Array<{ re: string; to: string }> = [...(g.items as GlossItem[]).filter((x) => x.mode === "replace"), ...g.euphony.rules];
  const fix = (t0: string) => { let s = String(t0 ?? ""); for (const ru of rules) s = s.replace(new RegExp(ru.re, "g"), (...m) => ru.to.replace(/\$(\d)/g, (_x, d) => m[Number(d)] ?? "")); return s.trim(); };
  let n = 0, dropped = 0; const kinds: string[] = [];
  for (const t of (r.json?.ins ?? []) as any[]) {
    const i = Number(String(t.id).replace("s", "")) - 1; const p = plan[i]; const s = secs[i]; if (!p || !s) continue;
    const ins: any = { type: p.type, title: cfg.ins_names[p.type] };
    if (p.type === "checklist") { ins.lead = fix(t.lead); ins.items = (Array.isArray(t.items) ? t.items : []).map((x: any) => fix(String(x))).slice(0, 3); if (!ins.lead || ins.items.length !== 3) continue; }
    else { ins.text = fix(t.text); if (ins.text.split(/\s+/).length < 22) continue; }
    if (cfg.ins_pract.includes(p.type)) ins.ex = p.ex.map((b) => b.id);
    else {
      const f = p.item; ins.fact = { id: f.id, type: f.type, who: f.who, claim_uk: f.claim_uk, source_name: srcName26(f), source_url: f.source_url, when: f.when, conf: f.conf };
      const base = `${f.claim_uk} ${f.when} ${f.who} ${f.source_name}`.toLowerCase();
      const num = (x: string) => (x.match(/\d[\d\s.,]*\d|\d/g) ?? []).map((y) => y.replace(/[\s.,]/g, ""));
      const baseNums = num(base); const badNum = num(ins.text).filter((x) => !baseNums.some((b) => b === x || b.includes(x)));
      const caps = (ins.text.match(/(?<![.!?]\s)(?<!^)[A-ZА-ЯІЇЄҐ][\w\u0400-\u04FF'’-]{3,}/g) ?? []).filter((w: string) => !base.includes(w.toLowerCase().slice(0, 4)));
      ins.flags = { badNum, caps, noSource: !ins.text.toLowerCase().includes(srcName26(f).toLowerCase().split(/[\s(]/)[0].slice(0, 4)) };
      // Вставка с числом, которого нет в проверенном факте (чужая цена, срок, год), в статью не идёт: правило владельца «факты и цены —
      // только из проверенной базы». До 26.12.2026 флаг только считался; в бою таких вставок не было (0 из 116), это страховка.
      // Год статьи («2027») чужим числом не считается.
      const artYear = (String(cfg.year).match(/\d{4}/) ?? [""])[0];
      if (badNum.some((x) => x !== artYear)) { dropped++; continue; }
    }
    s.ins = ins; n++; kinds.push(p.type);
  }
  a.cost += r.cost; a.sec += r.sec; a.steps.push({ step: `вставки (${n} из ${idx.length}): ${kinds.join(", ")}${dropped ? `; не взято вставок с числом вне факта: ${dropped}` : ""}`, model: TERRA26, cost: r.cost, sec: r.sec });
  return a;
}

// ----- проверка кодом после написания: словарь ошибок + повторы; правка только провинившихся абзацев -----
// С 25.12.2026 та же проверка ловит ещё три вещи (правка тем же точечным вызовом, что и словарь):
//  - «sit»: одна бытовая ситуация или проверка (словарь ниши cfg.sits) больше чем в двух абзацах статьи;
//  - «label»: название хода абзаца, вынесенное в текст («Чесний мінус:», «Коротке тверде правило:»);
//  - «first»: первое лицо вне прямой речи («Помітила, що…», «я б запитала») — опыт авторки не выдумываем.
// Кроме абзацев секций проверяются вступление, абзац блока порад и вывод (только словарь, ярлыки и первое лицо).
export type GlossItem = { id: string; mode: string; re: string; to: string; why: string };
type Flag = { i: number; frag: string; hint: string; kind: "gloss" | "repeat" | "sit" | "label" | "first" | "card" };
type Unit = { id: string; k: number | null; sec: boolean; get: () => string; set: (v: string) => void };
const SIT_MAX = 2;
function unitsOf(a: Art, cfg?: NCfg): Unit[] {
  const secs: any[] = a.w1.sections;
  const u: Unit[] = secs.map((s, i) => ({ id: `s${i + 1}`, k: Number(s.k), sec: true, get: () => String(s.p ?? ""), set: (v: string) => { s.p = v; } }));
  if (cfg?.check_captions) secs.forEach((s, i) => { if (String(s.caption ?? "").trim()) u.push({ id: `c${i + 1}`, k: Number(s.k), sec: false, get: () => String(s.caption ?? ""), set: (v: string) => { s.caption = v; } }); });
  if (String(a.w1.intro ?? "").trim()) u.push({ id: "intro", k: null, sec: false, get: () => String(a.w1.intro ?? ""), set: (v) => { a.w1.intro = v; } });
  for (const f of ["tips_p", "outro"]) if (a.w2 && String(a.w2[f] ?? "").trim()) u.push({ id: f, k: null, sec: false, get: () => String(a.w2[f] ?? ""), set: (v) => { a.w2[f] = v; } });
  return u;
}
/** baseSits — сколько раз ситуация уже встретилась вне проверяемых кусков (для порад и вставок: счёт по абзацам статьи). */
function scanArt(E: Pick<Engine, "gloss" | "cfg" | "ps" | "t" | "angles">, a: Art, baseSits: Record<string, number> = {}): Flag[] {
  const g = E.gloss; const units = unitsOf(a, E.cfg); const out: Flag[] = []; const ang = E.angles ?? null;
  // Слой углов: в блоках с назначенным голосом первое лицо разрешено, вопрос к читательнице — только в блоках «обращение».
  const secNo = new Map<number, number>(); { let n = 0; units.forEach((u, i) => { if (u.sec) secNo.set(i, n++); }); }
  const voiceOf = (i: number) => (ang && secNo.has(i) ? ang.slots[secNo.get(i) as number]?.voice ?? "none" : "none");
  // Проверки по словам ниши (cfg.card_flags): слово в тексте при условии на карточку фото («поділ» при джинсах), служебные слова,
  // пустые обороты сверх нормы. У вступления, абзаца порад и вывода карточки нет — условие проверяется по названию темы.
  const nSec = units.filter((u) => u.sec).length;
  for (const cf of E.cfg.card_flags ?? []) {
    if (ang && cf.q) continue; // вопросы под слоем углов считает angleFlags (по назначенным блокам)
    const when = cf.when ? new RegExp(cf.when, "i") : null, unless = cf.unless ? new RegExp(cf.unless, "i") : null; const cap = cf.share != null ? Math.round(nSec * cf.share) : cf.max ?? 0; let seen = 0;
    units.forEach((u, i) => {
      const card = u.k ? Object.entries(E.ps[u.k - 1]?.card ?? {}).filter(([key]) => key !== "not_visible" && key !== "where").map(([, v]) => (Array.isArray(v) ? v.join(" ") : String(v ?? ""))).join(" ") : String(E.t?.en ?? "");
      if ((when && !when.test(card)) || (unless && unless.test(card))) return;
      const ms = [...u.get().matchAll(new RegExp(cf.re, "g"))]; if (!ms.length) return;
      if (cap && (!u.sec || ++seen <= cap)) return;
      for (const m of ms.slice(0, 2)) out.push({ i, frag: m[0].trim(), hint: cf.hint, kind: "card" });
    });
  }
  for (const [uk, en] of E.cfg.card_words ?? []) {
    const re = new RegExp(`(?<![а-яіїєґ'’ʼ])(?:${uk})[а-яіїєґ'’ʼ]*`, "i"), ok = new RegExp(en, "i");
    units.forEach((u, i) => {
      if (!u.k) return;
      const card = Object.entries(E.ps[u.k - 1]?.card ?? {}).filter(([key]) => key !== "not_visible").map(([, v]) => (Array.isArray(v) ? v.join(" ") : String(v ?? ""))).join(" ") + " " + String(E.t?.en ?? "");
      const m = ok.test(card) ? null : u.get().match(re);
      if (m) out.push({ i, frag: m[0], hint: "картка фото не називає цього матеріалу – прибери назву матеріалу або скажи лише те, що видно (блиск, фактура, щільність)", kind: "card" });
    });
  }
  for (const it of g.items as GlossItem[]) {
    if (it.mode === "replace") continue;
    const re = new RegExp(it.re, "g");
    units.forEach((u, i) => { for (const m of u.get().matchAll(re)) out.push({ i, frag: m[0], hint: it.to || "прибрати зворот", kind: "gloss" }); });
  }
  // повторы: одинаковые первые два слова абзаца и трёхсловные обороты, которые встречаются в 4+ абзацах
  const first = new Map<string, number[]>(); const tri = new Map<string, Set<number>>();
  units.forEach((u, i) => {
    if (!u.sec) return;
    const w = u.get().toLowerCase().replace(/[«»"(),.:;!?–—]/g, " ").split(/\s+/).filter(Boolean);
    const f = w.slice(0, 2).join(" "); first.set(f, [...(first.get(f) ?? []), i]);
    for (let j = 0; j + 3 <= w.length; j++) { const t3 = w.slice(j, j + 3); if (t3.some((x) => x.length <= 2)) continue; const key = t3.join(" "); if (!tri.has(key)) tri.set(key, new Set()); tri.get(key)!.add(i); }
  });
  for (const [f, ids] of first) if (ids.length >= 3) ids.slice(1).forEach((i) => out.push({ i, frag: f, hint: "такий самий початок уже є в інших абзацах – почни інакше", kind: "repeat" }));
  for (const [t3, ids] of tri) if (ids.size >= 4) [...ids].slice(2).forEach((i) => out.push({ i, frag: t3, hint: "цей зворот повторюється в статті – скажи іншими словами", kind: "repeat" }));
  // бытовые ситуации: третий и следующие абзацы с той же ситуацией — на переписку, с запретом всех ситуаций, которые уже набрали норму
  const sits = E.cfg.sits ?? []; const cnt: Record<string, number> = { ...baseSits }; const over: Array<{ i: number; name: string; re: RegExp }> = [];
  units.forEach((u, i) => {
    if (!u.sec) return; const low = u.get().toLowerCase();
    for (const [name, src] of sits) { const re = new RegExp(src, "i"); if (!re.test(low)) continue; cnt[name] = (cnt[name] ?? 0) + 1; if (cnt[name] > SIT_MAX) over.push({ i, name, re }); }
  });
  const full = Object.entries(cnt).filter(([, n]) => n >= SIT_MAX).map(([n]) => n);
  const freeScenes = (E.cfg.scenes ?? []).filter((sc) => !sits.some(([name, src]) => full.includes(name) && new RegExp(src, "i").test(sc)));
  const offer = (n: number) => (freeScenes.length ? ` (наприклад: ${[0, 1, 2].map((q) => freeScenes[(n * 3 + q) % freeScenes.length]).filter((x, q, all) => all.indexOf(x) === q).join("; ")})` : "");
  if (SITS_ON) for (const o of over) for (const s of sentences(units[o.i].get()).filter((x) => o.re.test(x)).slice(0, 2)) out.push({ i: o.i, frag: s, hint: `ця побутова ситуація («${o.name}») у статті вже є у двох абзацах – заміни її в цьому реченні іншою ситуацією з життя читачки, якої в статті ще не було${offer(o.i)}; пораду й конкретність збережи, загальним описом зовнішності не заміняй; не згадуй: ${full.join("; ")}`, kind: "sit" });
  // ярлыки ходов и первое лицо
  units.forEach((u, i) => {
    for (const s of labelOpeners(u.get())) out.push({ i, frag: s, hint: "зачин до двокрапки чи тире – службова назва прийому, читачці вона не потрібна: прибери його й одразу скажи саму думку", kind: "label" });
    if (voiceOf(i) === "experience" || voiceOf(i) === "opinion") return;
    for (const s of firstPerson(u.get())) out.push({ i, frag: s, hint: ang ? "без першої особи й без власного досвіду авторки – скажи те саме як пораду чи твердження" : "без першої особи й без власного досвіду авторки – скажи те саме як пораду чи запитання до читачки на «ви»", kind: "first" });
  });
  if (ang) {
    const cardOf = (k: number) => Object.entries(E.ps[k - 1]?.card ?? {}).filter(([key]) => key !== "not_visible").map(([, v]) => (Array.isArray(v) ? v.join(" ") : String(v ?? ""))).join(" ");
    out.push(...angleFlags(ang, units.map((u) => ({ id: u.id, k: u.k, sec: u.sec, text: u.get() })), cardOf, String(E.t?.en ?? "")));
    if (ang.kb) out.push(...kbFlags(ang, units.map((u) => ({ id: u.id, k: u.k, sec: u.sec, text: u.get() }))));
  }
  return out;
}
function autoFix(E: Pick<Engine, "gloss" | "cfg">, a0: Art): { a: Art; n: number } {
  const a = clone(a0); const g = E.gloss; let n = 0;
  const rules: Array<{ re: string; to: string }> = [...(g.items as GlossItem[]).filter((x) => x.mode === "replace"), ...g.euphony.rules];
  const fix = (t: string) => { let s = String(t ?? ""); for (const r of rules) { const re = new RegExp(r.re, "g"); s = s.replace(re, (...m) => { n++; return r.to.replace(/\$(\d)/g, (_x, d) => m[Number(d)] ?? ""); }); } return s; };
  for (const s of a.w1.sections as any[]) { s.p = fix(s.p); s.caption = fix(s.caption); if (Array.isArray(s.steps)) s.steps = s.steps.map((x: string) => fix(x)); if (s.tip) s.tip = fix(s.tip); if (E.cfg?.check_captions && s.h2) s.h2 = fix(s.h2); }
  a.w1.intro = fix(a.w1.intro);
  return { a, n };
}
const NEW_KINDS = ["sit", "label", "first", "card"];
// Модель иногда возвращает в «new» и соседнее предложение: после замены оно стоит в тексте дважды подряд (замер 25.12.2026:
// в двух статьях из восьми судьи нашли дословный повтор пары предложений). Второй экземпляр убираем.
const dropTwin = (t: string): string => { const ss = sentences(t); const out = ss.filter((x, i) => x.length < 25 || ss.indexOf(x) === i); return out.length === ss.length ? t : out.join(" "); };
/** Два предложения об одном и том же: общих слов (от четырёх букв, по первым пяти) не меньше 60 % от меньшего набора. */
const nearTwin = (x: string, y: string): boolean => {
  const w = (t: string) => new Set(t.toLowerCase().replace(/[^a-zа-яіїєґ'’ʼ -]/gi, " ").split(/\s+/).filter((q) => q.length >= 4).map((q) => q.slice(0, 5)));
  const a = w(x), b = w(y); if (a.size < 4 || b.size < 4) return false;
  let n = 0; for (const q of a) if (b.has(q)) n++;
  return n / Math.min(a.size, b.size) >= 0.6;
};
export async function codeCheck(E: Engine, a0: Art, baseSits: Record<string, number> = {}): Promise<Art> {
  const { a, n: nAuto } = autoFix(E, a0); const units = unitsOf(a, E.cfg); const ps = E.ps;
  const flags0 = scanArt(E, a, baseSits); const paras0 = new Set(flags0.map((f) => f.i)).size;
  const kinds = (fl: Flag[]) => { const c: Record<string, number> = {}; for (const f of fl) c[f.kind] = (c[f.kind] ?? 0) + 1; return c; };
  let cost = 0, sec = 0, nFix = 0; const touched = new Set<number>();
  // Два захода: первый — все флаги (как раньше), второй — только то, что осталось из новых проверок (повтор ситуации, ярлык, первое лицо).
  for (let pass = 0; pass < 2; pass++) {
    const flags = pass === 0 ? flags0 : scanArt(E, a, baseSits).filter((f) => NEW_KINDS.includes(f.kind));
    const byPara = new Map<number, Flag[]>(); for (const f of flags) byPara.set(f.i, [...(byPara.get(f.i) ?? []), f]);
    if (!byPara.size) break;
    const r = await E.call(LP, `Ти – літературна редакторка, носійка української. У кожному абзаці позначено фрагменти, які треба виправити, і підказку. Перепиши ТІЛЬКИ речення з позначеним фрагментом: природною українською, зі збереженням змісту й поради, без нових фактів (звіряйся з карткою). Решту абзацу не чіпай.
Тільки JSON: {"fixes":[{"id":"s1","old":"речення ДОСЛІВНО, як у тексті","new":"переписане речення"}]}`, [...byPara.entries()].map(([i, fs2]) => `### ${units[i].id}\nКАРТКА:\n${units[i].k ? card20(ps, units[i].k as number) : "(картки немає: це вступ або висновок статті)"}\nТЕКСТ: ${units[i].get()}\nВИПРАВИТИ:\n${fs2.slice(0, 5).map((f) => `- «${f.frag}» → ${f.hint}`).join("\n")}`).join("\n\n"), 6000, 0.3);
    cost += r.cost; sec += r.sec;
    for (const f of (r.json?.fixes ?? []) as Array<{ id: string; old: string; new: string }>) {
      if (!f?.old || !f?.new) continue;
      const i = units.findIndex((u) => u.id === String(f.id)); const u = units[i];
      if (u && u.get().includes(f.old)) {
        // Почти-повтор: переписанное предложение говорит то же, что соседнее (замер 25.12.2026: «Інакше тонкі ремінці сандалій
        // губляться під широкими штанинами» сразу после той же мысли). Тогда исходное предложение просто убирается.
        const rest = sentences(u.get().replace(f.old, " ")); const twin = !!E.cfg.card_flags && rest.length >= 3 && rest.some((x) => nearTwin(x, f.new));
        u.set(dropTwin(u.get().replace(f.old, twin ? "" : f.new)).replace(/\s{2,}/g, " ").trim()); nFix++; touched.add(i);
      }
    }
  }
  // Слой углов: после точечных правок в абзаце иногда остаются два предложения об одном и том же — позднее убирается кодом.
  if (E.angles) for (const u of units) if (u.sec) { const t0 = u.get(); const t1 = dropTwins(t0); if (t1 !== t0) u.set(t1); }
  const leftF = scanArt(E, a, baseSits); const k0 = kinds(flags0), k1 = kinds(leftF);
  const extra = NEW_KINDS.some((k) => k0[k]) ? `; из них повтор ситуации ${k0.sit ?? 0} → ${k1.sit ?? 0}, ярлык хода ${k0.label ?? 0} → ${k1.label ?? 0}, первое лицо ${k0.first ?? 0} → ${k1.first ?? 0}${k0.card ? `, слова ниши ${k0.card} → ${k1.card ?? 0}` : ""}` : "";
  a.cost += cost; a.sec += sec; a.steps.push({ step: `проверка кодом: авто ${nAuto}, флагов ${flags0.length} в ${paras0} абз., переписано ${nFix} (абзацев ${touched.size}), осталось ${leftF.length}${extra}`, model: LP, cost, sec });
  return a;
}

// порады и вставки тоже проходят словарь ошибок: тот же codeCheck, только над блоками
export async function blockCheck26(E: Engine, a0: Art): Promise<Art> {
  const a = clone(a0); const secs: any[] = a.w1.sections; const refsB: Array<{ i: number; f: "tip" | "ins" }> = [];
  secs.forEach((s2, i) => { if (s2.tip) refsB.push({ i, f: "tip" }); if (s2.ins?.text && !s2.ins.fact) refsB.push({ i, f: "ins" }); }); // вставки с фактом не трогаем: проверка портила имена собственные
  if (!refsB.length) return a;
  const tmp = clone(a); tmp.w1.intro = ""; tmp.w2 = {}; tmp.w1.sections = refsB.map((r) => ({ k: secs[r.i].k, h2: secs[r.i].h2, caption: "", p: r.f === "tip" ? secs[r.i].tip : secs[r.i].ins.text }));
  const baseSits: Record<string, number> = {}; for (const s of secs) for (const n of sitsIn(E.cfg, s.p)) baseSits[n] = (baseSits[n] ?? 0) + 1;
  const c0 = tmp.cost, n0 = tmp.steps.length; const r = await codeCheck({ ...E, angles: null }, tmp, baseSits);
  refsB.forEach((x, j) => { const p2 = String(r.w1.sections[j].p ?? ""); if (!p2) return; if (x.f === "tip") secs[x.i].tip = p2; else secs[x.i].ins.text = p2; });
  a.cost += r.cost - c0; a.sec += r.sec - tmp.sec; const st = r.steps[n0]; if (st) a.steps.push({ ...st, step: "блоки: " + st.step });
  return a;
}

// --- главный ключ в тексте (25.12.2026): норма 4–8 упоминаний на статью, считаем так же, как SEO-метрики (seo.ts) ---
const KEY_MIN = 4, KEY_AIM = 5, KEY_MAX = 8;
const bodyTexts = (a: Art): string[] => { const secs: any[] = a.w1?.sections ?? []; return [String(a.w1?.intro ?? ""), ...secs.map((s) => `${s.p ?? ""} ${typeof s.tip === "string" ? s.tip : ""} ${s.ins?.text ?? ""}`), String(a.w2?.tips_p ?? ""), (a.w2?.tips_list ?? []).join(" "), String(a.w2?.outro ?? "")]; };
export const mainCount = (a: Art, main: string): number => (main ? has(main, tok(bodyTexts(a).join(" "))) : 0);
/** Если главного ключа в тексте меньше четырёх — одна точечная правка 2–3 абзацев (по одному предложению); больше восьми — лишние заменяются другим названием. */
export async function keyFix(E: Engine, a0: Art): Promise<Art> {
  const a = clone(a0); const secs: any[] = a.w1.sections; const main = String(E.keys?.main || E.t.key).trim(); const ps = E.ps;
  const before = mainCount(a, main);
  // Ключ-вещь из одного слова («лофери», «жакет») стоит почти в каждом абзаце по делу: это название самой вещи, урезать его
  // до восьми упоминаний нельзя без потери смысла (замер 25.12.2026: 23–35 упоминаний, правка стоила $0,002 и ничего не меняла).
  if (isThingKey(E.cfg, { key: main }) && !/\s/.test(main) && before > KEY_MAX) { a.steps.push({ step: `главный ключ «${main}»: ${before} раз – название вещи из одного слова, не урезается`, model: "", cost: 0, sec: 0 }); return a; }
  if (!main || (before >= KEY_MIN && before <= KEY_MAX)) { a.steps.push({ step: `главный ключ «${main}»: ${before} раз – в норме`, model: "", cost: 0, sec: 0 }); return a; }
  const hasKey = (t: unknown) => has(main, tok(t)) > 0;
  let r: CallResult, applied = 0;
  // Ключ-подборка («образи з широкими джинсами») — не название вещи: в бою редактор ставил его вместо слова «джинси»
  // («топ заправлений в образи з широкими джинсами»). Такой ключ может заменить только слово о комплекте в целом.
  const lookKey = !!E.cfg.key_swap_re && /^образ/i.test(main); const swapRe = lookKey ? new RegExp(E.cfg.key_swap_re as string, "i") : null;
  if (before < KEY_MIN) {
    const need = KEY_AIM - before; const free = secs.map((s, i) => ({ s, i })).filter((x) => !hasKey(x.s.p) && !hasKey(x.s.h2));
    const pool = free.length >= need + 1 ? free : secs.map((s, i) => ({ s, i })).filter((x) => !hasKey(x.s.p));
    const n = Math.min(pool.length, need + 2); const pick = Array.from({ length: n }, (_x, j) => pool[Math.floor(((j + 0.5) * pool.length) / n)]);
    r = await E.call(LP, `Ти – літературна редакторка, носійка української. У статті-добірці надто рідко звучить назва теми «${main}». У кожному абзаці нижче перепиши ОДНЕ речення так, щоб у ньому природно стояла назва теми – ті самі слова в тому самому порядку, у відмінку й числі, яких вимагає речення («${main}» можна відмінювати, не можна переставляти слова чи вставляти між ними інші). Обери речення, де назва заміняє загальне слово («такий варіант», «цей дизайн», «така зачіска») або займенник. Змісту, порад і фактів не міняй, нічого не додавай, речення не подовжуй більше ніж на кілька слів. Якщо в абзаці назва не стає природно – пропусти його.${lookKey ? E.cfg.key_hint ?? "" : ""}
Тільки JSON: {"fixes":[{"id":"s1","old":"речення ДОСЛІВНО, як у тексті","new":"переписане речення"}]}`, pick.map((x) => `### s${x.i + 1}\nКАРТКА:\n${card20(ps, x.s.k)}\nТЕКСТ: ${x.s.p}`).join("\n\n"), 2500, 0.3);
    for (const f of (r.json?.fixes ?? []) as Array<{ id: string; old: string; new: string }>) {
      if (applied >= need || !f?.old || !f?.new) continue;
      const s = secs[Number(String(f.id).replace(/\D/g, "")) - 1];
      if (s?.p?.includes(f.old) && !hasKey(f.old) && hasKey(f.new) && f.new.length <= f.old.length + 60 && (!swapRe || swapRe.test(f.old))) { s.p = s.p.replace(f.old, f.new); applied++; }
    }
  } else {
    const cut = before - KEY_MAX; type KF = { o: any; f: string };
    // где искать лишние упоминания: абзацы, порады и вставки «из практики» (вставки с фактом не трогаем); первое упоминание в абзацах остаётся
    const withKey = secs.flatMap((s): KF[] => [{ o: s, f: "p" }, { o: s, f: "tip" }, ...(s.ins?.text && !s.ins.fact ? [{ o: s.ins, f: "text" }] : [])]).filter((x) => typeof x.o[x.f] === "string" && hasKey(x.o[x.f])).slice(1);
    const pick = withKey.slice(-Math.min(withKey.length, cut + 3)); const alt = (E.keys?.general ?? []).slice(0, 3).map((x) => `«${x}»`).join(", ");
    if (!pick.length) { a.steps.push({ step: `главный ключ «${main}»: ${before} раз, в абзацах и блоках убрать нечего`, model: "", cost: 0, sec: 0 }); return a; }
    r = await E.call(LP, `Ти – літературна редакторка, носійка української. У статті-добірці назва теми «${main}» звучить надто часто. У кожному абзаці нижче перепиши ОДНЕ речення з цією назвою так, щоб її там не було: заміни займенником, загальним словом або іншою назвою${alt ? ` (${alt})` : ""} – у правильному відмінку. Змісту, порад і фактів не міняй.
Тільки JSON: {"fixes":[{"id":"s1","old":"речення ДОСЛІВНО, як у тексті","new":"переписане речення"}]}`, pick.map((x, j) => `### s${j + 1}\nТЕКСТ: ${x.o[x.f]}`).join("\n\n"), 2500, 0.3);
    for (const f of (r.json?.fixes ?? []) as Array<{ id: string; old: string; new: string }>) {
      if (applied >= cut || !f?.old || !f?.new) continue;
      const x = pick[Number(String(f.id).replace(/\D/g, "")) - 1];
      if (x && String(x.o[x.f]).includes(f.old) && hasKey(f.old) && !hasKey(f.new)) { x.o[x.f] = String(x.o[x.f]).replace(f.old, f.new); applied++; }
    }
  }
  const after = mainCount(a, main);
  a.cost += r.cost; a.sec += r.sec; a.steps.push({ step: `главный ключ «${main}»: было ${before}, правок ${applied}, стало ${after}`, model: LP, cost: r.cost, sec: r.sec });
  return a;
}
