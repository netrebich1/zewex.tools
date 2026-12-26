/**
 * Fashion генератор: ключи тем по странам (таблица FashionKey) — главный ключ темы на языке страны, его частота и хвосты.
 * Данные собраны в SEMrush (базы ua и cz, декабрь 2026) и загружаются скриптом scripts/fashion/import-keys.ts.
 * Зачем: видно, сколько статей можно написать под каждую страну (темы с частотой × сколько раз тема пишется на наших фото);
 * ключ темы подставляется в форму прогона; хвосты с частотами идут в общий запас подсказок темы рядом с подсказками Google.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { VERTICALS, type Vertical } from "./vertical";

export const KEY_LANGS = [
  { code: "uk", label: "Украина", alt: "с русскими формами запроса" },
  { code: "cs", label: "Чехия", alt: "с английскими формами запроса" },
] as const;
/** Пороги частоты главного ключа (запросов в месяц) для сводки «сколько статей можно написать». */
export const VOLUME_STEPS = [1, 100, 300, 1000] as const;

export type KeyRow = { core: string; key: string; volume: number; volumeAlt: number; alts: Array<[string, number, string]>; tails: Array<[string, number]> };
const pairs = <T extends unknown[]>(v: Prisma.JsonValue | null | undefined): T[] => (Array.isArray(v) ? (v as unknown as T[]).filter((x) => Array.isArray(x) && x[0]) : []);

/** Ключи тем одной тематики на языке: ядро темы → ключ, частота, другие формы и хвосты. Таблица пустая — пустая карта. */
export async function keysOf(lang: string, vertical: string, cores?: string[]): Promise<Map<string, KeyRow>> {
  const rows = await prisma.fashionKey.findMany({ where: { lang, vertical, ...(cores ? { core: { in: cores } } : {}) } });
  return new Map(rows.map((r) => [r.core, { core: r.core, key: r.key, volume: r.volume, volumeAlt: r.volumeAlt, alts: pairs<[string, number, string]>(r.alts), tails: pairs<[string, number]>(r.tails) }]));
}
export async function keyOf(lang: string, vertical: string, core: string): Promise<KeyRow | null> {
  return (await keysOf(lang, vertical, [core])).get(core) ?? null;
}

export type VolumeCell = { topics: number; articles: number };
export type VolumeRow = { lang: string; vertical: Vertical; known: number; steps: VolumeCell[]; stepsAlt: VolumeCell[] };

/**
 * Сводка по странам для банка команды: сколько тем и статей приходится на ключи с частотой от каждого порога.
 * «Статей» — сколько раз тема пишется на непересекающихся фото банка (FashionTopic.capacity); фото общие для всех языков команды.
 */
export async function volumeSummary(teamId: string): Promise<VolumeRow[]> {
  const cols = VOLUME_STEPS.flatMap((s, i) => [
    Prisma.sql`SUM(k.volume >= ${s}) AS t${Prisma.raw(String(i))}, SUM(IF(k.volume >= ${s}, t.capacity, 0)) AS a${Prisma.raw(String(i))}`,
    Prisma.sql`SUM(k.volumeAlt >= ${s}) AS u${Prisma.raw(String(i))}, SUM(IF(k.volumeAlt >= ${s}, t.capacity, 0)) AS b${Prisma.raw(String(i))}`,
  ]);
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    SELECT k.lang, t.vertical, COUNT(*) AS known, ${Prisma.join(cols)}
    FROM FashionTopic t JOIN FashionKey k ON k.vertical = t.vertical AND k.core = t.core
    WHERE t.teamId = ${teamId} AND t.capacity > 0 AND t.skipped = 0
    GROUP BY k.lang, t.vertical`);
  const n = (v: unknown) => Number(v ?? 0);
  return rows
    .map((r) => ({
      lang: String(r.lang), vertical: String(r.vertical) as Vertical, known: n(r.known),
      steps: VOLUME_STEPS.map((_s, i) => ({ topics: n(r[`t${i}`]), articles: n(r[`a${i}`]) })),
      stepsAlt: VOLUME_STEPS.map((_s, i) => ({ topics: n(r[`u${i}`]), articles: n(r[`b${i}`]) })),
    }))
    .sort((a, b) => a.lang.localeCompare(b.lang) || VERTICALS.indexOf(a.vertical) - VERTICALS.indexOf(b.vertical));
}

/** Диапазоны частоты главного запроса темы для сводки «тем по разбору фото»: [от, до, подпись]. */
export const VOLUME_BANDS: Array<[number, number, string]> = [[5000, 1e9, "от 5 000"], [1000, 4999, "1 000–4 999"], [300, 999, "300–999"], [100, 299, "100–299"], [50, 99, "50–99"], [1, 49, "1–49"]];
export type FeatureBand = { label: string; topics: number; articles: number };
export type FeatureSummary = { lang: string; topics: number; articles: number; bands: FeatureBand[]; byVertical: Array<{ vertical: string; topics: number; articles: number }> };

/** Темы по разбору фото (FashionFeatureTopic): сколько тем и статей в каждом диапазоне частоты, по странам. */
export async function featureSummary(teamId: string): Promise<FeatureSummary[]> {
  const rows = await prisma.fashionFeatureTopic.findMany({ where: { teamId, articles: { gt: 0 } }, select: { lang: true, vertical: true, volume: true, articles: true } });
  return KEY_LANGS.map((l) => {
    const mine = rows.filter((r) => r.lang === l.code);
    const verts = new Map<string, { topics: number; articles: number }>();
    for (const r of mine) { const v = verts.get(r.vertical) ?? { topics: 0, articles: 0 }; v.topics++; v.articles += r.articles; verts.set(r.vertical, v); }
    return {
      lang: l.code, topics: mine.length, articles: mine.reduce((a, r) => a + r.articles, 0),
      bands: VOLUME_BANDS.map(([lo, hi, label]) => { const b = mine.filter((r) => r.volume >= lo && r.volume <= hi); return { label, topics: b.length, articles: b.reduce((a, r) => a + r.articles, 0) }; }),
      byVertical: [...verts].map(([vertical, v]) => ({ vertical, ...v })).sort((a, b) => b.articles - a.articles),
    };
  }).filter((s) => s.topics > 0);
}
/** Самые частотные темы по разбору фото для тематики и языка. */
export async function featureTopics(teamId: string, lang: string, vertical: string, take = 60) {
  return prisma.fashionFeatureTopic.findMany({ where: { teamId, lang, vertical, articles: { gt: 0 } }, orderBy: { volume: "desc" }, take, select: { id: true, key: true, features: true, volume: true, photos: true, articles: true, generic: true } });
}
