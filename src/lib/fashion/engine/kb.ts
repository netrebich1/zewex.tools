/**
 * Fashion генератор: слой «вопрос читательницы + база знаний» (25.12.2026, рубильник FASHION_KB=on; по умолчанию выключено —
 * обычные прогоны не меняются). Надстройка над слоем углов (engine/angles.ts): раскладка блоков остаётся того же вида (AnglePlan),
 * поэтому автор, проверки, порады и вставки работают без изменений. Отличия:
 *   - угол блока — вопрос, который читательница задаёт про такой вариант (цена в салоне, время, дома или у мастера, сколько держится,
 *     уход, на какую длину …); наборы углов свои у каждой тематики;
 *   - признаки фото берутся из уже готовых данных (карточка и теги генератора + данные Pinterest-статьи с этим фото), нового распознавания нет;
 *   - код считает для каждого фото подходящие углы (условие по признакам + в базе знаний есть проверенный факт под эти признаки),
 *     берёт самый подходящий с учётом потолков на статью и разнообразия; техника — по теме статьи; угол назначается на шаге плана
 *     и задаёт только вопрос, на который отвечает блок (без зачинов, сценок, голоса и личного опыта автора);
 *   - цены, время и сроки автор берёт только из строки «факт бази»; код после текста сверяет каждое число с фактом блока.
 * База (углы, факты с источником и датой, наблюдения) — src/data/fashion/kb-v1.json; сейчас в ней две темы: французский маникюр
 * и мелирование на тёмные волосы. У остальных тем слой не включается (движок работает как раньше).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import kbJson from "@/data/fashion/kb-v1.json";
import { featuresOf, type AFlag, type AngSlot, type AnglePlan, type Voice } from "./angles";

export const KB_ON = process.env.FASHION_KB === "on";

export type KbFact = { id: string; kind: string; need: string[]; sub: boolean; min: number | null; max: number | null; unit: string | null; text: string; nums: string[]; salon: string | null; source_name: string | null; source_url: string; date: string; ok: boolean };
type KbAngle = { id: string; ru: string; q: string; task: string; kinds: string[]; min: number; max: number; w: Record<string, number>; block: string[]; form: string | null; fact_optional: boolean };
type KbNote = { id: string; family: string; need: string[]; gist: string; groups: string[] };
type KbNiche = { topic_re: string; family: string[]; card_prompt?: string; angles: KbAngle[]; facts: KbFact[]; notes: KbNote[] };
const KB = kbJson as unknown as { niches: Record<string, KbNiche> };

/** База есть только у отдельных тем тематики; тема без базы — null (слой не включается). */
export function kbNiche(niche: string, t: { key?: string; en?: string }): KbNiche | null {
  const d = KB.niches[niche]; if (!d) return null;
  return new RegExp(d.topic_re, "i").test(`${t.en ?? ""} ${t.key ?? ""}`) ? d : null;
}

const low = (v: unknown): string => (Array.isArray(v) ? v.join(" ") : String(v ?? "")).toLowerCase();
const hairLen = (t: string): string => (/mid-?back|waist|chest|past (?:the )?shoulder|below[- ]?(?:the )?shoulder|\blong\b/.test(t) ? "long" : /shoulder|collarbone|\blob\b|medium|mid-?length/.test(t) ? "medium" : /chin|\bbob\b|short|pixie|jaw/.test(t) ? "short" : "");
const NAIL_ART = /flor|flower|heart|star|dot|cherr|leaf|leaves|marbl|swirl|butterfl|\bbow/;
const COL_TIP = /(black|red|burgundy|yellow|green|blue|rainbow|neon|pastel|lavender|orange|purple|multi\w*|colou?r\w*)[a-z -]{0,14}tips?/;
/**
 * Признаки фото для подбора вопроса и факта — без нового распознавания. Источники: (1) карточка и теги генератора (шаги «фото» и «теги»,
 * они есть у каждой статьи), (2) данные Pinterest-статьи, где это фото уже стоит: ArtPhoto.facts и brief секции (photo.kb = { facts, brief }).
 * Техника — по теме статьи (фото подобраны под тему). Декор и подвид ставятся, только когда оба источника говорят одно и то же;
 * длина ногтей — только при согласии источников; длина волос — из карточки генератора (в данных Pinterest она есть не у всех фото).
 */
