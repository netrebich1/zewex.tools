import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ownedDomainList } from "./work";

/**
 * Отчёт по позициям наших сайтов в выдаче Pinterest (как SEO-отчёт): по последнему снимку каждого ключа — на каком месте
 * стоит пин со ссылкой на наш домен; сравнение с предыдущим снимком того же ключа. Считается на лету по KwSerpSnapshot/KwPin.
 * В снимках сейчас только топ-10, поэтому корзины — топ-1 / топ-3 / топ-10; глубже появится, когда сборщик начнёт хранить топ-20/50.
 */

type RankRow = { keywordId: string; rn: bigint | number; domain: string; pos: bigint | number };
type SnapRow = { keywordId: string; n: bigint | number; t: Date };

export type SiteRow = {
  domain: string; team: string;
  /** Ключей, по которым сайт написал статьи; из них со снятой выдачей */
  written: number; writtenSnap: number;
  top1: number; top3: number; top10: number;
  /** То же, но только по ключам, которые сайт сам писал */
  ownTop10: number;
  /** Изменения к предыдущему снимку (только ключи с двумя снимками) */
  up: number; down: number; same: number; entered: number; dropped: number;
};
export type KeyMove = {
  keywordId: string; phrase: string; demand: number | null; niche: string;
  pos: number | null; prev: number | null; hasPrev: boolean; written: boolean; takenAt: Date | null; link: string | null;
};

const n = (v: bigint | number) => Number(v);

async function load() {
  const owned = await ownedDomainList();
  if (!owned.length) return null;
  const [ranks, snaps, uses] = await Promise.all([
    prisma.$queryRaw<RankRow[]>`
      WITH s AS (SELECT id, keywordId, ROW_NUMBER() OVER (PARTITION BY keywordId ORDER BY takenAt DESC) AS rn FROM KwSerpSnapshot)
      SELECT s.keywordId, s.rn, p.domain, MIN(p.position) AS pos
      FROM s JOIN KwPin p ON p.snapshotId = s.id
      WHERE s.rn <= 2 AND p.position <= 10 AND p.domain IN (${Prisma.join(owned)})
      GROUP BY s.keywordId, s.rn, p.domain`,
    prisma.$queryRaw<SnapRow[]>`SELECT keywordId, COUNT(*) AS n, MAX(takenAt) AS t FROM KwSerpSnapshot GROUP BY keywordId`,
    prisma.$queryRaw<Array<{ domain: string; keywordId: string; team: string }>>`SELECT domain, keywordId, MAX(team) AS team FROM KwUse GROUP BY domain, keywordId`,
  ]);
  return { owned, ranks, snaps: new Map(snaps.map((s) => [s.keywordId, { n: n(s.n), t: s.t }])), uses };
}

/** Сводка по сайтам и общий итог. */
export async function positionsBySite(): Promise<{ sites: SiteRow[]; snapKeys: number; twoSnapKeys: number } | null> {
  const d = await load();
  if (!d) return null;
  const sites = new Map<string, SiteRow & { keys: Set<string> }>();
  const site = (domain: string) => {
    let s = sites.get(domain);
    if (!s) { s = { domain, team: "", written: 0, writtenSnap: 0, top1: 0, top3: 0, top10: 0, ownTop10: 0, up: 0, down: 0, same: 0, entered: 0, dropped: 0, keys: new Set() }; sites.set(domain, s); }
    return s;
  };
  for (const u of d.uses) {
    const s = site(u.domain);
    s.team ||= u.team;
    s.written++;
    s.keys.add(u.keywordId);
    if (d.snaps.has(u.keywordId)) s.writtenSnap++;
  }
  const cur = new Map<string, number>(), prev = new Map<string, number>();
  for (const r of d.ranks) (n(r.rn) === 1 ? cur : prev).set(`${r.domain}|${r.keywordId}`, n(r.pos));
  for (const [key, pos] of cur) {
    const [domain, keywordId] = key.split("|");
    const s = site(domain);
    if (pos === 1) s.top1++;
    if (pos <= 3) s.top3++;
    s.top10++;
    if (s.keys.has(keywordId)) s.ownTop10++;
    if ((d.snaps.get(keywordId)?.n ?? 0) >= 2) {
      const p = prev.get(key);
      if (p == null) s.entered++; else if (pos < p) s.up++; else if (pos > p) s.down++; else s.same++;
    }
  }
  for (const key of prev.keys()) if (!cur.has(key)) site(key.split("|")[0]).dropped++;
  const out = [...sites.values()].map(({ keys: _k, ...s }) => s).sort((a, b) => b.top10 - a.top10 || b.written - a.written);
  return { sites: out, snapKeys: d.snaps.size, twoSnapKeys: [...d.snaps.values()].filter((s) => s.n >= 2).length };
}

