import net from "node:net";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { strList } from "./access";
import { siteOrigin } from "./api";

/**
 * Возраст сайта: когда зарегистрирован домен (WHOIS для .ua, RDAP для остальных, запасной — WHOIS зоны),
 * когда вышла первая статья (WordPress REST, самая ранняя запись) и первый день с показами в Search Console (из ScDaily).
 * По дате домена сайту один раз ставится метка «домен ноя 2026»: её видно в фильтрах, снятая вручную не возвращается.
 */

const TIMEOUT_MS = 15_000;
const RETRY_H = 12;
const RECHECK_DAYS = 7;
const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const TAG_RE = /^домен [а-я]{3} \d{4}$/;
export const isDomainTag = (t: string) => TAG_RE.test(t);

/** Метка месяца регистрации (по Киеву): «домен ноя 2026». */
export function domainTag(d: Date): string {
  const [y, m] = d.toLocaleDateString("sv-SE", { timeZone: "Europe/Kyiv" }).split("-");
  return `домен ${MONTHS[Number(m) - 1]} ${y}`;
}

const SECOND_LEVEL = new Set(["com", "net", "org", "co", "in", "biz", "info", "edu", "gov", "ac", "kiev", "kyiv", "lviv", "lv", "od", "odessa", "odesa", "dp", "dnipro", "kh", "kharkiv", "zp", "pp"]);
/** Домен, который регистрируют: blog.site.com.ua → site.com.ua. */
export function registrable(host: string): string {
  const p = host.toLowerCase().replace(/\.$/, "").split(".");
  if (p.length <= 2) return p.join(".");
  return p.slice(p[p.length - 1].length === 2 && SECOND_LEVEL.has(p[p.length - 2]) ? -3 : -2).join(".");
}

export function parseWhoisDate(s: string): Date | null {
  let v = s.trim().replace(/^(\d{4})[./](\d{2})[./](\d{2})/, "$1-$2-$3").replace(/^(\d{2})\.(\d{2})\.(\d{4})/, "$3-$2-$1");
  v = v.replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2").replace(/([+-]\d{2})$/, (m, z, i) => (i > 10 ? `${z}:00` : m));
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1985 || d.getTime() > Date.now() + 86_400_000 ? null : d;
}

function whois(server: string, query: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let out = "";
    const s = net.connect({ host: server, port: 43 }, () => s.write(`${query}\r\n`));
    s.setTimeout(TIMEOUT_MS, () => s.destroy(new Error(`${server}: нет ответа`)));
    s.on("data", (b) => { out += b.toString("utf8"); });
    s.on("error", reject);
    s.on("close", () => resolve(out));
  });
}

async function whoisDate(domain: string): Promise<Date | null> {
  const tld = domain.split(".").pop()!;
  const server = tld === "ua" ? "whois.ua" : /^whois:\s*(\S+)/im.exec(await whois("whois.iana.org", tld))?.[1];
  if (!server) return null;
  // Первая дата в ответе — самого домена (дальше идут контакты).
  const m = /^\s*(?:creation date|created on|created|registered on|registered|registration time|domain registration date)\s*:\s*(.+)$/im.exec(await whois(server, domain));
  return m ? parseWhoisDate(m[1]) : null;
}

async function getJson(url: string, accept: string): Promise<unknown> {
  const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow", headers: { Accept: accept, "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" } });
  if (!r.ok) {
    await r.body?.cancel().catch(() => {});
    throw new Error(`${new URL(url).hostname} ответил ${r.status}`);
  }
  return r.json();
}

export async function domainCreated(host: string): Promise<Date | null> {
  const domain = registrable(host);
  if (!domain.endsWith(".ua")) {
    try {
      const j = (await getJson(`https://rdap.org/domain/${domain}`, "application/rdap+json, application/json")) as { events?: Array<{ eventAction?: string; eventDate?: string }> };
      const e = j.events?.find((x) => x.eventAction === "registration")?.eventDate;
      const d = e ? parseWhoisDate(e) : null;
      if (d) return d;
    } catch {
      /* у зоны нет RDAP — ниже WHOIS */
    }
  }
  return whoisDate(domain);
}