export function kbFeats(niche: string, ph: { card?: Record<string, any>; kb?: Record<string, any> } | undefined, tag: Record<string, any> | undefined, d: KbNiche): { feats: string[]; src: string } {
  const f = new Set<string>(); const pf = ph?.kb?.facts ?? {}; const br = ph?.kb?.brief ?? {}; const card = ph?.card ?? {}; const src: string[] = [];
  const tg = (k: string): string[] => (Array.isArray(tag?.[k]) ? tag[k].map((x: unknown) => String(x).toLowerCase()) : []);
  f.add(d.family[0]);
  if (niche === "nails") {
    const pinT = low([pf.decor, pf.colors, pf.standout, pf.finish, br.art_technique]); const cardT = low([card.design, card.base, card.finish, ...(Array.isArray(card.details) ? card.details : [])]);
    const both = (re: RegExp) => re.test(pinT) && re.test(cardT);
    if (both(NAIL_ART)) { f.add("fr_art"); f.add("drawing"); }
    if (both(/rhinestone|gem\b|gems|crystal|stone/)) f.add("stones");
    if (both(/glitter/)) f.add("glitter");
    if (/chrome|pearlescent|pearly|pearl finish/.test(pinT) && /chrome|pearl|iridescent/.test(cardT)) f.add("chrome");
    if (COL_TIP.test(pinT) && !/white[a-z -]{0,12}tips?/.test(pinT)) f.add("fr_color");
    if (/classic|white[a-z -]{0,12}tips?/.test(pinT) && /white/.test(cardT) && !NAIL_ART.test(pinT) && !NAIL_ART.test(cardT) && !f.has("fr_color")) f.add("fr_classic");
    const pinShape = low([pf.shape_length, br.nail_shape]); const sh = tg("shape").find((x) => pinShape.includes(x)); if (sh && ["square", "oval", "almond", "coffin", "stiletto", "round"].includes(sh)) f.add(sh);
    const pinLen = low([pf.shape_length, br.nail_length]); const pl = /medium[- ]long/.test(pinLen) ? "ml" : /short/.test(pinLen) ? "short" : /long/.test(pinLen) ? "long" : /medium/.test(pinLen) ? "medium" : ""; const gl = tg("length");
    if (gl.length === 1 && (gl[0] === pl || (pl === "ml" && gl[0] !== "short"))) f.add(gl[0]);
    src.push(`Pinterest: ${String(pf.shape_length ?? "–")}; ${String(pf.decor ?? "–")}`);
  } else {
    const tech = tg("technique"); if (tech.includes("money-piece")) f.add("face_framing"); if (tech.includes("babylights")) f.add("hl_fine"); if (tech.includes("root-smudge")) f.add("root_soft");
    const tone = tg("tone"); const warm = tone.some((x) => ["warm", "golden", "honey", "copper", "caramel"].includes(x)); const cool = tone.some((x) => ["cool", "ash"].includes(x));
    if (warm && !cool) f.add("warm"); else if (cool && !warm) f.add("cool"); else if (!warm && !cool && tone.includes("neutral")) f.add("neutral");
    const gen = hairLen(low(card.hair).split(/[;,]/)[0]); const pin = hairLen(low([pf.length, br.hair_length])); const len = gen || pin; if (len) f.add(len);
    src.push(`длина: карточка «${String(card.hair ?? "").split(/[;,]/)[0]}»${pin ? `, Pinterest «${String(pf.length ?? br.hair_length)}»` : ""}; Pinterest: ${String(pf.colour ?? "–")}`);
  }
  return { feats: [...f], src: src.join("; ") };
}


