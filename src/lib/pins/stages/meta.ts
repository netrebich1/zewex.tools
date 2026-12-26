import { safeFetch } from "@/lib/pins/fetch";
import { analyzeHtml, type PageStructure } from "@/lib/pins/articleAnalyzer";

/**
 * Title / H1 / число контентных фото и H2-секций с фото (порт edge-функции bulk-extract-meta).
 * Чистые функции над HTML; сеть — только через safeFetch.
 */

export type PageMeta = {
  title: string;
  h1: string;
  imageCount: number;
  sectionImageCount: number;
  lang?: string;
  ogImage?: string;
  /** Устройство статьи (разделы, списки, schema.org) — для типа статьи, когда её нет в нашем блоге. */
  structure?: PageStructure;
  error?: string;
};

const CONCURRENCY = 6;
const TIMEOUT_MS = 20_000;
const MAX_HTML_BYTES = 6 * 1024 * 1024;
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

/** Раскодирует частые HTML-сущности. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#8217;|&rsquo;/gi, "’")
    .replace(/&#8211;|&ndash;/gi, "–")
    .trim();
}

/** Убирает теги и схлопывает пробелы. */
export function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
}

const SRC_ATTRS = [
  /\bdata-lazy-src\s*=\s*["']([^"']+)["']/i,
  /\bdata-src\s*=\s*["']([^"']+)["']/i,
  /\bdata-original\s*=\s*["']([^"']+)["']/i,
  /\bdata-srcset\s*=\s*["']([^"']+)["']/i,
  /\bsrcset\s*=\s*["']([^"']+)["']/i,
  /\ssrc\s*=\s*["']([^"']+)["']/i,
];

/** Реальный URL картинки из тега: lazy-атрибуты важнее плейсхолдера в src. */
export function imgSrc(tag: string): string {
  for (const re of SRC_ATTRS) {
    const v = tag.match(re)?.[1]?.trim();
    if (!v) continue;
    const first = v.split(",")[0].trim().split(/\s+/)[0];
    if (first && !/^data:/i.test(first)) return first;
  }
  return "";
}

/** Контентное фото: не иконка/лого/плейсхолдер, растровый формат или аплоад WP. */
export function isContentImg(tag: string): boolean {
  const src = imgSrc(tag);
  if (!src || /^data:/i.test(src)) return false;
  if (/(sprite|icon|logo|avatar|emoji|pixel|placeholder|blank|1x1)/i.test(src)) return false;
  // Товарные блоки (AffiAI, картинки Amazon) — не фото статьи: иначе число идей на пине завышается в 3–4 раза.
  if (/(plugins\/affiai|media-amazon\.com|ssl-images-amazon\.com)/i.test(src)) return false;
  return /\.(jpe?g|png|webp|avif)(\?|$)/i.test(src) || /wp-content\/uploads/i.test(src);
}

/** Ключ дедупликации: без query и без размерного суффикса WP (-1024x572). */
export function imageKey(src: string): string {
  return src.split("?")[0].replace(/-\d{2,4}x\d{2,4}(?=\.\w+$)/i, "");
}

