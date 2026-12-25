/**
 * Article Copy: повторная проверка кадров уже ОПУБЛИКОВАННОЙ мешап-статьи (владелец 16.12.2026: в женских статьях запуска
 * 14.12 оказались мужчины, дети, пары, свадьбы — кадры «похожих тем»). Каждый кадр заново смотрит модель зрения с теми же
 * правилами, что и при сборке (copyVisionVerdict: кто в кадре, свадьба, качество, тема, коллаж, крупный текст).
 * Плохие кадры убираются вместе со своими секциями, статья уходит на этап «Сборка» и переопубликовывается в ТУ ЖЕ запись
 * WordPress (publish обновляет запись по wpPostId) — адрес статьи не меняется, число идей в заголовке пересчитывается.
 * Если хороших кадров остаётся меньше minKeep — статья не трогается и помечается needRefill (нужен добор кадров).
 * Итог пишется в Article.cursor.copy.recheck; статья с этой отметкой повторно не проверяется.
 */
import { prisma } from "@/lib/db";
import { removePath } from "@/lib/articles/storage";
import { buildCopyArticle, copyVisionVerdict, seasonOfSet } from "./auto";
import { copySettings } from "./build";
import { SHARED_TEAM } from "./keys";

export type RecheckResult = { articleId: string; state: "clean" | "fixed" | "needRefill" | "skipped"; checked: number; removed: number; left: number; why: Record<string, number>; note?: string };

export async function recheckCopyArticle(articleId: string, opts: { dry?: boolean; minKeep?: number } = {}): Promise<RecheckResult> {
  const minKeep = opts.minKeep ?? 10;
  const skip = (note: string): RecheckResult => ({ articleId, state: "skipped", checked: 0, removed: 0, left: 0, why: {}, note });
  const [a, ca] = await Promise.all([
    prisma.article.findUnique({ where: { id: articleId }, select: { id: true, status: true, teamId: true, siteId: true, createdById: true, wpPostId: true, cursor: true } }),
    prisma.copyArticle.findUnique({ where: { articleId }, select: { core: true, niche: true } }),
  ]);
  if (!a || !ca) return skip("не мешап-статья");
  if (a.status !== "COMPLETED" || !a.wpPostId) return skip(`статус ${a.status}`);
  if (!a.createdById) return skip("нет автора для ключей ИИ");
  const cur = (a.cursor ?? {}) as Record<string, unknown> & { copy?: Record<string, unknown> };
  if (cur.copy?.recheck && !opts.dry) return skip("уже проверена");

  const photos = await prisma.artPhoto.findMany({ where: { articleId, excluded: false }, orderBy: { position: "asc" } });
  const ctx = { userId: a.createdById, teamId: a.teamId, siteId: a.siteId };
  const why: Record<string, number> = {};
  let aiErrors = 0;
  const verdicts = await Promise.all(photos.map(async (p) => {
    try {
      const url = p.wpUrl ?? p.publicUrl;
      if (!url) return null;
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) return null;
      const v = await copyVisionVerdict(ctx, Buffer.from(await res.arrayBuffer()), ca.core, ca.niche);
      // Сбой запроса к ИИ — кадр остаётся: убираем только то, что модель увидела и забраковала.
      if (v === "error") { aiErrors++; return null; }
      return v;
    } catch { return null; }
  }));
  // 17.12: ключ команды без денег — все запросы падали, и статья помечалась «чистой» без проверки. Если ИИ не ответил
  // хотя бы на пятую часть кадров, статья не помечается и будет проверена при следующем запуске.
  if (photos.length && aiErrors > photos.length / 5) return { ...skip(`проверка ИИ не ответила на ${aiErrors} из ${photos.length} кадров (ключ, баланс?)`), checked: photos.length };
  const bad = photos.filter((_, i) => verdicts[i]);
  for (const v of verdicts) if (v) why[v] = (why[v] ?? 0) + 1;
  const left = photos.length - bad.length;
  const base: Omit<RecheckResult, "state"> = { articleId, checked: photos.length, removed: bad.length, left, why };
  if (opts.dry) return { ...base, state: !bad.length ? "clean" : left < minKeep ? "needRefill" : "fixed" };

  const mark = (state: string, extra: Record<string, unknown> = {}) => ({ ...cur, copy: { ...(cur.copy ?? {}), recheck: { at: new Date().toISOString(), state, checked: photos.length, removed: bad.length, why, ...extra } } });
  if (!bad.length) {
    await prisma.article.update({ where: { id: articleId }, data: { cursor: mark("clean") as object } });
    return { ...base, state: "clean" };
  }
  if (left < minKeep) {
    await prisma.article.update({ where: { id: articleId }, data: { cursor: mark("needRefill", { removed: 0, wouldRemove: bad.length }) as object } });
    return { ...base, state: "needRefill", removed: 0, left: photos.length };
  }

  // Как при одобрении модератором с исключёнными фото (moderation.approveArticle): секции и кадры убираются, остальное перенумеровывается.
  const ids = bad.map((p) => p.id);
  const removedLog = bad.map((p) => ({ sha: p.sha256, why: verdicts[photos.indexOf(p)], wpUrl: p.wpUrl }));
  await prisma.artSection.deleteMany({ where: { articleId, photoId: { in: ids } } });
  await prisma.artPhoto.deleteMany({ where: { id: { in: ids } } });
  for (const p of bad) {
    if (p.path) await removePath(p.path).catch(() => {});
    if (p.thumbPath) await removePath(p.thumbPath).catch(() => {});
  }
  const keep = photos.filter((p) => !ids.includes(p.id));
  const sections = await prisma.artSection.findMany({ where: { articleId, photoId: { not: null } } });
  await prisma.$transaction(async (tx) => {
    for (const s of sections) await tx.artSection.update({ where: { id: s.id }, data: { position: -(Math.abs(s.position) || 1) } });
    for (let i = 0; i < keep.length; i++) {
      await tx.artPhoto.update({ where: { id: keep[i].id }, data: { position: i + 1 } });
      const sec = sections.find((s) => s.photoId === keep[i].id);
      if (!sec) continue;
      const raw = sec.heading || "";
      const heading = /^\s*\d+\s*[.)\-–]\s*/.test(raw) ? `${i + 1}. ${raw.replace(/^\s*\d+\s*[.)\-–]\s*/, "").trim()}` : undefined;
      await tx.artSection.update({ where: { id: sec.id }, data: { position: i + 1, heading } });
    }
  }, { timeout: 60_000 });
  await prisma.copyArticle.update({ where: { articleId }, data: { photos: keep.length } });
  const r = await prisma.article.updateMany({
    where: { id: articleId, status: "COMPLETED" },
    data: { status: "PENDING", stage: "assemble", attempts: 0, publishAttempts: 0, error: null, errorStage: null, nextRunAt: null, photoCount: keep.length, cursor: { ...mark("fixed", { removedPhotos: removedLog }), reviewApproved: true } as object },
  });
  if (!r.count) return { ...base, state: "skipped", note: "статус статьи изменился во время проверки" };
  return { ...base, state: "fixed" };
}