const rnd = (seed: number, i: number) => { const x = Math.sin(seed * 9973 + i * 7919 + 11.3) * 10000; return x - Math.floor(x); };
type LayoutLike = { tipIdx: Set<number> | number[]; plan: Record<number, { type: string }> };
const FEAT_RU: Record<string, string> = { french: "френч", fr_classic: "классический френч", fr_color: "цветной кончик", fr_micro: "микрофренч", fr_double: "двойной френч", fr_v: "V-френч", fr_ombre: "омбре / baby boomer", fr_reverse: "обратный френч", fr_art: "френч с рисунком", short: "короткая длина", medium: "средняя длина", long: "длинные", square: "квадрат", oval: "овал", almond: "миндаль", coffin: "балерина", stiletto: "стилет", round: "круглая форма", stones: "камни", glitter: "блёстки", chrome: "втирка", drawing: "рисунок", stickers: "наклейки", extended: "наращённые", thin_tip: "тонкий кончик", wide_tip: "широкий кончик", highlights: "мелирование", balayage: "балаяж", hl_fine: "тонкие частые пряди", hl_classic: "пряди средней ширины", hl_chunky: "широкие пряди", face_framing: "пряди у лица", warm: "тёплый тон", cool: "холодный тон", neutral: "нейтральный тон", contrast_high: "высокий контраст", contrast_low: "низкий контраст", root_soft: "мягкий переход у корней", root_close: "пряди от самых корней", white_tip: "белый кончик", color_tip: "цветной кончик", sheer_base: "прозрачная основа", milky_base: "молочная основа", nude_base: "нюдовая основа", glossy: "глянец", matte: "матовое покрытие", accent_nail: "акцентный ноготь", double_line: "вторая линия", art: "рисунок или декор" };
const ru = (f: string) => FEAT_RU[f] ?? f;

/** Убирает из раскладки вставки с ценой из старого банка фактов: под этим слоем цена идёт только из базы знаний. */
export function dropPriceIns<T extends { plan: Record<number, { type: string }> }>(L: T): T {
  for (const k of Object.keys(L.plan)) if (L.plan[Number(k)]?.type === "price") delete L.plan[Number(k)];
  return L;
}

/**
 * Раскладка блоков: вопрос читательницы, факт базы, форма и голос. Потолки на статью (из kb-v1.json): цена и время по 3–4 блока,
 * «дома или в салоне» 2–3, личный опыт авторки — один блок; блоков с фактом — не больше 55 %; один факт — один раз, цены из разных салонов.
 */
