/**
 * Fashion генератор: настройки сайта (таблица FashionSite) — рубрики WordPress и раскладка «тип статьи → рубрика»,
 * список адресов записей сайта (для уникальности адресов и перелинковки), признак «тема сама строит оглавление».
 * Рубрики только читаются: новых рубрик генератор не создаёт. Раскладку при первом чтении предлагает код (по названию и адресу
 * рубрики), владелец правит её на странице сайта в генераторе; после ручной правки автоподбор её не трогает.
 * Типы статей: outfits, outfits:outer (верхняя одежда — если у сайта есть такая рубрика), hairstyles, haircuts, hair-color, nails.
 */
import { Prisma, type FashionSite } from "@prisma/client";
import { prisma } from "@/lib/db";
import { fetchCategories, type WpCategory } from "@/lib/articles/wp/categories";
import { listAllPosts, type WpCreds } from "@/lib/pins/wp/client";
import { decryptSecret } from "@/lib/crypto";

export type CatMap = Record<string, number>;
export type SiteUrl = { id: number; url: string; slug: string; title: string };

export const ART_TYPES: Array<{ key: string; label: string; hint: string }> = [
  { key: "outfits", label: "Одежда (образы)", hint: "все статьи про одежду, для которых нет более узкой рубрики" },
  { key: "outfits:outer", label: "Одежда: верхняя", hint: "темы про пальто, куртки, тренчи, пуховики" },
  { key: "hairstyles", label: "Причёски", hint: "" },
  { key: "haircuts", label: "Стрижки", hint: "" },
  { key: "hair-color", label: "Окрашивание", hint: "" },
  { key: "nails", label: "Ногти", hint: "" },
];

/** По каким словам в названии или адресе рубрики узнаём тип (первый список — точное попадание, второй — запасное). */
const HINTS: Record<string, RegExp[]> = {
  nails: [/манік|нігт|ногт|маник|нейл|nail|manik|nihti|nogti/],
  "hair-color": [/колір волос|кольор\S* волос|відтінк\S* волос|фарбуван|окрашив|цвет волос|hair.?colou?r|kolir|farbuvan|okrash/],
  haircuts: [/стрижк|haircut|stryzhk|strizhk/],
  hairstyles: [/зачіск|укладк|причес|причёс|hairstyle|zachisk|ukladk|prichesk/, /волосс|волос|hair|volos/],
  "outfits:outer": [/верхн|outerwear|аутервір|пальт|куртк|verkhn|palt|kurtk/],
  outfits: [/образ|аутфіт|outfit|луки|що вдягнути|капсул/, /одяг|одеж|гардероб|odiah|odezhd|garderob/, /мод|стил|fashion|style|moda|styl/],
};
const OUTER_RE = /\b(coats?|jackets?|trench|puffer|parka|peacoat|raincoat|windbreaker|shacket|outerwear|bomber|anorak)\b/i;

/** Узкий тип статьи по теме: верхняя одежда. */
export const artType = (vertical: string, core: string): string => (vertical === "outfits" && OUTER_RE.test(core) ? "outfits:outer" : vertical);

export const readCats = (v: Prisma.JsonValue | null | undefined): WpCategory[] =>
  (Array.isArray(v) ? (v as unknown as WpCategory[]) : []).filter((c) => c && Number.isFinite(Number(c.id)) && typeof c.name === "string").map((c) => ({ id: Number(c.id), name: String(c.name), slug: String(c.slug ?? ""), parent: Number(c.parent) || 0 }));
export const readCatMap = (v: Prisma.JsonValue | null | undefined): CatMap => {
  const out: CatMap = {};
  if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, id] of Object.entries(v as Record<string, unknown>)) if (Number.isInteger(Number(id)) && Number(id) > 0) out[k] = Number(id);
  return out;
};
export const readUrls = (v: Prisma.JsonValue | null | undefined): SiteUrl[] => (Array.isArray(v) ? (v as unknown as SiteUrl[]) : []).filter((u) => u && typeof u.url === "string");

/** Раскладка по названиям рубрик. Рубрика «Без рубрики» (uncategorized) не предлагается. */
export function autoCatMap(cats: WpCategory[]): CatMap {
  const list = cats.filter((c) => !/^(uncategorized|bez-rubryky|bez-rubriki|без рубрики)$/i.test(c.slug) && !/^(без рубрики|uncategorized)$/i.test(c.name));
  const text = (c: WpCategory) => `${c.name} ${c.slug}`.toLowerCase();
  // рубрики про уход («Догляд за одягом», «Догляд за нігтями») — не про подборки; из подходящих берём самую общую (с самым коротким названием)
  const find = (re: RegExp, skip: Set<number>) => list.filter((c) => !skip.has(c.id) && !/догляд|уход|care/.test(text(c)) && re.test(text(c))).sort((x, y) => x.name.length - y.name.length)[0];
  const map: CatMap = {};
  const taken = new Set<number>();
  // сначала точные попадания узких типов, потом запасные слова — чтобы «Колір волосся» не ушла причёскам, а «Верхній одяг» — всей одежде
  for (const type of ["nails", "hair-color", "haircuts", "outfits:outer", "hairstyles", "outfits"]) {
    const hit = find(HINTS[type][0], taken);
    if (hit) { map[type] = hit.id; taken.add(hit.id); }
  }
  for (const type of ["hairstyles", "outfits"]) {
    if (map[type]) continue;
    for (const re of HINTS[type].slice(1)) { const hit = find(re, taken); if (hit) { map[type] = hit.id; taken.add(hit.id); break; } }
  }
  // чего у сайта нет — в ближайшую по смыслу рубрику
  if (!map.haircuts && map.hairstyles) map.haircuts = map.hairstyles;
  if (!map.hairstyles && map.haircuts) map.hairstyles = map.haircuts;
  if (!map["hair-color"] && (map.hairstyles || map.haircuts)) map["hair-color"] = map.hairstyles || map.haircuts;
  // одежде без узнаваемой рубрики — основная рубрика сайта (id 1, WordPress кладёт в неё записи по умолчанию), если она не занята другим типом
  const main = list.find((c) => c.id === 1 && !taken.has(1));
  if (!map.outfits && main && list.length <= 12) map.outfits = main.id;
  return map;
}

