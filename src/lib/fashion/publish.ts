/**
 * Fashion генератор: выгрузка готовой статьи на сайт (WordPress). Собрана из тех же частей, что публикация «Статей» Pinterest
 * (src/lib/articles/wp/publish.ts): загрузка в медиатеку `uploadMedia` (pins/wp/client.ts), сжатие `toWpJpeg`, поиск записи по
 * адресу до создания `lookupPostSlug` и метка статьи `articleMarker` (чужая запись не трогается, дубль не создаётся),
 * `createPost` / `updatePost`, поиск уже загруженного файла `findMediaBySlug`, рубрики `fetchCategories`, те же ошибки
 * `PartialUploadError` / `MediaDownError` и те же потолки (2 загрузки одновременно, 90 с на файл).
 * Что уходит на сайт: 20 фото статьи (скачиваются с сайта-донора в память, на портале не хранятся) с alt и подписью «Джерело»,
 * обложка-коллаж из трёх фото 16:9 (миниатюра записи), запись: заголовок = H1, содержимое — `articleWpBody` (инлайн-стили).
 * По умолчанию запись создаётся ЧЕРНОВИКОМ; публикация — отдельное действие. Рубрика — только из существующих рубрик сайта.
 * Очередь: FashionArticle.pubState queued → working → draft | published | error; одна выгрузка на сайт за раз (worker/fashion.ts).
 * `uploadPreview` собирает всё, что ушло бы на сайт, без единого запроса к нему.
 * С 27.12.2026: статьи состава «q3» (data.recipe) выгружаются по своему плану (q3/upload.ts) — содержимое из блоков, ссылки на
 * соседние статьи появляются, когда цель опубликована. Отложенная публикация: у статьи с датой записи (wpDate) в будущем запись
 * создаётся со статусом «запланировано» (pubState scheduled), WordPress публикует её сам; `settleScheduled` сверяет, что запись
 * вышла (и публикует сам, если расписание сайта проспало), после чего соседние записи получают ссылки на неё.
 */
import sharp from "sharp";
import { Prisma, type FashionArticle } from "@prisma/client";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { toWpJpeg } from "@/lib/articles/storage";
import { cachedCategories, fetchCategories, type WpCategory } from "@/lib/articles/wp/categories";
import { articleMarker, createPost, fetchPostRaw, fetchPostState, findMediaBySlug, lookupPostSlug, pickFreeSlug, updatePost, type WpPostInput, type WpPostResult } from "@/lib/articles/wp/posts";
import { MEDIA_DOWN_STREAK, MediaDownError, PartialUploadError, UPLOAD_CONCURRENCY, UPLOAD_TIMEOUT_MS } from "@/lib/articles/wp/publish";
import { WpError, mapLimited, normalizeBaseUrl, safeFilename, uploadMedia, type WpCreds } from "@/lib/pins/wp/client";
import { slugify } from "@/lib/utils";
import type { Art, Ph20, Plan20 } from "./engine/core";
import { readData } from "./article";
import { articleWpBody, coverKs } from "./html";
import { isBlockedSite } from "./runs";
import { categoryFor, ensureSite } from "./site";
import { yoastMeta } from "./meta";
import { ensureLinks, linksOf } from "./links";
import { refreshRun } from "./runState";
import { isQ3 } from "./q3/data";
import { topicAllowed } from "./gate";
import { contentHash, q3LinkUrls, q3UploadPlan } from "./q3/upload";

export const PUB_LABEL: Record<string, string> = { queued: "ждёт выгрузки", working: "выгружается", draft: "черновик на сайте", scheduled: "запланирована на сайте", published: "опубликована", removed: "снята с сайта", error: "ошибка выгрузки" };
export const PUB_TONE: Record<string, "neutral" | "ok" | "warn" | "danger" | "brand"> = { queued: "neutral", working: "brand", draft: "warn", scheduled: "brand", published: "ok", removed: "neutral", error: "danger" };
const LEASE_SECONDS = 20 * 60;
const MAX_ATTEMPTS = 4;
const RETRY_MIN = [2, 5, 15];
const FETCH_TIMEOUT_MS = 30_000;
const COVER = { width: 1200, height: 675, gap: 3 };
/** Дата записи считается будущей, если до неё больше двух минут: иначе запись публикуется сразу. */
const FUTURE_MIN_MS = 2 * 60_000;