export function planKb(E: { niche: string; t: { key?: string; en?: string }; ps: Array<{ card?: Record<string, any>; kb?: Record<string, any> }>; tags: any[]; plan: { order: number[] } }, L: LayoutLike | null, seed: number): AnglePlan | null {
  const d = kbNiche(E.niche, E.t); if (!d) return null;
  const niche = E.niche; const order = E.plan.order; const N = order.length; if (N < 8) return null;
  const insAt = (i: number): string => String(L?.plan?.[i]?.type ?? "");
  const P = order.map((k) => { const ph = E.ps[k - 1]; const tg = E.tags.find((x) => Number(x.k) === k); const kf = kbFeats(niche, ph, tg, d); const old = featuresOf(niche, ph?.card, tg); return { kf, FK: new Set(kf.feats), F: new Set([...old, ...kf.feats]) }; });
  const shuffled = <T>(a: T[], salt: number): T[] => a.map((x, j) => ({ x, s: rnd(seed + salt, j) })).sort((p, q) => p.s - q.s).map((p) => p.x);
  const idx = order.map((_k, i) => i);
  // Угол — только вопрос читательницы: ни голоса, ни зачина, ни «сценки», ни личного опыта автора код не назначает (круг 2, 25.12.2026).
  const voice: Voice[] = Array.from({ length: N }, () => "none"); const short = new Set<number>();
  // 3) углы и факты
  const usedF = new Set<string>(); const usedSalon = new Set<string>(); const used: Record<string, number> = {}; const angle: string[] = Array.from({ length: N }, () => ""); const factAt: Record<number, KbFact[]> = {};
  const factCap = Math.round(N * 0.55); let factN = 0;
  const cands = (a: KbAngle, i: number): KbFact[] => (!a.kinds.length ? [] : d.facts.filter((f) => f.ok && a.kinds.includes(f.kind) && !usedF.has(f.id) && f.need.every((x) => P[i].FK.has(x))));
  // один и тот же набор признаков факта (например «наращённые») — не больше одного раза в полную силу: второй такой факт теряет два балла
  const usedNeed: Record<string, number> = {}; const nPen = (f: KbFact) => (f.need.length ? 2 * (usedNeed[f.need.join("+")] ?? 0) : 0);
  const fScore = (f: KbFact, i: number) => f.need.length * 1.5 - nPen(f) + (f.salon && !usedSalon.has(f.salon) ? 0.6 : 0) + (f.min != null ? 0.3 : 0) + rnd(seed + 21, i * 131 + f.id.length + Number(f.id.replace(/\D/g, ""))) * 0.4;
  const score = (a: KbAngle, i: number): number => {
    let s = 1 + Object.entries(a.w).reduce((q, [ft, w]) => q + (P[i].F.has(ft) ? w : 0), 0) + rnd(seed + 5, i * 40 + d.angles.indexOf(a)) * 1.2;
    if (a.kinds.length) { const c = cands(a, i); if (!c.length) return a.fact_optional ? s - 1 : -1; s += Math.max(0, ...c.map((f) => f.need.length * 1.5 - nPen(f))); }
    return s;
  };
  const okAt = (a: KbAngle, i: number) => !angle[i] && (used[a.id] ?? 0) < a.max && angle[i - 1] !== a.id && angle[i + 1] !== a.id && !a.block.includes(insAt(i))
    && !(short.has(i) && (a.kinds.length || a.form === "list" || a.id === "mistake")) && !(voice[i] !== "none" && (a.form === "list" || a.id === "compare")) && !(a.id === "compare" && i === 0)
    && !(a.kinds.length && !a.fact_optional && (factN >= factCap || !cands(a, i).length));
  const put = (a: KbAngle, i: number) => {
    angle[i] = a.id; used[a.id] = (used[a.id] ?? 0) + 1;
    const c = cands(a, i).sort((x, y) => fScore(y, i) - fScore(x, i)); if (!c.length || factN >= factCap) return;
    const f = c[0]; const fs = [f];
    // цена: вторая строка того же прайса (например, покрытие + надбавка за френч), если она подходит к фото
    if (f.kind === "price" && f.salon && !f.need.length) { const f2 = c.find((x) => x.id !== f.id && x.salon === f.salon && x.kind === "price" && !x.need.length); if (f2) fs.push(f2); }
    for (const x of fs) { usedF.add(x.id); if (x.need.length) usedNeed[x.need.join("+")] = (usedNeed[x.need.join("+")] ?? 0) + 1; if (x.salon && x.kind === "price") usedSalon.add(x.salon); }
    factAt[i] = fs; factN++;
  };
  for (const a of d.angles.filter((x) => x.min > 0)) {
    while ((used[a.id] ?? 0) < a.min) { const best = idx.filter((i) => okAt(a, i)).map((i) => ({ i, s: score(a, i) })).filter((x) => x.s > 0).sort((p, q) => q.s - p.s)[0]; if (!best) break; put(a, best.i); }
  }
  for (const i of shuffled(idx, 6)) {
    if (angle[i]) continue;
    const best = d.angles.filter((a) => okAt(a, i)).map((a) => ({ a, s: score(a, i) })).filter((x) => x.s > 0).sort((p, q) => q.s - p.s)[0]?.a ?? d.angles.find((a) => a.id === "what_why")!;
    put(best, i);
  }
  // 4) слоты
  const LEN = [85, 110, 95, 125, 80, 105]; let listDone = false;
  const slots: AngSlot[] = order.map((k, i) => {
    const a = d.angles.find((x) => x.id === angle[i]); const v = voice[i]; const fs = factAt[i] ?? [];
    let form: AngSlot["form"] = short.has(i) ? "short" : a?.form === "list" ? "list" : "para"; let task = a?.task ?? "";
    if (niche === "nails" && a?.id === "home" && v === "none" && form === "para" && !listDone) { form = "list"; listDone = true; task += "; оформи як блок-інструкцію: у полі p – одне-два речення з відповіддю й фактом бази, у полі steps – 3-4 пункти: що потрібно і в якому порядку це робити"; }
    const s: AngSlot = { i, k, angle: angle[i], ru: a?.ru ?? "личный опыт авторки", form, len: form === "short" ? 34 : LEN[(i + seed) % LEN.length], voice: v, feats: [...P[i].F], task, q: a?.q ?? "" };
    const byW = a ? Object.keys(a.w).filter((ft) => (a.w[ft] ?? 0) > 0 && P[i].F.has(ft)) : []; const byNeed = [...new Set(fs.flatMap((f) => f.need))];
    const whyBits: string[] = [];
    if (byNeed.length || byW.length) whyBits.push(`признаки фото: ${[...new Set([...byNeed, ...byW])].map(ru).join(", ")}`); else whyBits.push("особых признаков нет — общий вопрос по теме");
    if (a?.kinds.length && !fs.length) whyBits.push("подходящего факта в базе не осталось — блок без факта");
    whyBits.push(`данные: ${P[i].kf.src}`);
    s.why = whyBits.join("; ");
    if (fs.length) {
      s.facts = fs.map((f) => ({ id: f.id, kind: f.kind, text: f.text, nums: f.nums, salon: f.salon, source_name: f.source_name, source_url: f.source_url, date: f.date }));
const latin = [...new Set(fs.flatMap((f) => (f.text.replace(/\s*\((?:прайс|сайт)[^)]*\)/g, "").match(/[A-Z][A-Za-z0-9.&'-]+(?: [A-Z][A-Za-z0-9.&'-]+)*/g) ?? []).filter((x) => x.length >= 4 && `${f.salon ?? ""} ${f.source_name ?? ""}`.includes(x))))];
            s.factLine = `факт бази (єдине джерело цифр у цьому абзаці; перекажи своїми словами, чисел і назви послуги не змінюй, назви салонів і видань пиши так, як тут): ${fs.map((f) => (f.kind.startsWith("price") || f.kind === "time" ? f.text.replace(/\s*\((?:прайс|сайт)[^)]*\)/g, "") : f.text)).join(" ")}${latin.length ? `\nназви латиницею – без змін, без лапок і без кирилиці: ${latin.join(", ")}` : ""}`;
    } else s.factLine = "фактів бази для цієї секції немає: жодних цін і жодних чисел із годинами, хвилинами, тижнями чи місяцями";
    return s;
  });
  const byAngle: Record<string, number> = {}; for (const s of slots) byAngle[s.angle] = (byAngle[s.angle] ?? 0) + 1;
  const note = `вопросы: ${Object.entries(byAngle).sort((p, q) => q[1] - p[1]).map(([a, n]) => `${a} ${n}`).join(", ")}; блоков с фактом базы ${factN} (фактов ${usedF.size}); списком ${slots.filter((s) => s.form === "list").length}; голоса, зачинов и личного опыта код не назначает`;
  return { niche, slots, note, kb: true };
}

