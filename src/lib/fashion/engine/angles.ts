/**
 * Fashion генератор: «углы» H2-блоков (25.12.2026, рубильник FASHION_ANGLES=on; по умолчанию выключено — обычные прогоны не меняются).
 * Слой поверх нынешнего автора: промпт автора, порады и вставки остаются, меняется только задание на каждый абзац.
 * Вместо одной и той же роли «описание + проверка в движении» код (а не модель) раздаёт каждому блоку:
 *   - угол — о чём абзац (ошибка, замена, пропорции, деталь, сравнение с соседом, шаги списком …) по признакам фото;
 *     соседние блоки не совпадают, один угол — не больше 20 % блоков; углы, которые уже закрыты вставкой под абзацем
 *     («Чим замінити», «Кому не підійде», «Як носитиметься»), в этом блоке не назначаются;
 *   - форму и длину: 2–3 коротких блока (два предложения) только там, где под абзацем стоит порада или вставка; блок-инструкция списком;
 *   - тип зачина (с действия, с условия, с мерки …) — соседние разные;
 *   - голос: личный опыт авторки максимум в двух блоках (суть — из банка наблюдений, не выдумывается), мнение от первого лица
 *     в 2–3 блоках, обращение к читательнице формулой в 3–5 блоках; блоки с голосом не стоят рядом; вне их «я» и вопросов нет.
 * После текста код проверяет: первые три слова абзацев не повторяются, один приём или мерка — не больше двух раз, «я» только в
 * назначенных блоках, названные вещи и цвета есть в карточке фото, служебные слова не попали в текст, в абзаце есть действие для читательницы.
 * База углов, формул и наблюдений — src/data/fashion/angles-v1.json (ниши: одежда и ногти; у остальных ниш слой не включается).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import baseJson from "@/data/fashion/angles-v1.json";

export const ANGLES_ON = process.env.FASHION_ANGLES === "on";
/** «Verbalized sampling» для первых предложений (arXiv 2510.01171): отдельный вызов, пять вариантов с вероятностями, берётся редкий. */
export const ANGLES_VS = process.env.FASHION_ANGLES_VS === "on";

type AngleDef = { id: string; ru: string; max: number; form?: "list"; block?: string[]; not_first?: boolean; check?: boolean; feat: Record<string, Record<string, number>>; task: Record<string, string> };
type Note = { id: string; family: string; need: string[]; gist: string; groups: string[] };
type Base = {
  niches: string[]; angles: AngleDef[]; experience_task: Record<string, string>; openers: Array<[string, string]>;
  experience: Record<string, string[]>; opinion: string[]; address: Record<string, string[]>;
  notes: Array<{ topic: string; re: string; notes: Note[] }>;
  items: Record<string, Array<[string, string, string]>>; tricks: Record<string, Array<[string, string, number]>>; tells: Array<[string, string]>; calques: Array<[string, string]>; use_re: string; service_re: string;
};
const B = baseJson as unknown as Base;
/** База углов (формулы голоса, зачины, наблюдения) — её же берёт слой базы знаний (engine/kb.ts). */
export const ANGLE_BASE = B;

export type Voice = "none" | "experience" | "opinion" | "address";
export type AngSlot = { i: number; k: number; angle: string; ru: string; form: "para" | "list" | "short"; len: number; voice: Voice; formula?: string; formula2?: string; note?: { id: string; family: string; gist: string }; opener?: string; openerId?: string; feats: string[];
  /** слой базы знаний (engine/kb.ts): своё задание блока, вопрос читательницы, строка с фактом, сами факты и почему выбран угол */
  task?: string; q?: string; factLine?: string; why?: string; facts?: Array<{ id: string; kind: string; text: string; nums: string[]; salon: string | null; source_name: string | null; source_url: string; date: string }> };
export type AnglePlan = { niche: string; slots: AngSlot[]; note: string; kb?: boolean };
export type Freq = Array<{ q: string; n: number }>;
type LayoutLike = { tipIdx: Set<number> | number[]; plan: Record<number, { type: string }> };

const low = (v: unknown) => (Array.isArray(v) ? v.join("; ") : String(v ?? "")).toLowerCase();
const rnd = (seed: number, i: number) => { const x = Math.sin(seed * 9973 + i * 7919 + 11.3) * 10000; return x - Math.floor(x); };
const UA = "а-яіїєґ'’ʼ";

