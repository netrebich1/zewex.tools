/**
 * Fashion генератор: движок статьи (итоговый вариант тестов «KMVS», 24.12.2026). Перенос тестового конвейера
 * ga-test27-add.ts + проверки словарём из ga-test14.ts: тексты промптов, температуры, лимиты токенов и порядок сообщений —
 * один в один с тестом (файл собран скриптом из исходников теста, формулировки руками не правятся — только после новых тестов).
 * Отличия от теста: нет файлов и глобальных переменных — всё, что шаги читали с диска (фото, признаки, знания, план, ключи,
 * банки, словарь ошибок), приходит в объекте Engine; срок годности цен считается от сегодняшней даты.
 * Цепочка на статью: stepTag → stepKnow → stepPlan → stepKeys → nDraft → codeCheck → nTips → nIns → blockCheck.
 * В перенесённом коде много `any`: это разбор ответов моделей и записей банков (json без схемы), как в тесте.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { NCfg, NTopic } from "./cfg";

export const LP = "openai/gpt-6-luna-pro";
export const L6 = "openai/gpt-6-luna";
export const STRONG = "openai/gpt-6.1-terra";
export const TERRA26 = "openai/gpt-6.1-terra";
/** Флаги автора итогового варианта: K — правила, M — ход абзаца + 2 образца, V — обсяг и роль, S — SEO-добавка и заголовки с хвостами. */
export const VARIANT = "KMVS";
const NVAR = VARIANT;

export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } };
export type CallResult = { json: any; cost: number; sec: number };
/** Вызов модели: (модель, system, user, max tokens, температура, рассуждения, слот) — та же сигнатура, что callJson в тесте. */
export type CallJson = (model: string, system: string, user: string | ContentPart[], maxTokens: number, temperature: number, think?: boolean, slot?: "text_main" | "vision") => Promise<CallResult>;

