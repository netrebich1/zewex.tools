import type { CurrentUser } from "@/lib/auth";
import { tagCounts, visibleScSites, type ScSiteRef } from "./access";
import { parseScRange, scRangeParams, type ScRange } from "./period";

/** Общее для экранов Search Console: видимые сайты, период, фильтр по метке/стране, ссылки с сохранением периода. */
export type Params = Record<string, string | string[] | undefined>;
export const one = (params: Params, k: string) => (Array.isArray(params[k]) ? (params[k] as string[])[0] : (params[k] as string | undefined));

export type ScCtx = {
  sites: ScSiteRef[];
  tags: Array<{ tag: string; count: number }>;
  range: ScRange;
  tag: string | undefined;
  country: string | undefined;
  list: ScSiteRef[];
  ids: string[];
  qs: string;
  link: (path: string, extra?: Record<string, string | undefined>) => string;
};

export async function scContext(me: CurrentUser, params: Params): Promise<ScCtx> {
  const sites = await visibleScSites(me);
  const range = parseScRange(params);
  const tags = tagCounts(sites);
  const tag = one(params, "tag") || undefined;
  const country = one(params, "country")?.toUpperCase() || undefined;
  const list = sites.filter((s) => (!tag || s.tags.includes(tag)) && (!country || s.countries.includes(country)));
  const base = { ...scRangeParams(range), ...(tag ? { tag } : {}), ...(country ? { country } : {}) };
  const qs = new URLSearchParams(base).toString();
  const link = (path: string, extra: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams(Object.entries({ ...base, ...extra }).filter(([, v]) => v) as [string, string][]).toString();
    return q ? `${path}?${q}` : path;
  };
  return { sites, tags, range, tag, country, list, ids: list.map((s) => s.id), qs, link };
}

export const prevLabel = (r: ScRange) => (r.compare === "year" ? "прошлый год" : "прошлый период");
