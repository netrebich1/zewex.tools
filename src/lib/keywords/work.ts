import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { guessNiche, normPhrase } from "./metrics";

/**
 * «В работе»: какие ключи мы уже написали, на каких сайтах и чем (подборка / мешап / блог).
 * Источник — опубликованные статьи портала: Article (ключ = focusKeyword, у мешапа — CopyArticle.core),
 * BlogPost (ключ = keyword). Таблица KwUse пересобирается целиком, итоги денормализуются в KwKeyword
 * (workArticles, workSites, workKinds, workTeams, workFirstAt/LastAt), там же — наши места в топ-10
 * последнего снимка (ourTop10, ourBestPos) и спрос (demand, volClass).
 */

const hostOf = (u: string | null | undefined) => {
  if (!u) return "";
  try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
};
/** Тема без года и лишних знаков: «Warrior Tattoos Men 2027» → «warrior tattoos men». */
const stripYear = (s: string) => normPhrase(s.replace(/\b20[2-3]\d\b/g, " ").replace(/[^\p{L}\p{N}' &-]+/gu, " "));

type ArtRow = { id: string; teamId: string; siteId: string; keyword: string; focusKeyword: string; h1: string; wpUrl: string; publishedAt: Date | null; core: string | null; mniche: string | null };
type BlogRow = { id: string; teamId: string; siteId: string; keyword: string; h1: string | null; wpUrl: string; publishedAt: Date | null };

/** Домены наших сайтов (раздел «Сайты»: адрес WordPress и домен ссылок). */
export async function ownedDomainList(): Promise<string[]> {
  const rows = await prisma.siteAccess.findMany({ select: { baseUrl: true, linkDomain: true } });
  const out = new Set<string>();
  for (const r of rows) for (const u of [r.baseUrl, r.linkDomain]) { const h = hostOf(u); if (h) out.add(h); }
  return [...out];
}

/** Спрос (наибольшее из частотности и оценки в пик), ВЧ/СЧ/НЧ и наши места в топ-10 последнего снимка — для всех ключей. */
export async function refreshDemandAndPositions(): Promise<void> {
  await prisma.$executeRaw`UPDATE KwKeyword SET demand = NULLIF(GREATEST(COALESCE(volume, 0), COALESCE(peakVolume, 0)), 0)`;
  await prisma.$executeRaw`UPDATE KwKeyword SET volClass = CASE WHEN demand IS NULL THEN '' WHEN demand >= 10000 THEN 'hf' WHEN demand >= 3000 THEN 'mf' ELSE 'lf' END`;
  const owned = await ownedDomainList();
  if (!owned.length) return;
  await prisma.$executeRaw`UPDATE KwKeyword SET ourTop10 = NULL, ourBestPos = NULL WHERE serpAt IS NULL AND (ourTop10 IS NOT NULL OR ourBestPos IS NOT NULL)`;
  await prisma.$executeRaw`
    UPDATE KwKeyword k
    JOIN (
      SELECT s.keywordId,
             SUM(CASE WHEN p.domain IN (${Prisma.join(owned)}) THEN 1 ELSE 0 END) AS n,
             MIN(CASE WHEN p.domain IN (${Prisma.join(owned)}) THEN p.position END) AS best
      FROM KwSerpSnapshot s
      JOIN (SELECT keywordId, MAX(takenAt) AS t FROM KwSerpSnapshot GROUP BY keywordId) m ON m.keywordId = s.keywordId AND m.t = s.takenAt
      LEFT JOIN KwPin p ON p.snapshotId = s.id AND p.position <= 10
      GROUP BY s.keywordId
    ) x ON x.keywordId = k.id
    SET k.ourTop10 = x.n, k.ourBestPos = x.best`;
}

/** Пересобирает KwUse и итоги «В работе». Ключи, которых нет в инструменте, создаются с источником `work`. */
export async function syncWork(): Promise<{ uses: number; keywords: number; created: number }> {
  const [teams, artSites, blogSites, arts, blogs] = await Promise.all([
    prisma.team.findMany({ select: { id: true, name: true } }),
    prisma.artSite.findMany({ select: { id: true, name: true } }),
    prisma.blogSite.findMany({ select: { id: true, name: true } }),
    prisma.$queryRaw<ArtRow[]>`
      SELECT a.id, a.teamId, a.siteId, a.keyword, a.focusKeyword, a.h1, a.wpUrl, a.publishedAt, c.core, c.niche AS mniche
      FROM Article a LEFT JOIN CopyArticle c ON c.articleId = a.id
      WHERE a.wpUrl IS NOT NULL AND a.wpStatus = 'publish'`,
    prisma.$queryRaw<BlogRow[]>`SELECT id, teamId, siteId, keyword, h1, wpUrl, publishedAt FROM BlogPost WHERE wpUrl IS NOT NULL AND status = 'COMPLETED'`,
  ]);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const siteName = new Map([...artSites, ...blogSites].map((s) => [s.id, s.name]));

  type Use = { norm: string; phrase: string; niche: string; source: string; refId: string; teamId: string; siteId: string; url: string; title: string; topic: string; kind: string; publishedAt: Date | null };
  const uses: Use[] = [];
  for (const a of arts) {
    const mash = !!a.core;
    const phrase = (mash ? a.core! : a.focusKeyword?.trim() || stripYear(a.keyword)).trim();
    const norm = normPhrase(phrase).slice(0, 190);
    if (!norm) continue;
    uses.push({ norm, phrase: norm, niche: mash ? (a.mniche ?? "") : "", source: "article", refId: a.id, teamId: a.teamId, siteId: a.siteId, url: a.wpUrl, title: a.h1 ?? "", topic: a.keyword ?? "", kind: mash ? "mashup" : "list", publishedAt: a.publishedAt });
  }
  for (const b of blogs) {
    const norm = normPhrase(b.keyword ?? "").slice(0, 190);
    if (!norm) continue;
    uses.push({ norm, phrase: norm, niche: "blog", source: "blog", refId: b.id, teamId: b.teamId, siteId: b.siteId, url: b.wpUrl, title: b.h1 ?? "", topic: b.keyword ?? "", kind: "blog", publishedAt: b.publishedAt });
  }

  // Ключи, которых ещё нет в инструменте, — создаём (источник work, без частотности).
  const existing = new Map((await prisma.kwKeyword.findMany({ select: { id: true, norm: true } })).map((k) => [k.norm, k.id]));
  const missing = new Map<string, Use>();
  for (const u of uses) if (!existing.has(u.norm) && !missing.has(u.norm)) missing.set(u.norm, u);
  const toCreate = [...missing.values()].map((u) => ({ phrase: u.phrase, norm: u.norm, source: "work", niche: (u.niche && u.niche !== "blog" ? u.niche : u.kind === "blog" ? "" : guessNiche(u.norm)).slice(0, 16) }));
  for (let i = 0; i < toCreate.length; i += 1000) await prisma.kwKeyword.createMany({ data: toCreate.slice(i, i + 1000), skipDuplicates: true });
  const idByNorm = toCreate.length ? new Map((await prisma.kwKeyword.findMany({ select: { id: true, norm: true } })).map((k) => [k.norm, k.id])) : existing;

  const data = uses.flatMap((u) => {
    const keywordId = idByNorm.get(u.norm);
    if (!keywordId) return [];
    return [{
      keywordId, source: u.source, refId: u.refId, teamId: u.teamId, team: (teamName.get(u.teamId) ?? "").slice(0, 40), site: (siteName.get(u.siteId) ?? "").slice(0, 190),
      domain: hostOf(u.url).slice(0, 190), url: u.url.slice(0, 1000), title: u.title.slice(0, 300), topic: u.topic.slice(0, 300), kind: u.kind, publishedAt: u.publishedAt,
    }];
  });
  await prisma.kwUse.deleteMany({});
  for (let i = 0; i < data.length; i += 1000) await prisma.kwUse.createMany({ data: data.slice(i, i + 1000), skipDuplicates: true });

  await prisma.$executeRaw`UPDATE KwKeyword SET workArticles = 0, workSites = 0, workKinds = '', workTeams = '', workFirstAt = NULL, workLastAt = NULL WHERE workArticles > 0`;
  await prisma.$executeRaw`
    UPDATE KwKeyword k
    JOIN (
      SELECT keywordId, COUNT(*) AS n, COUNT(DISTINCT domain) AS s, MIN(publishedAt) AS f, MAX(publishedAt) AS l,
             GROUP_CONCAT(DISTINCT kind ORDER BY kind SEPARATOR ',') AS kinds, GROUP_CONCAT(DISTINCT team ORDER BY team SEPARATOR ',') AS teams
      FROM KwUse GROUP BY keywordId
    ) u ON u.keywordId = k.id
    SET k.workArticles = u.n, k.workSites = u.s, k.workKinds = LEFT(u.kinds, 32), k.workTeams = LEFT(u.teams, 64), k.workFirstAt = u.f, k.workLastAt = u.l`;
  await refreshDemandAndPositions();
  return { uses: data.length, keywords: new Set(data.map((d) => d.keywordId)).size, created: toCreate.length };
}