function countIn(clean: string): { imageCount: number; sectionImageCount: number } {
  const imgTags = clean.match(/<img\b[^>]*>/gi) || [];
  const seen = new Set<string>();
  let imageCount = 0;
  for (const tag of imgTags) {
    if (!isContentImg(tag)) continue;
    const key = imageKey(imgSrc(tag));
    if (seen.has(key)) continue;
    seen.add(key);
    imageCount++;
  }
  // Секции только по H2: считаем те, где есть хотя бы одно контентное фото
  const headingRe = /<h2\b[^>]*>/gi;
  const positions: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = headingRe.exec(clean)) !== null) positions.push(m.index);
  let sectionImageCount = 0;
  for (let i = 0; i < positions.length; i++) {
    const block = clean.slice(positions[i], i + 1 < positions.length ? positions[i + 1] : clean.length);
    const tags = block.match(/<img\b[^>]*>/gi) || [];
    if (tags.some(isContentImg)) sectionImageCount++;
  }
  // Наши статьи-подборки размечают каждую идею как <h2 id="outfit-N">: это точное число идей. Счёт «разделы с фото»
  // захватывал лишние 1–2 блока (итог статьи, «Read Next» с картинками) — на пине стояло 29 при заголовке «27 …».
  const ideas = new Set((clean.match(/<h2\b[^>]*\bid\s*=\s*\\?["']outfit-\d+/gi) || []).map((t) => t.match(/outfit-(\d+)/i)?.[1])).size;
  if (ideas >= 3) sectionImageCount = ideas;
  return { imageCount, sectionImageCount };
}

/** Контент может быть вшит в JSON (экранированные кавычки/слэши) — считаем в обоих вариантах, берём максимум. */
export function countImages(raw: string): { imageCount: number; sectionImageCount: number } {
  const a = countIn(raw);
  const unescaped = raw
    .replace(/\\u003C/gi, "<")
    .replace(/\\u003E/gi, ">")
    .replace(/\\"/g, '"')
    .replace(/\\\//g, "/");
  const b = unescaped === raw ? a : countIn(unescaped);
  return {
    imageCount: Math.max(a.imageCount, b.imageCount),
    sectionImageCount: Math.max(a.sectionImageCount, b.sectionImageCount),
  };
}

/** Удаляет <script> и <style>. */
export function stripScripts(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "");
}

/** Значение <meta property|name="..." content="..."> в любом порядке атрибутов. */
export function metaContent(html: string, name: string): string {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const a = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]+content=["']([^"']+)["']`, "i"))?.[1];
  const b = a ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${n}["']`, "i"))?.[1];
  return decodeEntities(b ?? "");
}

/** HTML страницы до второго <h1>: всё, что ниже, — другая статья. */
export function ownArticle(clean: string): string {
  const first = clean.search(/<h1\b/i);
  if (first < 0) return clean;
  const rest = clean.slice(first + 3).search(/<h1\b/i);
  return rest < 0 ? clean : clean.slice(0, first + 3 + rest);
}

/**
 * Заголовок статьи без подписи сайта. В <title> тема дописывает «… - Povixi - Your Ultimate Guide to Trendy Haircuts
 * and Hairstyles»: по этим словам ниша всех статей сайта становилась «волосы» (povixi.com, 26.12), подпись шла и в
 * задания ИИ. Хвост после разделителя отбрасываем, пока его нет в <h1>; без <h1> оставляем первую часть.
 */
export function cleanPageTitle(title: string, h1: string): string {
  const t = (title || "").replace(/\s+/g, " ").trim();
  const parts = t.split(/\s+[-|–—·»]\s+/);
  if (parts.length < 2) return t;
  const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const h = norm(h1 || "");
  let keep = parts.length;
  while (keep > 1 && (!h || !h.includes(norm(parts[keep - 1])))) keep--;
  if (keep === parts.length) return t;
  const cut = [...t.matchAll(/\s+[-|–—·»]\s+/g)][keep - 1]?.index ?? t.length;
  const out = t.slice(0, cut).trim();
  return out.length >= 8 ? out : t;
}

/** Разбор уже загруженного HTML страницы (чистая функция, удобно для тестов). */
export function parsePageMeta(html: string): PageMeta {
  const clean = stripScripts(html);
  const titleMatch = clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitle = metaContent(clean, "og:title");
  const h1Match = clean.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const h1 = stripTags(h1Match?.[1] || "").slice(0, 300);
  const title = cleanPageTitle(stripTags(titleMatch?.[1] || ogTitle || ""), h1).slice(0, 300);
  // Тема может дорисовать под статьёй соседние записи целиком (автоподгрузка, у каждой свой <h1>): фото считаем только
  // до второго <h1>, иначе число идей на пине — сумма по 3–4 статьям (owixiwo.com, 26.12: 110–140 вместо 30).
  const { imageCount, sectionImageCount } = countImages(ownArticle(clean));
  const lang = clean.match(/<html\b[^>]*\blang\s*=\s*["']?([a-zA-Z-]{2,10})/i)?.[1]?.toLowerCase();
  const ogImage = metaContent(clean, "og:image") || metaContent(clean, "twitter:image");
  const meta: PageMeta = { title, h1, imageCount, sectionImageCount, structure: analyzeHtml(html) };
  if (lang) meta.lang = lang;
  if (ogImage) meta.ogImage = ogImage;
  if (!title && !h1) meta.error = "No title/h1 found";
  return meta;
}

async function fetchMeta(url: string, signal?: AbortSignal): Promise<PageMeta> {
  try {
    const res = await safeFetch(url, {
      timeoutMs: TIMEOUT_MS,
      maxBytes: MAX_HTML_BYTES,
      accept: "text/html,application/xhtml+xml",
      headers: { "User-Agent": BROWSER_UA },
      signal,
    });
    if (!res.ok) return { title: "", h1: "", imageCount: 0, sectionImageCount: 0, error: `HTTP ${res.status}` };
    return parsePageMeta(res.body.toString("utf8"));
  } catch (e) {
    return { title: "", h1: "", imageCount: 0, sectionImageCount: 0, error: e instanceof Error ? e.message : "fetch failed" };
  }
}

/** Загружает страницы (6 параллельно, 20 с) и возвращает мета по каждому URL; при отмене необработанные URL в карту не попадают. */
export async function extractMeta(
  urls: string[],
  opts: { signal?: AbortSignal; concurrency?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<Map<string, PageMeta>> {
  const list = Array.from(new Set(urls.map((u) => String(u || "").trim()).filter(Boolean)));
  const out = new Map<string, PageMeta>();
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? CONCURRENCY, list.length || 1));
  let cursor = 0;
  let done = 0;
  const worker = async (): Promise<void> => {
    while (cursor < list.length) {
      if (opts.signal?.aborted) return;
      const u = list[cursor++];
      out.set(u, await fetchMeta(u, opts.signal));
      done++;
      opts.onProgress?.(done, list.length);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return out;
}