/** Признаки фото для раздачи углов и подбора наблюдений (по карточке зрения и тегам). */
export function featuresOf(niche: string, card: Record<string, any> | undefined, tags: any): string[] {
  const c = card ?? {}; const f = new Set<string>(["any"]);
  if (niche === "outfits") {
    const main = low(c.main_piece), bottom = low(c.bottom), top = low(c.top), outer = low(c.outer_layer), shoes = low(c.shoes), acc = low(c.bag_accessories), det = low(c.details), where = low(c.where);
    const piece = `${main} ${bottom}`;
    const hasOuter = !/^\s*(none|no |not visible)/.test(outer) && outer.length > 3;
    if (/floor|ground|pool|cover(s|ing)? (most of )?the shoe/.test(piece + shoes + det)) f.add("hem_floor");
    if (/cuff|turn-?up|rolled hem/.test(piece)) f.add("cuffs");
    if (!f.has("hem_floor") && /cropped|ankle-length|around the ankles|above the ankle|raw hem/.test(piece)) f.add("cropped_hem");
    if (/high-(waist|rise)|high waist|high rise|high-looking/.test(piece + det)) f.add("high_waist");
    if (/untucked|over the (jeans|waistband)|hangs|worn out/.test(top)) f.add("untucked"); else if (/tucked/.test(top)) f.add("tucked");
    if (/cropped|crop top/.test(top)) f.add("crop_top");
    if (hasOuter) f.add("outer");
    if (hasOuter && /blazer/.test(outer)) f.add("blazer");
    if (hasOuter && /coat|trench/.test(outer)) f.add("coat");
    if (hasOuter && /leather/.test(outer)) f.add("leather");
    if (hasOuter && /cropped/.test(outer)) f.add("crop_jacket");
    if (hasOuter && /draped|over the shoulders/.test(outer)) f.add("draped");
    if (/belt/.test(acc) && !/no (visible )?belt|no bag or belt|or belt/.test(acc)) f.add("belt");
    if (/bag|tote|clutch|purse/.test(acc) && !/no (visible )?bag|no bag/.test(acc)) f.add("bag");
    if (!/^\s*not visible/.test(shoes)) {
      if (/sneaker|trainer/.test(shoes)) f.add("sneakers"); else if (/sandal|slide/.test(shoes)) f.add("sandals"); else if (/boot/.test(shoes)) f.add("boots");
      if (/heel|platform|wedge/.test(shoes) && !/flat/.test(shoes)) f.add("heels");
      if (/flat|loafer/.test(shoes) && !/sneaker|sandal|platform/.test(shoes)) f.add("flats");
      if (/leopard|metallic|gold|silver|mesh|rust|red|snake/.test(shoes)) f.add("statement_shoes");
    }
    const m40 = main.slice(0, 50);
    if (/jeans|denim/.test(piece)) { if (/^white|off-white|ecru|cream/.test(m40)) f.add("white_jeans"); else if (/black|charcoal/.test(m40)) f.add("black_jeans"); else if (/light/.test(m40)) f.add("light_wash"); else if (/dark|indigo|deep/.test(m40)) f.add("dark_wash"); else f.add("mid_wash"); }
    if (/print|striped|herringbone|graphic|check|plaid|floral/.test(top + outer)) f.add("print");
    if (/lace/.test(top + piece)) f.add("lace");
    if (/embroider/.test(top + piece)) f.add("embroidery");
    if (/knit|sweater|cardigan|pullover|jumper/.test(top)) f.add("knit");
    if (/t-shirt|tee\b/.test(top)) f.add("tee"); else if (/shirt|blouse/.test(top)) f.add("shirt");
    if (/distress|frayed|ripped/.test(piece)) f.add("distressed");
    if (/cargo/.test(piece)) f.add("cargo");
    if (/walking|mid-stride|stepping/.test(where + det)) f.add("walking");
    if (/necklace|earring|bracelet|watch/.test(acc)) f.add("jewelry");
    if (/cuffed|rolled|pushed|turned up/.test(top + outer)) f.add("sleeve_roll");
    if (/oversized|loose|relaxed|boxy/.test(top)) f.add("oversized");
    if (hasOuter && (f.has("belt") || f.has("bag"))) f.add("layers3");
    const tf: string[] = Array.isArray(tags?.feature) ? tags.feature : [];
    if (tf.includes("contrast") || (f.has("white_jeans") && /black/.test(top)) || (f.has("black_jeans") && /white|light/.test(top))) f.add("contrast");
    if (tf.includes("monochrome") || tf.includes("colour-match")) f.add("monochrome");
    if (!hasOuter && (f.has("tee") || f.has("shirt")) && !f.has("print") && !f.has("lace") && !f.has("embroidery")) f.add("basic");
  } else if (niche === "nails") {
    const sl = low(c.shape_length), base = low(c.base), d = low(c.design), fin = low(c.finish), det = low(c.details); const all = `${d} ${det}`;
    const tg = (key: string): string[] => (Array.isArray(tags?.[key]) ? tags[key].map(String) : []);
    for (const s of ["almond", "square", "oval", "coffin", "stiletto", "round"]) if (tg("shape").includes(s) || new RegExp(s).test(sl)) f.add(s);
    if (/squoval/.test(sl)) f.add("square"); if (/ballerina/.test(sl)) f.add("coffin");
    for (const s of ["short", "medium", "long"]) if (tg("length").includes(s)) f.add(s);
    if (!f.has("short") && !f.has("medium") && !f.has("long")) { if (/short/.test(sl)) f.add("short"); else if (/long/.test(sl)) f.add("long"); else f.add("medium"); }
    const tipTxt = (d.match(/[^.;]*\b(tips?|smile line|free edge)\b[^.;]*/g) ?? []).join(" ");
    if (/white|ivory|off-white|cream/.test(tipTxt)) f.add("white_tip");
    if (/red|pink|blue|green|black|yellow|purple|lilac|orange|brown|burgundy|gold|silver|neon|pastel|multicolou?r|rainbow|navy|teal|coral/.test(tipTxt)) f.add("color_tip");
    if (/thin|narrow|fine|micro|slim|skinny|delicate|hairline/.test(tipTxt)) f.add("thin_tip"); else if (/broad|wide|thick|deep/.test(tipTxt)) f.add("wide_tip");
    if (/double|two (lines|bands|stripes)|second line|outline/.test(all)) f.add("double_line");
    if (/v-shaped|chevron|v shape|pointed smile/.test(all)) f.add("v_tip");
    if (/glitter|sparkl|shimmer/.test(all + fin)) f.add("glitter");
    if (/chrome|metallic|mirror|pearl/.test(all + fin)) f.add("chrome");
    if (/rhinestone|gem|crystal|stone|stud|jewel/.test(all)) f.add("stones");
    if (/flower|floral|heart|star|dot|swirl|pattern|drawing|line art|sticker|bow|marble|animal|leaf|cherry|butterfly/.test(all)) f.add("art");
    if (/matte/.test(fin)) f.add("matte"); else if (/gloss|shiny/.test(fin)) f.add("glossy");
    if (/milky|opaque|creamy/.test(base)) f.add("milky_base"); else if (/sheer|translucent|clear|see-through|transparent/.test(base)) f.add("sheer_base");
    if (/nude|beige|peach|natural|neutral/.test(base)) f.add("nude_base");
    if (/ombr|gradient|baby boomer|fade/.test(all + base)) f.add("ombre");
    if (/accent|one nail|ring finger|single nail|only on/.test(all)) f.add("accent_nail");
  }
  return [...f];
}

