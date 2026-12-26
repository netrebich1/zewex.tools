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
