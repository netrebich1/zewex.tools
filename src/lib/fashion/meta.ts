/**
 * Fashion генератор: метатеги трёх видов и адрес статьи (шаг «meta», 25.12.2026). Один короткий вызов модели автора.
 *  - SEO: title и description для поиска — главный ключ в начале, длина под выдачу (title до 60 знаков, description 140–155);
 *  - Discover: заголовок и описание «с крючком», но честные — уходят в og:title / og:description (Google Discover берёт заголовок
 *    из title, og:title или заголовка страницы; Facebook показывает тот же og:title);
 *  - соцсети: отдельные title и description для карточки X (Twitter).
 * Код проверяет ответ модели: длины, число идей (в заголовках только настоящее число секций), запрет обмана, медицины и оценок
 * внешности, наличие ключа в SEO-заголовке. Что не прошло — заменяется запасным вариантом, собранным кодом из заголовка и вступления.
 * Адрес: латиница, главный ключ + короткий уточняющий хвост, до 60 знаков, по желанию с годом; уникален в пределах сайта
 * (сверяется со списком адресов сайта и с адресами других статей генератора для этого сайта).
 * На сайт поля уходят в мета-поля Yoast SEO через REST (publish.ts: yoastMeta).
 */
import { countForm, isThingKey, type NCfg, type NTopic } from "./engine/cfg";
import { LP, fixCount, type Art, type CallJson, type Keys } from "./engine/core";
import { has, tok } from "./seo";
import { reversedForm, secondForm, type Freq } from "./engine/angles";

export type ArtMeta = { seoTitle: string; seoDesc: string; ogTitle: string; ogDesc: string; xTitle: string; xDesc: string; slug: string; slugTail: string; fallback: string[] };

