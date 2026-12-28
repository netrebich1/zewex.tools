/**
 * Fashion генератор: контролёр фото (28.12.2026). Отдельный строгий вопрос модели зрения «можно ли этим фото иллюстрировать тему»,
 * до карточки фото. Зачем: карточка описывает фото и заодно отвечает on_topic, и на этом двойном задании модель снисходительна —
 * в пробном прогоне 26.12.2026 в «Нюдовий манікюр» прошли красные стилеты и педикюр, в «Мелірування на русяве» — пучки со спины.
 * Замер на 135 фото, размеченных глазами (google-articles-materials\audit-26-12\judge): ногти — плохих прошло 0 из 14, хороших
 * 42 из 59; окрашивание волос — плохих 1 из 21, хороших 11 из 26. Цена вопроса $0,00013 за фото (gpt-6-luna).
 * Отклонённое фото записывается в FashionPhotoSkip темы с причиной «контролёр: …» и больше этой теме не показывается.
 * Выключатель: FASHION_JUDGE=on в .env (без него подбор фото работает как раньше).
 */
export const JUDGE_ON = process.env.FASHION_JUDGE === "on";

const WHAT: Record<string, string> = { nails: "manicure", "hair-color": "hair colouring", haircuts: "haircut", hairstyles: "hairstyle", outfits: "outfit" };
const RULE: Record<string, string> = {
  nails: "The topic colour, design or length must be the MAIN look of the whole manicure: not a base under another design, not an accent on one or two nails, not one colour among several equal ones. Toenails are never a match.",
  "hair-color": "The named colour or colouring technique must be clearly visible on most of the hair in this photo. If the hair is pinned up, seen from an angle or lit so that the colouring cannot be judged, it is not a match. A different colour family (blonde instead of light brown, red or dark brunette instead of the named shade) is not a match. A technique topic (highlights, balayage, ombre) needs visibly lighter strands or a visible transition, not one solid colour.",
  haircuts: "The named cut must be clearly visible: its length and shape can be judged in this photo. Hair pinned up or hidden is not a match.",
  hairstyles: "The named hairstyle must be the hairstyle in the photo, clearly visible.",
  outfits: "The named garment (with the named colour, fabric or cut, if any) must be worn by the woman and clearly visible as a main piece of the outfit, not a small or half-hidden detail.",
};

/** Строгий вопрос «да / частично / нет»: проходит только «да». Для окрашивания волос (там мягкая шкала пропускала 8 плохих из 21). */
const strictPrompt = (vertical: string, en: string) => `You are a strict photo editor of a women's magazine. An article is titled «${en}». Decide whether this photo may illustrate it.
First say what the ${WHAT[vertical] ?? "look"} in the photo actually is, then compare with the topic.
${RULE[vertical] ?? ""}
A reader who searched for exactly «${en}» must agree at a glance, without explanations, that the photo shows it. When in doubt, the answer is not "yes".
JSON only: {"see":"the main look in the photo, up to 12 words","fit":"yes" | "partly" | "no","why":"up to 12 words, empty if yes"}`;

/** Оценка 1–5: разновидности темы засчитываются (цветной френч — это френч). Порог задаёт тематика. */
const scorePrompt = (vertical: string, en: string) => `You are a photo editor of a women's magazine. An article is titled «${en}». Rate how well this photo illustrates it.
First say what the ${WHAT[vertical] ?? "look"} in the photo actually is, then compare with the topic.
${RULE[vertical] ?? ""}
Variations of the topic DO match: any shade of the named colour, any shape and length (unless the topic names them), a modern or coloured version of the named design, and small decor that does not change the overall impression. Do not demand the "classic" version.
Score: 5 = obvious match at a glance; 4 = a match, a variation of the topic; 3 = the topic is present but is not the main look, or it is hard to judge in this photo; 2 = only a trace of the topic; 1 = a different look.
JSON only: {"see":"the main look in the photo, up to 12 words","score":1-5,"why":"up to 12 words, empty if 5"}`;

/** Порог оценки по тематикам со шкалой: ногти — только 5 (на 4 проходили 2 плохих из 14 и 4 спорных из 9); остальные — от 4. */
const MIN_SCORE: Record<string, number> = { nails: 5 };

export const judgePrompt = (vertical: string, en: string): string => (vertical === "hair-color" ? strictPrompt(vertical, en) : scorePrompt(vertical, en));

/** Вердикт по ответу модели: ok — фото идёт дальше (на карточку); иначе причина для списка отклонённых. */
/**
 * soft — «частично по теме» (только окрашивание, 28.12.2026, слово владельца): фото не отклоняется, а идёт в запас и берётся,
 * если фото «точно по теме» на статью не хватило. Замер на 53 фото: с «частично» проходит 20 хороших из 26 против 11, но и
 * 8 плохих из 21 против 1 — поэтому запас, а не общий допуск. Тема «медовий колір волосся» без запаса не набрала 15 фото.
 */
export function judgeVerdict(vertical: string, json: unknown): { ok: boolean; soft: boolean; reason: string } {
  const j = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const ok = vertical === "hair-color" ? String(j.fit ?? "").toLowerCase() === "yes" : Number(j.score) >= (MIN_SCORE[vertical] ?? 4);
  const why = String(j.why ?? "").trim(), see = String(j.see ?? "").trim();
  const soft = !ok && vertical === "hair-color" && String(j.fit ?? "").toLowerCase() === "partly";
  return { ok, soft, reason: ok ? "" : `контролёр: ${why || "не по теме"}${see ? ` (на фото: ${see})` : ""}`.slice(0, 300) };
}