type Media = { id: number; url: string };
/** sent — отпечаток содержимого записи, которое ушло на сайт последним (статьи состава «q3»: второй проход ссылок обновляет запись, только когда содержимое изменилось). */
export type WpMedia = { cover?: Media; photos: Record<string, Media>; sent?: string };
export const readWpMedia = (v: Prisma.JsonValue | null | undefined): WpMedia => {
  const m = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Partial<WpMedia>;
  return { cover: m.cover, photos: m.photos && typeof m.photos === "object" ? m.photos : {}, ...(typeof m.sent === "string" ? { sent: m.sent } : {}) };
};

type Sec = { k: number; h2?: string; caption?: string; alt?: string };

/* ---------- Сайт ---------- */

export async function fashionSiteCreds(siteId: string): Promise<WpCreds & { name: string }> {
  const a = await prisma.siteAccess.findUnique({ where: { id: siteId }, select: { name: true, baseUrl: true, username: true, appPasswordEnc: true } });
  if (!a) throw new Error("Сайт не найден в разделе «Сайты».");
  if (isBlockedSite(a.name, a.baseUrl)) throw new Error(`Сайт ${a.name} закрыт для генератора (слово владельца).`);
  if (!a.username || !a.appPasswordEnc) throw new Error(`У сайта «${a.name}» не заполнены логин и Application Password (раздел «Сайты»).`);
  return { name: a.name, baseUrl: a.baseUrl, username: a.username, appPassword: decryptSecret(a.appPasswordEnc) };
}

const catCache = new Map<string, { at: number; list: WpCategory[] }>();

/** Рубрики сайта — только чтение: кэш сервиса «Статьи» (ArtSite.wpCategories), иначе запрос к сайту (кэш в памяти 10 минут). */
export async function siteCategories(siteId: string, opts: { live?: boolean; cacheOnly?: boolean } = {}): Promise<{ list: WpCategory[]; source: "site" | "cache"; error?: string }> {
  const hit = catCache.get(siteId);
  if (!opts.live && hit && Date.now() - hit.at < 10 * 60_000) return { list: hit.list, source: "site" };
  if (!opts.live) {
    const art = await prisma.artSite.findFirst({ where: { accessId: siteId, wpCategories: { not: Prisma.DbNull } }, select: { wpCategories: true } });
    const cached = cachedCategories(art?.wpCategories);
    if (cached.length) return { list: cached, source: "cache" };
  }
  if (opts.cacheOnly) return { list: [], source: "cache" };
  try {
    const list = await fetchCategories(await fashionSiteCreds(siteId), { signal: AbortSignal.timeout(20_000) });
    catCache.set(siteId, { at: Date.now(), list });
    return { list, source: "site" };
  } catch (e) {
    return { list: [], source: "site", error: e instanceof Error ? e.message : String(e) };
  }
}

/* ---------- Что уходит на сайт ---------- */

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);
const mediaName = (slug: string, k: number | string, mark: string) => safeFilename(`${slug.slice(0, 60)}-${k}-${mark.slice(0, 8)}.jpg`, "jpg");

export type UploadPlan = {
  title: string; slug: string; excerpt: string; focus: string; meta: Record<string, string>;
  /** title — заголовок файла в медиатеке; нет — как alt */
  files: Array<{ k: number; filename: string; from: string; alt: string; caption: string; title?: string }>;
  cover: { filename: string; from: string[]; alt: string };
  /** номера трёх фото обложки-коллажа */
  coverKs: number[];
  content: (urlOf?: (k: number) => string | undefined) => string;
};

