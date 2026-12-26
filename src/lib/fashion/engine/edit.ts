/**
 * Fashion генератор: редактор языка — отдельный шаг после всех проверок (слово владельца 26.12.2026: «внедрить, 4,4 цента приемлемо»).
 * Перенос варианта «B-terra» из теста «кто пишет текст» (25.12.2026, стенд ga-niche/_au): сильная модель правит ТОЛЬКО язык готовых
 * абзацев (кальки, русизмы, канцелярит, согласование), а код сверяет каждую правку с исходником и отклоняет её, если поменялись
 * числа, латинские названия, цвета и формы, длина или число предложений. Замер теста (2 статьи, 2 захода судей): язык 6,75 → 7,33,
 * живость и польза без изменений. Рубильник FASHION_EDITOR=on; без него шаг пропускается и статья стоит как раньше.
 * Вставки с фактом не трогаются (имена и цитаты источника), заголовки и подписи — тоже.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { has, tok } from "../seo";
import { STRONG, type Art, type Engine } from "./core";

export const EDITOR_ON = process.env.FASHION_EDITOR === "on";
/** Модель редактора: по умолчанию та же сильная модель, что пишет порады; FASHION_EDITOR_MODEL — замена без правки кода. */
export const EDITOR_MODEL = process.env.FASHION_EDITOR_MODEL || STRONG;

