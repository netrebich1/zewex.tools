import { prisma } from "@/lib/db";

/**
 * Позиции глазами аккаунтов-наблюдателей (KwPosCheck / KwPosPin, съём через Dolphin ночью).
 * Один ключ за заход проверяют несколько аккаунтов. «Место» пары ключ+сайт = место у большинства аккаунтов:
 * места сортируются (где сайта нет — бесконечность) и берётся среднее по порядку; при 3 аккаунтах сайт должен стоять у двух.
 * Рядом показываются места у каждого аккаунта и лучшее из них.
 */

export type ObsRound = { round: string; observers: string[]; keys: number; checks: number; from: Date; to: Date };

export type ObsPair = {
  keywordId: string; phrase: string; demand: number | null; niche: string;
  domain: string; team: string;
  /** Место у каждого наблюдателя: число — стоит, null — проверял, сайта нет; ключа нет в объекте — не проверял */
  places: Record<string, number | null>;
  checked: number; found: number; inTop10: number;
  /** Место у большинства и лучшее из всех */
  place: number | null; best: number | null;
  prevPlace: number | null; hasPrev: boolean;
  link: string | null; pinId: string | null; pinCreated: Date | null;
  /** Сайт писал статью под этот ключ; страница в выдаче — та самая статья */
  written: boolean; ownArticle: boolean;
  shots: Array<{ observer: string; path: string }>;
};

export type ObsSite = {
  domain: string; team: string; written: number; writtenChecked: number;
  top1: number; top3: number; top10: number; top20: number;
  /** В топ-10 хотя бы у одного аккаунта; в топ-10 у большинства по ключам, под которые сайт писал */
  any10: number; own10: number;
  up: number; down: number; same: number; entered: number; dropped: number;
};

export type ObsReport = {
  round: string; prevRound: string | null; observers: string[];
  keysChecked: number; keysAll: number; keysWithUs: number; keysTop10: number;
  serp: { checks: number; pins: number; ads: number; video: number; story: number; noLink: number };
  pairs: ObsPair[]; sites: ObsSite[];
};

const num = (v: bigint | number | null) => (v == null ? 0 : Number(v));
const normUrl = (u: string | null | undefined) => (u ?? "").toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");

export async function obsRounds(): Promise<ObsRound[]> {
  const rows = await prisma.$queryRaw<Array<{ round: string; observer: string; n: bigint; a: Date; b: Date }>>`
    SELECT round, observer, COUNT(*) AS n, MIN(takenAt) AS a, MAX(takenAt) AS b FROM KwPosCheck GROUP BY round, observer ORDER BY round DESC, observer ASC`;
  const keys = await prisma.$queryRaw<Array<{ round: string; n: bigint }>>`SELECT round, COUNT(DISTINCT keywordId) AS n FROM KwPosCheck GROUP BY round`;
  const km = new Map(keys.map((k) => [k.round, num(k.n)]));
  const out = new Map<string, ObsRound>();
  for (const r of rows) {
    const o = out.get(r.round) ?? { round: r.round, observers: [], keys: km.get(r.round) ?? 0, checks: 0, from: r.a, to: r.b };
    o.observers.push(r.observer); o.checks += num(r.n);
    if (r.a < o.from) o.from = r.a;
    if (r.b > o.to) o.to = r.b;
    out.set(r.round, o);
  }
  return [...out.values()];
}

type Cell = { pos: number; link: string | null; pinId: string | null; created: Date | null };

