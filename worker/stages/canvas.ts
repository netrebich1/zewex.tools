import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { guessAccent, renderPin } from "@/lib/pins/canvas";
import { toRecipe } from "@/lib/pins/canvas/styleSpec";
import { studioCaptions } from "@/lib/pins/canvas/studio";
import { scriptForLanguage } from "@/lib/pins/canvas/fonts";
import { approvedStylesForSite } from "@/lib/pins/canvas/catalog";
import { pageAudience, stylesForAudience } from "@/lib/pins/canvas/studioStyles";
import { generateHooks, pageHasSeason, seasonSafeHook, withSeason, type CanvasHook } from "@/lib/pins/canvas/hooks";
import { cachedPhoto } from "@/lib/pins/canvas/photos";
import { cutoutFor, cutoutAvailable } from "@/lib/pins/canvas/cutout";
import { rankPhotos, subjectBoxFor, BAD_PHOTO_FLAGS, type PhotoRank } from "@/lib/pins/canvas/subject";
import { assignPhotos, candidateCount, spreadIndices } from "@/lib/pins/canvas/photoPick";
import { planCanvasPins, type CanvasPlanRow } from "@/lib/pins/plan/canvasPlan";
import { articleKindsFor, BLOG_TAG, kindKicker, kindTag, type ArticleInfo } from "@/lib/pins/articleKind";
import type { StyleSpec } from "@/lib/pins/canvas/styleSpec";
import { hash32 } from "@/lib/pins/plan/seed";
import { decideElements, seasonWord, pinYearFor } from "@/lib/pins/prompts/elements";
import { ideaCountFor } from "@/lib/pins/types";
import { langIdeaCount, needsNumberCase } from "@/lib/pins/canvas/lang";
import { makeThumb } from "@/lib/pins/images";
import { itemImageRel, itemThumbRel, writeFileAtomic } from "@/lib/pins/storage";
import { AiError } from "@/lib/pins/ai/errors";
import type { StageHandler } from "./index";
import { loadRunCtx, runQueue } from "./_shared";

const CANVAS_CONCURRENCY = Math.max(1, Number(process.env.PINS_CANVAS_CONCURRENCY || 3));

/**
 * Шаблон «фигура без фона»: постеры (сцена, список, буквы за фигурой), белые пины с фигурой (16.12.2026),
 * пачка «2027» — фигура-наклейка (1 фото) и доска с фигурой (3 фото, фигура — первое).
 */
function isFigureStyle(spec: StyleSpec): boolean {
  const st0 = spec.studio, big = st0?.layout === "bigtype" ? st0.big : undefined;
  const modFigure = st0?.layout === "mod" && (st0.mod?.kind === "cutsticker" || st0.mod?.kind === "cutboard");
  return (big?.mode === "side" && !!big.solid) || (st0?.layout === "poster" && (st0.poster?.kind === "stage" || st0.poster?.kind === "sidelist" || (st0.poster?.kind === "behind" && !st0.poster.masthead))) || (st0?.layout === "white" && (st0.white?.kind === "cstripe" || st0.white?.kind === "cframe")) || !!modFigure;
}

/**
 * Этап canvas: Canvas-пины на сервере. Для каждой страницы: хуки (ИИ) → план по утверждённым
 * стилям и пулу фото → рендер → JPEG + миниатюра → элемент engine=CANVAS.
 */