export type Ph20 = { k: number; id: string; sha?: string; url: string; sourceDomain: string; creditName?: string; creditUrl?: string; card?: Record<string, unknown>; visionCost?: number };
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
const planSys = (cfg: NCfg, t: NTopic, N: number, seo?: { rules: string; format: string }) => `Ти – шеф-редакторка українського жіночого видання ${cfg.mag} й ${cfg.pract}. Плануєш вічнозелену статтю-добірку за ключем «${t.key}» на ${N} наявних фото (картки нижче, англійською). Природна українська, тільки коротке тире «–». Жодної пори року, брендів, цін.

1) angle – ОДНА конкретна проблема читачки, навколо якої можна збудувати всю статтю і яку справді видно на цих фото.
2) h1_angle – заголовок на 55-75 знаків: «${t.key}» у природному відмінку, «2027», кут і кількість ${cfg.unit_gen_pl} (${N}). h1_plain – нейтральний заголовок на 55-75 знаків без кута: «${t.key_cap} 2027» + кількість ${cfg.unit_gen_pl} + предметний хвіст (${t.h1_tail}). Без першої особи, без кліше «на кожен день», «на всі випадки».
3) intro_scene – одна побутова мить (одне речення), з якої видно проблему. Без пори року.
4) photos – для КОЖНОГО фото: k (номер); h2 – жива назва на 4-9 слів (${cfg.h2_rule}; усі побудовані по-різному${seo ? "; заголовки з пошуковими фразами – за правилами блоку SEO нижче" : ""}); question – одне справжнє запитання читачки, на яке це фото відповідає («чи можна…», «що робити, якщо…», «як не…»), усі запитання різні; insight – номер спостереження з довідки, яке найкраще лягає САМЕ на це фото (кожен номер не більше одного разу; якщо доречного немає – 0).
5) order – усі номери фото в РЕДАКТОРСЬКОМУ порядку (${cfg.order_rule}).
6) tips_h2 – назва практичного блоку наприкінці (живе речення); tips_points – 4 короткі пункти: ${cfg.points_hint}.
${seo ? seo.rules : ""}Тільки JSON: ${seo ? seo.format : `{"angle":"","h1_angle":"","h1_plain":"","intro_scene":"","photos":[{"k":1,"h2":"","question":"","insight":0}],"order":[1],"tips_h2":"","tips_points":[""]}`}`;
function planFix(E: Pick<Engine, "cfg" | "ps">, json: any, cost: number): Plan20 {
  const cfg = E.cfg, ps = E.ps;
  if (!json || typeof json !== "object") throw new Error("план: модель не вернула JSON");
  const p = json as Plan20; const all = ps.map((x) => x.k);
  p.photos = all.map((k) => (p.photos ?? []).find((x) => Number(x.k) === k) ?? { k, h2: `${cfg.unit} ${k}`, question: "", insight: 0 });
  const so = new Set<number>();
  p.order = (p.order ?? []).map(Number).filter((k) => all.includes(k) && !so.has(k) && (so.add(k), true));
  for (const k of all) if (!so.has(k)) p.order.push(k);
  p.groups = []; p.tips = []; p.cost = cost;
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
const PLAN_SEO_RULES = (key: string, en: string) => `
SEO (extra fields of the same JSON). You are also an SEO editor for a Ukrainian women's magazine. The article is a photo roundup (20 photos, one section each) for the main query «${key}» (${en}). You get raw Google autocomplete suggestions (Ukrainian) and the photo cards. Tasks:
1) main: the main query in its natural readable Ukrainian form (lowercase, no year).
2) clean: up to 30 suggestions that are informational/visual intents an ideas-roundup can satisfy (shapes, lengths, colours, hair types, occasions, age, «ідеї», «фото», «як зробити», «кому підходить»). Drop: brands, shops, prices, cities, «купити», video/courses, other languages, typos (fix obvious spelling), near-duplicates, anything about men/kids unless the cards show them, seasons, holidays.
3) general: 4 natural Ukrainian NOUN PHRASES (readable word order, nominative, e.g. «французький манікюр», «короткий боб із чубчиком») that are other common names of the whole topic – for the intro. No «фото», «це», «як», «ідеї», «варіанти», «види».
4) by: for EACH card id (the photo number), 0-2 items from clean that are literally TRUE for what the card shows (e.g. «френч на короткі нігті» only if nails are short). If nothing is true – empty list. Do not force. Try to use different items across cards; an item may repeat on at most 3 cards.
5) h2 of each photo (field «h2» in «photos»): if the card has a true item in «by», write the heading so that it naturally contains that search phrase in READABLE Ukrainian form (natural word order and correct case/agreement: «рваний боб стрижка» → «Рваний боб…», «стрижка боб каре потилиця» → «Боб-каре з короткою потилицею»), keeping the detail that distinguishes this card from the others. If nothing is true – write the heading without a search phrase. Max 60 characters, no colon, no year, no «фото/ідеї/варіанти». Each search phrase in at most ONE heading; the exact main query in at most 2 headings; all 20 headings must differ and must read like a magazine, not like a keyword list.
`;
const PLAN_SEO_FORMAT = `{"angle":"","h1_angle":"","h1_plain":"","intro_scene":"","main":"","clean":[""],"general":[""],"by":{"1":[""]},"photos":[{"k":1,"h2":"","question":"","insight":0}],"order":[1],"tips_h2":"","tips_points":[""]}`;
export async function stepPlanKeys(E: Pick<Engine, "cfg" | "t" | "ps" | "know" | "call">, raw: KeysRaw, model: string): Promise<{ plan: Plan20; keys: Keys; sec: number }> {
  const cfg = E.cfg, t = E.t; const ps = E.ps, N = ps.length; const kn = E.know;
  const tails: string[] = raw.tails.slice(0, 140).map((x) => x.q);
  const cards = ps.map((p) => `ФОТО ${p.k}\n${card20(ps, p.k)}`).join("\n\n");
  const r = await E.call(model, planSys(cfg, t, N, { rules: PLAN_SEO_RULES(raw.key, t.en), format: PLAN_SEO_FORMAT }),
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

// --- хвосты ключей: из сырых подсказок Google отобрать уместные и разложить по фото (nKeysMake) ---
export async function stepKeys(E: Pick<Engine, "t" | "ps" | "plan" | "call">, raw: KeysRaw, model: string = TERRA26): Promise<{ keys: Keys; sec: number }> {
  const t = E.t; const p = E.plan, ps = E.ps;
  const tails: string[] = raw.tails.slice(0, 140).map((x) => x.q);
  const cards = p.order.map((k: number) => `K${k}: ${p.photos[k - 1].h2} | ${card20(ps, k)}`).join("\n");
  const sys = `You are an SEO editor for a Ukrainian women's magazine. The article is a photo roundup (20 photos, one section each) for the main query «${raw.key}» (${t.en}). You get raw Google autocomplete suggestions (Ukrainian) and the photo cards. Tasks:
1) main: the main query in its natural readable Ukrainian form (lowercase, no year).
2) clean: up to 30 suggestions that are informational/visual intents an ideas-roundup can satisfy (shapes, lengths, colours, hair types, occasions, age, «ідеї», «фото», «як зробити», «кому підходить»). Drop: brands, shops, prices, cities, «купити», video/courses, other languages, typos (fix obvious spelling), near-duplicates, anything about men/kids unless the cards show them, seasons, holidays.
3) general: 4 natural Ukrainian NOUN PHRASES (readable word order, nominative, e.g. «французький манікюр», «короткий боб із чубчиком») that are other common names of the whole topic – for the intro. No «фото», «це», «як», «ідеї», «варіанти», «види».
4) by: for EACH card id, 0-2 items from clean that are literally TRUE for what the card shows (e.g. «френч на короткі нігті» only if nails are short). If nothing is true – empty list. Do not force. Try to use different items across cards; an item may repeat on at most 3 cards.
5) h2: for EACH card id, the section heading. You are given the current heading. If the card has a true item in «by», rewrite the heading so that it naturally contains that search phrase in READABLE Ukrainian form (natural word order and correct case/agreement: «рваний боб стрижка» → «Рваний боб…», «стрижка боб каре потилиця» → «Боб-каре з короткою потилицею»), keeping the detail that distinguishes this card from the others. If nothing is true – return the current heading unchanged. Max 60 characters, no colon, no year, no «фото/ідеї/варіанти». Each search phrase in at most ONE heading; the exact main query in at most 2 headings; all 20 headings must differ and must read like a magazine, not like a keyword list.
JSON only: {"main":"","clean":[""],"general":[""],"by":{"1":[""]},"h2":{"1":""}}`;
  const r = await E.call(model, sys, `SUGGESTIONS:\n${tails.join("\n")}\n\nCARDS (id: current heading | card):\n${cards}`, 4500, 0.2);
  if (!r.json || typeof r.json !== "object") throw new Error("ключи: модель не вернула JSON");
  const j = r.json; j.cost = r.cost; j.by = numKeys(j.by); j.h2 = numKeys(j.h2);
  return { keys: j as Keys, sec: r.sec };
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
const N_MOVES: Record<string, string> = { scene: "мить у русі чи побуті: що відбувається, коли людина йде, сідає, миє руки, вдягається", after: "чесний наслідок: що буде за годину, ввечері, за тиждень чи три", sense: "відчуття: вага, звук, дотик, як лежить у руці", thing: "поведінка речі чи матеріалу, названа одним влучним дієсловом", admit: "чесний мінус без драми, можна з легкою іронією", measure: "точна мірка через тіло чи предмет поруч – і навіщо вона", punch: "коротке тверде твердження на 4-9 слів і одне пояснення до нього", voice: "репліка майстрині вголос: запитання до клієнтки чи застереження" };
const N_MOVE_SYS = `

ХІД АБЗАЦУ. Біля кожної секції названо «хід» і дано два зразки цього ходу з редакційного банку (вони про інші випадки – це форма, а не зміст). Одне речення абзацу збудуй цим ходом – про те, що є в картці, своїми словами; воно може стояти будь-де, найкраще першим або останнім. Якщо хід не лягає на картку правдиво – візьми інший із сусідньої секції. Зі зразків не бери ні слів підряд (жодних чотирьох поспіль), ні предметів.`;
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
- Головна назва теми «${main}» – дослівно один раз у першому або другому реченні вступу і ще раз у висновку. В абзацах називай варіант своїми словами в тій словоформі, якої вимагає речення; граматика завжди важливіша за точність фрази. Слів «фото», «ідеї», «варіанти» як частини назви в речення не вставляй.
- alt: приблизно в кожному другому alt назви тему її головним словом у природній словоформі; усі alt різні, без року.`;

export async function nDraft(E: Engine, an = 1): Promise<Art> {
  const cfg = E.cfg, t = E.t; const p = E.plan, ps = E.ps; const kn = E.know;
  const V = NVAR; const live = V.includes("L") ? E.live() : []; const liveUsed = new Set<string>(); const tagsAll = E.tags; const keys = V.includes("S") ? E.keys : null;
  const liveBy: Record<number, any[]> = {}; const liveM = V.includes("M") ? E.live() : []; const sysAdd = (live.length ? N_LIVE_SYS : "") + (liveM.length ? N_MOVE_SYS : "") + (V.includes("D") ? N_DICT_SYS : "") + (keys ? N_SEO_SYS(keys.main) : "");
  const order = p.order; const nParts = 2, per = Math.ceil(order.length / nParts);
  const paras: any[] = []; let intro = "", last: any = {}, cost = 0, sec = 0, prev = "";
  for (let part = 0; part < nParts; part++) {
    const chunk = order.slice(part * per, (part + 1) * per); if (!chunk.length) continue;
    const tasks: string[] = [], fields: string[] = [];
    if (part === 0) { tasks.push(`intro – один абзац на 65-85 слів: ${cfg.intro_task(t)}; містить «${keys?.main ?? t.key}» і «${cfg.year}»${keys?.general?.length ? `; якщо лягає природно, вжий у вступі ще одну назву: ${keys.general.slice(0, 2).map((x) => `«${x}»`).join(" або ")}` : ""}`); fields.push(`"intro":""`); }
    tasks.push(`по абзацу на кожен ${cfg.unit_low} нижче, ${cfg.para_len} кожен, у цьому порядку; до кожного caption (підпис: одне речення на 12-22 слова, лише видиме: ${cfg.caption_what}) та alt (8-14 слів)`); fields.push(`"sections":[{"caption":"","alt":"","p":""}]`);
    if (part === nParts - 1) {
      tasks.push(`tips_p – абзац на 40-60 слів до блоку «${p.tips_h2}»; tips_list – 4 пункти по 12-22 слова: ${(p.tips_points ?? []).join(" | ")}`); fields.push(`"tips_p":"","tips_list":["","","",""]`);
      tasks.push(`outro – 2-3 речення, 35-55 слів, містить «${cfg.year}» один раз${keys ? `, і «${keys.main}» один раз` : ""}`); fields.push(`"outro":""`);
    }
    const nK = 4;
    const knowTxt = kn.length ? `${cfg.know_title(t)} (англійською; це знання, а не план – візьми ${nK}-${nK + 1} спостереження на цю частину статті, лише туди, де воно справді стосується того, що є в картці, і перекажи по-своєму):\n${kn.map((k) => `- ${k.text}`).join("\n")}\n\n` : "";
    const body = chunk.map((k, i) => {
      const ii = part * per + i;
      const mvs = Object.keys(N_MOVES).filter((m) => !(V.includes("D") && m === "sense")); const mv = mvs[(ii * 3 + an * 5) % mvs.length];
      const LEN = [55, 85, 65, 95, 50, 75], ROLE = ["спостереження і одна порада", "одна порада з поясненням, чому вона працює", "застереження і що зробити натомість", "порівняння з попереднім варіантом і одна порада", "дві короткі поради"];
      const vline = V.includes("V") ? `\nобсяг: близько ${LEN[(ii + an) % LEN.length]} слів; роль абзацу: ${ROLE[(ii * 2 + an) % ROLE.length]}` : "";
      const lv = V.includes("M") ? liveM.filter((b) => b.move === mv && !liveUsed.has(b.id)).map((b, j) => ({ b, s: rnd26(an * 31 + 5, ii * 700 + j) })).sort((a, b) => b.s - a.s).slice(0, 2).map((x) => x.b) : live.length ? nLivePick(E, live, tagsAll.find((x) => Number(x.k) === k) ?? {}, liveUsed, an * 31 + 5, ii, 4) : []; liveBy[k] = lv; for (const b of lv) liveUsed.add(b.id);
      const h2of = (kk: number) => { const h = String(keys?.h2?.[String(kk)] ?? "").trim(); return h.length >= 12 && h.length <= 72 && !/20\d\d|:/.test(h) ? h : p.photos[kk - 1].h2; };
      const shape = V.includes("M") ? `\nхід абзацу: ${N_MOVES[mv]}\nзразки ходу (про інше; не переписуй):\n${lv.map((b) => `- ${b.text}`).join("\n")}` : V.includes("R") ? "" : `\nзачин абзацу: ${cfg.opens[(ii * 3 + an) % cfg.opens.length]}\nфінал абзацу: ${cfg.ends[((ii + 1) * 3 + an) % cfg.ends.length]}`;
      return `${cfg.unit} ${i + 1} (заголовок секції: «${h2of(k)}»)\n${card20(ps, k)}${shape}${vline}${ii % 3 === 0 ? `\n${cfg.check}` : ""}` + (lv.length && !V.includes("M") ? `\nживі фрази-зразки (не переписуй):\n${lv.map((b) => `- ${b.text}`).join("\n")}` : "");
    }).join("\n\n");
    const user = `Заголовок статті: ${p.h1_plain}\n` + (part > 0 ? `\nПопередню частину вже написано – продовжуй тим самим голосом, не повторюй її зворотів, зачинів і думок:\n${prev}\n` : "") + `\nНапиши:\n${tasks.map((x, i) => `${i + 1}) ${x};`).join("\n")}\n\n${knowTxt}${body}\n\nТільки JSON: {${fields.join(",")}} – ${chunk.length} секцій.`;
    const r = await E.call(LP, cfg.author_sys(t) + sysAdd, user, 1500 + chunk.length * 900, 0.9);
    const j = r.json; cost += r.cost; sec += r.sec;
    if (!j?.sections?.length || j.sections.length < chunk.length) throw new Error(`часть ${part + 1}: секций ${j?.sections?.length ?? 0} из ${chunk.length}`);
    if (part === 0) intro = String(j.intro ?? "");
    chunk.forEach((k, i) => paras.push({ ...j.sections[i], k, h2: keys?.h2?.[String(k)] && String(keys.h2[String(k)]).length >= 12 && String(keys.h2[String(k)]).length <= 72 && !/20\d\d|:/.test(String(keys.h2[String(k)])) ? String(keys.h2[String(k)]).trim() : p.photos[k - 1].h2, first: true }));
    last = j; prev = [intro, ...paras.map((x) => x.p ?? "")].join("\n");
  }
  const w4 = (x: string) => { const w = x.toLowerCase().replace(/[^a-zа-яіїєґ'ʼ’ -]/gi, " ").split(/\s+/).filter(Boolean); const o = new Set<string>(); for (let q = 0; q + 4 <= w.length; q++) o.add(w.slice(q, q + 4).join(" ")); return o; };
  let copied = 0; for (const s of paras) { const mine = w4(String(s.p ?? "")); for (const b of liveBy[s.k] ?? []) if ([...w4(b.text)].some((g) => mine.has(g))) { copied++; break; } }
  return { w1: { intro, sections: paras }, w2: { sections: [], tips_p: last.tips_p, tips_list: last.tips_list, outro: last.outro, h1: p.h1_plain, hyp: VARIANT }, cost, sec, steps: [{ step: `автор${V ? ` вариант ${V}` : ""}${live.length || liveM.length ? `, абзацев с куском образца: ${copied}` : ""}`, model: LP, cost, sec }] };
}

// --- подбор по признакам: общий для порад, вставок и фактов ---
export function nScore(E: Pick<Engine, "cfg" | "t">, b: any, tg: any, strict: string[]): number {
  const cfg = E.cfg; const imp: Record<string, string[]> = E.t.implied ?? {}; let s = 0, miss = false, hard = false, any = false;
  for (const key of Object.keys(cfg.w_tag)) {
    const want = arr(b.tags?.[key]); if (!want.length) continue; any = true;
    const have = [...arr(tg[key]), ...arr(imp[key])]; const hit = want.filter((w) => have.includes(w)).length;
    if (hit) { s += cfg.w_tag[key] * Math.min(hit, 2); hard = true; }
    else if (strict.includes(key)) miss = true;
  }
  if (!any && b.type && ["price", "care", "lifespan", "expert"].includes(b.type)) return 1.5; // факт без признаков – общий для ниши
  return miss || !hard || s < cfg.min ? 0 : s;
}
export type NIns = { type: string; item: any; ex: any[] };
export function nLayout(E: Engine, seed: number, target: number, ban: Set<string>): { tipIdx: Set<number>; refs: Record<number, any[]>; bt: Record<number, any>; plan: Record<number, NIns> } {
  const cfg = E.cfg; const order = E.plan.order; const tags = E.tags; const tOf = (k: number) => tags.find((x) => Number(x.k) === k) ?? {};
  const used = new Set<string>(ban); const moveN: Record<string, number> = {};
  // порады: шесть на статью, по четыре примера банка на каждую
  const tipsBank = E.bank("tips"); const tipIdx = new Set<number>(); const refs: Record<number, any[]> = {}; const bt: Record<number, any> = {};
  const tryTip = (i: number) => {
    const tg = tOf(order[i]);
    const sc = tipsBank.filter((b) => !used.has(b.id) && (moveN[b.move] ?? 0) < 2).map((b, j) => ({ b, s: nScore(E, b, tg, cfg.strict) + rnd26(seed, i * 500 + j) * 0.9 })).filter((x) => x.s >= cfg.min).sort((a, b) => b.s - a.s).slice(0, 4).map((x) => x.b);
    if (sc.length < 2) return false;
    for (const b of sc) used.add(b.id); moveN[sc[0].move] = (moveN[sc[0].move] ?? 0) + 1;
    tipIdx.add(i); refs[order[i]] = sc; bt[order[i]] = sc[0]; return true;
  };
  let last = -3; for (let i = 0; i < order.length && tipIdx.size < 6; i++) { if (i - last < 3) continue; if (tryTip(i)) last = i; }
  for (let i = 0; i < order.length && tipIdx.size < 6; i++) { if (tipIdx.has(i) || tipIdx.has(i - 1) || tipIdx.has(i + 1)) continue; tryTip(i); }
  // Добор до шести (24.12.2026): в узкой теме подходящих образцов мало (мідний колір: ~16 записей банка на всю статью, по 4 на пораду —
  // хватало на четыре порады). Берём лучшие по счёту из оставшихся: без порога cfg.min, а записи без строгих признаков
  // (общие для ниши: відростання, вимивання тону) тоже годятся. Запись с чужим строгим признаком (інша база, інша форма) не берём.
  const looseTip = (i: number) => {
    const tg = tOf(order[i]); const imp: Record<string, string[]> = E.t.implied ?? {};
    const sc = tipsBank.filter((b) => !used.has(b.id) && (moveN[b.move] ?? 0) < 3).map((b, j) => {
      let s = 0, strictTags = 0, strictHit = 0;
      for (const key of Object.keys(cfg.w_tag)) {
        const want = arr(b.tags?.[key]); if (!want.length) continue;
        const have = [...arr(tg[key]), ...arr(imp[key])]; const hit = want.filter((w) => have.includes(w)).length;
        if (cfg.strict.includes(key)) { strictTags++; if (hit) strictHit++; }
        s += cfg.w_tag[key] * Math.min(hit, 2);
      }
      const ok = strictTags ? strictHit > 0 : true;
      return { b, s: ok ? s + (strictTags ? 0 : 0.5) + rnd26(seed, i * 500 + j) * 0.9 : -1 };
    }).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, 4).map((x) => x.b);
    if (sc.length < 2) return false;
    for (const b of sc) used.add(b.id); moveN[sc[0].move] = (moveN[sc[0].move] ?? 0) + 1;
    tipIdx.add(i); refs[order[i]] = sc; bt[order[i]] = sc[0]; return true;
  };
  for (let i = 0; i < order.length && tipIdx.size < 6; i++) { if (tipIdx.has(i) || tipIdx.has(i - 1) || tipIdx.has(i + 1)) continue; looseTip(i); }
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
          const s = s0 + (b.geo === "UA" ? 1 : 0) + rnd26(seed, i * 1000 + j) * 2.6;
          if (!best || s > best.s) best = { i, s, item: b };
        });
      }
      if (!best) continue;
      const bb = best as { i: number; s: number; item: any }; let ex: any[] = [];
      if (isP) {
        const tg = tOf(order[bb.i]);
        ex = banks[ty].filter((b) => !used.has(b.id)).map((b, j) => ({ b, s: nScore(E, b, tg, cfg.strict) + rnd26(seed, j) * 0.9 })).filter((x) => x.s >= cfg.min).sort((a, b) => b.s - a.s).slice(0, 4).map((x) => x.b);
        if (ex.length < 2) continue;
        for (const b of ex) { used.add(b.id); ban.add(b.id); }
      } else { used.add(bb.item.id); ban.add(bb.item.id); }
      plan[bb.i] = { type: ty, item: bb.item, ex }; cnt[ty] = (cnt[ty] ?? 0) + 1; total++;
    }
  }
  return { tipIdx, refs, bt, plan };
}
export const nLayoutStr = (E: Pick<Engine, "plan">, L: ReturnType<typeof nLayout>) => E.plan.order.map((_k, i) => (L.tipIdx.has(i) ? "TIP" : L.plan[i] ? `${L.plan[i].type}:${L.plan[i].item.id}` : "·")).join(" | ");

export async function nTips(E: Engine, a0: Art, bt: Record<number, any>, refs: Record<number, any[]>): Promise<Art> {
  const cfg = E.cfg; const a = clone(a0); const ps = E.ps; const secs: any[] = a.w1.sections;
  const target = secs.map((s, i) => ({ s, i })).filter((x) => bt[x.s.k]); if (!target.length) return a;
  const outline = `ВСТУП: ${a.w1.intro}\n\nСЕКЦІЇ СТАТТІ ПО ПОРЯДКУ:\n${secs.map((s, i) => `${i + 1}. ${s.h2}`).join("\n")}`;
  const body = target.map((x) => `### s${x.i + 1} «${x.s.h2}»\nКАРТКА:\n${card20(ps, x.s.k)}\nАБЗАЦ РЕДАКТОРКИ: ${x.s.p}\n${(refs[x.s.k] ?? []).map((b) => `ЗРАЗОК (${b.trick}): ${b.text}`).join("\n")}`).join("\n\n");
  const user = `${outline}\n\n${cfg.units_upper}, ДО ЯКИХ ПОТРІБНА ПОРАДА:\n\n${body}\n\nТільки JSON: {"tips":[{"id":"s1","tip":""}]} – ${target.length} записів.`;
  const r = await E.call(TERRA26, cfg.tips_sys, user, 1900, 0.8); let n = 0;
  for (const t of (r.json?.tips ?? []) as any[]) { const s = secs[Number(String(t.id).replace("s", "")) - 1]; if (s && t.tip) { s.tip = String(t.tip); n++; } }
  a.cost += r.cost; a.sec += r.sec; a.steps.push({ step: `порады сильной моделью (${n} из ${target.length})`, model: TERRA26, cost: r.cost, sec: r.sec });
  return a;
}
export async function nIns(E: Engine, a0: Art, plan: Record<number, NIns>): Promise<Art> {
  const cfg = E.cfg; const a = clone(a0); const ps = E.ps; const secs: any[] = a.w1.sections;
  const idx = Object.keys(plan).map(Number).filter((i) => secs[i]).sort((x, y) => x - y); if (!idx.length) return a;
  const outline = `ВСТУП: ${a.w1.intro}\n\nСЕКЦІЇ СТАТТІ ПО ПОРЯДКУ:\n${secs.map((s, i) => `${i + 1}. ${s.h2}${s.tip ? `\n   (уже є порада: ${s.tip})` : ""}`).join("\n")}`;
  const body = idx.map((i) => {
    const p = plan[i], s = secs[i]; const f = p.item;
    const src = cfg.ins_pract.includes(p.type)
      ? p.ex.map((b) => `ЗРАЗОК: ${b.format === "checklist" ? `${b.lead} | ${(b.items ?? []).join(" | ")}` : b.text}`).join("\n")
      : `ФАКТ: ${f.claim_uk}\nджерело: ${srcName26(f)}${f.type === "price" ? `; салон: ${f.who}` : f.type === "expert" ? `; експерт: ${f.who}` : ""}; коли: ${f.when}`;
    return `### s${i + 1} «${s.h2}» – ТИП: ${p.type} «${cfg.ins_names[p.type]}»\nКАРТКА:\n${card20(ps, s.k)}\nАБЗАЦ: ${s.p}\n${src}`;
  }).join("\n\n");
  const user = `${outline}\n\n${cfg.units_upper}, ДО ЯКИХ ПОТРІБНА ВСТАВКА:\n\n${body}\n\nТільки JSON: {"ins":[{"id":"s1","text":"","lead":"","items":[]}]} – ${idx.length} записів; для checklist заповни lead та items, для решти – text.`;
  const r = await E.call(TERRA26, cfg.ins_sys, user, 2800, 0.8);
  const g = E.gloss; const rules: Array<{ re: string; to: string }> = [...(g.items as GlossItem[]).filter((x) => x.mode === "replace"), ...g.euphony.rules];
  const fix = (t0: string) => { let s = String(t0 ?? ""); for (const ru of rules) s = s.replace(new RegExp(ru.re, "g"), (...m) => ru.to.replace(/\$(\d)/g, (_x, d) => m[Number(d)] ?? "")); return s.trim(); };
  let n = 0; const kinds: string[] = [];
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
    }
    s.ins = ins; n++; kinds.push(p.type);
  }
  a.cost += r.cost; a.sec += r.sec; a.steps.push({ step: `вставки (${n} из ${idx.length}): ${kinds.join(", ")}`, model: TERRA26, cost: r.cost, sec: r.sec });
  return a;
}

// ----- проверка кодом после написания: словарь ошибок + повторы; правка только провинившихся абзацев -----
export type GlossItem = { id: string; mode: string; re: string; to: string; why: string };
function scanArt(E: Pick<Engine, "gloss">, a: Art): Array<{ i: number; frag: string; hint: string }> {
  const g = E.gloss; const secs: any[] = a.w1.sections; const out: Array<{ i: number; frag: string; hint: string }> = [];
  for (const it of g.items as GlossItem[]) {
    if (it.mode === "replace") continue;
    const re = new RegExp(it.re, "g");
    secs.forEach((s, i) => { for (const m of String(s.p ?? "").matchAll(re)) out.push({ i, frag: m[0], hint: it.to || "прибрати зворот" }); });
  }
  // повторы: одинаковые первые два слова абзаца и трёхсловные обороты, которые встречаются в 4+ абзацах
  const first = new Map<string, number[]>(); const tri = new Map<string, Set<number>>();
  secs.forEach((s, i) => {
    const w = String(s.p ?? "").toLowerCase().replace(/[«»"(),.:;!?–—]/g, " ").split(/\s+/).filter(Boolean);
    const f = w.slice(0, 2).join(" "); first.set(f, [...(first.get(f) ?? []), i]);
    for (let j = 0; j + 3 <= w.length; j++) { const t3 = w.slice(j, j + 3); if (t3.some((x) => x.length <= 2)) continue; const key = t3.join(" "); if (!tri.has(key)) tri.set(key, new Set()); tri.get(key)!.add(i); }
  });
  for (const [f, ids] of first) if (ids.length >= 3) ids.slice(1).forEach((i) => out.push({ i, frag: f, hint: "такий самий початок уже є в інших абзацах – почни інакше" }));
  for (const [t3, ids] of tri) if (ids.size >= 4) [...ids].slice(2).forEach((i) => out.push({ i, frag: t3, hint: "цей зворот повторюється в статті – скажи іншими словами" }));
  return out;
}
function autoFix(E: Pick<Engine, "gloss">, a0: Art): { a: Art; n: number } {
  const a = clone(a0); const g = E.gloss; let n = 0;
  const rules: Array<{ re: string; to: string }> = [...(g.items as GlossItem[]).filter((x) => x.mode === "replace"), ...g.euphony.rules];
  const fix = (t: string) => { let s = String(t ?? ""); for (const r of rules) { const re = new RegExp(r.re, "g"); s = s.replace(re, (...m) => { n++; return r.to.replace(/\$(\d)/g, (_x, d) => m[Number(d)] ?? ""); }); } return s; };
  for (const s of a.w1.sections as any[]) { s.p = fix(s.p); s.caption = fix(s.caption); if (s.tip) s.tip = fix(s.tip); }
  a.w1.intro = fix(a.w1.intro);
  return { a, n };
}
export async function codeCheck(E: Engine, a0: Art): Promise<Art> {
  const { a, n: nAuto } = autoFix(E, a0); const secs: any[] = a.w1.sections;
  const flags = scanArt(E, a); const byPara = new Map<number, Array<{ frag: string; hint: string }>>();
  for (const f of flags) byPara.set(f.i, [...(byPara.get(f.i) ?? []), f]);
  let cost = 0, sec = 0, nFix = 0;
  if (byPara.size) {
    const ps = E.ps;
    const r = await E.call(LP, `Ти – літературна редакторка, носійка української. У кожному абзаці позначено фрагменти, які треба виправити, і підказку. Перепиши ТІЛЬКИ речення з позначеним фрагментом: природною українською, зі збереженням змісту й поради, без нових фактів (звіряйся з карткою). Решту абзацу не чіпай.
Тільки JSON: {"fixes":[{"id":"s1","old":"речення ДОСЛІВНО, як у тексті","new":"переписане речення"}]}`, [...byPara.entries()].map(([i, fs2]) => `### s${i + 1}\nКАРТКА:\n${card20(ps, secs[i].k)}\nТЕКСТ: ${secs[i].p}\nВИПРАВИТИ:\n${fs2.slice(0, 5).map((f) => `- «${f.frag}» → ${f.hint}`).join("\n")}`).join("\n\n"), 6000, 0.3);
    cost = r.cost; sec = r.sec;
    for (const f of (r.json?.fixes ?? []) as Array<{ id: string; old: string; new: string }>) {
      if (!f?.old || !f?.new) continue;
      const s = secs[Number(String(f.id).replace("s", "")) - 1];
      if (s?.p?.includes(f.old)) { s.p = s.p.replace(f.old, f.new); nFix++; }
    }
  }
  const left = scanArt(E, a).length;
  a.cost += cost; a.sec += sec; a.steps.push({ step: `проверка кодом: авто ${nAuto}, флагов ${flags.length} в ${byPara.size} абз., переписано ${nFix}, осталось ${left}`, model: LP, cost, sec });
  return a;
}

// порады и вставки тоже проходят словарь ошибок: тот же codeCheck, только над блоками
export async function blockCheck26(E: Engine, a0: Art): Promise<Art> {
  const a = clone(a0); const secs: any[] = a.w1.sections; const refsB: Array<{ i: number; f: "tip" | "ins" }> = [];
  secs.forEach((s2, i) => { if (s2.tip) refsB.push({ i, f: "tip" }); if (s2.ins?.text && !s2.ins.fact) refsB.push({ i, f: "ins" }); }); // вставки с фактом не трогаем: проверка портила имена собственные
  if (!refsB.length) return a;
  const tmp = clone(a); tmp.w1.intro = ""; tmp.w1.sections = refsB.map((r) => ({ k: secs[r.i].k, h2: secs[r.i].h2, caption: "", p: r.f === "tip" ? secs[r.i].tip : secs[r.i].ins.text }));
  const c0 = tmp.cost, n0 = tmp.steps.length; const r = await codeCheck(E, tmp);
  refsB.forEach((x, j) => { const p2 = String(r.w1.sections[j].p ?? ""); if (!p2) return; if (x.f === "tip") secs[x.i].tip = p2; else secs[x.i].ins.text = p2; });
  a.cost += r.cost - c0; const st = r.steps[n0]; if (st) a.steps.push({ ...st, step: "блоки: " + st.step });
  return a;
}