const EDIT_SYS = (what: string) => `Ти – літературна редакторка українського жіночого журналу, носійка мови з бездоганним чуттям живої української. Перед тобою абзаци готової статті (${what}). Твоє завдання – ТІЛЬКИ мовна правка.
Що правиш: кальки з англійської та російської («показує контакт», «читається як», «на плечових хвилях», «лягає на довжину»), русизми, канцелярит, неприродний порядок слів, тавтології, повтор того самого слова в сусідніх реченнях, неузгодження відмінків і родів, штучні звороти, яких жива людина не сказала б. Речення має звучати так, як написала б досвідчена авторка глянцю.
Чого НЕ змінюєш: зміст і порядок думок; предмети, кольори, відтінки, форми, довжини, техніки, матеріали; числа й одиниці; назви (латиницю лишай латиницею); звертання на «ви»; кількість речень (можна ±1, якщо це потрібно для природності). Нічого не додаєш від себе і нічого не викидаєш за змістом. Не робиш текст «красивішим» метафорами.
Якщо абзац уже звучить природно – поверни його без змін.
Тільки JSON: {"items":[{"id":"…","text":"…"}]} – стільки ж елементів і ті самі id, що на вході.`;
const STEMS = ["біл", "чорн", "червон", "рожев", "бордов", "вишнев", "жовт", "зелен", "м’ятн", "блакит", "син", "бузков", "фіолет", "золот", "срібн", "перламутр", "нюд", "молочн", "карамел", "мідн", "попеляст", "бежев", "медов", "каштан", "шоколад", "коричн", "руд", "блонд", "мигдал", "квадрат", "овал", "коротк", "довг", "глянц", "матов", "прозор"];
const nums = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).sort().join("|");
const latin = (s: string) => [...new Set(s.match(/[A-Za-z][A-Za-z0-9.&'-]{2,}/g) ?? [])].sort().join("|");
const stems = (s: string) => { const l = s.toLowerCase().replace(/'/g, "’"); return STEMS.filter((x) => l.includes(x)).join("|"); };
const sentN = (s: string) => (s.match(/[.!?…]+(?:\s|$)/g) ?? []).length;

/** Сверка кодом: почему правку абзаца нельзя принять (пусто — можно). */
export function editBad(a: string, b: string, main = ""): string {
  if (!b.trim()) return "пусто";
  if (nums(a) !== nums(b)) return "числа";
  if (latin(a) !== latin(b)) return "латинские названия";
  if (stems(a) !== stems(b)) return "цвета/формы";
  const r = b.length / Math.max(1, a.length); if (r < 0.75 || r > 1.25) return "длина";
  if (Math.abs(sentN(a) - sentN(b)) > 1) return "число предложений";
  // главный ключ, доведённый до нормы шагом «blocks», редактор убирать не должен
  if (main && has(main, tok(a)) > has(main, tok(b))) return "пропал главный ключ";
  return "";
}

/** Языковая правка абзацев, порад, вступления, абзаца блока порад и вывода. Пачки по девять абзацев идут параллельно. */
export async function nEdit(E: Pick<Engine, "cfg" | "t" | "keys" | "call">, a0: Art): Promise<Art> {
  const a: Art = JSON.parse(JSON.stringify(a0)); const secs: any[] = a.w1?.sections ?? []; const main = String(E.keys?.main || E.t.key).trim();
  const items: Array<{ id: string; text: string; set: (v: string) => void }> = [
    { id: "intro", text: String(a.w1?.intro ?? ""), set: (v: string) => { a.w1.intro = v; } },
    ...secs.map((s, i) => ({ id: `s${i + 1}`, text: String(s.p ?? ""), set: (v: string) => { s.p = v; } })),
    ...secs.map((s, i) => ({ s, i })).filter((x) => typeof x.s.tip === "string" && x.s.tip.trim()).map((x) => ({ id: `tip${x.i + 1}`, text: String(x.s.tip), set: (v: string) => { x.s.tip = v; } })),
    ...secs.map((s, i) => ({ s, i })).filter((x) => x.s.ins?.text && !x.s.ins.fact).map((x) => ({ id: `ins${x.i + 1}`, text: String(x.s.ins.text), set: (v: string) => { x.s.ins.text = v; } })),
    { id: "tips_p", text: String(a.w2?.tips_p ?? ""), set: (v: string) => { a.w2.tips_p = v; } },
    { id: "outro", text: String(a.w2?.outro ?? ""), set: (v: string) => { a.w2.outro = v; } },
  ].filter((x) => x.text.trim());
  if (!items.length) return a;
  const what = `стаття-добірка ${E.cfg.mag} за темою «${E.t.key}»`;
  const batches: Array<typeof items> = []; for (let i = 0; i < items.length; i += 9) batches.push(items.slice(i, i + 9));
  let cost = 0, changed = 0, same = 0; const rejected: string[] = []; const t0 = Date.now();
  // Сбой одной пачки не роняет шаг: её абзацы остаются как были (оплаченные пачки не пишутся заново).
  const res = await Promise.allSettled(batches.map((b) => E.call(EDITOR_MODEL, EDIT_SYS(what), `Абзаци:\n${JSON.stringify(b.map((x) => ({ id: x.id, text: x.text })), null, 1)}`, 5000, 0.2)));
  let failed = 0;
  res.forEach((r, bi) => {
    if (r.status !== "fulfilled") { failed++; return; }
    cost += r.value.cost;
    const got: Array<{ id: string; text: string }> = Array.isArray(r.value.json?.items) ? r.value.json.items : [];
    for (const x of batches[bi]) {
      const g = got.find((y) => String(y.id) === x.id); const v = String(g?.text ?? "").trim();
      if (!g) { rejected.push(`${x.id}: нет в ответе`); continue; }
      if (v === x.text.trim()) { same++; continue; }
      const why = editBad(x.text, v, main); if (why) { rejected.push(`${x.id}: ${why}`); continue; }
      x.set(v); changed++;
    }
  });
  if (failed === batches.length) { const first = res.find((r) => r.status === "rejected") as PromiseRejectedResult; throw first.reason; }
  const sec = Math.round((Date.now() - t0) / 1000);
  a.cost += cost; a.sec += sec;
  a.steps.push({ step: `редактор языка: абзацев ${items.length}, изменено ${changed}, без правок ${same}, отклонено проверкой ${rejected.length}${rejected.length ? ` (${rejected.slice(0, 6).join("; ")})` : ""}${failed ? `; пачек без ответа ${failed} из ${batches.length}` : ""}`, model: EDITOR_MODEL, cost, sec });
  return a;
}