/** Места наших сайтов за один заход: ключ → сайт → наблюдатель → лучший пин. */
async function loadRound(round: string) {
  const [checks, pins] = await Promise.all([
    prisma.kwPosCheck.findMany({ where: { round }, select: { keywordId: true, observer: true, shot: true } }),
    prisma.$queryRaw<Array<{ keywordId: string; observer: string; domain: string; position: number; link: string | null; pinId: string | null; createdAt: Date | null }>>`
      SELECT c.keywordId, c.observer, p.domain, p.position, p.link, p.pinId, p.createdAt
      FROM KwPosCheck c JOIN KwPosPin p ON p.checkId = c.id
      WHERE c.round = ${round} AND p.ours = 1
      ORDER BY p.position ASC`,
  ]);
  const checked = new Map<string, Map<string, string | null>>();
  for (const c of checks) { const m = checked.get(c.keywordId) ?? new Map(); m.set(c.observer, c.shot); checked.set(c.keywordId, m); }
  const cells = new Map<string, Map<string, Cell>>();
  for (const p of pins) {
    const key = `${p.keywordId}|${p.domain}`;
    const m = cells.get(key) ?? new Map<string, Cell>();
    if (!m.has(p.observer)) m.set(p.observer, { pos: Number(p.position), link: p.link, pinId: p.pinId, created: p.createdAt });
    cells.set(key, m);
  }
  return { checked, cells };
}

/** Место у большинства: сайта нет — бесконечность; берётся элемент с номером ⌊n/2⌋ по возрастанию. */
function consensus(observers: string[], m: Map<string, Cell> | undefined): number | null {
  if (!observers.length) return null;
  const arr = observers.map((o) => m?.get(o)?.pos ?? Infinity).sort((a, b) => a - b);
  const v = arr[Math.floor(arr.length / 2)];
  return Number.isFinite(v) ? v : null;
}