/** Ключи одного сайта: место сейчас и в прошлом снимке; сначала те, где сайт стоит или стоял, потом написанные без места. */
export async function positionsOfSite(domain: string, limit = 500): Promise<KeyMove[]> {
  const [pins, uses] = await Promise.all([
    prisma.$queryRaw<Array<{ keywordId: string; rn: bigint | number; pos: bigint | number; link: string | null }>>`
      WITH s AS (SELECT id, keywordId, ROW_NUMBER() OVER (PARTITION BY keywordId ORDER BY takenAt DESC) AS rn FROM KwSerpSnapshot)
      SELECT s.keywordId, s.rn, p.position AS pos, p.link
      FROM s JOIN KwPin p ON p.snapshotId = s.id
      WHERE s.rn <= 2 AND p.position <= 10 AND p.domain = ${domain}
      ORDER BY p.position ASC`,
    prisma.kwUse.findMany({ where: { domain }, select: { keywordId: true }, distinct: ["keywordId"] }),
  ]);
  const cur = new Map<string, { pos: number; link: string | null }>(), prev = new Map<string, number>();
  for (const p of pins) {
    if (n(p.rn) === 1) { if (!cur.has(p.keywordId)) cur.set(p.keywordId, { pos: n(p.pos), link: p.link }); }
    else if (!prev.has(p.keywordId)) prev.set(p.keywordId, n(p.pos));
  }
  const written = new Set(uses.map((u) => u.keywordId));
  const ranked = new Set([...cur.keys(), ...prev.keys()]);
  const ids = [...ranked, ...[...written].filter((id) => !ranked.has(id))];
  const kws = await prisma.kwKeyword.findMany({ where: { id: { in: ids } }, select: { id: true, phrase: true, demand: true, niche: true, serpAt: true, snapCount: true } });
  const rows: KeyMove[] = kws.map((k) => ({
    keywordId: k.id, phrase: k.phrase, demand: k.demand, niche: k.niche, pos: cur.get(k.id)?.pos ?? null, prev: prev.get(k.id) ?? null,
    hasPrev: k.snapCount >= 2, written: written.has(k.id), takenAt: k.serpAt, link: cur.get(k.id)?.link ?? null,
  }));
  const rank = (r: KeyMove) => (r.pos != null ? r.pos : r.prev != null ? 50 : r.takenAt ? 100 : 200);
  return rows.sort((a, b) => rank(a) - rank(b) || (b.demand ?? 0) - (a.demand ?? 0)).slice(0, limit);
}

/** Наши пины в топ-10 последнего снимка для набора ключей: какой сайт, на каком месте и с какой страницей. */
export async function ourPinsFor(keywordIds: string[]): Promise<Map<string, Array<{ pos: number; domain: string; link: string | null }>>> {
  const out = new Map<string, Array<{ pos: number; domain: string; link: string | null }>>();
  const owned = await ownedDomainList();
  if (!keywordIds.length || !owned.length) return out;
  const rows = await prisma.$queryRaw<Array<{ keywordId: string; pos: bigint | number; domain: string; link: string | null }>>`
    SELECT s.keywordId, p.position AS pos, p.domain, p.link
    FROM KwSerpSnapshot s
    JOIN (SELECT keywordId, MAX(takenAt) AS t FROM KwSerpSnapshot WHERE keywordId IN (${Prisma.join(keywordIds)}) GROUP BY keywordId) m ON m.keywordId = s.keywordId AND m.t = s.takenAt
    JOIN KwPin p ON p.snapshotId = s.id
    WHERE p.position <= 10 AND p.domain IN (${Prisma.join(owned)})
    ORDER BY p.position ASC`;
  for (const r of rows) { const a = out.get(r.keywordId) ?? []; a.push({ pos: n(r.pos), domain: r.domain, link: r.link }); out.set(r.keywordId, a); }
  return out;
}
