/**
 * Fashion генератор: «настройка темы» — из английского ядра темы банка получить украинский главный ключ и конфиг темы
 * для движка (NTopic): key, key_cap, en, implied, h1_tail, know_about, know_about_uk, hard + четыре варианта запроса для подсказок.
 * Один вызов gpt-6.1-terra; образец формата — восемь тем, на которых шли тесты (engine/cfg.ts). Для самих этих тем
 * берётся готовый конфиг из теста без вызова модели. Владелец может поправить украинский ключ: тогда модель
 * получает его как заданный и подбирает к нему остальные формы (заглавная, винительный падеж, варианты запроса).
 * Конфиг хранится в FashionTopicConfig по (команда, тематика, ядро): банк тем при пересчёте пересоздаётся, настройка — нет.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { NCFG, isThingKey, type NTopic } from "./engine/cfg";
import { STRONG } from "./engine/core";
import { callJson, spentOf, type AiCtx } from "./ai";
import { nicheVocab } from "./bankFiles";
import { featuresOf, isFeatureCore } from "./features";
import type { Vertical } from "./vertical";

/** Тематики, для которых конвейер перенесён. Одежда (outfits) перенесена 25.12.2026 на общий каркас ниш (engine/cfg.ts). */
export const ENGINE_VERTICALS = ["nails", "hairstyles", "haircuts", "hair-color", "outfits"] as const;
export const hasEngine = (v: string): boolean => (ENGINE_VERTICALS as readonly string[]).includes(v);

export type TopicConfig = NTopic & { know_about_uk: string; seeds: string[]; preset?: string };

/** Готовые темы теста: ядро банка → тема из cfg.ts и её варианты запроса (из suggest27.py). */
const PRESETS: Record<string, { cores: string[]; seeds: string[] }> = {
  french: { cores: ["french tip nails", "french nails", "french tip", "french manicure"], seeds: ["френч", "французький манікюр", "френч на нігтях", "манікюр френч"] },
  almond: { cores: ["almond nails", "almond shaped nails"], seeds: ["мигдалеподібні нігті", "манікюр мигдаль", "нігті мигдаль", "форма нігтів мигдаль"] },
  lowbun: { cores: ["low bun", "low bun hairstyles", "low buns"], seeds: ["низький пучок", "зачіска низький пучок", "пучок на волоссі", "гладкий пучок"] },
  ponytail: { cores: ["ponytail", "ponytails", "ponytail hairstyles"], seeds: ["зачіска хвіст", "хвіст зачіска", "високий хвіст", "низький хвіст"] },
  bob: { cores: ["bob haircuts", "bob haircut", "bob", "bob hairstyles"], seeds: ["стрижка боб", "боб стрижка", "боб каре", "стрижка боб каре"] },
  curtain: { cores: ["curtain bangs"], seeds: ["чубчик шторка", "чубчик-шторка", "стрижка з чубчиком шторка", "чубчик шторка на"] },
  balayage: { cores: ["balayage hair", "balayage", "balayage hair color"], seeds: ["балаяж", "фарбування балаяж", "балаяж на темне волосся", "балаяж на"] },
  copper: { cores: ["copper hair color", "copper hair"], seeds: ["мідний колір волосся", "мідне волосся", "рудий колір волосся", "мідний відтінок волосся"] },
};

function presetFor(vertical: string, core: string): TopicConfig | null {
  for (const [name, p] of Object.entries(PRESETS)) {
    const t = NCFG[vertical]?.topics[name];
    if (t && p.cores.includes(core)) return { ...t, know_about_uk: t.know_about_uk ?? t.key, seeds: p.seeds, preset: name };
  }
  return null;
}

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const capFirst = (s: string) => (s ? s[0].toLocaleUpperCase("uk") + s.slice(1) : s);