/** План выгрузки статьи: заголовок, адрес, файлы и содержимое записи. К сайту не обращается. */
export function uploadPlan(a: Pick<FashionArticle, "id" | "vertical" | "title" | "ukKey" | "data" | "wpSlug">, site: { themeToc?: boolean; linkUrl?: Record<string, string> } = {}): UploadPlan {
  const data = readData(a.data);
  if (isQ3(data)) return q3UploadPlan(a, data, site);
  const art = data.art as Art | undefined;
  const photos = (data.photos ?? []) as Ph20[];
  const plan = data.plan as Plan20 | undefined;
  if (!art?.w1?.sections?.length || !plan) throw new Error("Статья не дописана: выгружать нечего.");
  const title = String(art.w2?.h1 || plan.h1_plain || a.title).trim();
  const slug = a.wpSlug || data.meta?.slug || slugify(title);
  const ph = new Map(photos.map((p) => [Number(p.k), p]));
  const secs = art.w1.sections as Sec[];
  const files = secs.map((s) => {
    const p = ph.get(Number(s.k));
    if (!p?.url) throw new Error(`У секции ${s.k} нет фото.`);
    const credit = p.creditName || p.sourceDomain || "";
    return { k: Number(s.k), filename: mediaName(slug, s.k, String(p.sha ?? p.id)), from: p.url, alt: clip(String(s.alt || s.caption || title), 200), caption: credit ? `Джерело: ${credit}` : "" };
  });
  const cover = { filename: mediaName(slug, "cover", a.id), from: coverKs(art).map((k) => ph.get(k)?.url ?? "").filter(Boolean), alt: clip(title, 200) };
  const excerpt = data.meta?.seoDesc || clip(String(art.w1.intro ?? "").replace(/\s+/g, " ").trim(), 155);
  // Ключевая фраза Yoast у статей с годом — с годом (FASHION_DESC_YEAR=on, слово владельца 28.12.2026).
  const focus0 = String(data.keys?.main || a.ukKey);
  const focus = process.env.FASHION_DESC_YEAR === "on" && data.q3cfg?.year && focus0 && !/20\d\d/.test(focus0) ? `${focus0} 2027` : focus0;
  return {
    title, slug, excerpt, focus, files, cover, coverKs: coverKs(art), meta: yoastMeta(data.meta, focus, excerpt),
    content: (urlOf) => `${articleMarker(a.id)}\n${articleWpBody({ niche: a.vertical, art, photos, plan, urlOf, themeToc: !!site.themeToc, links: linksOf(a) })}`,
  };
}

/** Предпросмотр выгрузки: всё, что было бы отправлено (фото — по адресам сайта-донора), без запросов к сайту-получателю. */
export async function uploadPreview(a: FashionArticle): Promise<{ plan: UploadPlan; site: string; status: string; category: string; content: string }> {
  const fs = a.siteId ? await prisma.fashionSite.findUnique({ where: { siteId: a.siteId } }) : null;
  const d = readData(a.data);
  const plan = uploadPlan(a, { themeToc: fs?.themeToc, ...(isQ3(d) ? { linkUrl: await q3LinkUrls(d) } : {}) });
  const mapped = categoryFor(fs, a.vertical, a.core);
  const [site, run] = await Promise.all([
    a.siteId ? prisma.siteAccess.findUnique({ where: { id: a.siteId }, select: { name: true } }) : null,
    a.runId ? prisma.fashionRun.findUnique({ where: { id: a.runId }, select: { wpCategoryId: true, wpCategoryName: true } }) : null,
  ]);
  return {
    plan, site: site?.name ?? "сайт не задан (статья без прогона)", status: "draft",
    category: run?.wpCategoryId ? `${run.wpCategoryName ?? ""} (id ${run.wpCategoryId}, выбрана в прогоне)` : mapped ? `${mapped.name} (id ${mapped.id}, по раскладке рубрик сайта)` : "не задана — WordPress поставит рубрику по умолчанию",
    content: plan.content(),
  };
}

/* ---------- Выгрузка ---------- */