export const notesFor = (t: { key?: string; en?: string }): Note[] => B.notes.find((x) => new RegExp(x.re, "i").test(`${t.en ?? ""} ${t.key ?? ""}`))?.notes ?? [];
const fam = (n: Note) => n.family.split("_")[0];

/**
 * Раскладка углов, форм и голоса по блокам статьи. Считается до автора: раскладка порад и вставок (nLayout) зависит только от плана,
 * признаков и банков, поэтому известна заранее. Ниша без базы углов — null (движок работает по-старому).
 */
export function planAngles(E: { niche: string; t: { key?: string; en?: string }; ps: Array<{ card?: Record<string, any> }>; tags: any[]; plan: { order: number[] } }, L: LayoutLike, seed: number): AnglePlan | null {
  const niche = E.niche; if (!B.niches.includes(niche)) return null;
  const order = E.plan.order; const N = order.length; if (N < 8) return null;
  const tipIdx = L.tipIdx instanceof Set ? L.tipIdx : new Set<number>(L.tipIdx);
  const insAt = (i: number): string => String(L.plan?.[i]?.type ?? "");
  const hasBlock = (i: number) => tipIdx.has(i) || !!L.plan?.[i];
  const F = order.map((k) => featuresOf(niche, E.ps[k - 1]?.card, E.tags.find((x) => Number(x.k) === k)));
  const shuffled = <T>(a: T[], salt: number): T[] => a.map((x, j) => ({ x, s: rnd(seed + salt, j) })).sort((p, q) => p.s - q.s).map((p) => p.x);
  let voice: Voice[] = Array.from({ length: N }, () => "none"); const noteAt: Record<number, Note> = {};
  const free = (i: number, gap = 2) => voice.every((v, j) => v === "none" || Math.abs(i - j) >= gap);
  // 1) личный опыт: максимум два блока, не рядом (от пяти блоков друг от друга), разные семейства наблюдений
  const notes = notesFor(E.t);
  const pairs = shuffled(order.flatMap((_k, i) => (i === 0 ? [] : notes.filter((n) => n.need.every((x) => F[i].includes(x))).map((n) => ({ i, n })))), 1);
  for (const p of pairs) {
    const got = Object.keys(noteAt).map(Number); if (got.length >= 2) break;
    if (got.some((j) => Math.abs(j - p.i) < 5 || fam(noteAt[j]) === fam(p.n) || noteAt[j].id === p.n.id)) continue;
    noteAt[p.i] = p.n; voice[p.i] = "experience";
  }
  // 2) мнение от первого лица (2–3 блока) и обращение к читательнице (3–5 блоков): блоки с голосом не стоят рядом
  const nOp = N >= 18 ? 3 : 2, nAd = Math.max(3, Math.min(5, Math.round(N / 5)));
  // (случайная расстановка может занять места так, что обращений не хватит, — до 40 попыток с другим порядком, берётся лучшая)
  const base0 = [...voice]; let bestV: Voice[] | null = null, bestN = -1;
  for (let tr = 0; tr < 40 && bestN < nOp + nAd; tr++) {
    voice = [...base0]; let cA = 0, cO = 0;
    for (const i of shuffled(order.map((_k, i) => i), 3 + tr * 13)) { if (cA >= nAd) break; if (free(i)) { voice[i] = "address"; cA++; } }
    for (const i of shuffled(order.map((_k, i) => i).filter((i) => i > 0), 2 + tr * 17)) { if (cO >= nOp) break; if (free(i)) { voice[i] = "opinion"; cO++; } }
    if (cA + cO > bestN) { bestN = cA + cO; bestV = [...voice]; }
  }
  voice = bestV ?? base0;
  // 3) короткие блоки: 2–3 на статью и только там, где под абзацем порада или вставка; не рядом, не в блоках с опытом и обращением
  const short = new Set<number>(); const nShort = N >= 18 ? 3 : 2;
  for (const i of shuffled(order.map((_k, i) => i).filter((i) => i > 0 && hasBlock(i) && (voice[i] === "none" || voice[i] === "opinion")), 4)) { if (short.size >= nShort) break; if (![...short].some((j) => Math.abs(i - j) < 3)) short.add(i); }
  // 4) углы: счёт по признакам фото + случай от номера статьи; квота на угол (не больше 20 % блоков), соседние разные
  const cap20 = Math.max(1, Math.floor(N * 0.2)); const insCount = (types: string[]) => order.filter((_k, i) => types.includes(insAt(i))).length;
  const quota: Record<string, number> = {}; for (const a of B.angles) quota[a.id] = Math.min(cap20, Math.max(a.id === "steps" ? 1 : 0, a.max - (a.block ? insCount(a.block) : 0)));
  const used: Record<string, number> = {}; const angle: string[] = Array.from({ length: N }, () => "");
  const score = (a: AngleDef, i: number) => 1 + Object.entries(a.feat[niche] ?? {}).reduce((s, [ft, w]) => s + (F[i].includes(ft) ? w : 0), 0) + rnd(seed + 5, i * 40 + B.angles.indexOf(a)) * 1.6;
  const okAt = (a: AngleDef, i: number) => (used[a.id] ?? 0) < quota[a.id] && angle[i - 1] !== a.id && angle[i + 1] !== a.id && !(a.not_first && i === 0) && !(a.block ?? []).includes(insAt(i))
    && !(short.has(i) && (a.form === "list" || a.check || a.id === "mistake")) && !(voice[i] !== "none" && (a.form === "list" || a.id === "compare")) && !(a.id === "compare" && voice[i - 1] === "experience");
  for (const i of shuffled(order.map((_k, i) => i), 6)) {
    if (voice[i] === "experience") { angle[i] = "experience"; continue; }
    const best = B.angles.filter((a) => okAt(a, i)).map((a) => ({ a, s: score(a, i) })).sort((p, q) => q.s - p.s)[0]?.a ?? B.angles.find((a) => a.id === "what_why")!;
    angle[i] = best.id; used[best.id] = (used[best.id] ?? 0) + 1;
  }
  // 5) зачины: тип первого предложения по кругу, соседние разные; у блоков с голосом зачин задаёт формула
  const ops = shuffled(B.openers, 7); const LEN = [85, 110, 95, 125, 80, 105];
  const exGroups = Object.keys(B.experience); const adGroups = shuffled(Object.keys(B.address), 8); const opF = shuffled(B.opinion.filter((x) => !x.includes("?")), 9);
  let nO = 0, nA = 0, nE = 0, nP = 0;
  const slots: AngSlot[] = order.map((k, i) => {
    const def = B.angles.find((a) => a.id === angle[i]); const v = voice[i];
    const s: AngSlot = { i, k, angle: angle[i], ru: def?.ru ?? "личный опыт авторки", form: short.has(i) ? "short" : def?.form === "list" ? "list" : "para", len: short.has(i) ? 34 : LEN[(i + seed) % LEN.length], voice: v, feats: F[i] };
    if (v === "experience") {
      const n = noteAt[i]; const gs = n.groups.filter((g) => exGroups.includes(g)); const g = (gs.length ? gs : exGroups)[(seed + nE) % (gs.length || exGroups.length)]; const fs2 = B.experience[g];
      s.note = { id: n.id, family: n.family, gist: n.gist }; const q = Math.floor(rnd(seed + 10, i) * fs2.length); s.formula = fs2[q]; const g2 = B.experience[(gs.length > 1 ? gs : exGroups).find((x) => x !== g) ?? g]; s.formula2 = g2[Math.floor(rnd(seed + 12, i) * g2.length)]; s.len = 95; nE++;
    } else if (v === "opinion") { s.formula = opF[(nO * 2) % opF.length]; s.formula2 = opF[(nO * 2 + 1) % opF.length]; nO++; }
    else if (v === "address") { const g1 = B.address[adGroups[nA % adGroups.length]], g2 = B.address[adGroups[(nA + 3) % adGroups.length]]; nA++; s.formula = g1[Math.floor(rnd(seed + 11, i) * g1.length)]; s.formula2 = g2[Math.floor(rnd(seed + 13, i) * g2.length)]; }
    else if (s.form !== "list") { const o = ops[nP++ % ops.length]; s.openerId = o[0]; s.opener = o[1]; }
    return s;
  });
  const cnt = (v: Voice) => slots.filter((s) => s.voice === v).length; const byAngle: Record<string, number> = {}; for (const s of slots) byAngle[s.angle] = (byAngle[s.angle] ?? 0) + 1;
  const note = `углы: ${Object.entries(byAngle).sort((p, q) => q[1] - p[1]).map(([a, n]) => `${a} ${n}`).join(", ")}; коротких блоков ${short.size}, списком ${slots.filter((s) => s.form === "list").length}; голос: личный опыт ${cnt("experience")}, мнение ${cnt("opinion")}, обращение ${cnt("address")}`;
  return { niche, slots, note };
}