export async function siteCreds(siteId: string): Promise<WpCreds> {
  const a = await prisma.siteAccess.findUnique({ where: { id: siteId }, select: { name: true, baseUrl: true, username: true, appPasswordEnc: true } });
  if (!a) throw new Error("Сайт не найден в разделе «Сайты».");
  if (!a.username || !a.appPasswordEnc) throw new Error(`У сайта «${a.name}» не заполнены логин и Application Password (раздел «Сайты»).`);
  return { baseUrl: a.baseUrl, username: a.username, appPassword: decryptSecret(a.appPasswordEnc) };
}

/** Тема сайта сама строит оглавление и нумерует заголовки (сайты сети на Jannah с нашим engine.php): признак — «zx-h2n» в странице записи. */
async function detectThemeToc(postUrl: string): Promise<boolean | null> {
  try {
    const res = await fetch(postUrl, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (ZewexFashion)" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const html = await res.text();
    return /class="zx-h2n"|class="zx-toc /.test(html);
  } catch {
    return null;
  }
}

/**
 * Читает с сайта рубрики и адреса записей, сохраняет в FashionSite. Раскладка рубрик пересобирается, только если её не правили руками;
 * строки раскладки, чьих рубрик на сайте больше нет, убираются в любом случае. На сайте ничего не меняется.
 */
export async function refreshSite(siteId: string): Promise<FashionSite> {
  const creds = await siteCreds(siteId);
  const row = await prisma.fashionSite.findUnique({ where: { siteId } });
  let cats: WpCategory[] = [], catsError: string | null = null;
  try {
    cats = await fetchCategories(creds, { signal: AbortSignal.timeout(40_000) });
  } catch (e) {
    catsError = (e instanceof Error ? e.message : String(e)).slice(0, 480);
  }
  let urls: SiteUrl[] | null = null;
  try {
    const posts = await listAllPosts(creds, { limit: 3000, pauseMs: 150 }, { timeoutMs: 30_000 });
    urls = posts.map((p) => ({ id: p.id, url: p.url, slug: slugOfUrl(p.url), title: p.title.slice(0, 200) }));
  } catch {
    urls = null;
  }
  const ids = new Set(cats.map((c) => c.id));
  const prev = readCatMap(row?.catMap);
  const kept: CatMap = Object.fromEntries(Object.entries(prev).filter(([, id]) => ids.has(id)));
  const catMap = catsError ? prev : row?.mapManual ? kept : { ...autoCatMap(cats) };
  const toc = urls?.length ? await detectThemeToc(urls[0].url) : null;
  const data = {
    ...(catsError ? { catsError } : { categories: cats as unknown as Prisma.InputJsonValue, catsAt: new Date(), catsError: null, catMap: catMap as unknown as Prisma.InputJsonValue }),
    ...(urls ? { urls: urls as unknown as Prisma.InputJsonValue, urlsAt: new Date() } : {}),
    ...(toc != null ? { themeToc: toc } : {}),
  };
  return prisma.fashionSite.upsert({ where: { siteId }, update: data, create: { siteId, ...data } });
}

/** Настройки сайта; при первом обращении читает рубрики с сайта (ошибка чтения не мешает работе — раскладка останется пустой). */
export async function ensureSite(siteId: string): Promise<FashionSite | null> {
  const row = await prisma.fashionSite.findUnique({ where: { siteId } });
  if (row) return row;
  return refreshSite(siteId).catch(() => null);
}

export async function saveCatMap(siteId: string, map: CatMap, themeToc: boolean): Promise<void> {
  const row = await prisma.fashionSite.findUnique({ where: { siteId }, select: { categories: true } });
  const ids = new Set(readCats(row?.categories).map((c) => c.id));
  const clean: CatMap = Object.fromEntries(Object.entries(map).filter(([k, id]) => ART_TYPES.some((t) => t.key === k) && ids.has(id)));
  await prisma.fashionSite.upsert({ where: { siteId }, update: { catMap: clean, mapManual: true, themeToc }, create: { siteId, catMap: clean, mapManual: true, themeToc } });
}

/** Рубрика для статьи: узкий тип → тип тематики → нет (WordPress поставит рубрику по умолчанию). */
export function categoryFor(site: Pick<FashionSite, "categories" | "catMap"> | null, vertical: string, core: string): { id: number; name: string } | null {
  if (!site) return null;
  const cats = readCats(site.categories), map = readCatMap(site.catMap);
  for (const key of [artType(vertical, core), vertical]) {
    const c = cats.find((x) => x.id === map[key]);
    if (c) return { id: c.id, name: c.name };
  }
  return null;
}

export const slugOfUrl = (url: string): string => {
  try { return decodeURIComponent(new URL(url).pathname.replace(/\/+$/, "").split("/").pop() ?? "").toLowerCase(); } catch { return ""; }
};