const UK: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
  р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "iu", я: "ia", ы: "y", э: "e", ё: "e", ъ: "", "'": "", "’": "", "ʼ": "",
};
/** Латиница по украинским правилам (как в адресах рубрик сайтов: «зачіски» → zachisky). «зг» → zgh. */
export function ukSlug(input: string): string {
  return String(input ?? "").toLowerCase().replace(/зг/g, "zgh").split("").map((c) => UK[c] ?? c).join("").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
const SLUG_MAX = 60;
const STOP = new Set(["i", "ta", "y", "z", "iz", "zi", "na", "dlia", "u", "v", "do", "vid", "pro", "za", "pid", "shcho", "yak", "chy"]);

/** Адрес: ключ + хвост (+ год), не длиннее 60 знаков — лишние слова хвоста отбрасываются с конца; занятый адрес получает другой хвост или номер. */
export function buildSlug(key: string, tails: string[], year: boolean, taken: Set<string>): string {
  const base = ukSlug(key).split("-").slice(0, 6).join("-") || "stattia";
  const suffix = year ? "-2027" : "";
  const room = SLUG_MAX - suffix.length;
  const fit = (tail: string) => {
    const baseWords = new Set(base.split("-"));
    const words = ukSlug(tail).split("-").filter((w) => w && !(w.length > 2 && baseWords.has(w)) && !/^\d+$/.test(w)); // предлоги («з чим носити») не выбрасываем: без них хвост ломается
    while (words.length && STOP.has(words[words.length - 1])) words.pop();
    let w = words.slice(0, 4);
    while (w.length && STOP.has(w[w.length - 1])) w.pop();
    while (w.length && `${base}-${w.join("-")}`.length > room) { w = w.slice(0, -1); while (w.length && STOP.has(w[w.length - 1])) w.pop(); }
    return (w.length ? `${base}-${w.join("-")}` : base.slice(0, room).replace(/-+$/, "")) + suffix;
  };
  const cands = [...new Set([...tails.filter(Boolean).map(fit), fit("")])];
  for (const c of cands) if (!taken.has(c)) return c;
  const first = cands[0];
  for (let i = 2; i < 200; i++) { const c = `${first.slice(0, SLUG_MAX - String(i).length - 1).replace(/-+$/, "")}-${i}`; if (!taken.has(c)) return c; }
  return `${first.slice(0, 50)}-${Date.now().toString(36)}`;
}

const clean = (v: unknown) => String(v ?? "").replace(/—/g, "–").replace(/\s+/g, " ").replace(/^[«"“]+|[»"”]+$/g, "").trim();
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "").replace(/[,;:–-]+$/, "").trim()}…`);
const capFirst = (s: string) => (s ? s[0].toLocaleUpperCase("uk") + s.slice(1) : s);
/** Обман, медицина, оценки внешности и крик — в заголовках и описаниях не допускаются. */
const BAD = /шок|не повірите|неймовірн|сенсац|вибух|лікує|лікуван|зміцню|оздоров|схудн|стрункіш|молодит|молодш|омолодж|приховує недолік|недолік\S* фігур|ідеальн|найкращ|бездоганн|100\s*%|гарантован|секрет\S* зірок|!|\?{2,}|[A-ZА-ЯІЇЄҐ]{5,}/;
const badNum = (s: string, N: number) => [...s.matchAll(/(?<![\d.,])\d{1,3}(?![\d.,])/g)].some((m) => Number(m[0]) >= 5 && Number(m[0]) <= 60 && Number(m[0]) !== N);

/** Общие поисковые хвосты: подходят статье-подборке целиком. */
const GENERIC_TAIL = /^(з чим носити|як носити|як вибрати|як обрати|кому (підходить|пасує|личить)|ідеї|фото|фото та ідеї|варіанти|приклади|тренди|новинки|дизайн|дизайни|образи|на кожен день)$/;

export const genericHead = (tail: string): string => { const w = tail.split(" "); for (let n = Math.min(3, w.length - 1); n >= 1; n--) { const h = w.slice(0, n).join(" "); if (GENERIC_TAIL.test(h)) return h; } return ""; };

export function slugTailOk(tail: string, head: string, h2s: string[]): boolean {
  // «за довжиною й формою» — по каким признакам собрана подборка: это описание всей статьи
  if (!tail || GENERIC_TAIL.test(tail) || /^за\s/.test(tail)) return true;
  const st = (w: string) => w.slice(0, Math.max(3, Math.min(w.length - 2, 5)));
  const words = tok(tail).filter((w) => w.length > 3).map(st);
  if (!words.length) return true;
  const inText = (text: string) => { const ws = tok(text).map(st); return words.every((w) => ws.includes(w)); };
  return inText(head) || h2s.filter(inText).length >= h2s.length / 2;
}

export async function stepMeta(
  E: { cfg: NCfg; t: NTopic; call: CallJson },
  p: { art: Art; keys: Keys | null; h1: string; angle: string; year: boolean; taken: Set<string>; /** слой углов: частоты фраз (может быть пустым списком); задан — карточки соцсетей пишутся утверждением */ freq?: Freq | null },
): Promise<{ meta: ArtMeta; cost: number; sec: number; note: string }> {
  const { cfg, t } = E;
  const secs: Array<{ h2?: string }> = p.art.w1?.sections ?? [];
  const N = secs.length;
  const main = String(p.keys?.main || t.key).trim();
  const form = `${N} ${cfg.unit_forms ? countForm(N, cfg.unit_forms) : cfg.unit_gen_pl}`;
  const intro = String(p.art.w1?.intro ?? "").replace(/\s+/g, " ").trim();
  // Одежда, ключ темы — вещь (25.12.2026): в поисковом заголовке и описании вещь стоит первой, сразу за ней спрос «з чим носити».
  const thing = isThingKey(cfg, t);
  const seoTitleRule = thing
    ? `seo_title – для пошуку Google, 45-60 знаків: починається з головного запиту «${main}» (з великої літери, у називному відмінку), одразу далі попит «з чим носити», «2027» і кількість («${form}») – за будовою «${capFirst(main)}: з чим носити у 2027 – ${form}»; якщо лишається місце, додай, за чим різняться образи. Спокійно, без гачків.`
    : `seo_title – для пошуку Google, 50-60 знаків: починається з головного запиту «${main}» (з великої літери, у природній формі), далі «2027» і суть: кількість («${form}») та за чим різняться варіанти. Спокійно, без гачків.`;
  const seoDescRule = thing
    ? `seo_desc – 140-155 знаків: перше речення містить головний запит «${main}» і слова «з чим носити»; далі – що саме читачка знайде (кількість, за якими ознаками підібрано, одна конкретна користь зі статті). Без «читайте», «дізнайтеся», «у нашій статті».`
    : `seo_desc – 140-155 знаків: головний запит у першій половині; що саме читачка знайде (кількість, за якими ознаками підібрано, одна конкретна користь зі статті). Без «читайте», «дізнайтеся», «у нашій статті».`;
  // Слова ниши, которым в метатегах не место (cfg.card_flags без нормы повторов): «поділ» у темы про джинсы и штаны, «на фото», «картка».
  const nicheBad = (s: string) => (cfg.card_flags ?? []).some((cf) => cf.max == null && cf.share == null && (!cf.when || new RegExp(cf.when, "i").test(t.en)) && !(cf.unless && new RegExp(cf.unless, "i").test(t.en)) && new RegExp(cf.re).test(s));
  // Слой углов: вторая форма ключа и его перестановка — один раз в описании; карточка Discover — утверждение с вещью, числом и
  // пользой, без вопроса-загадки (слово владельца 25.12.2026: «Довгі штанини збираються на підлозі? Як перевірити…» — размыто).
  const stmt = p.freq != null; const second = stmt ? secondForm(p.freq ?? [], main) : ""; const rev = stmt ? reversedForm(p.freq ?? [], main) : "";
  const formsRule = second || rev ? ` Якщо стає граматично й природно, один раз вжий у другому реченні ще одну форму запиту: ${[rev, second].filter(Boolean).map((x) => `«${x}»`).join(" або ")} (слова поруч, відмінок можна змінити).` : "";
  const discRule = stmt
    ? `discover_title – для стрічки Google Discover і картки Facebook, 60-90 знаків: ТВЕРДЖЕННЯ, не запитання. У ньому є назва теми її словами, кількість («${form}») і конкретна користь, яка справді є в статті (що саме читачка зможе підібрати, перевірити чи зробити). Суті не приховуй: із самого заголовка зрозуміло, що всередині. Без загадок, без «ось чому», «що не так», «як перевірити». Інша побудова, ніж у seo_title.`
    : `discover_title – для стрічки Google Discover і картки Facebook, 60-90 знаків: чіпляє цікавістю або конкретною користю, що справді є в статті (типова помилка, несподіване спостереження, побутова ситуація з вступу), і називає тему її словом. Це не повтор seo_title: інша побудова, жива мова, можна звертання на «ви». Гачок мусить бути чесним: читачка, відкривши статтю, одразу бачить обіцяне.`;
  const sys = `Ти – SEO-редакторка й редакторка соцмереж українського жіночого видання ${cfg.mag}. Перед тобою готова стаття-добірка: заголовок, вступ і заголовки секцій. Напиши метадані трьох видів. Усе – природною українською, коротке тире «–», без окличних знаків, без слів великими літерами.