/** Добавка к правилам автора (правка, а не замена): что значат строки «кут», «зачин», «голос» и исключение из запрета первого лица. */
export const ANGLE_SYS = `

КУТ, ФОРМА Й ГОЛОС. Біля кожної секції редакція призначила «кут абзацу», обсяг, зачин і подекуди голос. Це план статті: абзаци мають різнитися тим, ПРО ЩО вони, а не лише словами.
- Кут – головне питання абзацу. Відповідай саме на нього й лише тим, що є в картці; усіх речей підряд не перелічуй – називай ті дві-три, без яких кут не пояснити. У кожному абзаці є одна конкретна дія чи ознака, яку читачка може зробити або перевірити сама.
- Зачин – як побудоване перше речення. Перші три слова абзаців у статті не повторюються.
- «Короткий блок» – рівно два речення. «Блок-інструкція» – поле p коротке, а кроки йдуть у поле steps (масив рядків); у решті секцій steps – порожній масив.
- Голос. Правило «від першої особи не пиши» має виняток: у секціях із рядком «голос» перша особа або звертання обов’язкові – саме так, як там сказано, жіночий рід. В усіх інших секціях – жодного «я», «мені», «мій» і жодних запитань до читачки. Звертання – лише на «ви» з малої літери.
- Один прийом (заправити спереду, підкотити рукави, віднести до кравчині, та сама мірка) – щонайбільше у двох абзацах статті. Поради не починаються щоразу тим самим дієсловом («попросіть», «перевірте», «залиште»): одне дієслово на початку речення – щонайбільше в трьох абзацах.`;

