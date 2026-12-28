import { resolveSlot, runSlot } from "@/lib/run";
import { HEALTH } from "./access";

/**
 * Разбор сообщения боту: текст и (или) фото → записи дневника. Один вызов модели через слот `parse` проекта `health`
 * (расход пишет runSlot в UsageLog). Модель должна видеть картинки.
 */

export const KINDS = ["food", "drink", "weight", "supplement", "note", "workout"] as const;
export type Kind = (typeof KINDS)[number];

export type Parsed = {
  kind: Kind;
  title: string;
  amount: number | null;
  unit: string | null;
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  estimate: boolean;
};

export type ParseResult = { ok: true; entries: Parsed[]; reply: string | null; costUsd: number } | { ok: false; error: string };

const SYSTEM = `Ты ведёшь личный дневник питания и здоровья одного человека. Он худеет и играет в теннис.
Из его сообщения (текст и, возможно, фото) выдели записи дневника. Ответ — только JSON вида
{"entries":[{"kind":"food","title":"...","amount":150,"unit":"г","kcal":0,"protein":0,"fat":0,"carbs":0,"estimate":false}],"reply":null}

Поле kind:
- food — еда. Каждый продукт или блюдо отдельной записью.
- drink — напиток: кофе, чай, сок, алкоголь, вода (у воды калории 0).
- weight — вес тела: amount в килограммах, unit "кг", калории и БЖУ null.
- supplement — добавки, витамины, лекарства: в title название и доза, калории и БЖУ null. Протеин и гейнер — это food.
- note — самочувствие, сон, боль, настроение, энергия: в title суть коротко, остальное null.
- workout — тренировка или теннис: amount в минутах, unit "мин", в title что делал, калории null.

Правила для еды и напитков:
- title: коротко по-русски, с уточнением вида и способа приготовления, если это видно или сказано («куриная грудка запечённая», «гречка отварная»).
- amount и unit: порция в граммах ("г"), миллилитрах ("мл") или штуках ("шт").
- kcal, protein, fat, carbs — числа на всю порцию, а не на 100 г.
- Если человек назвал вес порции, считай по нему и ставь estimate=false.
- Если вес не назван, оцени порцию по фото или как обычную порцию и ставь estimate=true.
- Если есть фото, определи по нему, что именно на тарелке: какая часть курицы и с кожей ли, какая каша и на воде или молоке, есть ли масло, соус, хлеб. Текст человека главнее фото: он уточняет, что это.
- Для круп, макарон и мяса без слова «сухой» или «сырой» считай готовый продукт.
- Масло, соус и сахар, которые видны или названы, вноси отдельными записями.

Общее:
- Ничего не выдумывай. Если в сообщении нет ничего для дневника, верни пустой entries и в reply короткий ответ по-русски.
- Если по фото нельзя понять, что это, верни пустой entries и в reply попроси написать название.
- reply в остальных случаях null.`;

const n = (v: unknown): number | null => {
  const x = typeof v === "string" ? Number(v.replace(",", ".")) : typeof v === "number" ? v : NaN;
  return Number.isFinite(x) && x >= 0 && x < 100_000 ? Math.round(x * 10) / 10 : null;
};

export async function parseMessage(userId: string, input: { text?: string; image?: { buf: Buffer; mime: string } }): Promise<ParseResult> {
  const r = await resolveSlot(userId, HEALTH, "parse");
  if (!r.ok) return { ok: false, error: `${r.error}. Откройте в портале проект «Здоровье» и задайте правило ключа для слота «Разбор сообщения».` };
  const text = (input.text ?? "").trim().slice(0, 4000);
  const user: unknown = input.image
    ? [
        { type: "text", text: text || "Фото еды без подписи. Определи, что на фото, и оцени порцию." },
        { type: "image_url", image_url: { url: `data:${input.image.mime};base64,${input.image.buf.toString("base64")}`, detail: "high" } },
      ]
    : text;
  const res = await runSlot({
    userId, projectSlug: HEALTH, slotKey: "parse", pre: r.value, timeoutMs: 90_000, meta: { refId: "health-parse" },
    payload: {
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }],
      temperature: 0.1,
      response_format: { type: "json_object" },
    },
  });
  if (!res.ok) return { ok: false, error: `Модель не ответила (${res.status}): ${res.error ?? "ошибка"}` };
  const cost = res.meta?.costUsd ?? 0;
  try {
    const content = (res.data as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? "";
    const j = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, "")) as { entries?: unknown; reply?: unknown };
    const raw = Array.isArray(j.entries) ? (j.entries as Record<string, unknown>[]) : [];
    const entries: Parsed[] = [];
    for (const e of raw.slice(0, 30)) {
      const kind = String(e?.kind ?? "") as Kind;
      const title = String(e?.title ?? "").trim().slice(0, 300);
      if (!KINDS.includes(kind) || !title) continue;
      const eats = kind === "food" || kind === "drink";
      entries.push({
        kind, title,
        amount: n(e.amount), unit: e.unit ? String(e.unit).trim().slice(0, 12) : null,
        kcal: eats ? n(e.kcal) : null, protein: eats ? n(e.protein) : null, fat: eats ? n(e.fat) : null, carbs: eats ? n(e.carbs) : null,
        estimate: eats && e.estimate === true,
      });
    }
    return { ok: true, entries, reply: typeof j.reply === "string" && j.reply.trim() ? j.reply.trim().slice(0, 1000) : null, costUsd: cost };
  } catch {
    return { ok: false, error: "Модель ответила не по форме, запись не сохранена. Пришлите сообщение ещё раз." };
  }
}