function systemPrompt(vertical: string, vocab: Record<string, string[]>): string {
  const cfg = NCFG[vertical];
  const examples = Object.values(NCFG).flatMap((c) => Object.values(c.topics)).map((t) => JSON.stringify({ key: t.key, key_cap: t.key_cap, en: t.en, implied: t.implied ?? {}, h1_tail: t.h1_tail, know_about: t.know_about, know_about_uk: t.know_about_uk, hard: t.hard }));
  return `You set up a topic for a Ukrainian women's magazine ${cfg.mag}. Each article is a photo roundup of 15-25 ${cfg.tag_what} photos on one topic, written in Ukrainian for Google Ukraine. You get the English topic core (from an English photo bank) and example English keys. Return the topic config.

Fields:
- key: the main Ukrainian search query for this topic, the way Ukrainian women actually type it into Google: lowercase, natural readable word order, no year, no «фото», «ідеї», «2027». Prefer the most common wording (the head query), not a literal translation.${cfg.topic_key_rule ?? ""}
- key_cap: the same query as the start of a headline (first letter capital; add a clarifying noun only if the bare query is ambiguous, e.g. «хвіст» → «Зачіска хвіст»).
- en: short English name of the topic for a photo describer, e.g. "a bob haircut", "almond-shaped nails".
- implied: tags that are true for EVERY photo of this topic by definition. Use ONLY keys and values from the vocabulary below; usually one or two keys; if nothing fits exactly, return {}.
- h1_tail: Ukrainian phrase «за …» naming the three features by which the variants differ (see examples).
- know_about: English, the topic plus 4-6 aspects a practitioner would explain (see examples).
- know_about_uk: the key in the Ukrainian ACCUSATIVE case, as it would stand after «про» («стрижка боб» → «стрижку боб»).
- hard: Ukrainian, one clause: the typical everyday trouble a reader has with this topic (what goes wrong at home after the salon). No seasons, brands, prices.
- seeds: exactly 4 Ukrainian query variants for collecting Google autocomplete: the key itself first, then its 3 most common other wordings or word orders.${cfg.topic_seeds_rule ?? ""}

Vocabulary for «implied» (key: allowed values):
${Object.entries(vocab).filter(([, v]) => v.length).map(([k, v]) => `${k}: ${v.join(", ")}`).join("\n")}

Examples of ready topics (format and level of detail):
${examples.join("\n")}

JSON only: {"key":"","key_cap":"","en":"","implied":{},"h1_tail":"","know_about":"","know_about_uk":"","hard":"","seeds":["","","",""]}`;
}