/** Самая ранняя опубликованная запись WordPress. */
export async function firstPost(siteUrl: string): Promise<{ at: Date; url: string } | null> {
  const list = (await getJson(`${siteOrigin(siteUrl)}/wp-json/wp/v2/posts?per_page=1&orderby=date&order=asc&_fields=date_gmt,link`, "application/json")) as Array<{ date_gmt?: string; link?: string }>;
  const p = Array.isArray(list) ? list[0] : null;
  const at = p?.date_gmt ? new Date(`${p.date_gmt}Z`) : null;
  return at && !Number.isNaN(at.getTime()) ? { at, url: p?.link ?? "" } : null;
}

/** Плановый сбор: новые сайты сразу, без ответа — раз в 12 ч, первая статья сверяется раз в неделю. */
export async function refreshSiteDates(): Promise<{ done: number; failed: string[] }> {
  const retry = new Date(Date.now() - RETRY_H * 3600_000);
  const old = new Date(Date.now() - RECHECK_DAYS * 86_400_000);
  const sites = await prisma.scSite.findMany({
    where: { enabled: true, removed: false, OR: [{ datesCheckedAt: null }, { datesCheckedAt: { lt: old } }, { datesCheckedAt: { lt: retry }, OR: [{ domainCreatedAt: null }, { firstPostAt: null }] }] },
    select: { id: true, host: true, siteUrl: true, domainCreatedAt: true, firstPostAt: true },
  });
  const failed: string[] = [];
  const one = async (s: (typeof sites)[number]) => {
    const err = (what: string) => (e: unknown) => { failed.push(`${s.host} ${what}: ${e instanceof Error ? e.message : String(e)}`); return null; };
    const [domain, post] = await Promise.all([s.domainCreatedAt ? null : domainCreated(s.host).catch(err("домен")), firstPost(s.siteUrl).catch(err("первая статья"))]);
    const data: Prisma.ScSiteUpdateInput = { datesCheckedAt: new Date() };
    // Самая ранняя из увиденных: если первую статью потом удалят, дата останется.
    if (post && (!s.firstPostAt || post.at < s.firstPostAt)) Object.assign(data, { firstPostAt: post.at, firstPostUrl: post.url.slice(0, 1000) });
    if (domain) {
      data.domainCreatedAt = domain;
      const cur = await prisma.scSite.findUnique({ where: { id: s.id }, select: { tags: true } });
      data.tags = [...strList(cur?.tags).filter((t) => !isDomainTag(t)), domainTag(domain)];
    }
    await prisma.scSite.update({ where: { id: s.id }, data });
  };
  for (let i = 0; i < sites.length; i += 4) await Promise.all(sites.slice(i, i + 4).map((s) => one(s).catch((e) => { failed.push(`${s.host}: ${e instanceof Error ? e.message : String(e)}`); })));
  return { done: sites.length, failed };
}

/* ---------- Для экранов ---------- */

export type ScSiteDates = { domain: string | null; post: string | null; postUrl: string | null; sc: string | null; /** Google хранит 16 месяцев: сайт мог появиться раньше */ scLimit: boolean };

export async function siteDates(ids: string[]): Promise<Map<string, ScSiteDates>> {
  if (!ids.length) return new Map();
  const [sites, first] = await Promise.all([
    prisma.scSite.findMany({ where: { id: { in: ids } }, select: { id: true, createdAt: true, domainCreatedAt: true, firstPostAt: true, firstPostUrl: true } }),
    prisma.$queryRaw<Array<{ siteId: string; d: Date }>>(Prisma.sql`SELECT siteId, MIN(date) d FROM ScDaily WHERE siteId IN (${Prisma.join(ids)}) AND impressions > 0 GROUP BY siteId`),
  ]);
  const fm = new Map(first.map((x) => [x.siteId, new Date(x.d)]));
  return new Map(sites.map((s) => {
    const sc = fm.get(s.id) ?? null;
    return [s.id, { domain: s.domainCreatedAt?.toISOString() ?? null, post: s.firstPostAt?.toISOString() ?? null, postUrl: s.firstPostUrl, sc: sc?.toISOString() ?? null, scLimit: !!sc && sc.getTime() < s.createdAt.getTime() - 480 * 86_400_000 }];
  }));
}