Чесність понад усе: жодної обіцянки чи факту, якого немає в статті; нічого медичного («лікує», «зміцнює»); жодних оцінок зовнішності («молодить», «стрункішить», «приховує недоліки»); без «найкращі», «ідеальні», «шок», «ви не повірите». Кількість у статті – рівно ${form}: іншого числа ніде не пиши.
1) ${seoTitleRule}
2) ${seoDescRule}${formsRule}
3) ${discRule}
4) discover_desc – 90-140 знаків: продовжує discover_title однією конкретною деталлю зі статті${stmt ? " (річ, мірка чи дія); твердження, без запитань" : ""}.
5) social_title – для картки X (Twitter), 45-70 знаків: розмовно, як підпис до допису; інші слова, ніж у двох попередніх заголовках${stmt ? "; твердження з назвою теми, без запитань" : ""}.
6) social_desc – 80-125 знаків: що всередині, одним реченням.
7) slug_tail – 1-3 українські слова малими літерами для адреси сторінки: низькочастотний хвіст головного запиту. Спершу подивися в «Пошукові фрази» (так справді шукають): якщо серед них є уточнення, яке пасує ВСІЙ статті («з чим носити», «кому підходить», «ідеї», «фото»), – візьми його слова. Вузьку ознаку (колір, принт, довжину, тип волосся – «в горошок», «на хвилясте волосся») бери лише тоді, коли вона є в більшості секцій: адреса не може обіцяти того, чого в статті мало. Якщо жодне не пасує – власне уточнення: за чим підібрано варіанти або для кого вони. Без слів головного запиту, без чисел і року. Наприклад: «на короткі нігті», «за типом волосся», «для офісу».
Тільки JSON: {"seo_title":"","seo_desc":"","discover_title":"","discover_desc":"","social_title":"","social_desc":"","slug_tail":""}`;
  const kk = (p.keys ?? {}) as { clean?: unknown; general?: unknown };
  const phrases = [...(Array.isArray(kk.clean) ? kk.clean : []), ...(Array.isArray(kk.general) ? kk.general : [])].filter((x): x is string => typeof x === "string").slice(0, 14);
  const user = `Головний запит: ${main}\nЗаголовок статті: ${p.h1}\nКут статті: ${p.angle}\nВступ: ${intro}\nЗаголовки секцій:\n${secs.map((s, i) => `${i + 1}. ${s.h2 ?? ""}`).join("\n")}${phrases.length ? `\nПошукові фрази (для slug_tail): ${phrases.join("; ")}` : ""}`;
  const r = await E.call(LP, sys, user, 900, 0.6);
  const j = (r.json ?? {}) as Record<string, unknown>;
  const fallback: string[] = [];
  const fixN = (s: string) => fixCount(s, cfg, N);
  const ok = (s: string, min: number, max: number) => s.length >= min && s.length <= max && !BAD.test(s) && !badNum(s, N) && !nicheBad(s);
  const pick = (name: string, raw: unknown, min: number, max: number, fb: string, extra: (s: string) => boolean = () => true): string => {
    const s = fixN(clean(raw));
    if (ok(s, min, max) && extra(s)) return s;
    fallback.push(name);
    return fb;
  };
  const hasKey = (s: string) => has(main, tok(s)) > 0;
  const h1 = clean(p.h1);
  const wear = (s: string) => /з чим носити/i.test(s);
  const seoFb = thing ? clip(`${capFirst(main)}: з чим носити у 2027 – ${form}`, 66) : ((full: string) => (full.length <= 62 ? full : `${capFirst(main)} 2027: ${form}`))(`${capFirst(main)} 2027: ${form} ${t.h1_tail}`.replace(/\s+/g, " ").trim());
  // Запасное описание — целые первые предложения вступления (аудит 26.12.2026: в 5 статьях из 30 описание модели не прошло проверку,
  // и в поиск уходил вступ, обрезанный на полуслове с «…»); обрезка по словам — только если целое предложение не помещается.
  const whole = (s: string, max: number) => { if (s.length <= max) return s; const cut = s.slice(0, max + 1); const i = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? ")); return i >= 90 ? cut.slice(0, i + 1) : clip(s, max - 2); };
  const descFb = whole(intro, 155);
  // Запасное описание темы-вещи: целые предложения (замер 25.12.2026: обрезанный вступ с «…» в описании выглядел обрывком).
  const thingD1 = `${capFirst(main)}: з чим носити у 2027 році – ${form} ${t.h1_tail}`.replace(/\s+/g, " ").trim() + ".";
  const seoDescFb = thing ? (["До кожного образу – підказка щодо довжини, посадки й поєднання речей.", "До кожного образу – коротка підказка."].map((x) => `${thingD1} ${x}`).find((x) => x.length <= 158) ?? clip(thingD1, 158)) : descFb;
  const seoTitle = pick("seo_title", j.seo_title, 30, 66, seoFb, (s) => hasKey(s) && (!thing || wear(s)));
  // длинное описание обрезаем по последнему целому предложению (Google режет около 155–160 знаков), а не заменяем запасным
  const sent = (v: unknown, max: number) => { const s = clean(v); if (s.length <= max) return s; const cut = s.slice(0, max + 1); const i = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! ")); return i >= 90 ? cut.slice(0, i + 1) : s; };
  const seoDesc = pick("seo_desc", sent(j.seo_desc, 160), 100, 160, seoDescFb, (s) => !thing || wear(s.slice(0, 120)));
  // Слой углов: карточка без вопроса, с числом секций и со словом темы; запасной вариант кодом — «Вещь у 2027: N … + за чем подобрано».
  const noQ = (s: string) => !stmt || !/\?/.test(s); const topicWord = (s: string) => { const ws = tok(s).map((w) => w.slice(0, 4)); return tok(main).filter((w) => w.length > 3).some((w) => ws.includes(w.slice(0, 4))); };
  const ogFb = stmt ? clip(`${capFirst(main)} у 2027: ${form} ${t.h1_tail}`.replace(/\s+/g, " ").trim(), 96) : h1;
  const ogTitle = pick("discover_title", j.discover_title, 40, 100, ogFb, (s) => s.toLowerCase() !== seoTitle.toLowerCase() && noQ(s) && (!stmt || (new RegExp(`(?<!\\d)${N}(?!\\d)`).test(s) && topicWord(s))));
  const ogDesc = pick("discover_desc", j.discover_desc, 60, 160, descFb, noQ);
  const xTitle = pick("social_title", j.social_title, 30, 80, h1, noQ);
  const xDesc = pick("social_desc", j.social_desc, 50, 140, clip(intro, 120));
  const rawTail = clean(j.slug_tail).toLowerCase().replace(/[^a-zа-яіїєґ'’ʼ -]/gi, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 4).join(" ");
  // Хвост адреса обязан описывать всю статью: общий поисковый хвост («з чим носити», «ідеї») годится всегда, узкий признак
  // («в горошок», «на хвилясте волосся») — только если он есть в заголовке статьи или хотя бы в половине секций. Иначе адрес
  // обещал бы то, чего в большинстве секций нет, — берём уточнение из заголовка статьи.
  const tailOk = slugTailOk(rawTail, `${h1} ${p.angle}`, secs.map((x) => String(x.h2 ?? "")));
  if (!tailOk) fallback.push("slug_tail");
  // «з чим носити жіночі» → «з чим носити»: от узкого хвоста остаётся его общий зачин, если он есть
  const slugTail = tailOk ? rawTail : genericHead(rawTail);
  const slug = buildSlug(main, [slugTail, String(t.h1_tail ?? "")], p.year, p.taken);
  const meta: ArtMeta = { seoTitle, seoDesc, ogTitle, ogDesc, xTitle, xDesc, slug, slugTail, fallback };
  return { meta, cost: r.cost, sec: r.sec, note: `адрес /${slug}; SEO-заголовок ${seoTitle.length} зн., описание ${seoDesc.length} зн., Discover ${ogTitle.length} зн.${fallback.length ? `; запасной вариант кодом: ${fallback.join(", ")}` : ""}` };
}

/** Мета-поля Yoast SEO для записи (REST, поле meta): плагин сам выводит их в <title>, description, og:* и twitter:*. */
export function yoastMeta(m: ArtMeta | undefined, focus: string, excerpt: string): Record<string, string> {
  if (!m) return { _yoast_wpseo_focuskw: focus, ...(excerpt ? { _yoast_wpseo_metadesc: excerpt } : {}) };
  return {
    _yoast_wpseo_focuskw: focus,
    _yoast_wpseo_title: m.seoTitle,
    _yoast_wpseo_metadesc: m.seoDesc,
    "_yoast_wpseo_opengraph-title": m.ogTitle,
    "_yoast_wpseo_opengraph-description": m.ogDesc,
    "_yoast_wpseo_twitter-title": m.xTitle,
    "_yoast_wpseo_twitter-description": m.xDesc,
  };
}