/** Конфиг темы: готовый из теста или один вызов модели. `fixedKey` — украинский ключ, заданный владельцем. */
export async function buildTopicConfig(ctx: AiCtx, p: { vertical: Vertical; core: string; examples: string[]; fixedKey?: string }): Promise<{ config: TopicConfig; cost: number }> {
  const cfg = NCFG[p.vertical];
  if (!cfg) throw new Error("Для этой тематики конвейер ещё не перенесён.");
  const preset = presetFor(p.vertical, p.core);
  if (preset && (!p.fixedKey || p.fixedKey === preset.key)) return { config: preset, cost: 0 };
  const vocab = nicheVocab(p.vertical, Object.keys(cfg.w_tag), cfg.ins_pract);
  // Тема по разбору фото: английского ядра нет — модель получает признаки, по которым подобраны фото, и ключ страны.
  const coreEn = isFeatureCore(p.core) ? `(no English key) photos are selected by these features: ${featuresOf(p.core).join(", ")}` : p.core;
  const user = `Vertical: ${p.vertical}\nEnglish topic core: ${coreEn}\nExample English keys: ${p.examples.slice(0, 3).join(" | ") || coreEn}` + (p.fixedKey ? `\nThe editor has fixed the Ukrainian key: «${p.fixedKey}». Use it as «key» exactly as written and build every other field for it.` : "");
  const r = await callJson(ctx, STRONG, systemPrompt(p.vertical, vocab), user, 1200, 0.3);
  const j = r.json as Record<string, unknown>;
  const key = (p.fixedKey || str(j.key, 150)).toLowerCase();
  if (!key) throw Object.assign(new Error("Модель не вернула украинский ключ темы."), { spent: r.cost });
  const implied: Record<string, string[]> = {};
  for (const [k, v] of Object.entries((j.implied ?? {}) as Record<string, unknown>)) {
    const ok = (Array.isArray(v) ? v : [v]).map(String).filter((x) => vocab[k]?.includes(x));
    if (ok.length) implied[k] = ok;
  }
  const seeds = [key, ...(Array.isArray(j.seeds) ? j.seeds : []).map((s) => str(s, 150).toLowerCase())].filter((s, i, a) => s && a.indexOf(s) === i).slice(0, 4);
  const config: TopicConfig = {
    key,
    key_cap: p.fixedKey && !str(j.key_cap, 160).toLowerCase().includes(key) ? capFirst(key) : str(j.key_cap, 160) || capFirst(key),
    en: str(j.en, 200) || (isFeatureCore(p.core) ? featuresOf(p.core).join(" ") : p.core),
    db: [p.core],
    implied,
    h1_tail: str(j.h1_tail, 200),
    know_about: str(j.know_about, 400) || (isFeatureCore(p.core) ? featuresOf(p.core).join(" ") : p.core),
    know_about_uk: str(j.know_about_uk, 160) || key,
    hard: str(j.hard, 300),
    seeds,
  };
  // Ключ-вещь (одежда): среди вариантов запроса обязательно обе формы спроса «з чим носити» — по ним собираются подсказки Google
  // для хвостов в заголовках секций. Модель их обычно даёт сама; если нет — добавляет код (винительный падеж — из know_about_uk).
  if (isThingKey(cfg, config) && !config.seeds.some((s) => /з чим носити/.test(s))) config.seeds = [key, `з чим носити ${config.know_about_uk}`.toLowerCase(), `${key} з чим носити`, ...config.seeds.slice(1)].filter((s, i, a) => a.indexOf(s) === i).slice(0, 4);
  return { config, cost: r.cost };
}

export const readTopicConfig = (v: Prisma.JsonValue | null | undefined): TopicConfig | null => {
  const c = v as unknown as TopicConfig | null;
  return c && typeof c === "object" && typeof c.key === "string" && c.key ? c : null;
};

/**
 * Настройка темы для команды: создаёт запись или, если владелец поменял ключ, пересобирает конфиг под новый ключ
 * (собранные подсказки сбрасываются: они зависят от ключа; знания по теме остаются).
 */
export async function ensureTopicConfig(ctx: AiCtx, p: { vertical: Vertical; core: string; examples: string[]; ukKey?: string }) {
  const where = { teamId_vertical_core: { teamId: ctx.teamId, vertical: p.vertical, core: p.core } };
  const row = await prisma.fashionTopicConfig.findUnique({ where });
  const wanted = str(p.ukKey, 150).toLowerCase();
  if (row && (!wanted || wanted === row.ukKey)) return row;
  let cost = 0;
  try {
    const built = await buildTopicConfig({ ...ctx, refId: row?.id }, { vertical: p.vertical, core: p.core, examples: p.examples, fixedKey: wanted || undefined });
    cost = built.cost;
    const data = { ukKey: built.config.key, config: built.config as unknown as Prisma.InputJsonValue };
    if (row) return await prisma.fashionTopicConfig.update({ where: { id: row.id }, data: { ...data, keysRaw: Prisma.JsonNull, costUsd: { increment: cost } } });
    return await prisma.fashionTopicConfig.upsert({ where, update: {}, create: { teamId: ctx.teamId, vertical: p.vertical, core: p.core, ...data, costUsd: cost, billedUsd: 0, createdById: ctx.userId } });
  } catch (e) {
    const spent = spentOf(e);
    if (row && spent) await prisma.fashionTopicConfig.update({ where: { id: row.id }, data: { costUsd: { increment: spent } } }).catch(() => {});
    throw e;
  }
}