/**
 * Добор: статья, где после проверки осталось бы меньше minKeep кадров (recheck.state = needRefill). Кадры набираются заново
 * по правилам режима «только опубликованные» (buildCopyArticle c replaceArticleId + pubOnly), текст пишется заново, адрес и
 * запись WP прежние. Не набралось — статья остаётся как есть с отметкой refillFailed и причиной.
 */
export async function refillCopyArticle(articleId: string, photos = 25): Promise<{ articleId: string; ok: boolean; photos: number; note: string }> {
  const [a, ca, st] = await Promise.all([
    prisma.article.findUnique({ where: { id: articleId }, select: { id: true, status: true, cursor: true, wpPostId: true, focusKeyword: true, site: { select: { id: true, teamId: true, name: true, nicheCode: true } } } }),
    prisma.copyArticle.findUnique({ where: { articleId }, select: { core: true, niche: true } }),
    copySettings(),
  ]);
  if (!a || !ca) return { articleId, ok: false, photos: 0, note: "не мешап-статья" };
  if (a.status !== "COMPLETED" || !a.wpPostId) return { articleId, ok: false, photos: 0, note: `статус ${a.status}` };
  // Статья из банка тем (Spring 2027): доноры по focusKeyword, а не по ядру из карты.
  const topic = a.focusKeyword.trim().toLowerCase() === ca.core ? await prisma.copyTopic.findFirst({ where: { focus: ca.core, niche: ca.niche }, select: { focus: true, titles: true, setKey: true } }) : null;
  const row = topic ? { niche: ca.niche, core: ca.core, formulations: [] } : await prisma.copyCore.findFirst({ where: { teamId: st.sharedBank ? SHARED_TEAM : a.site.teamId, niche: ca.niche, core: ca.core }, select: { niche: true, core: true, formulations: true } });
  const r = row
    ? await buildCopyArticle(a.site, st, row, { ...(topic ? { topic: { focus: topic.focus, titles: (topic.titles as string[] | null) ?? [], season: seasonOfSet(topic.setKey) } } : {}), replaceArticleId: articleId, pubOnly: true, photos }).catch((e) => ({ ok: false as const, core: ca.core, reason: e instanceof Error ? e.message : String(e) }))
    : { ok: false as const, core: ca.core, reason: "ядра нет в карте" };
  if (r.ok) return { articleId, ok: true, photos: r.photos, note: `из похожих тем ${r.related}` };
  const cur = (a.cursor ?? {}) as Record<string, unknown> & { copy?: Record<string, unknown> };
  await prisma.article.updateMany({ where: { id: articleId, status: "COMPLETED" }, data: { cursor: { ...cur, copy: { ...(cur.copy ?? {}), recheck: { ...((cur.copy?.recheck as object) ?? {}), state: "refillFailed", refillNote: r.reason.slice(0, 300) } } } as object } });
  return { articleId, ok: false, photos: 0, note: r.reason };
}