export async function obsReport(round: string, prevRound: string | null): Promise<ObsReport> {
  const [cur, prev, uses, writtenRows, serp, keysAll] = await Promise.all([
    loadRound(round),
    prevRound ? loadRound(prevRound) : Promise.resolve(null),
    prisma.$queryRaw<Array<{ domain: string; keywordId: string; team: string; url: string | null }>>`
      SELECT u.domain, u.keywordId, u.team, u.url FROM KwUse u JOIN (SELECT DISTINCT keywordId FROM KwPosCheck WHERE round = ${round}) c ON c.keywordId = u.keywordId`,
    prisma.$queryRaw<Array<{ domain: string; team: string; n: bigint }>>`SELECT domain, MAX(team) AS team, COUNT(DISTINCT keywordId) AS n FROM KwUse GROUP BY domain`,
    prisma.$queryRaw<Array<{ n: bigint; pins: bigint | null; ads: bigint | null; video: bigint | null; story: bigint | null; noLink: bigint | null }>>`
      SELECT COUNT(*) AS n, SUM(total) AS pins, SUM(ads) AS ads, SUM(video) AS video, SUM(story) AS story, SUM(noLink) AS noLink FROM KwPosCheck WHERE round = ${round}`,
    prisma.kwKeyword.count({ where: { workArticles: { gt: 0 }, demand: { gt: 0 } } }),
  ]);
  const useMap = new Map<string, string[]>();
  const teamOf = new Map<string, string>();
  for (const w of writtenRows) teamOf.set(w.domain, w.team);
  for (const u of uses) { const k = `${u.keywordId}|${u.domain}`; const a = useMap.get(k) ?? []; a.push(normUrl(u.url)); useMap.set(k, a); }

  const pairKeys = new Set<string>(cur.cells.keys());
  if (prev) for (const k of prev.cells.keys()) if (cur.checked.has(k.split("|")[0])) pairKeys.add(k);
  const kwIds = [...new Set([...pairKeys].map((k) => k.split("|")[0]))];
  const kws = new Map<string, { phrase: string; demand: number | null; niche: string }>();
  for (let i = 0; i < kwIds.length; i += 2000) {
    for (const k of await prisma.kwKeyword.findMany({ where: { id: { in: kwIds.slice(i, i + 2000) } }, select: { id: true, phrase: true, demand: true, niche: true } })) kws.set(k.id, k);
  }

  const pairs: ObsPair[] = [];
  for (const key of pairKeys) {
    const [keywordId, domain] = key.split("|");
    const kw = kws.get(keywordId);
    const obs = cur.checked.get(keywordId);
    if (!kw || !obs) continue;
    const observers = [...obs.keys()].sort();
    const m = cur.cells.get(key);
    const places: Record<string, number | null> = {};
    for (const o of observers) places[o] = m?.get(o)?.pos ?? null;
    const vals = observers.map((o) => m?.get(o)).filter((c): c is Cell => !!c).sort((a, b) => a.pos - b.pos);
    const prevObs = prev?.checked.get(keywordId);
    const prevPlace = prevObs ? consensus([...prevObs.keys()], prev!.cells.get(key)) : null;
    const place = consensus(observers, m);
    if (place == null && prevPlace == null && !vals.length) continue;
    const urls = useMap.get(key);
    pairs.push({
      keywordId, phrase: kw.phrase, demand: kw.demand, niche: kw.niche, domain, team: teamOf.get(domain) ?? "", places,
      checked: observers.length, found: vals.length, inTop10: vals.filter((c) => c.pos <= 10).length,
      place, best: vals[0]?.pos ?? null, prevPlace, hasPrev: !!prevObs,
      link: vals[0]?.link ?? null, pinId: vals[0]?.pinId ?? null, pinCreated: vals[0]?.created ?? null,
      written: !!urls, ownArticle: !!urls && !!vals[0]?.link && urls.includes(normUrl(vals[0].link)),
      shots: observers.filter((o) => m?.has(o) && obs.get(o)).map((o) => ({ observer: o, path: obs.get(o)! })),
    });
  }
  const rank = (p: ObsPair) => p.place ?? (p.best != null ? 100 + p.best : 1000);
  pairs.sort((a, b) => rank(a) - rank(b) || (b.demand ?? 0) - (a.demand ?? 0));

  const sites = new Map<string, ObsSite>();
  const site = (domain: string) => {
    let s = sites.get(domain);
    if (!s) { s = { domain, team: teamOf.get(domain) ?? "", written: 0, writtenChecked: 0, top1: 0, top3: 0, top10: 0, top20: 0, any10: 0, own10: 0, up: 0, down: 0, same: 0, entered: 0, dropped: 0 }; sites.set(domain, s); }
    return s;
  };
  for (const w of writtenRows) site(w.domain).written = num(w.n);
  const seen = new Set<string>();
  for (const u of uses) { const k = `${u.keywordId}|${u.domain}`; if (!seen.has(k)) { seen.add(k); site(u.domain).writtenChecked++; } }
  for (const p of pairs) {
    const s = site(p.domain);
    if (p.place != null) {
      if (p.place === 1) s.top1++;
      if (p.place <= 3) s.top3++;
      if (p.place <= 10) { s.top10++; if (p.written) s.own10++; }
      if (p.place <= 20) s.top20++;
    }
    if (p.best != null && p.best <= 10) s.any10++;
    if (p.hasPrev) {
      const a = p.place != null && p.place <= 20 ? p.place : null, b = p.prevPlace != null && p.prevPlace <= 20 ? p.prevPlace : null;
      if (a != null && b == null) s.entered++; else if (a == null && b != null) s.dropped++;
      else if (a != null && b != null) { if (a < b) s.up++; else if (a > b) s.down++; else s.same++; }
    }
  }
  const observers = [...new Set([...cur.checked.values()].flatMap((m) => [...m.keys()]))].sort();
  const withUs = new Set(pairs.filter((p) => p.found > 0).map((p) => p.keywordId));
  const top10 = new Set(pairs.filter((p) => p.place != null && p.place <= 10).map((p) => p.keywordId));
  const z = serp[0];
  return {
    round, prevRound, observers, keysChecked: cur.checked.size, keysAll, keysWithUs: withUs.size, keysTop10: top10.size,
    serp: { checks: num(z?.n ?? 0), pins: num(z?.pins ?? 0), ads: num(z?.ads ?? 0), video: num(z?.video ?? 0), story: num(z?.story ?? 0), noLink: num(z?.noLink ?? 0) },
    pairs, sites: [...sites.values()].sort((a, b) => b.top10 - a.top10 || b.any10 - a.any10 || b.writtenChecked - a.writtenChecked),
  };
}
