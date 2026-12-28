/**
 * Article Copy, автосборка: воркер сам выбирает сайт, ядро, свободную формулировку и кадры и создаёт обычную статью
 * сервиса «Статьи» сразу на этапе «План по фото» — текст, сборку и публикацию дальше делает конвейер статей.
 *
 * Правила владельца (CopySettings): ядро, уже стоящее на сайте в любой формулировке, на него не идёт; с любой
 * существующей статьёй — не больше maxOverlapPct общих кадров; одно фото на сайте — не больше maxPerSite раз;
 * резерв (оценка ИИ от minReserveScore) — доля reservePct, он хранится ссылкой на источник и скачивается при сборке:
 * что не скачалось, заменяется следующим кадром. Меньше minPhotos кадров — ядро пропускается.
 * Таблицы статей только читаются, новая статья и её фото создаются одной транзакцией.
 */
import { acquire } from "@/lib/pins/ai/limiter";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { buildSnapshot, recipeShape } from "@/lib/articles/launch";
import { articleDir, makeThumb, photoRel, photoThumbRel, publicUrl, removePath, toWpJpeg, writeFileAtomic } from "@/lib/articles/storage";
import { downloadImage } from "@/lib/articles/photo/download";
import { getNicheProfile, specializeProfile } from "@/lib/articles/photo/profile";
import { parseKeywordAttributes } from "@/lib/articles/photo/keyword";
import { buildFashionContract, buildInteriorContract, buildTopicContract, isInteriorNiche, profileScope } from "@/lib/articles/photo/contracts";
import { audienceFacts } from "@/lib/articles/photo/audience";
import { fallbackTrendBrief } from "@/lib/articles/photo/queries";
import { buildCaption } from "@/lib/articles/photo/caption";
import { recordPhotoFingerprints } from "@/lib/articles/photo/fingerprints";
import { mergeSiteSettings, type ArtRunSettings, type PhotoSearchConfig } from "@/lib/articles/types";
import { loadTeamAutostart, teamAutostart } from "@/lib/articles/teamQueue";
import type { CopySettings } from "@prisma/client";
import { copySettings, type CoreForm } from "./build";
import { EXTRA_FORMULATIONS, FORMULATIONS, SHARED_TEAM, clusterWords, groupOf, nicheLabel, pickModifier, splitKeyword, swapModifier } from "./keys";
import { readFile } from "node:fs/promises";
import { absPath } from "@/lib/articles/storage";
import { aiChat, imagePart } from "@/lib/articles/ai";
import { SLOTS } from "@/lib/articles/types";

import { phashDistance } from "@/lib/articles/photo/vision";
import sharp from "sharp";
/** Порог «тот же снимок» по отпечатку (64 бита): у дублей в пробе 2–3 бита, у разных кадров — десятки. */
const COPY_NEAR_DUP = 5;
const SKIP_MS = 6 * 60 * 60_000;
const MAX_PER_TICK = 2;
const CORES_PER_SITE_TRY = 4;
const BATCH = 6;
const MIN_SIDE = 400;
/** Ядра, из которых недавно не получилось собрать статью (в памяти воркера): team|niche|core → когда пробовать снова. */
const skipped = new Map<string, number>();
/** Сайты, которым в прошлый проход ничего не собралось: siteId → когда пробовать снова (30 минут). */
const siteWait = new Map<string, number>();
let running = false;

type Site = { id: string; teamId: string; name: string; nicheCode: string | null };
type Cand = {
  sha: string; phash: string | null; kind: "pub" | "res" | "rel"; donorId: string; urls: string[]; used: number; score: number;
  sourceUrl: string; sourcePageUrl: string; sourceDomain: string; altText: string; caption: string | null;
  facts: unknown; description: string | null;
};
type Stored = { c: Cand; photoId: string; path: string; thumbPath: string; width: number | null; height: number | null };

export type CopyPlanResult =
  | { ok: true; articleId: string | null; keyword: string; core: string; niche: string; modifier: string; site: string; photos: number; fromReserve: number; fromPublished: number; donors: number; lost: number; /** Кадров без слова темы в описании (добраны до минимума). */ offTopic: number; /** Кадров из похожих тем (прошли проверку зрением). */ related: number; /** Кадров похожих тем, отклонённых проверкой. */ relRejected: number; /** Своих кадров проверено зрением / отклонено (коллаж, надпись, не по теме). */ ownChecks: number; ownRejected: number }
  | { ok: false; core: string; reason: string };

const yearOf = (k: string) => Math.max(0, ...(k.match(/20\d\d/g) ?? []).map(Number));
const clean = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Ниши, которые сайт реально ведёт (от 5 % его статей и не меньше 3); у пустого сайта — любые ниши его группы. */
export async function siteNiches(siteId: string): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<Array<{ n: string | null; c: bigint }>>`SELECT r.nicheCode n, COUNT(*) c FROM Article a JOIN ArtRecipe r ON r.id = a.recipeId WHERE a.siteId = ${siteId} GROUP BY r.nicheCode`;
  const total = rows.reduce((s, r) => s + Number(r.c), 0);
  const out = new Map<string, number>();
  for (const r of rows) if (r.n && Number(r.c) >= Math.max(3, total * 0.05)) out.set(r.n, Number(r.c));
  return out;
}