export const canvasStage: StageHandler = async (ctx) => {
  const rc = await loadRunCtx(ctx);
  // Подборки — mix.canvas, блоговые статьи — свой набор прогона (recipe.blog.canvas).
  const perPageIdeas = rc.recipe.mix.canvas, perPageBlog = rc.recipe.blog.canvas;
  const perPage = Math.max(perPageIdeas, perPageBlog);
  if (perPage <= 0) return { summary: "canvas выключен" };
  const styles = await approvedStylesForSite(rc.site.id, rc.recipe.sets.canvasSetIds, rc.recipe.sets.canvasStyleIds ?? []);
  if (!styles.length) return { fatal: (rc.recipe.sets.canvasStyleIds?.length || rc.recipe.sets.canvasSetIds.length)
    ? "Выбранные Canvas-стили больше не утверждены или скрыты. Откройте настройки прогона, выберите стили заново и нажмите «Продолжить»."
    : "Нет утверждённых Canvas-стилей для этого сайта. Откройте Стили → Canvas-стили, утвердите стили каталога и нажмите «Продолжить»." };

  const pages = rc.pages.filter((p) => p.keyword);
  const pool = await prisma.pinRunItem.findMany({ where: { runId: rc.run.id, engine: "PHOTO", status: { in: ["POOL", "READY"] } }, select: { pageId: true, sourceImageUrl: true } });
  const poolByPage = new Map<string, string[]>();
  for (const p of pool) poolByPage.set(p.pageId, [...(poolByPage.get(p.pageId) ?? []), p.sourceImageUrl]);
  // Обрывки от сбоя (элемент создан, файл не записан) убираем, чтобы страница получила пин заново.
  await prisma.pinRunItem.deleteMany({ where: { runId: rc.run.id, engine: "CANVAS", imagePath: "", status: { in: ["PENDING", "ERROR"] } } });
  const existing = await prisma.pinRunItem.findMany({ where: { runId: rc.run.id, engine: "CANVAS", status: { not: "REMOVED" } }, select: { pageId: true, styleId: true } });
  const existingByPage = new Map<string, string[]>();
  for (const e of existing) existingByPage.set(e.pageId, [...(existingByPage.get(e.pageId) ?? []), e.styleId ?? ""]);
  const existingCount = (id: string) => existingByPage.get(id)?.length ?? 0;
  // Деление Canvas статьи между двумя группами шаблонов (settings.canvasSplit, 26.12.2026, слово владельца: «2 из женского
  // Canvas и 2 из весеннего»): `count` пинов статьи — шаблонами с id на `prefix` (весенний круг zxw:s27-*), остальные — прочими.
  const splitRaw = (rc.run.settings as { canvasSplit?: { prefix?: unknown; count?: unknown } }).canvasSplit;
  const split = splitRaw && typeof splitRaw.prefix === "string" && splitRaw.prefix && Number(splitRaw.count) > 0 ? { prefix: splitRaw.prefix, count: Math.floor(Number(splitRaw.count)) } : null;
  const inSplit = (styleId: string | null | undefined) => !!split && !!styleId && styleId.startsWith(split.prefix);

  const allowedCounts = rc.recipe.sets.canvasPhotoCounts ?? [];
  if (allowedCounts.length && !styles.some((s) => s.spec.counts.some((n) => allowedCounts.includes(n)))) {
    return { fatal: `Ни один выбранный Canvas-стиль не умеет ${allowedCounts.join("/")} фото на пине. Выберите другие стили или снимите ограничение по числу фото в настройках прогона.` };
  }
  // Тип статьи (2026-10-26, src/lib/pins/articleKind.ts): блоговые / информационные статьи получают блоговые
  // шаблоны (тег blog, zxb:*), подобранные под тип («как сделать», чек-лист, рецепт…); подборки идей — обычные
  // стили сайта без блоговых. Блоговые берутся из стилей сайта, а если сайт их не выбрал — из всех утверждённых.
  const kinds = await articleKindsFor(rc.site.wpConnectionId, pages);
  const isBlog = (s: { spec: StyleSpec }) => (s.spec.tags ?? []).includes(BLOG_TAG);
  const siteBlog = styles.filter(isBlog);
  const allBlog = siteBlog.length ? siteBlog : (await approvedStylesForSite(rc.site.id, [], [])).filter(isBlog);
  const ideaStyles = styles.filter((s) => !isBlog(s));
  const styleById = new Map([...styles, ...allBlog].map((s) => [s.id, s] as const));
  const blogStylesFor = (info: ArticleInfo) => {
    const byKind = allBlog.filter((s) => info.kind && s.spec.tags.includes(kindTag(info.kind)));
    let list = byKind.length ? byKind : allBlog;
    // Без числа пунктов шаблоны с обязательной цифрой не подходят.
    if (!info.count) { const noNum = list.filter((s) => s.spec.number?.mode !== "required"); if (noNum.length) list = noNum; }
    return list;
  };
  const groups = new Map<string, { styles: typeof styles; pages: typeof pages; perPage: number }>();
  for (const p of pages) {
    const info = kinds.get(p.id);
    if ((info?.kind ? perPageBlog : perPageIdeas) <= 0) continue;
    const blog = info?.kind && allBlog.length ? blogStylesFor(info) : null;
    // Аудитория страницы (2026-12): стили с тегом `aud:women|kids|men` идут только на страницы своей аудитории;
    // детским и мужским страницам, если свои стили утверждены, достаются только они (canvas/studioStyles.ts).
    const aud = pageAudience(rc.recipe.text.audience, p.keyword, p.pageTitle || p.h1, p.niche, p.topic);
    const key = blog ? `blog:${info!.kind}:${info!.count ? 1 : 0}` : `${info?.kind ? "blog-any" : "ideas"}:${aud}`;
    const g = groups.get(key) ?? { styles: blog ?? stylesForAudience(ideaStyles.length ? ideaStyles : styles, aud), pages: [], perPage: info?.kind ? perPageBlog : perPageIdeas };
    g.pages.push(p);
    groups.set(key, g);
  }
  const plan: CanvasPlanRow[] = [];
  // Число фото на пине ограничивается настройкой прогона (например, кулинария — только 1 фото).
  const planStyle = (s: (typeof styles)[number]) => ({ id: s.id, counts: s.spec.counts.filter((n) => !allowedCounts.length || allowedCounts.includes(n)) });
  for (const [key, g] of groups) {
    const own = split && !key.startsWith("blog") ? g.styles.filter((s) => inSplit(s.id)) : [];
    const rest = own.length ? g.styles.filter((s) => !inSplit(s.id)) : [];
    if (!own.length || !rest.length) {
      plan.push(...planCanvasPins({
        pages: g.pages.map((p) => ({ id: p.id, poolPhotoCount: (poolByPage.get(p.id) ?? []).length, existingCanvasCount: existingCount(p.id), quota: p.canvasQuota })),
        styles: g.styles.map(planStyle),
        perPage: g.perPage,
        seed: rc.settings.seed,
      }));
      continue;
    }
    // Две части плана: `count` пинов своей группы и остальные — прочими шаблонами; номера по статье общие и без повторов.
    const n = Math.min(split!.count, g.perPage);
    const part = (list: typeof styles, perPage: number, mine: boolean, seed: number) => planCanvasPins({
      pages: g.pages.map((p) => ({ id: p.id, poolPhotoCount: (poolByPage.get(p.id) ?? []).length, existingCanvasCount: (existingByPage.get(p.id) ?? []).filter((id) => inSplit(id) === mine).length, existingStyleIds: existingByPage.get(p.id) })),
      styles: list.map(planStyle), perPage, seed,
    });
    const rows = [...part(rest, g.perPage - n, false, rc.settings.seed), ...part(own, n, true, rc.settings.seed + 1)];
    const next = new Map<string, number>();
    for (const r of rows.sort((a, b) => hash32(`${a.pageId}|${a.styleId}`) - hash32(`${b.pageId}|${b.styleId}`))) {
      const k = next.get(r.pageId) ?? existingCount(r.pageId);
      plan.push({ ...r, sortOrder: k });
      next.set(r.pageId, k + 1);
    }
  }
  const blogPages = [...kinds.values()].filter((k) => k.kind).length;
  if (blogPages) ctx.log(`canvas: блоговых статей ${blogPages} из ${pages.length} (по нашему блогу ${[...kinds.values()].filter((k) => k.source === "blog").length}), блоговых шаблонов ${allBlog.length}`);
  // Пересборка на месте (settings.canvasRebuild = метка, 26.12.2026): готовые, ещё не залитые в Pinterest Canvas-пины
  // рисуются заново с теми же шаблоном, текстом и фото — меняется только картинка (например, сезон в заголовке).
  // Строка пина, его тексты, доска и дата в расписании остаются; картинка уйдёт в WordPress заново (wpMediaUrl сброшен).
  type Rebuild = { id: string; hook?: CanvasHook; tags?: Record<string, boolean>; photos: string[]; cutout: boolean; old: Record<string, unknown> };
  const rebuildTag = String((rc.run.settings as { canvasRebuild?: unknown }).canvasRebuild ?? "");
  const rebuildOf = new Map<CanvasPlanRow, Rebuild>();
  if (rebuildTag) {
    const items = await prisma.pinRunItem.findMany({ where: { runId: rc.run.id, kind: "pin", engine: "CANVAS", status: "READY", uploadedAt: null, imagePath: { not: "" }, styleId: { not: null } }, select: { id: true, pageId: true, styleId: true, sortOrder: true, styleParams: true, wpMediaUrl: true, wpMediaId: true } });
    plan.length = 0;
    // Смена шаблона при пересборке (settings.canvasSplit): у каждой статьи `count` пинов переходят на шаблоны своей группы
    // (весенние) с тем же числом фото; фото, текст, доска и дата остаются. Шаблоны «фигура без фона» сюда не берём:
    // вырезку для них пришлось бы считать заново. Блоговые пины и статьи без подходящих шаблонов не трогаем.
    const swapTo = new Map<string, string>();
    if (split) {
      const byPage = new Map<string, typeof items>();
      for (const it of items) byPage.set(it.pageId, [...(byPage.get(it.pageId) ?? []), it]);
      const usedTimes = new Map<string, number>();
      for (const [pageId, list] of byPage) {
        const page = rc.pageById.get(pageId);
        if (!page || kinds.get(pageId)?.kind) continue;
        const aud = pageAudience(rc.recipe.text.audience, page.keyword, page.pageTitle || page.h1, page.niche, page.topic);
        const own = stylesForAudience(ideaStyles.length ? ideaStyles : styles, aud).filter((s) => inSplit(s.id) && !isFigureStyle(s.spec));
        if (!own.length) continue;
        const onPage = new Set(existingByPage.get(pageId) ?? []);
        let need = Math.min(split.count, existingCount(pageId)) - [...onPage].filter((id) => inSplit(id)).length;
        const order = list.filter((it) => !inSplit(it.styleId)).sort((a, b) => hash32(`${rebuildTag}|${a.id}`) - hash32(`${rebuildTag}|${b.id}`));
        for (const it of order) {
          if (need <= 0) break;
          const photos = ((it.styleParams ?? {}) as { photos?: string[] }).photos?.length ?? 0;
          const fit = own.filter((s) => (s.spec.counts as number[]).includes(photos) && !onPage.has(s.id));
          if (!fit.length) continue;
          // Поровну по шаблонам: берём наименее использованный, при равенстве — по жребию от id пина.
          const min = Math.min(...fit.map((s) => usedTimes.get(s.id) ?? 0));
          const pool = fit.filter((s) => (usedTimes.get(s.id) ?? 0) === min);
          const pick = pool[hash32(`${rebuildTag}|${it.id}|style`) % pool.length];
          swapTo.set(it.id, pick.id);
          onPage.add(pick.id);
          usedTimes.set(pick.id, (usedTimes.get(pick.id) ?? 0) + 1);
          need--;
        }
      }
    }
    for (const it of items) {
      const sp = (it.styleParams ?? {}) as { hook?: CanvasHook; tags?: Record<string, boolean>; photos?: string[]; cutout?: boolean; rebuilt?: string };
      if (sp.rebuilt === rebuildTag || !sp.photos?.length || !it.styleId) continue;
      const newStyle = swapTo.get(it.id);
      const row = { pageId: it.pageId, styleId: newStyle ?? it.styleId, sortOrder: it.sortOrder - 2000, photoCount: sp.photos.length } as CanvasPlanRow;
      rebuildOf.set(row, { id: it.id, hook: sp.hook, tags: sp.tags, photos: sp.photos, cutout: !!sp.cutout && !newStyle, old: { ...sp, ...(newStyle ? { oldStyleId: it.styleId } : {}), ...(it.wpMediaUrl ? { oldWpMediaUrl: it.wpMediaUrl, oldWpMediaId: it.wpMediaId } : {}) } });
      plan.push(row);
    }
  }
  await ctx.tick({ done: 0, total: plan.length, label: rebuildTag ? "Canvas: пересборка" : "Canvas-пины" });
  if (!plan.length) return { summary: rebuildTag ? "canvas: пересобирать нечего" : "canvas-пины уже собраны" };

  // хуки для страниц, где они ещё не сохранены
  const needHooks = rebuildTag ? [] : pages.filter((p) => plan.some((r) => r.pageId === p.id) && !(Array.isArray(p.canvasHooks) && (p.canvasHooks as unknown[]).length));
  if (needHooks.length) {
    try {
      const hooks = await generateHooks(rc.ai, {
        pages: needHooks.map((p) => ({ id: p.id, keyword: p.keyword, title: p.pageTitle || p.h1, topic: p.topic, niche: p.niche || rc.site.niche, season: p.seasonWord || p.season || undefined, ideaCount: ideaCountFor(p, rc.recipe.text) || undefined })),
        language: rc.recipe.text.language,
        audience: rc.recipe.text.audience,
        perPage: Math.max(perPage, 3),
      }, { signal: ctx.signal });
      for (const p of needHooks) {
        const h = hooks.get(p.id) ?? [];
        await prisma.pinRunPage.update({ where: { id: p.id }, data: { canvasHooks: h as unknown as Prisma.InputJsonValue } });
        p.canvasHooks = h as unknown as typeof p.canvasHooks;
      }
    } catch (e) {
      if (ctx.signal.aborted) throw ctx.signal.reason instanceof Error ? ctx.signal.reason : e;
      if (e instanceof AiError && e.cls.kind === "fatal_run") return { fatal: e.cls.message };
      ctx.log("hooks failed, fallback to titles", e);
    }
  }

  let done = 0, failed = 0;
  // Домен на пине: домен для ссылок из рецепта, иначе хост страницы, иначе название сайта.
  const siteDomain = rc.settings.siteName.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const domainFor = (url?: string | null) => {
    if (rc.recipe.publishing.linkDomain) return rc.recipe.publishing.linkDomain.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    try { return url ? new URL(url).hostname.replace(/^www\./, "") : siteDomain; } catch { return siteDomain; }
  };
  // Несколько пинов параллельно: большую часть времени пин ждёт скачивания фото и ответа модели (кадрирование),
  // само рисование занимает процессор ~1 с. На 2 ядрах больше 3 одновременно не ставим, чтобы не тормозить сайт.
  // Одно и то же фото в параллельных пинах качаем и размечаем один раз.
  const photoOnce = new Map<string, Promise<Buffer>>();
  const getPhoto = (u: string) => { let p = photoOnce.get(u); if (!p) { p = cachedPhoto(u, ctx.signal); photoOnce.set(u, p); } return p; };
  const accentOf = (page: (typeof rc.pages)[number]) => guessAccent(page.niche || rc.site.niche, page.keyword, page.topic, page.pageTitle || page.h1);

  // Выбор фото один раз на статью: кандидаты равномерно по статье (нужно пинам + 2, от 6 до 10),
  // один вызов модели со зрением сравнивает их и ставит оценки (кэш навсегда), пины получают лучшие
  // фото без повторов между собой. Сбой оценки — фото идут как есть, по порядку статьи.
  type PageChoice = { byRow: Map<number, string[]>; ranks: Map<string, PhotoRank> };
  const choiceOnce = new Map<string, Promise<PageChoice>>();
  const subjectOnce = new Map<string, ReturnType<typeof subjectBoxFor>>();
  let assessed = 0, cutTried = 0, cutUsed = 0, photoSwaps = 0;
  /**
   * Меняет местами адреса фото между фото-пином и запасным фото той же статьи: пин получает лучшее оценённое фото.
   * Трогаем только пины, ещё не загруженные в WordPress и без текста — после этого фото уже привязано к пину.
   */
  const swapPhotoPins = async (pageId: string, cands: Array<{ url: string; index: number; score: number; bad: boolean }>): Promise<number> => {
    const good = cands.filter((c) => !c.bad).sort((a, b) => b.score - a.score || a.index - b.index).map((c) => c.url);
    if (!good.length) return 0;
    const items = await prisma.pinRunItem.findMany({ where: { runId: rc.run.id, pageId, engine: "PHOTO", status: { in: ["READY", "POOL"] } }, select: { id: true, status: true, sourceImageUrl: true, wpMediaUrl: true, title: true, uploadedAt: true, sourceImagePath: true, imagePath: true, thumbPath: true, imageW: true, imageH: true } });
    const pins = items.filter((i) => i.status === "READY"), pool = items.filter((i) => i.status === "POOL");
    const want = good.slice(0, pins.length);
    const free = want.filter((u) => !pins.some((p) => p.sourceImageUrl === u));
    let n = 0;
    for (const pin of pins) {
      if (want.includes(pin.sourceImageUrl) || pin.wpMediaUrl || pin.title || pin.uploadedAt) continue;
      const url = free.shift();
      if (!url) break;
      const spare = pool.find((x) => x.sourceImageUrl === url);
      if (!spare) continue;
      const f = (x: typeof pin) => ({ sourceImageUrl: x.sourceImageUrl, sourceImagePath: x.sourceImagePath, imagePath: x.imagePath, thumbPath: x.thumbPath, imageW: x.imageW, imageH: x.imageH });
      await prisma.$transaction([
        prisma.pinRunItem.update({ where: { id: pin.id }, data: f(spare) }),
        prisma.pinRunItem.update({ where: { id: spare.id }, data: f(pin) }),
      ]);
      n++;
    }
    return n;
  };
  const cutOnce = new Map<string, ReturnType<typeof cutoutFor>>();
  const cutOn = cutoutAvailable();
  const choiceFor = (page: (typeof rc.pages)[number]): Promise<PageChoice> => {
    let c = choiceOnce.get(page.id);
    if (c) return c;
    c = (async () => {
      const urls = poolByPage.get(page.id) ?? [];
      const rows = plan.filter((r) => r.pageId === page.id).sort((a, b) => a.sortOrder - b.sortOrder);
      const need = rows.reduce((sum, r) => sum + r.photoCount, 0);
      const idx = spreadIndices(urls.length, candidateCount(need, urls.length));
      const accent = accentOf(page);
      const loaded: Array<{ url: string; index: number; photo: Buffer }> = [];
      for (const i of idx) { try { loaded.push({ url: urls[i], index: i, photo: await getPhoto(urls[i]) }); } catch { /* битое фото — не кандидат */ } }
      const ranks = (await rankPhotos(rc.ai, loaded, accent, page.keyword || page.topic, (m) => ctx.log(m))) ?? new Map<string, PhotoRank>();
      assessed += loaded.length;
      const cands = loaded.map((c) => {
        const r = ranks.get(c.url);
        return { url: c.url, index: c.index, score: r?.score ?? 5, bad: !!r?.flags.some((f) => BAD_PHOTO_FLAGS.has(f) || f === "duplicate"), hard: !!r?.flags.some((f) => f === "text" || f === "collage") };
      });
      const lists = assignPhotos(cands, rows.map((r) => r.photoCount));
      // Фото-пины статьи (16.12.2026, слово владельца): брать из уже оценённых фото — лучшие без плохих флагов, чтобы
      // мужское фото, коллаж или кадр не по теме не ушли в Pinterest. Оценка та же, что для Canvas: расхода не добавляет.
      try { photoSwaps += await swapPhotoPins(page.id, cands); } catch (e) { ctx.log(`photo pins swap failed page=${page.id.slice(0, 8)}`, e); }
      return { byRow: new Map(rows.map((r, k) => [r.sortOrder, lists[k] ?? []])), ranks };
    })();
    choiceOnce.set(page.id, c);
    return c;
  };
  await runQueue(plan, CANVAS_CONCURRENCY, async (row) => {
    const page = rc.pageById.get(row.pageId);
    const style = styleById.get(row.styleId);
    if (!page || !style) { failed++; return; }
    try {
      const seed = hash32(`${rc.settings.seed}|${page.id}|${row.styleId}|${row.sortOrder}`);
      const rb = rebuildOf.get(row);
      const choice: PageChoice = rb ? { byRow: new Map([[row.sortOrder, rb.photos]]), ranks: new Map<string, PhotoRank>() } : await choiceFor(page);
      const chosen = choice.byRow.get(row.sortOrder) ?? [];
      const photos: Buffer[] = [];
      const photoUrls: string[] = [];
      for (const u of chosen) { try { photos.push(await getPhoto(u)); photoUrls.push(u); } catch { /* битое фото */ } }
      if (!photos.length) throw new Error("Нет доступных фото статьи");
      // Профиль акцента для умной обрезки: ниша сайта и ключ страницы (ногти, волосы, одежда…).
      const accent = accentOf(page);
      // Рамки объектов от модели со зрением (кэш на фото), только для выбранных фото: кадр без срезанных голов.
      const subjects = await Promise.all(photoUrls.map((u, i) => {
        const key = `${u}|${accent}`;
        let sb = subjectOnce.get(key);
        if (!sb) { sb = subjectBoxFor(rc.ai, u, photos[i], accent, (m) => ctx.log(m)); subjectOnce.set(key, sb); }
        return sb;
      }));
      // Фигура без фона (2026-12-12): только шаблонам «фигура на ровном поле» и только фото в рост (по оценке фото).
      // Вырезку берём, лишь если она прошла строгую проверку (canvas/cutout.ts); иначе пин идёт обычным фото.
      let cutout: Buffer | null = null;
      const st0 = style.spec.studio;
      const figureTpl = isFigureStyle(style.spec);
      const framing = choice.ranks.get(photoUrls[0])?.framing;
      if (cutOn && (!rb || rb.cutout) && (photos.length === 1 || st0?.mod?.kind === "cutboard") && figureTpl && (!framing || framing === "full")) {
        let c = cutOnce.get(photoUrls[0]);
        if (!c) { c = cutoutFor(photoUrls[0], (m) => ctx.log(m), ctx.signal); cutOnce.set(photoUrls[0], c); cutTried++; }
        const cut = await c;
        if (cut) {
          cutout = cut.png; cutUsed++;
          // Рамка фигуры — точно по маске; точку фокуса (лицо) оставляем от модели со зрением, если она внутри рамки.
          const s0 = subjects[0], b = cut.box;
          const inside = s0 && s0.fx >= b.x0 && s0.fx <= b.x1 && s0.fy >= b.y0 && s0.fy <= b.y1;
          subjects[0] = { ...b, fx: inside ? s0.fx : (b.x0 + b.x1) / 2, fy: inside ? s0.fy : b.y0 + (b.y1 - b.y0) * 0.15 };
        }
      }
      const hooks = (page.canvasHooks as unknown as CanvasHook[] | null) ?? [];
      const keepSeason = pageHasSeason({ season: page.seasonWord || page.season, keyword: page.keyword, title: page.pageTitle || page.h1 });
      const hook = rb?.hook ?? seasonSafeHook(hooks.length ? hooks[row.sortOrder % hooks.length] : { title: page.keyword }, keepSeason);
      // Элементы пина по процентам рецепта (как у ИИ-пинов): сезон/год — в кикер, число — только
      // если стиль умеет цифру (обязательная цифра стиля ставится всегда), призыв и имя сайта — по жребию.
      const rolled = decideElements(`${page.id}|${row.styleId}|${row.sortOrder}`, rc.recipe.text);
      // Пересборка: год, число, призыв и имя сайта — как на прежней картинке; сезон — по нынешней настройке прогона.
      const tags = rb?.tags ? { ...rolled, ...rb.tags, season: rolled.season } : rolled;
      const info = kinds.get(page.id);
      const blogKind = info?.kind && isBlog(style) ? info.kind : null;
      // Блоговая статья: цифра — число шагов / пунктов статьи (из нашего блога или заголовка), а не число фото.
      const ideaCount = blogKind ? (info?.count ?? 0) : langIdeaCount(rc.recipe.text.language, ideaCountFor(page, rc.recipe.text));
      const numberRequired = style.spec.number?.mode === "required";
      const showNumber = ideaCount >= 3 && !!style.spec.number && (numberRequired || tags.number || !!blogKind);
      const lang = rc.recipe.text.language;
      // Сезон — только если он есть в ключе страницы; сезон по текущей дате не подставляем.
      const seasonTxt = tags.season && (page.seasonWord || page.season) ? (page.seasonWord || seasonWord((page.season === "autumn" ? "fall" : page.season) as "fall" | "winter" | "spring" | "summer", lang)) : "";
      const yearTxt = tags.year ? pinYearFor(rc.recipe.text, page) : "";
      const kickerParts = [seasonTxt, yearTxt].filter(Boolean);
      // Блоговая статья: надзаголовок по типу («Step-by-step guide», «Checklist»…), год — следом, если выпал.
      const kicker = blogKind ? [kindKicker(blogKind, rc.recipe.text.language), yearTxt].filter(Boolean).join(" ") : kickerParts.length ? kickerParts.join(" ") : hook.kicker;
      // Наборы шрифтов отбираются по письменности языка пина (латинские наборы не идут на кириллицу).
      const recipe = { ...toRecipe(style.spec, seed, photos.length, { script: scriptForLanguage(lang) }), accent, lang };
      const r = await renderPin({ recipe, photos, subjects, cutout, captions: studioCaptions(accent, seed, lang, pinYearFor(rc.recipe.text, page), pageAudience(rc.recipe.text.audience, page.keyword, page.pageTitle || page.h1, page.niche, page.topic)), texts: { title: seasonTxt ? withSeason(hook.title, seasonTxt, page.keyword) : hook.title, focus: hook.focus, kicker, cta: tags.cta ? hook.cta : undefined, domain: tags.siteName ? (rc.recipe.text.siteName.trim() || domainFor(page.finalUrl || page.url)) : undefined, number: showNumber ? String(ideaCount) : undefined, ...(showNumber && hook.titleNum && needsNumberCase(lang, ideaCount) ? { titleNum: seasonTxt ? withSeason(hook.titleNum, seasonTxt, page.keyword) : hook.titleNum, focusNum: hook.focusNum } : {}) }, seed });
      if (rb) {
        const rel = itemImageRel(rc.run.id, rb.id), thumbRel = itemThumbRel(rc.run.id, rb.id);
        await writeFileAtomic(rel, r.jpeg);
        await writeFileAtomic(thumbRel, await makeThumb(r.jpeg));
        await prisma.pinRunItem.update({ where: { id: rb.id }, data: { styleId: row.styleId, imagePath: rel, thumbPath: thumbRel, imageW: r.width, imageH: r.height, wpMediaUrl: "", wpMediaId: null, styleParams: { ...rb.old, hook, tags, ideaCount, photos: photoUrls, photoCount: photos.length, cutout: !!cutout, issues: r.issues, rebuilt: rebuildTag } as object } });
        done++;
        await ctx.tick({ done, total: plan.length, label: `Canvas: пересборка ${done}/${plan.length}` });
        return;
      }
      const item = await prisma.pinRunItem.create({
        data: { runId: rc.run.id, pageId: page.id, siteId: rc.site.id, kind: "pin", engine: "CANVAS", styleId: row.styleId, sourceImageUrl: chosen[0] ?? "", sortOrder: 2000 + row.sortOrder, status: "PENDING", title: "", styleParams: { hook, tags, ideaCount, photos: photoUrls, photoScores: photoUrls.map((u) => choice.ranks.get(u)?.score ?? null), photoCount: photos.length, cutout: !!cutout, issues: r.issues } as object },
      });
      const rel = itemImageRel(rc.run.id, item.id);
      await writeFileAtomic(rel, r.jpeg);
      const thumbRel = itemThumbRel(rc.run.id, item.id);
      await writeFileAtomic(thumbRel, await makeThumb(r.jpeg));
      await prisma.pinRunItem.update({ where: { id: item.id }, data: { imagePath: rel, thumbPath: thumbRel, imageW: r.width, imageH: r.height, status: "READY" } });
    } catch (e) {
      failed++;
      ctx.log(`canvas pin failed page=${page.id.slice(0, 8)} style=${row.styleId}`, e);
    }
    done++;
    await ctx.tick({ done, total: plan.length, label: `Canvas ${done}/${plan.length}` });
  }, ctx.signal);
  if (ctx.signal.aborted) throw ctx.signal.reason instanceof Error ? ctx.signal.reason : new Error("aborted");
  return { summary: `canvas: ${done - failed} готово, ${failed} с ошибкой; фото оценено: ${assessed}; фото-пинов заменено на лучшие: ${photoSwaps}${cutTried ? `; фигур без фона: ${cutUsed} из ${cutTried} проверенных фото` : ""}` };
};