/** Добавка к правилам автора (только когда включён слой базы знаний). */
export const KB_SYS = `

БАЗА ЗНАНЬ. Кут абзацу тут – запитання, яке читачка ставить собі про такий варіант (скільки коштує, скільки часу, вдома чи в салоні, як довго триматиметься). Абзац відповідає на це запитання для варіанта з картки, а не взагалі. Біля частини секцій стоїть рядок «факт бази» – перевірені дані з українських джерел (прайси київських салонів, фахові видання).
- Ціни в гривнях, тривалість у хвилинах і годинах, терміни в тижнях і місяцях бери ТІЛЬКИ з рядка «факт бази» своєї секції. Чисел не змінюй, не округлюй і своїх не додавай. Діапазон ціни подавай так: «від … до … грн»; якщо у факті одна сума – називай саме її.
- Салон – це приклад київського прайсу для орієнтиру, без посилань: «у київській студії … за прайсом …». Не пиши, що манікюр чи фарбування з цієї секції зроблено в цьому салоні. Досить одного слова «для орієнтиру» чи «наприклад»: не пояснюй читачці окремим реченням, що це «лише приклад, а не місце виконання» чи «не оцінка саме цього варіанта».
- Назви салонів, студій, брендів і видань пиши точно так, як у факті (латиницею, якщо там латиниця): не перекладай і не передавай кирилицею. Послугу з факту не підмінюй іншою: якщо у факті стрази – не пиши «розпис», якщо нарощування – не пиши «покриття». Якщо факт стосується лише частини роботи (тонування, дизайн одного нігтя), назви саме цю послугу в тому ж реченні з числом – окремого речення-застереження («це не ціна всієї роботи») не треба.
- Видання чи бренд-джерело можна назвати коротко («за даними блогу …»); людей не називай і слів нікому не приписуй. Зміст факту не розширюй: що в ньому сказано, те й переказуй.
- Факт вплітай у думку абзацу: що він означає для читачки саме з таким варіантом (довжина, форма, декор, ширина пасом – із картки). Абзац не починається з назви салону чи з числа ціни, і факт не стоїть окремим реченням-довідкою наприкінці.
- У секціях, де сказано, що фактів бази немає, – жодних цін і жодних чисел із годинами, хвилинами, тижнями чи місяцями.
- Нічого медичного, жодних оцінок зовнішності.
- Кут – це лише запитання, на яке відповідає абзац; як почати й якими словами писати, вирішуєш ти. Обставин не вигадуй: жодних сценок і побутових ситуацій (басейн, рукавички, клавіатура, ґудзики, хвіст, дзеркало, вікно, комір), жодних історій від першої особи, жодних предметів, поз чи дій, яких немає в картці фото. Про фото кажи тільки те, що є в картці; решта абзацу – відповідь на запитання й порада читачці.
- Жодних застережень про межі даних: не пиши, що чогось «не видно», «не вказано», «визначити не можна», що ціна «не означає» чи «не визначає» вартості саме її візиту. Якщо точної відповіді немає – просто порадь, що уточнити в майстра.
- Ціна й тривалість у факті – це послуга з теми статті; подавай її прямо як орієнтир для такого варіанта.
- Кожен абзац дає читачці одну конкретну дію, пов’язану з його запитанням: що сказати майстрові (точними словами: ширина, місце, тон, довжина) або що перевірити в готовій роботі. Без загальних порад на кшталт «порадьтеся з майстром».`;