/** Собрать одну статью по ядру для сайта. dry — без скачивания и записи (проверка подбора). */
export type BuildOpts = { /** Тема из банка тем (CopyTopic): доноры — статьи с этим focusKeyword (а не по разбору ключа), ключ статьи — один из готовых заголовков темы, кадры похожих тем не берутся. */ topic?: { focus: string; titles: string[]; /** Сезон набора тем (spring27 → spring): правило сезона в проверке кадров действует и для тем без слова сезона. */ season?: string }; /** Не добирать кадры из похожих тем. */ noRelated?: boolean; /** Пересобрать кадры СУЩЕСТВУЮЩЕЙ мешап-статьи (добор после повторной проверки): тот же id, ключ, адрес и запись WP; старые кадры и секции заменяются, текст пишется заново с этапа «План по фото». */ replaceArticleId?: string; /** Только опубликованные кадры обычных статей (одобрены ИИ в генераторе): без резерва и без счётчиков повторов кадра — владелец 16.12.2026. Совпадение с одной статьёй (maxOverlapPct) и проверка зрением остаются. */ pubOnly?: boolean; dry?: boolean; review?: boolean; /** Фото в статье вместо правила по умолчанию. */ photos?: number; /** Партия, в которой собирается статья, и имя её запуска в «Статьях». */ batchId?: string; runName?: string; /** Год в ключе вместо года статьи-донора. */ year?: number; /** Модель писателя (секции, вступление/заключение) вместо модели сценария — A/B тесты. */ writerModel?: string; /** Модель плана по фото и плана секций вместо модели сценария. */ planModel?: string; /** Приоритет статьи в очереди «Статей» (партия с приоритетом). */ priority?: number };
/** Этапы, которые пишет «писатель»: их модель подменяет BuildOpts.writerModel. */
const WRITER_STAGES = ["stage_7_writer_system", "stage_7_writer_user", "stage_7_intro_outro"];
/** Этапы плана: их модель подменяет BuildOpts.planModel. */
const PLAN_STAGES = ["rp_photo_plan", "rp_section_plan"];
/** Слова темы для фильтра кадров: всё, кроме служебных слов ниши; «s» на конце и дефис не мешают совпадению. */
const topicRe = (core: string): RegExp | null => {
  const words = clusterWords(core).map((w) => w.replace(/s$/, "")).filter((w) => w.length > 2);
  return words.length ? new RegExp(`\\b(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "i") : null;
};
/** Кадр подходит к теме: слово темы встречается в его описании, фактах, alt или подписи. */
const onTopic = (c: Cand, re: RegExp) => re.test(`${c.description ?? ""} ${c.altText} ${c.caption ?? ""} ${c.facts ? JSON.stringify(c.facts) : ""}`);

/**
 * Кадры из похожих тем (владелец 24.11): когда своих кадров темы не хватает, берём из статей с общими словами темы,
 * но только кадры, которые сами подходят: (1) в описании/фактах есть ВСЕ слова темы и нет противоречащих
 * («dark brown» не берёт кадр с «light brown»), (2) модель зрения смотрит на сам кадр и подтверждает тему.
 */
const REL_GENERIC = new Set(["color", "colors", "colour", "haircolor", "ideas", "idea", "inspo", "aesthetic", "trendy", "cute", "classy", "simple", "easy"]);
const relWords = (core: string) => clusterWords(core).filter((w) => !REL_GENERIC.has(w));
/** Группы взаимоисключающих признаков: если в теме есть одно слово группы, кадр с другим словом группы не подходит. */
const CONFLICTS: Array<{ niches: string[] | null; words: string[] }> = [
  { niches: null, words: ["light", "dark"] },
  { niches: ["hair"], words: ["short", "long", "medium", "shoulder"] },
  { niches: ["hair"], words: ["straight", "curly", "wavy", "coily", "kinky"] },
  { niches: ["hair"], words: ["blonde", "blond", "brunette", "brown", "black", "red", "auburn", "copper", "ginger", "strawberry", "burgundy", "gray", "grey", "silver", "platinum", "pink", "purple", "blue"] },
  { niches: ["nails"], words: ["short", "long"] },
  { niches: ["nails"], words: ["almond", "coffin", "square", "stiletto", "oval", "round", "squoval", "ballerina"] },
];
const wordRe = (w: string) => new RegExp(`\\b${w.replace(/s$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:s|es)?\\b`, "i");
const candText = (c: Cand) => `${c.description ?? ""} ${c.altText} ${c.caption ?? ""} ${c.facts ? JSON.stringify(c.facts) : ""}`.toLowerCase();
function relTextOk(c: Cand, core: string, niche: string): boolean {
  const words = relWords(core);
  if (!words.length) return false;
  const t = candText(c);
  if (!words.every((w) => wordRe(w).test(t))) return false;
  return !conflicts(t, core, niche);
}
/** В тексте (описание кадра или то, что увидела модель) есть признак, противоречащий теме: «copper» при «brown hair». */
function conflicts(text: string, core: string, niche: string): boolean {
  const coreSet = new Set(core.split(" "));
  for (const g of CONFLICTS) {
    if (g.niches && !g.niches.includes(niche)) continue;
    if (!g.words.some((w) => coreSet.has(w))) continue;
    if (g.words.some((w) => !coreSet.has(w) && wordRe(w).test(text))) return true;
  }
  return false;
}
/**
 * Аудитория темы (владелец 16.12.2026: в женских мешапах оказались мужчины, дети, пары и свадьбы — кадры «похожих тем»
 * брались из мужских и детских статей, а проверка зрением смотрела только на причёску/ногти/вещь, не на то, кто в кадре).
 * Тема без слов про мужчин/детей/свадьбу — для взрослых женщин: кадр с мужчиной, ребёнком, парой, группой или невестой
 * не проходит. Подросток допустим только в темах про школу/выпускной, пожилая — только в темах про возраст/седину.
 */
const AUD_MEN = /\b(men|mens|man|male|guys?|boys?|husband|boyfriend|dad|groom|beard)\b/i;
const AUD_KIDS = /\b(kids?|baby|babies|toddlers?|children|child|little|girls|boys)\b/i;
const AUD_WEDDING = /\b(wedding|bride|brides|bridal|bridesmaids?|engagement)\b/i;
const AUD_TEEN = /\b(teens?|teenage|tween|school|prom|homecoming|college|graduation)\b/i;
const AUD_SENIOR = /\b(older|mature|senior|over \d0|gray|grey|silver|white hair)\b/i;
const AUD_COUPLE = /\b(couples?|matching|family|date night)\b/i;
/** Аудитория по тексту темы или ключа: статьи-доноры «похожих тем» берутся только той же аудитории. */
export const audienceOf = (text: string): "men" | "kids" | "wedding" | "women" => (AUD_MEN.test(text) ? "men" : AUD_KIDS.test(text) ? "kids" : AUD_WEDDING.test(text) ? "wedding" : "women");
/** Кто в кадре (ответ модели) подходит теме. Пустой ответ не бракуем. */
function whoOk(who: string, core: string): boolean {
  if (!who) return true;
  const ok = new Set<string>(["none"]);
  const a = audienceOf(core);
  if (a === "men") { ok.add("man"); if (AUD_KIDS.test(core)) { ok.add("child"); ok.add("teen"); } }
  else if (a === "kids") { ok.add("child"); ok.add("teen"); }
  else ok.add("woman");
  if (AUD_TEEN.test(core)) ok.add("teen");
  if (AUD_SENIOR.test(core)) ok.add("senior");
  if (AUD_COUPLE.test(core) || a === "wedding") { ok.add("couple"); ok.add("group"); ok.add("man"); }
  return ok.has(who);
}
const REL_VISION_MODEL = "openrouter:google/gemini-3.1-flash-lite";
/** Лимит проверок зрением на статью (≈ $0.0002 за кадр). */
const MAX_REL_CHECKS = 60;
/**
 * Проверка зрением КАЖДОГО кадра мешапа (владелец 14.12.2026: в статьи попадали коллажи и чужие фото резерва).
 * Замер на 200 кадрах опубликованных мешапов 30.11–01.12: коллажи 1,5 %, надписи/водяные знаки/@ники 8,5 %,
 * не по теме 5,5 % (в резерве хуже, чем в опубликованных). Один вызов flash-lite с картинкой low ≈ $0.0001.
 * Не прошедший кадр заменяется следующим из очереди; на статью — не больше MAX_OWN_CHECKS проверок.
 */
const MAX_OWN_CHECKS = 90;
/**
 * Одновременных проверок зрением на весь воркер. 14.12: своя полоса на 16 мест поверх 16 мест написания статей —
 * провайдер отвечал отказами, тормоз ключа срабатывал 7 минут из 22 (до этого ~3,5 раза в час). 6 проверок по ~1 с
 * хватает на ~700 статей в час, написание идёт медленнее.
 */
const VISION_PARALLEL = 6;
/**
 * Начало причины сбоя сборки, когда проверка зрением не работает (ключ без денег, провайдер лежит). 15.12: за 5 часов
 * без оплаты OpenRouter все кадры считались отклонёнными, 941 тема сорвалась как «набралось 0 кадров» и была заменена.
 * С такой причиной партия тему не срывает и не заменяет — пункт остаётся в очереди до следующего прохода.
 */
export const AI_DOWN = "проверка фото недоступна";
async function visionOk(ctx: { userId: string; teamId: string; siteId: string }, path: string, core: string, niche: string, why?: Record<string, number>, season?: string): Promise<boolean> {
  const v = await copyVisionVerdict(ctx, path, core, niche, season);
  if (v && why) why[v] = (why[v] ?? 0) + 1;
  return !v;
}
/** Вердикт проверки кадра: null — годен, иначе причина (collage | text | fit | who | wedding | quality | conflict | error). src — путь в хранилище или байты картинки. */
/** Сезон набора тем по его ключу: «spring27» → spring. */
export function seasonOfSet(setKey: string | null | undefined): string | undefined {
  const m = /^(spring|summer|fall|autumn|winter)/i.exec(String(setKey ?? ""));
  return m ? m[1].toLowerCase().replace("autumn", "fall") : undefined;
}
const SEASON_IN_TOPIC = /(?:^|[^a-z])(spring|summer|fall|autumn|winter)(?:[^a-z]|$)/i;
/**
 * Повторы, которые отпечаток не ловит (проба Spring 25.12: в 3 статьях из 24 — тот же снимок в другой обрезке или соседний кадр
 * той же съёмки): один вызов на статью с листом пронумерованных миниатюр. Возвращает номера (с 0) лишних кадров — все, кроме
 * первого в каждой группе. Сбой запроса или неправдоподобный ответ (больше трети кадров) — ничего не убираем.
 */
export async function sameShotExtras(ctx: { userId: string; teamId: string; siteId: string }, files: Array<string | Buffer>): Promise<number[]> {
  if (files.length < 2) return [];
  try {
    const COLS = 6, CELL = 288, LBL = 26;
    const rows = Math.ceil(files.length / COLS);
    const parts = await Promise.all(files.map(async (f, i) => {
      const left = (i % COLS) * CELL, top = Math.floor(i / COLS) * (CELL + LBL);
      const img = await sharp(typeof f === "string" ? await readFile(absPath(f)) : f).resize({ width: CELL, height: CELL, fit: "contain", background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
      const label = Buffer.from(`<svg width="${CELL}" height="${LBL}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#000"/><text x="8" y="20" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="700" fill="#fff">${i + 1}</text></svg>`);
      return [{ input: label, left, top }, { input: img, left, top: top + LBL }];
    }));
    const sheet = await sharp({ create: { width: COLS * CELL, height: rows * (CELL + LBL), channels: 3, background: "#ffffff" } }).composite(parts.flat()).jpeg({ quality: 84 }).toBuffer();
    const release = await acquire("copy:vision", VISION_PARALLEL);
    const r = await aiChat(ctx, {
      slot: SLOTS.vision, lane: "copycheck", model: REL_VISION_MODEL, json: true, temperature: 0, maxTokens: 300,
      system: [
        "The image is a contact sheet of numbered photos chosen for ONE article; the number is in the black bar above each photo.",
        "Find photos that must not appear together:",
        "(a) the SAME photograph repeated, also when it is cropped, zoomed, resized, mirrored or color-shifted;",
        "(b) two frames of the same shoot: the same person in the same outfit (or the same hands with the same manicure, the same head with the same hairstyle) at the same place.",
        "NOT duplicates: different people; the same person in a different outfit or place; photos that only share a style, color or pose.",
        "Be conservative: list a group only when you are sure.",
        'Return JSON {"groups":[[n,n],...]} with the photo numbers of each group; {"groups":[]} when there are none.',
      ].join("\n"),
      user: [{ type: "text", text: `${files.length} photos, numbered 1-${files.length}.` }, imagePart(sheet, "image/jpeg", "high")],
    }).finally(release);
    const groups = (r.json as { groups?: unknown } | null)?.groups;
    if (!Array.isArray(groups)) return [];
    const extra = new Set<number>();
    for (const g of groups) {
      if (!Array.isArray(g)) continue;
      const ids = [...new Set(g.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x >= 1 && x <= files.length))].sort((a, b) => a - b);
      if (ids.length < 2 || ids.length > 4) continue;
      for (const x of ids.slice(1)) extra.add(x - 1);
    }
    return extra.size * 3 > files.length ? [] : [...extra];
  } catch { return []; }
}
export async function copyVisionVerdict(ctx: { userId: string; teamId: string; siteId: string }, src: string | Buffer, core: string, niche: string, season?: string): Promise<string | null> {
  const no = (k: string) => k;
  // Сбой запроса (лимит, таймаут) — одна повторная попытка: иначе хороший кадр терялся бы как отклонённый.
  for (let attempt = 0; attempt < 2; attempt++) try {
    const img = imagePart(typeof src === "string" ? await readFile(absPath(src)) : src, "image/jpeg", "low");
    const release = await acquire("copy:vision", VISION_PARALLEL);
    const r = await aiChat(ctx, {
      slot: SLOTS.vision, lane: "copycheck", model: REL_VISION_MODEL, json: true, temperature: 0, maxTokens: 200,
      system: [
        "You check whether ONE photo can illustrate a Pinterest article with the given topic. Be strict: a wrong photo is worse than no photo.",
        "First describe what you actually see, then decide.",
        "collage=true when the file holds two or more separate photos: a grid, side-by-side panels, before/after, an inset picture-in-picture, frames divided by borders.",
        // Владелец 14.12: мелкая подпись автора (@ник Instagram, адрес сайта в углу) на хорошем фото допустима — режем только крупный текст.
        "text=true ONLY for big added text that takes a noticeable part of the image: a title or headline, a caption block, a large watermark across the photo, a price tag graphic, an app or social-media screenshot with interface. A small author credit in a corner or along an edge (@username, small website address, small logo) is fine: text=false. Text printed on clothing is fine.",
        "fit=no when: the main subject is not what the topic is about; it looks AI-generated or illustrated; ANY specific in the topic clearly differs from the photo:",
        "- hair: the overall color family and shade must match (brown ≠ copper/auburn/red/blonde; dark ≠ light; balayage/highlights must be visible if named), texture, cut or style;",
        "- nails: shape, color and design must match;",
        "- outfits: clothing, shoes or an accessory worn by a person (or the item itself) must be the main subject, and the named garment/shoe must be clearly visible and central, color must match if named; a photo of flowers, plants, a garden, food, a table setting or scenery with no outfit in focus is fit=no even when a topic word (floral, pastel, boho) describes it;",
        "- interiors and outdoor spaces: the room or outdoor space type must match (a facade, garden, patio or yard is fine for an outdoor topic), style/color must match if named; a photo where a person is the main subject is not an interior photo.",
        "A season word in the topic (spring, summer, fall, winter) describes palette and mood: accept a photo that suits that season and do not demand visible proof of the season; fit=no for clearly opposite-season imagery (for a spring or summer topic: snow, Christmas or Halloween decor, heavy winter coats, fur, thick scarves; for a fall or winter topic: swimwear, beach looks).",
        "An 'Article season' line after the topic works exactly like a season word in the topic. For spring also fit=no: puffer jackets, long wool coats, knit beanies, fallen autumn leaves, pine branches, candy canes or other holiday props; light jackets, trench coats, cardigans, denim and leather jackets are fine for spring.",
        "who = the main subject of the photo: woman (adult woman), senior (clearly 60+), man (adult man), child (under about 12), teen, couple (a man and a woman together), group (several people of mixed gender or age), none (no person in focus: only hands, nails, a garment, an object, a room).",
        "wedding=true when the photo shows a bride, a wedding dress or a wedding ceremony.",
        "quality=bad when the photo is blurry, very dark, tiny or heavily pixelated, a screenshot, or a careless amateur snapshot that would look poor in a magazine-style article; otherwise ok.",
        'Return JSON {"seen":"<=20 words: subject, color, shape/style","main":"base color of the main subject in 1-2 words (for hair: the base/root color, not highlights)","who":"woman|senior|man|child|teen|couple|group|none","wedding":true|false,"quality":"ok"|"bad","collage":true|false,"text":true|false,"fit":"yes"|"no"}.',
      ].join("\n"),
      user: [{ type: "text", text: `Topic: "${core}" (${nicheLabel(niche)})${season && !SEASON_IN_TOPIC.test(core) ? `\nArticle season: ${season}` : ""}` }, img],
    }).finally(release);
    const j = r.json as { fit?: string; collage?: boolean; text?: boolean; main?: string; who?: string; wedding?: boolean; quality?: string } | null;
    // Основной цвет, названный моделью, сверяется с темой кодом: «copper» не пройдёт в «brown hair color».
    if (j?.collage === true) return no("collage");
    if (j?.text === true) return no("text");
    if (j?.fit !== "yes") return no("fit");
    if (groupOf(niche) === "women") {
      if (!whoOk(String(j.who ?? "").toLowerCase(), core)) return no("who");
      if (j.wedding === true && audienceOf(core) !== "wedding") return no("wedding");
    }
    // Декор (владелец 21.12): в статье об интерьере/участке человек не должен быть главным в кадре.
    if (niche === "interior" && !["none", ""].includes(String(j.who ?? "").toLowerCase())) return no("who");
    if (j.quality === "bad") return no("quality");
    if (conflicts(String(j.main ?? "").toLowerCase(), core, niche)) return no("conflict");
    return null;
  } catch { if (attempt) return no("error"); await new Promise((r) => setTimeout(r, 1500)); }
  return no("error");
}

export async function buildCopyArticle(site: Site, st: CopySettings, coreRow: { niche: string; core: string; formulations: unknown }, opts: BuildOpts = {}): Promise<CopyPlanResult> {
  const { niche, core } = coreRow;
  const fail = (reason: string): CopyPlanResult => ({ ok: false, core, reason });

  // ── Свежий срез ядра: карта CopyCore может отставать на часы ──
  const formIds = ((coreRow.formulations as CoreForm[] | null) ?? []).map((f) => f.a);
  const topic = opts.topic;
  const all = (await prisma.article.findMany({
    where: topic ? { focusKeyword: topic.focus } : { OR: [{ id: { in: formIds } }, { keyword: { contains: core } }] },
    select: { id: true, teamId: true, siteId: true, keyword: true, focusKeyword: true, wpUrl: true, publishedAt: true, recipeId: true, createdById: true, recipeRef: { select: { nicheCode: true } }, site: { select: { nicheCode: true } } },
  })).filter((a) => (topic ? a.focusKeyword.trim().toLowerCase() === core : splitKeyword(a.keyword).core === core) && (a.recipeRef?.nicheCode || a.site.nicheCode || "other") === niche);
  if (all.some((a) => a.siteId === site.id && a.id !== opts.replaceArticleId)) return fail("тема уже есть на сайте");
  const oldKeyword = opts.replaceArticleId ? all.find((a) => a.id === opts.replaceArticleId)?.keyword : undefined;
  if (opts.replaceArticleId && !oldKeyword) return fail("заменяемая статья не найдена среди статей темы");
  const [mashups, notDonorRows] = await Promise.all([
    prisma.copyArticle.findMany({ where: { articleId: { in: all.map((a) => a.id) } }, select: { articleId: true } }),
    prisma.copySite.findMany({ where: { donor: false }, select: { artSiteId: true } }),
  ]);
  const mashupIds = new Set(mashups.map((m) => m.articleId));
  const notDonor = new Set(notDonorRows.map((r) => r.artSiteId));
  const donors = all.filter((a) => a.publishedAt && a.wpUrl && !mashupIds.has(a.id) && !notDonor.has(a.siteId) && (st.sharedBank || a.teamId === site.teamId)).sort((a, b) => yearOf(b.keyword) - yearOf(a.keyword) || b.publishedAt!.getTime() - a.publishedAt!.getTime());
  if (!donors.length) return fail("нет опубликованных статей по ядру");

  // ── Формулировка и ключ ──
  const used = new Set(all.map((a) => splitKeyword(a.keyword).modifier));
  const haveKeywords = new Set(all.map((a) => a.keyword.toLowerCase()));
  let modifier: string | null = null;
  let keyword = "";
  const withYear = (k: string) => (opts.year ? `${k.replace(/\s*20\d\d(-20\d\d)?\s*/g, " ").replace(/\s+/g, " ").trim()} ${opts.year}` : k);
  if (oldKeyword) { keyword = oldKeyword; modifier = topic ? "" : splitKeyword(oldKeyword).modifier; } else if (topic) {
    // Тема из банка: заголовок, который реже всего встречается у статей этой темы (на разных сайтах — разные формулировки).
    const cnt = new Map<string, number>();
    for (const a of all) { const k = a.keyword.trim().toLowerCase(); cnt.set(k, (cnt.get(k) ?? 0) + 1); }
    const ranked = shuffle(topic.titles.map((t) => String(t ?? "").trim()).filter(Boolean).map((t) => ({ t, n: cnt.get(t.toLowerCase()) ?? 0 }))).sort((a, b) => a.n - b.n);
    if (!ranked.length) return fail("у темы нет заголовков");
    keyword = ranked[0].t;
    if (opts.year && !/20\d\d/.test(keyword)) keyword = `${keyword} ${opts.year}`;
    modifier = "";
  } else for (;;) {
    modifier = pickModifier(used);
    if (modifier === null) {
      // 30.11: у частотных ядер все 16 формулировок заняты на других сайтах (темы между сайтами владелец разрешил
      // повторять). Темы на этом сайте нет (проверено выше) — берём формулировку, которая встречается реже всего.
      const freq = new Map<string, number>();
      for (const a of all) { const m = splitKeyword(a.keyword).modifier; freq.set(m, (freq.get(m) ?? 0) + 1); }
      const least = [...FORMULATIONS, ...EXTRA_FORMULATIONS].map((m) => ({ m, n: freq.get(m) ?? 0 })).sort((a, b) => a.n - b.n || Math.random() - 0.5);
      const pick = least.map(({ m }) => ({ m, k: withYear(swapModifier(donors[0].keyword, m)) })).find(({ k }) => splitKeyword(k).core === core);
      if (!pick) return fail("свободных формулировок не осталось");
      modifier = pick.m; keyword = pick.k;
      break;
    }
    keyword = swapModifier(donors[0].keyword, modifier);
    // Год — всегда в конце ключа («Haircuts 2026 for Older Women» → «Haircuts for Older Women 2027»).
    keyword = withYear(keyword);
    if (!haveKeywords.has(keyword.toLowerCase()) && splitKeyword(keyword).core === core) break;
    used.add(modifier);
  }

  // ── Сценарий и автор: как у статьи-донора (ключи ИИ — той же команды) ──
  const recipeIds = [...new Set(donors.filter((d) => d.teamId === site.teamId).map((d) => d.recipeId).filter((x): x is string => !!x))];
  // Сценарий мешапа этой ниши (свои промпты, forCopy) — если есть; иначе сценарий статьи-донора.
  const recipes = await prisma.artRecipe.findMany({ where: { id: { in: recipeIds }, isActive: true, format: "REAL_PHOTO" } });
  let recipeRow = (await prisma.artRecipe.findFirst({ where: { forCopy: true, nicheCode: niche, isActive: true, format: "REAL_PHOTO" } }))
    ?? recipeIds.map((id) => recipes.find((r) => r.id === id)).find(Boolean) ?? null;
  if (!recipeRow) {
    const mine = await prisma.article.findFirst({ where: { teamId: site.teamId, recipeRef: { nicheCode: niche, isActive: true, format: "REAL_PHOTO" } }, orderBy: { createdAt: "desc" }, select: { recipeRef: true } });
    recipeRow = mine?.recipeRef ?? null;
  }
  // У команды ещё нет статей этой ниши (новые сайты другой команды): включённый сценарий ниши — сценарии общие, ключи ИИ всё равно команды сайта.
  recipeRow ??= await prisma.artRecipe.findFirst({ where: { nicheCode: niche, isActive: true, format: "REAL_PHOTO" }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  if (!recipeRow) return fail("нет включённого сценария этой ниши");
  const createdById = donors.find((d) => d.teamId === site.teamId && d.createdById)?.createdById
    ?? (await prisma.article.findFirst({ where: { siteId: site.id, createdById: { not: null } }, orderBy: { createdAt: "desc" }, select: { createdById: true } }))?.createdById
    ?? (await prisma.copySite.findUnique({ where: { artSiteId: site.id }, select: { createdById: true } }))?.createdById;
  if (!createdById) return fail("не найден автор для ключей ИИ");

  // ── Кадры доноров ──
  const donorIds = donors.map((d) => d.id);
  const [pub, excluded, res] = await Promise.all([
    prisma.artPhoto.findMany({ where: { articleId: { in: donorIds }, excluded: false, sha256: { not: null }, wpUrl: { not: null } }, select: { articleId: true, sha256: true, phash: true, wpUrl: true, sourceUrl: true, sourcePageUrl: true, sourceDomain: true, altText: true, caption: true, facts: true, description: true, aiScore: true } }),
    prisma.artPhoto.findMany({ where: { articleId: { in: donorIds }, excluded: true, sha256: { not: null } }, select: { sha256: true } }),
    prisma.artPhotoCandidate.findMany({ where: { articleId: { in: donorIds }, status: { in: ["reserve", "keep"] }, sha256: { not: null }, aiScore: { gte: st.minReserveScore } }, orderBy: { aiScore: "desc" }, take: 3000, select: { articleId: true, sha256: true, phash: true, url: true, pageUrl: true, domain: true, title: true, aiFacts: true, aiDescription: true, aiScore: true } }),
  ]);
  const bad = new Set(excluded.map((e) => e.sha256!));
  const bySha = new Map<string, Cand>();
  for (const p of pub) {
    if (bad.has(p.sha256!) || bySha.has(p.sha256!)) continue;
    bySha.set(p.sha256!, { sha: p.sha256!, phash: p.phash, kind: "pub", donorId: p.articleId, urls: [p.wpUrl!, p.sourceUrl], used: 0, score: p.aiScore ?? 0, sourceUrl: p.sourceUrl, sourcePageUrl: p.sourcePageUrl, sourceDomain: p.sourceDomain, altText: p.altText, caption: p.caption, facts: p.facts, description: p.description });
  }
  for (const c of opts.pubOnly ? [] : res) {
    if (bad.has(c.sha256!) || bySha.has(c.sha256!)) continue;
    bySha.set(c.sha256!, { sha: c.sha256!, phash: c.phash, kind: "res", donorId: c.articleId, urls: [c.url], used: 0, score: c.aiScore ?? 0, sourceUrl: c.url.slice(0, 2000), sourcePageUrl: (c.pageUrl || "").slice(0, 2000), sourceDomain: c.domain || "", altText: c.title || "", caption: null, facts: c.aiFacts, description: c.aiDescription });
  }

  // ── Где эти кадры уже стоят: любые статьи (и прошлые мешапы), отдельно — на целевом сайте ──
  const articlesOf = new Map<string, Set<string>>();
  const onSite = new Map<string, number>();
  const shas = [...bySha.keys()];
  for (let i = 0; i < shas.length; i += 500) {
    const rows = await prisma.artPhoto.findMany({ where: { sha256: { in: shas.slice(i, i + 500) }, excluded: false }, select: { sha256: true, articleId: true, article: { select: { siteId: true } } } });
    for (const r of rows) {
      if (r.articleId === opts.replaceArticleId) continue;
      let s = articlesOf.get(r.sha256!);
      if (!s) articlesOf.set(r.sha256!, (s = new Set()));
      s.add(r.articleId);
      if (r.article.siteId === site.id) onSite.set(r.sha256!, (onSite.get(r.sha256!) ?? 0) + 1);
    }
  }
  for (const c of bySha.values()) c.used = articlesOf.get(c.sha)?.size ?? 0;

  // ── Очереди: резерв — сначала нигде не стоявший и лучше оценённый; опубликованные — по кругу между донорами ──
  const order = (a: Cand, b: Cand) => a.used - b.used || b.score - a.score;
  const resQ = [...bySha.values()].filter((c) => c.kind === "res").sort(order);
  const byDonor = new Map<string, Cand[]>();
  for (const c of [...bySha.values()].filter((x) => x.kind === "pub").sort(order)) byDonor.set(c.donorId, [...(byDonor.get(c.donorId) ?? []), c]);
  const pubQ: Cand[] = [];
  const lists = shuffle([...byDonor.values()]);
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) pubQ.push(l[i]);
  // pubOnly (28.12, владелец: максимум разных фото между сайтами): сначала кадры, стоящие в наименьшем числе статей,
  // по всей теме сразу, а не внутри каждого донора; круг между донорами остаётся порядком среди равных.
  if (opts.pubOnly) pubQ.sort((a, b) => a.used - b.used);

  const n = Math.max(1, opts.photos ?? st.photosPerArticle);
  const cap = Math.max(1, Math.floor((n * st.maxOverlapPct) / 100));
  const perArticle = new Map<string, number>();
  const taken = new Set<string>();
  const phashes = new Set<string>();
  // Лимит на тему: сколько статей этого ядра уже содержат кадр (исходная считается).
  const coreIds = new Set(all.map((a) => a.id));
  const usedInCore = (c: Cand) => { let n = 0; for (const a of articlesOf.get(c.sha) ?? []) if (coreIds.has(a)) n++; return n; };
  // pubOnly: счётчики повторов кадра (на сайте, всего, в теме) не действуют — кадр ограничен только совпадением со статьёй.
  const free = !!opts.pubOnly;
  // Почти одинаковые кадры (тот же снимок другого размера или обрезки): отпечатки отличаются на 1–3 бита из 64 (проба Spring 25.12).
  const nearTaken = (h: string) => { for (const x of phashes) if (phashDistance(x, h) <= COPY_NEAR_DUP) return true; return false; };
  const canTake = (c: Cand) => !taken.has(c.sha) && !(c.phash && nearTaken(c.phash)) && (free || ((onSite.get(c.sha) ?? 0) < st.maxPerSite && c.used < st.maxUsesTotal && usedInCore(c) < st.maxUsesPerCore)) && [...(articlesOf.get(c.sha) ?? [])].every((a) => (perArticle.get(a) ?? 0) < cap);
  const mark = (c: Cand, d: 1 | -1) => {
    if (d > 0) { taken.add(c.sha); if (c.phash) phashes.add(c.phash); } else { if (c.phash) phashes.delete(c.phash); }
    for (const a of articlesOf.get(c.sha) ?? []) perArticle.set(a, (perArticle.get(a) ?? 0) + d);
  };

  const articleId = opts.replaceArticleId ?? randomUUID();
  const picked: Stored[] = [];
  /** Убрать файлы несостоявшейся сборки; при замене — только новые файлы (в папке статьи лежат и старые кадры). */
  const dropNew = async () => {
    if (!opts.replaceArticleId) { await removePath(articleDir(articleId)).catch(() => {}); return; }
    for (const p of picked) { await removePath(p.path).catch(() => {}); await removePath(p.thumbPath).catch(() => {}); }
  };
  let lost = 0;
  const store = async (c: Cand): Promise<Stored | null> => {
    const photoId = randomUUID();
    if (opts.dry) return { c, photoId, path: "", thumbPath: "", width: null, height: null };
    try {
      const d = await downloadImage(c.urls);
      if (!d.ok) return null;
      const jpeg = await toWpJpeg(d.bytes);
      if (Math.min(jpeg.width, jpeg.height) < MIN_SIDE) return null;
      const path = photoRel(articleId, photoId);
      const thumbPath = photoThumbRel(articleId, photoId);
      await writeFileAtomic(path, jpeg.bytes);
      await writeFileAtomic(thumbPath, await makeThumb(jpeg.bytes));
      return { c, photoId, path, thumbPath, width: jpeg.width, height: jpeg.height };
    } catch {
      return null;
    }
  };
  const cursor = new Map<Cand[], number>();
  const vctx = { userId: createdById, teamId: site.teamId, siteId: site.id };
  let ownChecks = 0, ownRejected = 0;
  /** Причины отказов проверки зрением: collage | text | fit | conflict | error. */
  const why: Record<string, number> = {};
  const fill = async (queue: Cand[], want: number) => {
    let i = cursor.get(queue) ?? 0;
    while (picked.length < want && i < queue.length && ownChecks < MAX_OWN_CHECKS) {
      const batch: Cand[] = [];
      while (batch.length < Math.min(BATCH, want - picked.length) && i < queue.length) {
        const c = queue[i++];
        if (canTake(c)) { mark(c, 1); batch.push(c); }
      }
      if (!batch.length) break;
      ownChecks += batch.length;
      const got = await Promise.all(batch.map(async (c) => { const s = await store(c); return { s, ok: s ? (opts.dry ? true : await visionOk(vctx, s.path, core, niche, why, topic?.season)) : false }; }));
      for (let k = 0; k < got.length; k++) {
        const g = got[k];
        if (g.s && g.ok) { picked.push(g.s); continue; }
        mark(batch[k], -1);
        if (!g.s) { lost++; continue; }
        ownRejected++;
        if (!opts.dry) { await removePath(g.s.path).catch(() => {}); await removePath(g.s.thumbPath).catch(() => {}); }
      }
    }
    cursor.set(queue, i);
  };
  // Мягкий фильтр по теме (аудит 07.11: в «balayage hair» попали кудри без балаяжа): сначала кадры, в описании которых
  // есть слово темы; остальными добираем только до минимума статьи.
  const re = topicRe(core);
  const [resOn, resOff] = re ? [resQ.filter((c) => onTopic(c, re)), resQ.filter((c) => !onTopic(c, re))] : [resQ, []];
  const [pubOn, pubOff] = re ? [pubQ.filter((c) => onTopic(c, re)), pubQ.filter((c) => !onTopic(c, re))] : [pubQ, []];
  await fill(resOn, Math.round((n * st.reservePct) / 100));
  await fill(pubOn, n);
  await fill(resOn, n);

  // ── Своих кадров темы не хватило: кадры похожих тем, каждый проверяется по описанию и зрением ──
  let related = 0, relRejected = 0;
  const words = relWords(core);
  if (picked.length < n && words.length && !topic && !opts.noRelated) {
    const relArts = (await prisma.article.findMany({
      where: { status: "COMPLETED", publishedAt: { not: null }, wpUrl: { not: null }, id: { notIn: [...coreIds] }, OR: words.map((w) => ({ keyword: { contains: w } })) },
      select: { id: true, teamId: true, siteId: true, keyword: true, recipeRef: { select: { nicheCode: true } }, site: { select: { nicheCode: true } } },
      take: 1500,
    })).filter((a) => (a.recipeRef?.nicheCode || a.site.nicheCode || "other") === niche && !notDonor.has(a.siteId) && (st.sharedBank || a.teamId === site.teamId) && splitKeyword(a.keyword).core !== core && audienceOf(a.keyword) === audienceOf(core));
    const relMash = new Set((await prisma.copyArticle.findMany({ where: { articleId: { in: relArts.map((a) => a.id) } }, select: { articleId: true } })).map((m) => m.articleId));
    const shared = (k: string) => { const t = splitKeyword(k).core.split(" "); return words.filter((w) => t.some((x) => x.replace(/s$/, "") === w.replace(/s$/, ""))).length; };
    const relIds = relArts.filter((a) => !relMash.has(a.id)).sort((a, b) => shared(b.keyword) - shared(a.keyword)).slice(0, 80).map((a) => a.id);
    const [rPub, rRes] = await Promise.all([
      prisma.artPhoto.findMany({ where: { articleId: { in: relIds }, excluded: false, sha256: { not: null }, wpUrl: { not: null } }, select: { articleId: true, sha256: true, phash: true, wpUrl: true, sourceUrl: true, sourcePageUrl: true, sourceDomain: true, altText: true, caption: true, facts: true, description: true, aiScore: true } }),
      prisma.artPhotoCandidate.findMany({ where: { articleId: { in: relIds }, status: { in: ["reserve", "keep"] }, sha256: { not: null }, aiScore: { gte: st.minReserveScore } }, orderBy: { aiScore: "desc" }, take: 3000, select: { articleId: true, sha256: true, phash: true, url: true, pageUrl: true, domain: true, title: true, aiFacts: true, aiDescription: true, aiScore: true } }),
    ]);
    const relBy = new Map<string, Cand>();
    for (const p of rPub) if (!bySha.has(p.sha256!) && !relBy.has(p.sha256!)) relBy.set(p.sha256!, { sha: p.sha256!, phash: p.phash, kind: "rel", donorId: p.articleId, urls: [p.wpUrl!, p.sourceUrl], used: 0, score: p.aiScore ?? 0, sourceUrl: p.sourceUrl, sourcePageUrl: p.sourcePageUrl, sourceDomain: p.sourceDomain, altText: p.altText, caption: p.caption, facts: p.facts, description: p.description });
    for (const c of opts.pubOnly ? [] : rRes) if (!bySha.has(c.sha256!) && !relBy.has(c.sha256!)) relBy.set(c.sha256!, { sha: c.sha256!, phash: c.phash, kind: "rel", donorId: c.articleId, urls: [c.url], used: 0, score: c.aiScore ?? 0, sourceUrl: c.url.slice(0, 2000), sourcePageUrl: (c.pageUrl || "").slice(0, 2000), sourceDomain: c.domain || "", altText: c.title || "", caption: null, facts: c.aiFacts, description: c.aiDescription });
    const relCands = [...relBy.values()].filter((c) => !bad.has(c.sha) && relTextOk(c, core, niche));
    const rShas = relCands.map((c) => c.sha);
    for (let i = 0; i < rShas.length; i += 500) {
      const rows = await prisma.artPhoto.findMany({ where: { sha256: { in: rShas.slice(i, i + 500) }, excluded: false }, select: { sha256: true, articleId: true, article: { select: { siteId: true } } } });
      for (const r of rows) {
      if (r.articleId === opts.replaceArticleId) continue;
        let s = articlesOf.get(r.sha256!);
        if (!s) articlesOf.set(r.sha256!, (s = new Set()));
        s.add(r.articleId);
        if (r.article.siteId === site.id) onSite.set(r.sha256!, (onSite.get(r.sha256!) ?? 0) + 1);
      }
    }
    for (const c of relCands) c.used = articlesOf.get(c.sha)?.size ?? 0;
    const relQ = relCands.sort(order);
    const fits = async (s: Stored): Promise<boolean> => (opts.dry ? true : visionOk(vctx, s.path, core, niche, why));
    let i = 0, checks = 0;
    while (picked.length < n && i < relQ.length && checks < MAX_REL_CHECKS && !(checks >= 24 && related === 0)) {
      const batch: Cand[] = [];
      while (batch.length < Math.min(BATCH, n - picked.length) && i < relQ.length) { const c = relQ[i++]; if (canTake(c)) { mark(c, 1); batch.push(c); } }
      if (!batch.length) break;
      checks += batch.length;
      const got = await Promise.all(batch.map(async (c) => { const s = await store(c); return { c, s, ok: s ? await fits(s) : false }; }));
      for (const g of got) {
        if (g.s && g.ok && picked.length < n) { picked.push(g.s); related++; continue; }
        mark(g.c, -1);
        if (!g.s) { lost++; continue; }
        relRejected++;
        if (!opts.dry) { await removePath(g.s.path).catch(() => {}); await removePath(g.s.thumbPath).catch(() => {}); }
      }
    }
  }
  // ── Тот же снимок в другой обрезке / соседний кадр той же съёмки: лишние убираются, на их место — следующие из очереди ──
  let sameShot = 0;
  if (!opts.dry) for (let round = 0; round < 2 && picked.length >= 2; round++) {
    const extra = await sameShotExtras(vctx, picked.map((p) => p.path));
    if (!extra.length) break;
    for (const k of extra.sort((a, b) => b - a)) {
      const [p] = picked.splice(k, 1);
      sameShot++;
      await removePath(p.path).catch(() => {}); await removePath(p.thumbPath).catch(() => {});
    }
    await fill(pubOn, n);
    await fill(resOn, n);
  }
  if (sameShot) console.log(`[copy] ${site.name} · ${keyword}: убрано повторов снимка ${sameShot}`);
  const onTopicCount = picked.length;
  if (picked.length < Math.min(n, st.minPhotos)) {
    await fill(pubOff, Math.min(n, st.minPhotos));
    await fill(resOff, Math.min(n, st.minPhotos));
  }
  const offTopic = picked.length - onTopicCount;

  const fromReserve = picked.filter((p) => p.c.kind !== "pub").length;
  const usedDonors = new Set(picked.map((p) => p.c.donorId)).size;
  if (picked.length < Math.min(n, st.minPhotos)) {
    if (!opts.dry) await dropNew();
    const errs = why.error ?? 0;
    if (errs >= 5 && errs * 2 >= Object.values(why).reduce((x, y) => x + y, 0)) return fail(`${AI_DOWN}: ${errs} запросов к ИИ не прошли`);
    return fail(`набралось ${picked.length} кадров из ${n} (минимум ${st.minPhotos}; не скачалось ${lost})`);
  }
  const summary = { keyword, core, niche, modifier, site: site.name, photos: picked.length, fromReserve, fromPublished: picked.length - fromReserve, donors: usedDonors, lost, offTopic, related, relRejected, ownChecks, ownRejected };
  if (opts.dry) return { ok: true, articleId: null, ...summary };

  // ── Статья: снимок сценария, факты темы без вызова ИИ, старт с этапа «План по фото» ──
  const shape = recipeShape(recipeRow);
  const review = opts.review ?? st.reviewBeforePublish;
  const runSettings: ArtRunSettings = { recipeId: shape.id, photoCount: { mode: "exact", min: picked.length, max: picked.length }, photoReview: false, publishMode: "auto", search: { country: "", language: "", freshness: "" }, yearInUrlPercent: null, testLabel: "" };
  const snapshot = buildSnapshot(shape, runSettings);
  if (opts.writerModel) snapshot.stageModels = { ...snapshot.stageModels, ...Object.fromEntries(WRITER_STAGES.map((k) => [k, opts.writerModel!])) };
  if (opts.planModel) snapshot.stageModels = { ...snapshot.stageModels, ...Object.fromEntries(PLAN_STAGES.map((k) => [k, opts.planModel!])) };
  const profile = specializeProfile(await getNicheProfile(shape.nicheCode, shape.subnicheCode), keyword);
  const attrs = parseKeywordAttributes(keyword, profile) as Record<string, unknown>;
  const donorFacts = ((await prisma.article.findUnique({ where: { id: donors[0].id }, select: { facts: true } }))?.facts ?? {}) as Record<string, unknown>;
  const trend = donorFacts.trendBrief ?? (() => { const t = fallbackTrendBrief(shape.nicheCode, keyword); return t ? { ...t, source: "fallback" } : undefined; })();
  const facts = clean({
    keywordAttributes: attrs,
    topicContract: buildTopicContract(profile, attrs, keyword),
    fashionContract: profile.niche_code === "outfits" ? buildFashionContract(keyword, attrs, profileScope(profile)) : undefined,
    interiorContract: isInteriorNiche(profile.niche_code, shape.subnicheCode) ? buildInteriorContract(keyword, attrs) : undefined,
    audience: audienceFacts(keyword, profileScope(profile)),
    trendBrief: trend,
  });
  const cfg = (shape.photoSearch ?? {}) as PhotoSearchConfig;
  const uniqueMode = cfg.uniqueMode === "strict" || cfg.uniqueMode === "off" ? cfg.uniqueMode : "soft";

  const day = new Date().toLocaleDateString("ru-RU");
  const runName = opts.runName ?? `Article Copy · ${day}`;
  const since = new Date(); since.setHours(0, 0, 0, 0);
  const run = (await prisma.artRun.findFirst({ where: { siteId: site.id, name: runName, createdAt: { gte: since } }, select: { id: true } }))
    ?? (await prisma.artRun.create({ data: { teamId: site.teamId, siteId: site.id, recipeId: shape.id, createdById, name: runName, settings: runSettings as unknown as Prisma.InputJsonValue }, select: { id: true } }));

  const rows: Prisma.ArtPhotoCreateManyInput[] = shuffle(picked).map((s, i) => ({
    id: s.photoId, articleId, candidateId: null, position: i + 1, path: s.path, thumbPath: s.thumbPath, publicUrl: publicUrl(s.path),
    sourceUrl: s.c.sourceUrl, sourcePageUrl: s.c.sourcePageUrl, sourceDomain: s.c.sourceDomain, width: s.width, height: s.height, sha256: s.c.sha, phash: s.c.phash,
    altText: s.c.altText, caption: s.c.caption ?? buildCaption(cfg, s.c.sourceDomain || null, s.c.sourcePageUrl || null) ?? "",
    // Описание и факты донора не переносим: аудит 07.11 показал, что часть описаний в банке относится к другим кадрам.
    // Этап плана опишет каждый файл заново (describeLatePhotos, по одному кадру), ~$0.01 на статью.
    fileName: `${i + 1}-${s.c.sha.slice(0, 12)}.jpg`, facts: Prisma.DbNull, description: null, aiScore: s.c.score || null,
  }));
  if (opts.replaceArticleId) {
    const oldPhotos = await prisma.artPhoto.findMany({ where: { articleId }, select: { path: true, thumbPath: true } });
    try {
      await prisma.$transaction([
        prisma.artSection.deleteMany({ where: { articleId } }),
        prisma.artPhoto.deleteMany({ where: { articleId } }),
        prisma.artPhoto.createMany({ data: rows }),
        prisma.article.update({
          where: { id: articleId },
          data: {
            photoCount: picked.length, status: "PENDING", stage: "plan", attempts: 0, publishAttempts: 0, error: null, errorStage: null, nextRunAt: null,
            plan: Prisma.DbNull, introHtml: null, outroHtml: null, html: null, recipe: snapshot as unknown as Prisma.InputJsonValue, facts: facts as unknown as Prisma.InputJsonValue,
            cursor: { reviewApproved: true, copy: { core, modifier, donors: [...new Set(picked.map((p) => p.c.donorId))], related, relRejected, ownChecks, ownRejected, why, relatedShas: picked.filter((p) => p.c.kind === "rel").map((p) => p.c.sha), recheck: { at: new Date().toISOString(), state: "refilled" } } } as Prisma.InputJsonValue,
          },
        }),
        prisma.copyArticle.update({ where: { articleId }, data: { photos: picked.length, fromReserve, fromPublished: picked.length - fromReserve, donors: usedDonors, lost } }),
      ]);
    } catch (e) {
      await dropNew();
      throw e;
    }
    for (const p of oldPhotos) { if (p.path) await removePath(p.path).catch(() => {}); if (p.thumbPath) await removePath(p.thumbPath).catch(() => {}); }
    return { ok: true, articleId, ...summary };
  }
  try {
    await prisma.$transaction([
      prisma.article.create({
        data: {
          id: articleId, teamId: site.teamId, siteId: site.id, runId: run.id, recipeId: shape.id, createdById, keyword, ...(topic ? { focusKeyword: donors[0].focusKeyword.trim() } : {}), format: "REAL_PHOTO", photoCount: picked.length,
          photoReview: false, publishMode: "auto", recipe: snapshot as unknown as Prisma.InputJsonValue, status: "PENDING", stage: "plan", priority: opts.priority ?? 0,
          cursor: { ...(review ? {} : { reviewApproved: true }), copy: { core, modifier, donors: [...new Set(picked.map((p) => p.c.donorId))], related, relRejected, ownChecks, ownRejected, why, relatedShas: picked.filter((p) => p.c.kind === "rel").map((p) => p.c.sha) } } as Prisma.InputJsonValue,
          facts: facts as unknown as Prisma.InputJsonValue, note: "Article Copy: собрана из готовых фото",
        },
      }),
      prisma.artPhoto.createMany({ data: rows }),
      prisma.copyArticle.create({ data: { articleId, teamId: site.teamId, siteId: site.id, niche, core, modifier, keyword, photos: picked.length, fromReserve, fromPublished: picked.length - fromReserve, donors: usedDonors, lost, batchId: opts.batchId ?? null } }),
    ]);
  } catch (e) {
    await dropNew();
    throw e;
  }
  await recordPhotoFingerprints({ teamId: site.teamId, siteId: site.id, articleId, uniqueMode, rows: picked.map((p) => ({ sha256: p.c.sha, phash: p.c.phash, sourceUrl: p.c.sourceUrl })) }).catch(() => 0);
  return { ok: true, articleId, ...summary };
}

/** Выбрать ядро для сайта и собрать статью: пробует несколько ядер, неудачные откладывает на 6 часов. */
export async function buildForSite(site: Site, st: CopySettings, opts: { dry?: boolean; review?: boolean; core?: string } = {}): Promise<{ result: CopyPlanResult | null; tried: CopyPlanResult[] }> {
  const niches = await siteNiches(site.id);
  // Пустой сайт без указанной ниши: неизвестно, женский он или интерьерный — автоматически на него не ставим.
  if (!site.nicheCode && !niches.size) return { result: null, tried: [{ ok: false, core: "—", reason: "у сайта нет статей и не указана ниша — неизвестно, какие темы ему подходят" }] };
  const grp = groupOf(site.nicheCode ?? [...niches.keys()][0]);
  const since = new Date(Date.now() - 24 * 60 * 60_000);
  const [cores, recent] = await Promise.all([
    prisma.copyCore.findMany({ where: { teamId: st.sharedBank ? SHARED_TEAM : site.teamId, grp, byPhotos: { gt: 0 }, ...(opts.core ? { core: opts.core } : {}) }, orderBy: [{ photosReserve: "desc" }, { photosPublished: "desc" }], take: 500, select: { niche: true, core: true, siteIds: true, formulations: true } }),
    prisma.copyArticle.findMany({ where: { ...(st.sharedBank ? {} : { teamId: site.teamId }), createdAt: { gte: since } }, select: { niche: true, core: true } }),
  ]);
  const recentSet = new Set(recent.map((r) => `${r.niche}|${r.core}`));
  const now = Date.now();
  // Ядро из одного слова («outfits», «style») — не тема: у таких статей темой была сама приставка, их не смешиваем.
  const fit = cores.filter((c) => (opts.core || c.core.includes(" ")) && !((c.siteIds as string[] | null) ?? []).includes(site.id) && (!niches.size || niches.has(c.niche)) && (opts.core || (!recentSet.has(`${c.niche}|${c.core}`) && (skipped.get(`${site.teamId}|${c.niche}|${c.core}`) ?? 0) < now)));
  // Ниша — случайно, пропорционально тому, сколько сайт о ней пишет; внутри ниши — ядра с самым большим запасом.
  const nicheList = [...new Set(fit.map((c) => c.niche))];
  const weight = (x: string) => niches.get(x) ?? 1;
  let roll = Math.random() * nicheList.reduce((s, x) => s + weight(x), 0);
  const first = nicheList.find((x) => (roll -= weight(x)) <= 0) ?? nicheList[0];
  const ordered = [...fit.filter((c) => c.niche === first), ...fit.filter((c) => c.niche !== first)];
  const tried: CopyPlanResult[] = [];
  for (const c of ordered.slice(0, CORES_PER_SITE_TRY)) {
    const r = await buildCopyArticle(site, st, c, opts);
    tried.push(r);
    if (r.ok) return { result: r, tried };
    if (!opts.dry) skipped.set(`${site.teamId}|${c.niche}|${c.core}`, now + SKIP_MS);
  }
  return { result: null, tried };
}

/** Привязанные сайты: сколько статей каждому собрано сегодня, включено ли написание и сколько собранных ещё не дописано. */
export async function copySitesToday(): Promise<Array<Site & { today: number; writingOn: boolean; backlog: number }>> {
  const bound = await prisma.copySite.findMany({ where: { publish: true }, select: { artSiteId: true } });
  if (!bound.length) return [];
  const since = new Date(); since.setHours(0, 0, 0, 0);
  const [sites, counts, waiting, g, teams] = await Promise.all([
    prisma.artSite.findMany({ where: { id: { in: bound.map((b) => b.artSiteId) }, isActive: true }, select: { id: true, teamId: true, name: true, nicheCode: true, settings: true } }),
    prisma.copyArticle.groupBy({ by: ["siteId"], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    prisma.$queryRaw<Array<{ siteId: string; c: bigint }>>`SELECT c.siteId, COUNT(*) c FROM CopyArticle c JOIN Article a ON a.id = c.articleId WHERE a.status IN ('PENDING','RUNNING') GROUP BY c.siteId`,
    prisma.artSettings.findUnique({ where: { id: "main" }, select: { writingMaster: true } }),
    loadTeamAutostart(prisma),
  ]);
  const by = new Map(counts.map((c) => [c.siteId, c._count._all]));
  const wait = new Map(waiting.map((w) => [w.siteId, Number(w.c)]));
  return sites.map(({ settings, ...s }) => ({
    ...s,
    today: by.get(s.id) ?? 0,
    // Те же выключатели, что смотрит очередь статей (worker/articles/queue.ts): система, команда, сайт.
    writingOn: (g?.writingMaster ?? true) && teamAutostart(teams, s.teamId).writingMaster && mergeSiteSettings(settings).autostart.writingEnabled,
    backlog: wait.get(s.id) ?? 0,
  }));
}

/** Тик воркера (раз в минуту): до двух статей за проход, сайтам с меньшим числом сегодняшних статей — раньше. */
export async function copyAutoTick(): Promise<{ created: number; note: string }> {
  if (running) return { created: 0, note: "" };
  const st = await copySettings();
  if (!st.autoEnabled || !st.builtAt) return { created: 0, note: "" };
  running = true;
  try {
    const all = await copySitesToday();
    const notes: string[] = [];
    // Написание выключено или собранные не дописываются — новые не собираем, чтобы статьи не копились молча.
    const maxBacklog = Math.max(4, st.dailyPerSite * 2);
    for (const s of all) {
      if (!s.writingOn) notes.push(`${s.name}: написание выключено (сайт, команда или общий выключатель в «Статьях») — не собираем`);
      else if (s.backlog >= maxBacklog) notes.push(`${s.name}: ${s.backlog} собранных статей ещё не дописаны — новые ждут`);
    }
    const sites = all.filter((s) => s.writingOn && s.backlog < maxBacklog && s.today < st.dailyPerSite && (siteWait.get(s.id) ?? 0) < Date.now()).sort((a, b) => a.today - b.today);
    let created = 0;
    for (const s of sites) {
      if (created >= MAX_PER_TICK) break;
      const { result, tried } = await buildForSite(s, st);
      if (result?.ok) { created++; notes.push(`${s.name}: «${result.keyword}» — ${result.photos} фото (резерв ${result.fromReserve}, не скачалось ${result.lost})`); }
      else siteWait.set(s.id, Date.now() + 30 * 60_000);
      if (!result?.ok) notes.push(`${s.name}: ${tried.length ? tried.map((t) => (t.ok ? "" : `${t.core} — ${t.reason}`)).join("; ") : "подходящих ядер нет"}`);
    }
    const note = notes.join("\n").slice(0, 4000);
    if (sites.length || note !== (st.autoNote ?? "")) await prisma.copySettings.update({ where: { id: "main" }, data: { autoAt: new Date(), autoNote: note } });
    return { created, note };
  } finally {
    running = false;
  }
}