async function download(url: string, signal: AbortSignal): Promise<Buffer> {
  const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) });
  if (!res.ok) throw new Error(`фото не открылось на сайте-доноре: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.byteLength) throw new Error("фото на сайте-доноре пустое");
  return buf;
}

/** Обложка-коллаж: три фото в ряд, 1200×675 (16:9), как обложка в предпросмотре статьи. */
export async function buildCover(sources: Buffer[]): Promise<Buffer> {
  const n = sources.length;
  const w = Math.floor((COVER.width - COVER.gap * (n - 1)) / n);
  const tiles = await Promise.all(sources.map((src) => sharp(src).rotate().resize({ width: w, height: COVER.height, fit: "cover", position: sharp.strategy.attention }).toBuffer()));
  return sharp({ create: { width: w * n + COVER.gap * (n - 1), height: COVER.height, channels: 3, background: "#ffffff" } })
    .composite(tiles.map((input, i) => ({ input, left: i * (w + COVER.gap), top: 0 })))
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
}

const isAuth = (e: unknown) => e instanceof WpError && (e.status === 401 || e.status === 403);

export type PublishResult = { postId: number; url: string; status: string; created: boolean; uploaded: number; reused: number };

/**
 * Выгружает одну статью: фото и обложка в медиатеку, затем запись. `target` = draft (по умолчанию) | publish.
 * Идемпотентно: загруженные файлы запоминаются в wpMedia после каждого ответа сайта, при повторе ищутся по имени файла;
 * своя запись находится по wpPostId или по метке статьи в тексте. Черновик, уже лежащий на сайте, при публикации только
 * меняет статус — правки, сделанные в нём руками в WordPress, не затираются.
 */
export async function publishOne(a0: FashionArticle, signal: AbortSignal, log: (m: string) => void = () => {}): Promise<PublishResult> {
  let a = a0;
  if (a.status !== "done") throw Object.assign(new Error("Статья не дописана."), { fatal: true });
  if (!a.siteId) throw Object.assign(new Error("У статьи нет сайта: она написана до прогонов."), { fatal: true });
  // Допуск темы (gate.ts): пока человек не посмотрел фото темы и не допустил её, статья уходит на сайт только черновиком.
  // Уже опубликованную или запланированную запись правило не трогает: её повторная выгрузка идёт как раньше.
  const live = a.wpStatus === "publish" || a.wpStatus === "future";
  const held = a.pubTarget === "publish" && !live && !(await topicAllowed(a.teamId, a.vertical, a.core));
  if (held) log("тема не допущена к публикации (фото темы никто не смотрел) — выгружаю черновиком");
  // Черновик уже лежит на сайте: делать нечего, ждём допуска темы.
  if (held && a.wpPostId && a.wpStatus === "draft") return { postId: a.wpPostId, url: a.wpUrl ?? "", status: "draft", created: false, uploaded: 0, reused: 0 };
  const target = a.pubTarget === "publish" && !held ? "publish" : "draft";
  const creds = await fashionSiteCreds(a.siteId).catch((e) => { throw Object.assign(e as Error, { fatal: true }); });
  const save = (data: Prisma.FashionArticleUpdateInput) => prisma.fashionArticle.update({ where: { id: a.id }, data }).then((r) => { a = r; });

  // Черновик уже на сайте — публикация меняет только статус записи.
  if (target === "publish" && a.wpPostId && a.wpStatus === "draft") {
    // Растянутая дата прогона ставится и здесь (аудит 26.12.2026): раньше при пути «сначала черновик, потом публикация»
    // запись получала дату нажатия кнопки, и вся пачка выходила одним днём.
    // Дата записи в будущем — запись уходит в «запланировано», WordPress опубликует её сам в это время.
    const later = !!a.wpDate && a.wpDate.getTime() > Date.now() + FUTURE_MIN_MS;
    const r = await updatePost(creds, a.wpPostId, { status: later ? "future" : "publish", ...(a.wpDate && (later || a.wpDate.getTime() < Date.now()) ? { date_gmt: a.wpDate.toISOString().slice(0, 19) } : {}) }, { signal });
    const st = r.status || (later ? "future" : "publish");
    await save({ wpUrl: r.url, wpStatus: st, ...(st === "publish" ? { publishedAt: new Date() } : {}) });
    return { postId: r.id, url: r.url, status: st, created: false, uploaded: 0, reused: 0 };
  }

  // Настройки сайта (рубрики, оглавление темы) и внутренние ссылки: ни то ни другое выгрузку не блокирует.
  const fsite = await ensureSite(a.siteId).catch(() => null);
  const q3 = isQ3(readData(a.data));
  // Статья состава «q3»: ссылки уже размечены автором в тексте, здесь только адреса опубликованных статей-целей.
  const siteOpts: { themeToc: boolean; linkUrl?: Record<string, string> } = { themeToc: !!fsite?.themeToc, ...(q3 ? { linkUrl: await q3LinkUrls(readData(a.data)).catch(() => ({})) } : {}) };
  if (!q3 && (target === "publish" || linksOf(a).length)) {
    // модель может отвечать долго (тариф flex): продлеваем аренду выгрузки
    await save({ pubLeaseUntil: new Date(Date.now() + 50 * 60_000) });
    a = (await ensureLinks(a, log).catch((e) => { log(`перелинковка не выполнена: ${e instanceof Error ? e.message : String(e)}`); return { a }; })).a;
  }
  let plan = uploadPlan(a, siteOpts);
  if (!a.wpSlug) await save({ wpSlug: plan.slug });
  let targetId = a.wpPostId;
  if (!targetId) {
    const look = await lookupPostSlug(creds, plan.slug, a.id, { signal });
    if (look.own) {
      targetId = look.own.id;
      log(`запись этой статьи уже есть (#${look.own.id}, ${look.own.status}) — обновляем`);
      await save({ wpPostId: look.own.id, wpUrl: look.own.url || undefined, wpStatus: look.own.status || undefined });
    } else if (look.foreign) {
      const free = pickFreeSlug(plan.slug, look.taken);
      log(`адрес /${plan.slug} занят другой записью #${look.foreign.id} — её не трогаем, берём /${free}`);
      await save({ wpSlug: free });
      plan = uploadPlan(a, siteOpts);
    }
  }

  // Фото в медиатеку: по два одновременно, каждое сохраняется сразу после ответа сайта.
  const media = readWpMedia(a.wpMedia);
  const retrying = a.pubAttempts > 1 || !!a.wpPostId;
  const todo = plan.files.filter((f) => !media.photos[String(f.k)]);
  const coverSet = new Set(plan.coverKs);
  const bytes = new Map<number, Buffer>();
  let uploaded = 0, reused = 0, failed = 0, serverErrors = 0, down = false;
  let chain: Promise<unknown> = Promise.resolve();
  const remember = (k: number | "cover", m: Media) => {
    if (k === "cover") media.cover = m; else media.photos[String(k)] = m;
    chain = chain.then(() => save({ wpMedia: media as unknown as Prisma.InputJsonValue }));
    return chain;
  };
  await mapLimited(todo, UPLOAD_CONCURRENCY, async (f) => {
    if (down || signal.aborted) return;
    try {
      if (retrying) {
        const found = await findMediaBySlug(creds, f.filename.replace(/\.jpg$/, ""), { signal }).catch((e) => { if (isAuth(e)) throw e; return null; });
        if (found) { await remember(f.k, found); reused++; serverErrors = 0; return; }
      }
      const src = await download(f.from, signal);
      if (coverSet.has(f.k)) bytes.set(f.k, src);
      const jpeg = await toWpJpeg(src);
      const r = await uploadMedia(creds, { data: jpeg.bytes, filename: f.filename, mime: "image/jpeg" }, { altText: f.alt, title: f.title || f.alt, caption: f.caption }, { signal, timeoutMs: UPLOAD_TIMEOUT_MS, maxRetries: 1 });
      await remember(f.k, { id: r.id, url: r.url });
      uploaded++; serverErrors = 0;
      if (r.warning) log(`фото ${f.k}: ${r.warning}`);
    } catch (e) {
      if (isAuth(e) || signal.aborted) throw e;
      failed++;
      if (e instanceof WpError && e.status >= 500) { serverErrors++; await new Promise((r) => setTimeout(r, 3_000)); }
      if (serverErrors >= MEDIA_DOWN_STREAK && uploaded === 0 && reused === 0) down = true;
      log(`фото ${f.k}: не загружено — ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  await chain;
  if (down) throw new MediaDownError();
  // Не все фото на сайте — запись не создаём (в ней были бы адреса чужого сайта); загруженное сохранено, повтор догрузит остальное.
  if (failed > 0) throw new PartialUploadError(failed, plan.files.length, Object.keys(media.photos).length);

  if (!media.cover) {
    const coverSlug = plan.cover.filename.replace(/\.jpg$/, "");
    const found = retrying ? await findMediaBySlug(creds, coverSlug, { signal }).catch((e) => { if (isAuth(e)) throw e; return null; }) : null;
    if (found) await remember("cover", found);
    else {
      const ks = [...coverSet];
      const srcs: Buffer[] = [];
      for (const k of ks) srcs.push(bytes.get(k) ?? (await download(plan.files.find((f) => f.k === k)!.from, signal)));
      const cover = await buildCover(srcs);
      const r = await uploadMedia(creds, { data: cover, filename: plan.cover.filename, mime: "image/jpeg" }, { altText: plan.cover.alt, title: plan.cover.alt }, { signal, timeoutMs: UPLOAD_TIMEOUT_MS, maxRetries: 1 });
      await remember("cover", { id: r.id, url: r.url });
    }
    await chain;
  }
  log(`фото: загружено ${uploaded}, найдено на сайте ${reused}, уже было ${plan.files.length - todo.length}`);

  const run = a.runId ? await prisma.fashionRun.findUnique({ where: { id: a.runId }, select: { wpCategoryId: true } }) : null;
  // Рубрика: выбранная в прогоне руками → по раскладке сайта «тип статьи → рубрика» → нет (WordPress поставит свою по умолчанию).
  const categoryId = a.wpCategoryId ?? run?.wpCategoryId ?? categoryFor(fsite, a.vertical, a.core)?.id ?? null;
  // Отложенная публикация: дата записи в будущем — статус «запланировано» (future), WordPress публикует запись сам в это время.
  const later = target === "publish" && !!a.wpDate && a.wpDate.getTime() > Date.now() + FUTURE_MIN_MS;
  const content = plan.content((k) => media.photos[String(k)]?.url);
  const body: WpPostInput = {
    title: plan.title,
    content,
    slug: plan.slug,
    status: later ? "future" : target,
    excerpt: plan.excerpt || undefined,
    ...(categoryId ? { categories: [categoryId] } : {}),
    ...(media.cover ? { featured_media: media.cover.id } : {}),
    meta: plan.meta,
    // Дата записи: прошедшая (растянутые даты прогона) или будущая (отложенная публикация) — только при публикации. Дата в
    // ближайшие две минуты не передаётся: запись выходит сразу с текущим временем.
    ...(target === "publish" && a.wpDate && (later || a.wpDate.getTime() < Date.now()) ? { date_gmt: a.wpDate.toISOString().slice(0, 19) } : {}),
  };
  let created = false;
  let result: WpPostResult | null = null;
  if (targetId) {
    try {
      result = await updatePost(creds, targetId, body, { signal });
    } catch (e) {
      if (e instanceof WpError && e.status === 404) { log(`запись #${targetId} удалена на сайте — создаём заново`); targetId = null; } else throw e;
    }
  }
  if (!result) { result = await createPost(creds, body, { signal }); created = true; }
  const status = result.status || (later ? "future" : target);
  if (q3) media.sent = contentHash(content);
  await save({ wpPostId: result.id, wpUrl: result.url, wpStatus: status, wpSlug: result.slug || plan.slug, wpCategoryId: categoryId, uploadedAt: a.uploadedAt ?? new Date(), publishedAt: status === "publish" ? a.publishedAt ?? new Date() : a.publishedAt, ...(q3 ? { wpMedia: media as unknown as Prisma.InputJsonValue } : {}) });
  return { postId: result.id, url: result.url, status, created, uploaded, reused };
}

/** Адрес записи в админке сайта (черновик по обычной ссылке виден только вошедшим). */
export const wpEditUrl = (baseUrl: string, postId: number) => `${normalizeBaseUrl(baseUrl)}/wp-admin/post.php?post=${postId}&action=edit`;

/* ---------- Очередь выгрузки ---------- */

/** Ставит статьи в очередь выгрузки. draft — готовые статьи без записи на сайте (и с ошибкой); publish — ещё и черновики. */
export async function queuePublish(where: Prisma.FashionArticleWhereInput, target: "draft" | "publish"): Promise<number> {
  const states: Prisma.FashionArticleWhereInput = target === "draft"
    ? { OR: [{ pubState: null }, { pubState: "error" }] }
    : { OR: [{ pubState: null }, { pubState: { in: ["error", "draft"] } }] };
  const n = await prisma.fashionArticle.updateMany({ where: { AND: [where, states, { status: "done", siteId: { not: null } }] }, data: { pubState: "queued", pubTarget: target, pubError: null, pubAttempts: 0, pubRetryAt: null } });
  return n.count;
}

export async function claimPublish(workerId: string): Promise<FashionArticle | null> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT a.id FROM FashionArticle a
    WHERE a.pubState = 'queued' AND (a.pubRetryAt IS NULL OR a.pubRetryAt <= NOW(3))
      AND NOT EXISTS (SELECT 1 FROM FashionArticle b WHERE b.siteId = a.siteId AND b.pubState = 'working')
    ORDER BY a.updatedAt ASC LIMIT 5`;
  for (const r of rows) {
    const n = await prisma.$executeRaw`UPDATE FashionArticle SET pubState = 'working', pubWorkerId = ${workerId}, pubAttempts = pubAttempts + 1,
      pubLeaseUntil = DATE_ADD(NOW(3), INTERVAL ${LEASE_SECONDS} SECOND) WHERE id = ${r.id} AND pubState = 'queued'`;
    if (n === 1) return prisma.fashionArticle.findUniqueOrThrow({ where: { id: r.id } });
  }
  return null;
}

export async function requeueStalePublish(hostPrefix?: string): Promise<number> {
  return prisma.$executeRaw`UPDATE FashionArticle SET pubState = 'queued', pubWorkerId = NULL, pubLeaseUntil = NULL
    WHERE pubState = 'working' AND (pubLeaseUntil < NOW(3) ${hostPrefix ? Prisma.sql`OR pubWorkerId LIKE ${hostPrefix + "-%"}` : Prisma.empty})`;
}

/** Одна взятая выгрузка: успех → draft | published; сбой — повтор через 2, 5, 15 минут, затем «ошибка выгрузки». */
export async function processPublish(a: FashionArticle, signal: AbortSignal, log: (m: string) => void = () => {}): Promise<void> {
  try {
    const r = await publishOne(a, signal, log);
    await prisma.fashionArticle.update({ where: { id: a.id }, data: { pubState: r.status === "publish" ? "published" : r.status === "future" ? "scheduled" : "draft", pubError: null, pubWorkerId: null, pubLeaseUntil: null, pubRetryAt: null } });
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 1500);
    if (signal.aborted) {
      await prisma.fashionArticle.update({ where: { id: a.id }, data: { pubState: "queued", pubWorkerId: null, pubLeaseUntil: null, pubAttempts: { decrement: 1 } } });
    } else {
      const final = (e as { fatal?: boolean }).fatal || isAuth(e) || a.pubAttempts >= MAX_ATTEMPTS;
      await prisma.fashionArticle.update({
        where: { id: a.id },
        data: final
          ? { pubState: "error", pubError: message, pubWorkerId: null, pubLeaseUntil: null, pubRetryAt: null }
          : { pubState: "queued", pubError: `${message} (попытка ${a.pubAttempts} из ${MAX_ATTEMPTS}, повторю)`, pubWorkerId: null, pubLeaseUntil: null, pubRetryAt: new Date(Date.now() + 60_000 * (RETRY_MIN[a.pubAttempts - 1] ?? 15)) },
      });
    }
  }
  await refreshRun(a.runId).catch(() => undefined);
  // Очередь выгрузки сайта опустела — второй проход перелинковки: ранние статьи пачки получают ссылки на поздние.
  if (a.siteId && !signal.aborted) {
    const left = await prisma.fashionArticle.count({ where: { siteId: a.siteId, pubState: { in: ["queued", "working"] } } });
    if (left === 0) await relinkSite(a.siteId, signal, log).catch((e) => log(`второй проход перелинковки: ${e instanceof Error ? e.message : String(e)}`));
  }
}

/**
 * Второй проход перелинковки сайта: опубликованным статьям, у которых ссылок меньше нормы (или есть ссылка на снятую статью),
 * подбираются ссылки, и содержимое записи на сайте обновляется. Запись, которой на сайте больше нет, пропускается.
 */
export async function relinkSite(siteId: string, signal: AbortSignal, log: (m: string) => void = () => {}): Promise<{ checked: number; updated: number }> {
  const rows = await prisma.fashionArticle.findMany({ where: { siteId, status: "done", wpPostId: { not: null }, wpStatus: { in: ["publish", "future"] } }, orderBy: { publishedAt: "asc" } });
  if (rows.length < 2) return { checked: rows.length, updated: 0 };
  const creds = await fashionSiteCreds(siteId);
  const fsite = await prisma.fashionSite.findUnique({ where: { siteId } });
  let updated = 0;
  // Вызов модели для ссылок прибавляет расход статьи: расход её прогона пересчитываем в конце (аудит 26.12.2026 — после кнопки
  // «Проставить ссылки» сумма прогона оставалась старой до следующей выгрузки).
  const runIds = new Set<string>();
  for (const row of rows) {
    if (signal.aborted) break;
    if (isQ3(readData(row.data))) {
      // Состав «q3»: ссылки размечены в тексте; запись обновляется, когда опубликована ещё одна статья-цель (содержимое изменилось).
      if (await relinkQ3(row, creds, !!fsite?.themeToc, signal, log)) updated++;
      continue;
    }
    if (row.wpStatus !== "publish") continue;
    // ensureLinks сама решает, нужно ли что-то менять (мало ссылок, цель снята с сайта, далёкая ссылка при появившихся близких);
    // модель вызывается, только когда есть что дописать
    const r = await ensureLinks(row, log).catch(() => null);
    if (r && row.runId && r.a.costUsd !== row.costUsd) runIds.add(row.runId);
    if (!r?.changed || !r.a.wpPostId) continue;
    try {
      const media = readWpMedia(r.a.wpMedia);
      const plan = uploadPlan(r.a, { themeToc: !!fsite?.themeToc });
      // Правки, сделанные в записи руками на сайте, не затираем: обновляем, только если текст записи всё ещё наш (метка статьи на месте).
      const raw = await fetchPostRaw(creds, r.a.wpPostId, { signal });
      if (!raw.content.includes(articleMarker(r.a.id))) { log(`запись #${r.a.wpPostId}: метки статьи нет — запись не трогаем`); continue; }
      await updatePost(creds, r.a.wpPostId, { content: plan.content((k) => media.photos[String(k)]?.url) }, { signal });
      updated++;
    } catch (e) {
      log(`запись #${r.a.wpPostId}: ссылки не записаны — ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  for (const id of runIds) await refreshRun(id).catch(() => undefined);
  if (updated) log(`второй проход перелинковки: обновлено записей ${updated} из ${rows.length}`);
  return { checked: rows.length, updated };
}

/** Запись статьи состава «q3»: пересобирает содержимое с адресами опубликованных статей-целей и обновляет запись, если оно изменилось. */
async function relinkQ3(row: FashionArticle, creds: WpCreds, themeToc: boolean, signal: AbortSignal, log: (m: string) => void): Promise<boolean> {
  if (!row.wpPostId) return false;
  try {
    const media = readWpMedia(row.wpMedia);
    const plan = uploadPlan(row, { themeToc, linkUrl: await q3LinkUrls(readData(row.data)) });
    const content = plan.content((k) => media.photos[String(k)]?.url);
    const hash = contentHash(content);
    if (media.sent === hash) return false;
    // Правки, сделанные в записи руками на сайте, не затираем: обновляем, только если текст записи всё ещё наш (метка статьи на месте).
    const raw = await fetchPostRaw(creds, row.wpPostId, { signal });
    if (!raw.content.includes(articleMarker(row.id))) { log(`запись #${row.wpPostId}: метки статьи нет — запись не трогаем`); return false; }
    await updatePost(creds, row.wpPostId, { content }, { signal });
    await prisma.fashionArticle.update({ where: { id: row.id }, data: { wpMedia: { ...media, sent: hash } as unknown as Prisma.InputJsonValue, linkedAt: new Date() } });
    return true;
  } catch (e) {
    log(`запись #${row.wpPostId}: ссылки не записаны — ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

/**
 * Отложенные записи (pubState scheduled), чьё время вышло. WordPress публикует их сам по своему расписанию (WP-Cron), но на
 * сайте без посетителей расписание может проспать. Проверка читает запись с сайта: вышла — статья отмечается опубликованной
 * (с постоянным адресом); всё ещё «запланировано» спустя десять минут — публикуем сами; запись убрали или вернули в черновик
 * руками — состояние статьи приводится к тому, что на сайте. Сайт не ответил — повтор при следующей проверке (раз в три минуты).
 * После выхода записи соседние статьи сайта получают ссылки на неё (relinkSite).
 */
export async function settleScheduled(log: (m: string) => void = () => {}): Promise<number> {
  const rows = await prisma.fashionArticle.findMany({
    where: { pubState: "scheduled", wpPostId: { not: null }, siteId: { not: null }, wpDate: { lt: new Date(Date.now() - 60_000) } },
    select: { id: true, siteId: true, runId: true, wpPostId: true, wpDate: true }, orderBy: { wpDate: "asc" }, take: 20,
  });
  if (!rows.length) return 0;
  const signal = AbortSignal.timeout(150_000);
  const sites = new Set<string>();
  const runs = new Set<string>();
  let out = 0;
  for (const siteId of new Set(rows.map((r) => String(r.siteId)))) {
    const creds = await fashionSiteCreds(siteId).catch(() => null);
    if (!creds) continue;
    for (const r of rows.filter((x) => x.siteId === siteId)) {
      if (signal.aborted || !r.wpPostId) break;
      try {
        let st = await fetchPostState(creds, r.wpPostId, { signal });
        if (st?.status === "future" && r.wpDate && Date.now() - r.wpDate.getTime() > 10 * 60_000) {
          const p = await updatePost(creds, r.wpPostId, { status: "publish" }, { signal });
          st = { status: p.status || "publish", url: p.url, slug: p.slug };
          log(`запись #${r.wpPostId}: расписание сайта не сработало — опубликована порталом`);
        }
        if (!st) {
          await prisma.fashionArticle.update({ where: { id: r.id }, data: { pubState: "removed", wpStatus: "trash", pubError: "Запись удалена на сайте до выхода." } });
        } else if (st.status === "publish") {
          await prisma.fashionArticle.update({ where: { id: r.id }, data: { pubState: "published", wpStatus: "publish", wpUrl: st.url || undefined, wpSlug: st.slug || undefined, publishedAt: r.wpDate ?? new Date(), pubError: null } });
          sites.add(siteId); out++;
        } else if (st.status !== "future") {
          await prisma.fashionArticle.update({ where: { id: r.id }, data: { pubState: st.status === "trash" ? "removed" : "draft", wpStatus: st.status.slice(0, 12) } });
        }
        if (r.runId) runs.add(r.runId);
      } catch (e) {
        log(`запись #${r.wpPostId}: состояние не прочитано — ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  for (const id of runs) await refreshRun(id).catch(() => undefined);
  for (const siteId of sites) await relinkSite(siteId, signal, log).catch((e) => log(`ссылки после выхода отложенных записей: ${e instanceof Error ? e.message : String(e)}`));
  return out;
}