// ----- проверка чисел после текста -----
const sents = (t: string): string[] => (String(t ?? "").match(/[^.!?…]+(?:[.!?…]+|$)/g) ?? []).map((x) => x.trim()).filter(Boolean);
const normNum = (x: string) => x.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".").replace(/\.0+$/, "");
const NUM = "\\d+(?:[\\s\\u00a0]\\d{3})*(?:[.,]\\d+)?";
const MONEY = new RegExp(`(${NUM})(?:\\s*[–-]\\s*(${NUM}))?\\s*(?:грн|гривень|гривні|гривня|₴)`, "gi");
const TIME = new RegExp(`(${NUM})(?:\\s*[–-]\\s*(${NUM}))?\\s*(?:хв(?![а-яіїєґ])|хвилин|годин|год(?![а-яіїєґ])|тижн|місяц|дні(?![а-яіїєґ])|днів|діб)`, "gi");
/** Числа с единицами цены и времени в тексте: [{n, money}] */
export function kbNums(text: string): Array<{ n: string; money: boolean; frag: string }> {
  const out: Array<{ n: string; money: boolean; frag: string }> = [];
  for (const [re, money] of [[MONEY, true], [TIME, false]] as Array<[RegExp, boolean]>) for (const m of String(text ?? "").matchAll(re)) for (const g of [m[1], m[2]]) if (g) out.push({ n: normNum(g), money, frag: m[0] });
  return out;
}
type UnitLike = { id: string; k: number | null; sec: boolean; text: string };
const DISCLAIM = /не місце виконання|визначити не можна|з (?:наявного|цього) (?:прайсу|факту)|а не місце|не оцінка саме|не точний час саме|[Цц]е не ціна|не означає вартість|стосується саме [^.!?]{3,40}, а не|(?:це|але це)\s+(?:лише|тільки|просто)?\s*(?:приклад|орієнтир)[^.!?]{0,40},\s*(?:а\s+)?не\s/i;
/** Флаги слоя базы знаний: число с ценой/временем не из факта блока; блок с фактом без единого числа факта; цена вне блоков. */
export function kbFlags(plan: AnglePlan, units: UnitLike[]): AFlag[] {
  const out: AFlag[] = []; let n = -1;
  units.forEach((u, i) => {
    const slot = u.sec ? plan.slots[++n] : null; const fs = slot?.facts ?? []; const allowed = new Set(fs.flatMap((f) => f.nums.map(normNum)));
    const ss = sents(u.text); let bad = 0;
    for (const s of ss) {
      const wrong = kbNums(s).filter((x) => !allowed.has(x.n)); if (!wrong.length || bad >= 2) continue; bad++;
      out.push({ i, frag: s, kind: "card", hint: fs.length ? `«${wrong[0].frag}» – цього числа немає у факті бази; лиши в реченні тільки дані факту, нічого не додаючи: ${fs.map((f) => f.text).join(" ")}` : "для цього абзацу в редакції немає перевірених цін і термінів – скажи те саме без числа (ціну чи тривалість не називай узагалі)" });
    }
    for (const f of fs) if (f.kind === "price" && f.salon && !u.text.includes(f.salon) && ss.length) { const s2 = ss.find((x) => kbNums(x).some((q) => q.money)) ?? ss[ss.length - 1]; out.push({ i, frag: s2, kind: "card", hint: `назву салону напиши точно так, як у прайсі: ${f.salon} (без перекладу й кирилиці)` }); break; }
    // название из факта латиницей, а в абзаце вместо него — кириллица в кавычках («Бекстейдж»): вернуть написание источника
    for (const f of fs) { const shown = f.kind.startsWith("price") || f.kind === "time" ? f.text.replace(/\s*\((?:прайс|сайт)[^)]*\)/g, "") : f.text; const own = `${f.salon ?? ""} ${f.source_name ?? ""}`; const lat = (shown.match(/[A-Z][A-Za-z0-9.&'-]+(?: [A-Z][A-Za-z0-9.&'-]+)*/g) ?? []).filter((x) => x.length >= 4 && own.includes(x) && !u.text.includes(x)); const s2 = lat.length ? ss.find((x) => f.nums.some((n) => x.includes(String(n)))) ?? ss.find((x) => /салон|студі|мереж|блог|видан|бренд|журнал|матеріал/i.test(x)) ?? ss[0] : undefined; if (s2 && !out.some((o) => o.i === i && o.frag === s2)) { out.push({ i, frag: s2, kind: "card", hint: `назву пиши так, як у джерелі, латиницею й без лапок: ${lat.join(", ")}` }); break; } }
    for (const s2 of ss) if (/(?:в|у|з|за)\s+картк|картц[іи]\s+(?:видно|вказано|не)/i.test(s2)) { out.push({ i, frag: s2, kind: "card", hint: "читачка не знає про «картку»: кажи про те, що видно на фото чи в цьому варіанті" }); break; }
    for (const s2 of ss) if (/у факті|факт[іу]? бази|бази знань|у базі немає/i.test(s2)) { out.push({ i, frag: s2, kind: "card", hint: "читачка не знає про «факт» і «базу»: прибери це службове слово, скажи саму думку (наприклад, що окрему ціну варто уточнити в майстрині)" }); break; }
    for (const s2 of ss) if (DISCLAIM.test(s2)) { out.push({ i, frag: s2, kind: "card", hint: "це пояснення-застереження зайве: прибери його; якщо в цьому реченні є ціна чи тривалість – лиши її зі словом «для орієнтиру», назву салону не змінюй" }); break; }
    if (slot && fs.some((f) => f.nums.length) && !kbNums(u.text).some((x) => allowed.has(x.n)) && slot.form !== "list" && ss.length) {
      out.push({ i, frag: ss[ss.length - 1], kind: "card", hint: `в абзаці загубився факт бази – перепиши це речення так, щоб він у ньому був (числа без змін${fs.some((f) => f.kind === "price") ? ", салон – як приклад київського прайсу" : ""}): ${fs.map((f) => f.text).join(" ")}` });
    }
  });
  return out;
}