/** Строки задания для одного блока: угол, обсяг, зачин, голос. prevH2 — заголовок соседней секции выше (для сравнения). */
export function angleTask(s: AngSlot, niche: string, checkLine: string, prevH2: string, first?: string): string {
  const def = B.angles.find((a) => a.id === s.angle); const out: string[] = [];
  const task = s.task ?? (s.voice === "experience" ? B.experience_task[niche] : def?.check ? checkLine : def?.task[niche] ?? "");
  out.push(`кут абзацу (вказівка тобі, її слів у текст не перенось): ${task}`);
  if (s.angle === "compare" && prevH2) out.push(`попередній варіант: «${prevH2}»`);
  if (s.factLine) out.push(s.factLine);
  const two = `«${s.formula}»${s.formula2 && s.formula2 !== s.formula ? ` або «${s.formula2}»` : ""} – візьми той зачин, що лягає на зміст, слова можна змінити; жоден не лягає – почни по-своєму, але так само`;
  if (s.voice === "experience") out.push(`голос: досвід авторки від першої особи; зачин на вибір: ${two}\nспостереження (перекажи суть своїми словами, нічого не додаючи): ${s.note?.gist}`);
  if (s.form === "short") out.push("обсяг: короткий блок – рівно два речення, 28-40 слів; під абзацом стоїть окрема порада чи вставка, її теми не торкайся");
  else if (s.form === "list") out.push("форма: блок-інструкція – p на 20-35 слів і steps із 3-4 кроків");
  else out.push(`обсяг: ${s.len}-${s.len + 15} слів, не коротше`);
  if (s.voice === "opinion") out.push(`голос: думка авторки від першої особи (про цей варіант, не біографія), одне-два речення з «я», решта абзацу без «я»; зачин на вибір: ${two}`);
  if (s.voice === "address") out.push(`голос: абзац починається прямим звертанням до читачки на «ви»; зачин на вибір: ${two}. Якщо це запитання, наступне речення одразу дає пряму відповідь; більше запитань в абзаці немає`);
  if (first) out.push(`перше речення абзацу (візьми його дослівно): «${first}»`);
  else if (s.opener) out.push(`зачин: ${s.opener}`);
  return out.join("\n");
}