/** Сверка для отчёта: по каждому блоку — какие факты назначены, какие их числа есть в тексте, какие числа чужие; цены вне абзацев. */
export function kbAudit(plan: AnglePlan, art: { w1: any; w2: any }): { blocks: Array<{ i: number; k: number; angle: string; facts: string[]; found: string[]; foreign: string[]; salonNamed: boolean }>; withFact: number; factUsed: number; foreign: number; moneyOutside: string[] } {
  const secs: any[] = art.w1?.sections ?? [];
  const blocks = secs.map((s, i) => {
    const slot = plan.slots[i]; const fs = slot?.facts ?? []; const allowed = new Set(fs.flatMap((f) => f.nums.map(normNum)));
    const text = [String(s.p ?? ""), ...((s.steps ?? []) as string[])].join(" "); const nums = kbNums(text);
    return { i, k: Number(s.k), angle: slot?.angle ?? "", facts: fs.map((f) => f.id), found: [...new Set(nums.filter((x) => allowed.has(x.n)).map((x) => x.n))], foreign: [...new Set(nums.filter((x) => !allowed.has(x.n)).map((x) => x.frag))], salonNamed: fs.some((f) => f.salon && text.includes(String(f.salon).split(" ")[0])) };
  });
  const outside: string[] = [];
  const scan = (label: string, t: unknown) => { for (const x of kbNums(String(t ?? ""))) if (x.money) outside.push(`${label}: ${x.frag}`); };
  scan("вступ", art.w1?.intro); scan("вывод", art.w2?.outro); scan("советы", `${art.w2?.tips_p ?? ""} ${(art.w2?.tips_list ?? []).join(" ")}`);
  for (const [i, s] of secs.entries()) { scan(`порада ${i + 1}`, s.tip); scan(`вставка ${i + 1}`, s.ins ? JSON.stringify(s.ins) : ""); scan(`подпись ${i + 1}`, s.caption); }
  for (const q of (art.w2?.faq ?? []) as Array<{ q: string; a: string }>) scan("вопрос-ответ", `${q.q} ${q.a}`);
  return { blocks, withFact: blocks.filter((b) => b.facts.length).length, factUsed: blocks.filter((b) => b.facts.length && (b.found.length || !plan.slots[b.i]?.facts?.some((f) => f.nums.length))).length, foreign: blocks.reduce((q, b) => q + b.foreign.length, 0), moneyOutside: outside };
}