// ----- проверки кодом после текста -----
export type AFlag = { i: number; frag: string; hint: string; kind: "repeat" | "card" | "first" };
type UnitLike = { id: string; k: number | null; sec: boolean; text: string };
const sents = (t: string): string[] => (String(t ?? "").match(/[^.!?…]+(?:[.!?…]+|$)/g) ?? []).map((x) => x.trim()).filter(Boolean);
const words = (t: string): string[] => String(t ?? "").toLowerCase().replace(/[«»"“”(),.:;!?–—…]/g, " ").split(/\s+/).filter(Boolean);
const FIRST = new RegExp(`(?<![${UA}-])(я|мені|мене|мною|мій|моя|моє|мої|моїх|моїм|моїми|моєму|моєї|мою)(?![${UA}-])`, "i");
const ADVICE = new RegExp(`[${UA}]{3,}(?:іть|йте|ьте|іться|йтеся)(?![${UA}])|замін|заміс|якщо|можна|варто|краще|спробу|додай|візьм|беріть|підійд|пасуватим|немає|нема |(?<![${UA}])(?:би|б|чи|або|без|ніж|натомість|інакше)(?![${UA}])|не треба|не потрібн|зайв|уяв|схож|попередн`, "i");
export const hasFirst = (t: string): boolean => FIRST.test(String(t ?? "").replace(/«[^»]*»/g, " "));

/**
 * Проверки слоя углов. units — куски статьи в порядке движка (сначала абзацы секций по порядку); карточка — текст карточки фото.
 * Флаги уходят на ту же точечную правку предложений, что и словарь ошибок (codeCheck).
 */
export function angleFlags(plan: AnglePlan, units: UnitLike[], cardOf: (k: number) => string, topicEn: string): AFlag[] {
  const out: AFlag[] = []; const niche = plan.niche; const secs = units.map((u, i) => ({ u, i })).filter((x) => x.u.sec); const slot = (n: number) => plan.slots[n];
  // 1) зачины: первые три слова не повторяются; одно и то же первое слово — не больше чем в двух абзацах
  const f3 = new Map<string, number[]>(); const f1 = new Map<string, number[]>();
  secs.forEach(({ u }, n) => { const w = words(u.text); const k3 = w.slice(0, 3).join(" "); f3.set(k3, [...(f3.get(k3) ?? []), n]); if (w[0] && w[0].length >= 3) f1.set(w[0], [...(f1.get(w[0]) ?? []), n]); });
  const startFlag = new Set<number>();
  for (const [k3, ns] of f3) if (ns.length >= 2) ns.slice(1).forEach((n) => startFlag.add(n) && out.push({ i: secs[n].i, frag: sents(secs[n].u.text)[0] ?? k3, hint: `так само («${k3}…») уже починається інший абзац статті – почни це речення з іншого слова й побудуй його інакше, зміст збережи`, kind: "repeat" }));
  for (const [w1, ns] of f1) if (ns.length >= 3) ns.slice(2).forEach((n) => { if (startFlag.has(n)) return; startFlag.add(n); out.push({ i: secs[n].i, frag: sents(secs[n].u.text)[0] ?? w1, hint: `зі слова «${w1}» уже починаються два абзаци статті – почни це речення з іншого слова, зміст збережи`, kind: "repeat" }); });
  // 2) один приём — не больше нормы; одна и та же мерка — не больше чем в двух блоках. Абзац с личным опытом не трогаем (его суть
  //    задана наблюдением), и в одном абзаце правится один повтор: три правки подряд давали три одинаковые замены (замер 25.12.2026).
  const trickAt = new Set<number>(); const voiceAt = (i: number) => { const n = secs.findIndex((x) => x.i === i); return n >= 0 ? slot(n)?.voice ?? "none" : "none"; };
  for (const [name, re, max] of B.tricks[niche] ?? []) {
    const rx = new RegExp(re, "i"); const hit = secs.filter(({ u }) => rx.test(u.text));
    hit.slice(max).forEach(({ u, i }) => { if (voiceAt(i) === "experience" || trickAt.has(i)) return; trickAt.add(i); const s = sents(u.text).find((x) => rx.test(x)); if (s) out.push({ i, frag: s, hint: `прийом «${name}» уже є в ${max} абзацах статті – дай тут іншу конкретну дію для цього варіанта (лише з того, що є в картці)`, kind: "repeat" }); });
  }
  const meas = new Map<string, Array<{ i: number; s: string }>>();
  secs.forEach(({ u, i }) => { for (const s of sents(u.text)) for (const m of s.match(/\d+(?:[–-]\d+)?\s*(?:см|сантиметр|мм|міліметр)/g) ?? []) { const key = m.replace(/\s+/g, " ").replace(/сантиметр/, "см").replace(/міліметр/, "мм"); const a = meas.get(key) ?? []; if (!a.some((x) => x.i === i)) a.push({ i, s }); meas.set(key, a); } });
  for (const [key, a] of meas) if (a.length > 2) a.slice(2).forEach((x) => out.push({ i: x.i, frag: x.s, hint: `мірка «${key}» уже стоїть у двох абзацах – назви орієнтир інакше (через частину тіла, взуття, сусідню річ) або дай іншу пораду`, kind: "repeat" }));
  // 3) голос: «я» и вопросы только в назначенных блоках; в назначенном блоке голос обязан быть
  secs.forEach(({ u, i }, n) => {
    const s = slot(n); if (!s) return; const ss = sents(u.text); const q = ss.filter((x) => /\?/.test(x));
    if ((s.voice === "experience" || s.voice === "opinion") && !hasFirst(u.text) && ss[0]) out.push({ i, frag: ss[0], hint: `це абзац із голосом авторки: перепиши речення від першої особи (жіночий рід) – почни приблизно так: «${s.formula}»; фактів не додавай`, kind: "first" });
    if (s.voice === "address") q.slice(1).forEach((x) => out.push({ i, frag: x, hint: "у цьому абзаці вже є одне запитання до читачки – скажи це твердженням або порадою", kind: "card" }));
    else q.slice(0, 2).forEach((x) => out.push({ i, frag: x, hint: "запитання до читачки тут зайве: скажи те саме як пряму пораду або твердження", kind: "card" }));
    if (/[{}]|кут абзацу|хід абзацу|блок-інструкці|короткий блок/i.test(u.text)) out.push({ i, frag: ss.find((x) => /[{}]|кут абзацу|хід абзацу|блок-інструкці|короткий блок/i.test(x)) ?? ss[0], hint: "у текст потрапили службові слова завдання – прибери їх, лиши саму думку", kind: "card" });
  });
  // 3а) одно и то же слово в начале предложений (обычно глагол совета: «Попросіть», «Перевірте») — не больше чем в четырёх абзацах
  const sw = new Map<string, Array<{ i: number; s: string }>>();
  secs.forEach(({ u, i }) => { const seen = new Set<string>(); for (const x of sents(u.text)) { const w = words(x)[0]; if (!w || w.length < 6 || seen.has(w)) continue; seen.add(w); sw.set(w, [...(sw.get(w) ?? []), { i, s: x }]); } });
  for (const [w, a] of sw) if (a.length > 4) a.slice(4, 8).forEach((x) => out.push({ i: x.i, frag: x.s, hint: `зі слова «${w}» у статті вже починаються речення в чотирьох абзацах – почни це речення інакше (інше дієслово чи інша будова), зміст і пораду збережи`, kind: "repeat" }));
  // 3в) кальки с английской карточки
  for (const [re, hint] of B.calques ?? []) { const rx = new RegExp(re, "i"); units.forEach((u, i) => { const s = sents(u.text).find((x) => rx.test(x)); if (s) out.push({ i, frag: s, hint, kind: "card" }); }); }
  // 4) названные вещи и цвета есть в карточке (совет «замініть на …» не трогаем; опыт, сравнение и замену не проверяем)
  const items = (B.items[niche] ?? []).map(([name, uk, en]) => ({ name, uk: new RegExp(`(?<![${UA}])(?:${uk})`, "i"), en: new RegExp(en, "i") }));
  secs.forEach(({ u, i }, n) => {
    const s = slot(n); if (!s || !u.k || ["experience", "compare", "swap"].includes(s.angle)) return; const card = `${cardOf(u.k)} ${topicEn}`; let got = 0;
    for (const x of sents(u.text)) { if (got >= 2 || ADVICE.test(x)) continue; const bad = items.find((it) => it.uk.test(x) && !it.en.test(card)); if (bad) { got++; out.push({ i, frag: x, hint: `картка не називає «${bad.name}»: прибери це слово або назви те, що в картці є насправді (звірся з карткою)`, kind: "card" }); } }
  });
  // 5) служебные слова (ниши без собственного правила), пустые обороты-маркеры, абзац без действия для читательницы
  { const rx = new RegExp(B.service_re, "i"); units.forEach((u, i) => { const s = sents(u.text).find((x) => rx.test(x)); if (s) out.push({ i, frag: s, hint: "читачка не знає про картку й знімок: прибери згадку про них і про те, чого не видно, – скажи лише про сам варіант", kind: "card" }); }); }
  for (const [name, re] of B.tells) { const rx = new RegExp(re); const hit = secs.flatMap(({ u, i }) => sents(u.text).filter((x) => rx.test(x)).map((x) => ({ i, x }))); hit.slice(2).forEach((h) => out.push({ i: h.i, frag: h.x, hint: `зворот «${name}» у статті вже двічі – скажи прямо, без протиставлення`, kind: "repeat" })); }
  const use = new RegExp(B.use_re, "i");
  secs.forEach(({ u, i }, n) => { const s = slot(n); if (!s || s.form !== "para" || s.voice === "experience") return; if (!use.test(u.text)) { const ss = sents(u.text); out.push({ i, frag: ss[ss.length - 1], hint: "в абзаці немає жодної дії для читачки: заміни це речення однією конкретною порадою – що зробити, попросити чи перевірити саме з цим варіантом (лише з того, що є в картці)", kind: "card" }); } });
  return out;
}

/** Убирает из абзаца предложение, которое повторяет более раннее почти теми же словами (общих основ от 60 %): след точечных правок. */
export function dropTwins(text: string): string {
  const ss = sents(text); if (ss.length < 3) return text;
  const stems = (t: string) => new Set(words(t).filter((q) => q.length >= 4).map((q) => q.slice(0, 5)));
  const keep: string[] = [];
  for (const x of ss) {
    const a = stems(x); const twin = a.size >= 4 && keep.some((y) => { const b = stems(y); if (b.size < 4) return false; let n = 0; for (const q of a) if (b.has(q)) n++; return n / Math.min(a.size, b.size) >= 0.6; });
    if (!twin) keep.push(x);
  }
  return keep.length === ss.length || keep.length < 2 ? text : keep.join(" ");
}

/** Сводка проверок для заметки шага и замеров: сколько блоков без действия, повторов зачинов, «я» вне назначенных блоков. */
export function angleStats(plan: AnglePlan, paras: string[]): { noUse: number; sameStart: number; firstOut: number; firstIn: number; questionsOut: number; words: number } {
  const use = new RegExp(B.use_re, "i"); const starts = paras.map((p) => words(p).slice(0, 3).join(" "));
  return {
    noUse: paras.filter((p, n) => plan.slots[n]?.form === "para" && !use.test(p)).length,
    sameStart: starts.filter((s, n) => starts.indexOf(s) !== n).length,
    firstOut: paras.filter((p, n) => !["experience", "opinion"].includes(plan.slots[n]?.voice ?? "none") && hasFirst(p)).length,
    firstIn: paras.filter((p, n) => ["experience", "opinion"].includes(plan.slots[n]?.voice ?? "none") && hasFirst(p)).length,
    questionsOut: paras.filter((p, n) => plan.slots[n]?.voice !== "address" && /\?/.test(p)).length,
    words: paras.reduce((s, p) => s + p.split(/\s+/).filter(Boolean).length, 0),
  };
}

// ----- ключи по частоте -----
const Q_RE = /^(з чим|із чим|як|що|чи|кому|скільки|коли|чим|який|яка|яке|які|де|навіщо|чому|куди)\s/i;
const cw = (s: string) => words(s).filter((w) => w.length > 2);
export const isQuestionKey = (q: string): boolean => Q_RE.test(q.trim());
/** Обратный порядок слов главного ключа («джинси широкі» при главном «широкі джинси»): те же слова, другой порядок. */
export const isReversed = (q: string, main: string): boolean => { const a = cw(q), b = cw(main); return a.length === b.length && a.length > 1 && a.join(" ") !== b.join(" ") && [...a].sort().join(" ") === [...b].sort().join(" "); };
/** Вторая форма ключа: самая частотная фраза, которая не вопрос, не главный ключ и не его перестановка, но содержит его главное слово. */
export function secondForm(freq: Freq, main: string): string {
  const mw = cw(main); const head = mw[mw.length - 1]?.slice(0, 4) ?? "";
  return [...freq].sort((a, b) => b.n - a.n).map((x) => x.q.trim()).find((q) => q.toLowerCase() !== main.toLowerCase() && !isQuestionKey(q) && !isReversed(q, main) && cw(q).length <= 4 && (cw(q).some((w) => head && w.startsWith(head)) || cw(q).some((w) => mw.some((m) => m.slice(0, 4) === w.slice(0, 4))))) ?? "";
}
export const reversedForm = (freq: Freq, main: string): string => [...freq].sort((a, b) => b.n - a.n).map((x) => x.q.trim()).find((q) => isReversed(q, main)) ?? "";
/** Фразы для блока «Питання й відповіді»: вопросы по частоте, затем вопросы из подсказок, затем частотные уточнения. */
export function faqPhrases(freq: Freq, clean: string[], main: string, n = 5): string[] {
  const byN = [...freq].sort((a, b) => b.n - a.n).map((x) => x.q.trim()); const out: string[] = [];
  const add = (q: string) => { if (q && out.length < n && !out.some((x) => cw(x).sort().join(" ") === cw(q).sort().join(" "))) out.push(q); };
  byN.filter(isQuestionKey).forEach(add); clean.filter(isQuestionKey).forEach(add);
  const sf = secondForm(freq, main);
  byN.filter((q) => !isQuestionKey(q) && q.toLowerCase() !== main.toLowerCase() && !isReversed(q, main) && q !== sf && !/фото|ідеї|купити|ціна/i.test(q)).forEach(add);
  if (!out.length) add(main);
  return out;
}

export type Faq = Array<{ q: string; a: string }>;
type CallLike = (model: string, system: string, user: string, maxTokens: number, temperature: number) => Promise<{ json: any; cost: number; sec: number }>;
/**
 * Блок «Питання й відповіді» в конце статьи: вопросы — поисковые фразы-вопросы темы (по частоте), ответы — только из знаний темы
 * и текста статьи. Один вызов автора. Ответ без «я», цен, брендов, медицины; не прошедшие проверку пары отбрасываются.
 */
export async function stepFaq(E: { cfg: { mag: string }; call: CallLike }, model: string, p: { main: string; phrases: string[]; know: string[]; intro: string; heads: string[]; paras: string[] }): Promise<{ faq: Faq; cost: number; sec: number; note: string }> {
  if (!p.phrases.length) return { faq: [], cost: 0, sec: 0, note: "вопросов нет" };
  const sys = `Ти – редакторка українського жіночого видання ${E.cfg.mag}. До готової статті-добірки допиши блок «Питання й відповіді»: по одному запитанню на кожну дану пошукову фразу й відповідь на нього.
- Запитання: природне українське запитання зі знаком питання; у нього входять усі змістовні слова пошукової фрази (відмінок і порядок слів можна змінити, щоб звучало по-людськи). Якщо фраза вже є запитанням – лиши її слова.
- Відповідь: 35-60 слів. Перше речення відповідає прямо й по суті, далі – одна-дві конкретні поради чи ознаки, які можна перевірити. Спирайся тільки на «Знання теми» й на текст статті: чого там немає, того не стверджуй.
- Без цін, брендів, імен, пір року; нічого медичного; жодних оцінок зовнішності; без першої особи; звертання на «ви» з малої літери; без окличних знаків; коротке тире «–».
- Відповіді різні за будовою, не повторюють одна одну й не переписують речень статті.
- Відповідь – довідка, а не порада: перше речення саме відповідає на запитання (так чи ні, хто, скільки, як), далі пояснення. Указівка читачці («попросіть», «перевірте», «покажіть», «порівняйте») – щонайбільше в одній відповіді з усіх. Слів «добірка», «стаття» у відповіді немає.
- Два запитання про одне й те саме (різняться одним словом-синонімом: «колір» і «відтінок», «зробити» і «отримати») – залиш одне.
- Якщо на запитання не можна відповісти по суті зі «Знань теми» й тексту статті (наприклад, фраза питає про назви чи факти, яких там немає) – пропусти цю фразу: запису для неї не роби. Потрібно 3-4 записи.
Тільки JSON: {"faq":[{"q":"","a":""}]} – у порядку фраз.`;
  const user = `Головний запит: ${p.main}\nПошукові фрази:\n${p.phrases.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n\nЗнання теми (англійською, перекажи по-своєму):\n${p.know.slice(0, 30).map((x) => `- ${x}`).join("\n") || "(немає)"}\n\nСтаття. Вступ: ${p.intro}\nСекції:\n${p.heads.map((h, i) => `${i + 1}. ${h} – ${String(p.paras[i] ?? "").split(/\s+/).slice(0, 26).join(" ")}…`).join("\n")}`;
  const r = await E.call(model, sys, user, 1400, 0.6);
  const clean = (v: unknown) => String(v ?? "").replace(/—/g, "–").replace(/\s+/g, " ").trim();
  const faq: Faq = (Array.isArray(r.json?.faq) ? r.json.faq : []).map((x: any) => ({ q: clean(x?.q), a: clean(x?.a) }))
    .filter((x: { q: string; a: string }) => /\?$/.test(x.q) && x.q.length >= 12 && x.q.length <= 110 && x.a.split(/\s+/).length >= 22 && x.a.split(/\s+/).length <= 90 && !hasFirst(x.a) && !/!/.test(x.a) && !/добірц|у статті/i.test(x.a))
    // одно начало вопроса («З чим носити…») — не больше двух раз: четыре одинаковых вопроса подряд читались как список ключей (замер 25.12.2026)
    .filter((x: { q: string }, i: number, all: { q: string }[]) => { const head = (q: string) => words(q).slice(0, 3).join(" "); return all.slice(0, i).filter((y) => head(y.q) === head(x.q)).length < 2; })
    // вопросы-близнецы («Як зробити карамельний відтінок волосся?» и «…колір волосся?»): общих слов 60 % и больше — остаётся первый
    .filter((x: { q: string }, i: number, all: { q: string }[]) => { const ws = (q: string) => new Set(words(q).filter((w) => w.length > 2).map((w) => w.slice(0, 5))); const a = ws(x.q); return !all.slice(0, i).some((y) => { const b = ws(y.q); const both = [...a].filter((w) => b.has(w)).length; return both / Math.max(1, a.size + b.size - both) >= 0.6; }); }).slice(0, 4);
  return { faq, cost: r.cost, sec: r.sec, note: `вопросы и ответы: ${faq.length} из ${p.phrases.length}` };
}

/**
 * Первые предложения «verbalized sampling»: на каждый блок пять вариантов первого предложения с вероятностью, код берёт самый
 * редкий из годных (без «я», без вопроса, 4–16 слов, новое первое слово). Пробная ветка, включается FASHION_ANGLES_VS=on.
 */
export async function vsOpeners(call: CallLike, model: string, sys: string, blocks: Array<{ n: number; head: string; card: string; task: string; opener: string }>, taken: Set<string>): Promise<{ first: Record<number, string>; cost: number; sec: number }> {
  if (!blocks.length) return { first: {}, cost: 0, sec: 0 };
  const r = await call(model, `${sys}\n\nЗАВДАННЯ ЗАРАЗ ІНШЕ. Абзаців не пиши. Для кожної секції нижче дай п’ять РІЗНИХ варіантів першого речення майбутнього абзацу (5-14 слів, лише те, що є в картці, відповідно до кута й зачину) і біля кожного – імовірність від 0 до 1, з якою таке речення написала б типова авторка. Вибирай із хвостів розподілу: імовірність кожного варіанта менша за 0.10; варіанти різняться першим словом і будовою. Без першої особи, без запитань, без окличних знаків.\nТільки JSON: {"blocks":[{"n":1,"v":[{"t":"","p":0.05}]}]}`,
    blocks.map((b) => `### ${b.n} «${b.head}»\n${b.card}\nкут: ${b.task}\nзачин: ${b.opener}`).join("\n\n"), 400 + blocks.length * 330, 0.9);
  const first: Record<number, string> = {};
  for (const b of (Array.isArray(r.json?.blocks) ? r.json.blocks : []) as any[]) {
    const vs = (Array.isArray(b?.v) ? b.v : []).map((x: any) => ({ t: String(x?.t ?? "").replace(/—/g, "–").replace(/\s+/g, " ").trim(), p: Number(x?.p) })).filter((x: { t: string; p: number }) => { const w = words(x.t); return w.length >= 4 && w.length <= 16 && !hasFirst(x.t) && !/[?!]/.test(x.t) && !taken.has(w[0]) && Number.isFinite(x.p); }).sort((x: { p: number }, y: { p: number }) => x.p - y.p);
    if (vs[0]) { first[Number(b.n)] = vs[0].t; taken.add(words(vs[0].t)[0]); }
  }
  return { first, cost: r.cost, sec: r.sec };
}
