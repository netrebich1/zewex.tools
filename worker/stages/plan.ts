import { prisma } from "@/lib/db";
import { planAiPins, resolveAiQuota } from "@/lib/pins/plan/aiPlan";
import { planPinoraPins } from "@/lib/pins/plan/pinoraPlan";
import { buildPinoraParams } from "@/lib/pins/prompts/pinora";
import { decideElements, pinYearFor, pinSiteName } from "@/lib/pins/prompts/elements";
import { allowedPinoraTypes } from "@/lib/pins/recipeForm";
import { nicheLabel } from "@/lib/pins/prompts/pinoraTypes";
import { ideaCountFor } from "@/lib/pins/types";
import { hash32 } from "@/lib/pins/plan/seed";
import { articleKindsFor } from "@/lib/pins/articleKind";
import { blogAiStylesFor, blogNarrowStylesFor, blogUniversalStyles, getAiStyle, isBlogAiStyle, universalShare } from "@/lib/pins/prompts/aiStyles";
import type { StageHandler } from "./index";
import { loadRunCtx } from "./_shared";

/**
 * Этап plan: создаёт пустые элементы ИИ-пинов и Pinora-пинов по рецепту
 * (стиль / тип уже назначен, промта и картинки ещё нет). Canvas планируется своим этапом.
 */
export const plan: StageHandler = async (ctx) => {
  const rc = await loadRunCtx(ctx);
  const todo = rc.pages.filter((p) => !p.plannedAt && p.keyword);
  await ctx.tick({ done: 0, total: todo.length, label: "План пинов" });
  if (!todo.length) return { summary: "план уже построен" };

  const { ai: perPageAi, pinora: perPagePinora } = rc.recipe.mix;
  const sets = await prisma.pinSet.findMany({ where: { siteId: rc.site.id, setKind: "ai", id: { in: rc.recipe.sets.aiSetIds } } });
  // Блоговые статьи (2026-10-26, lib/pins/articleKind.ts) получают ИИ-пины из блоговых стилей своего типа
  // (категория blog в ai-styles.json); подборки — из наборов сайта без блоговых стилей. С 2026-11-04: если в наборах
  // прогона есть блоговые стили (набор вроде «Blog Small»), блоговые статьи берут стили только из них.
  const kinds = await articleKindsFor(rc.site.wpConnectionId, todo);
  const blogTodo = todo.filter((p) => kinds.get(p.id)?.kind);
  const ideaTodo = todo.filter((p) => !kinds.get(p.id)?.kind);
  const perPageBlogAi = rc.recipe.blog.ai;
  if (perPageAi > 0 && !sets.length && ideaTodo.length) return { fatal: "В рецепте включены ИИ-пины, но не выбран ни один набор стилей. Откройте настройки сайта → Стили." };
  // Ниша Pinora: заданная в прогоне для всех статей, либо «авто» — по каждой статье; типы — только допустимые для ниши.
  const pinoraNiche = rc.recipe.sets.pinoraNiche && rc.recipe.sets.pinoraNiche !== "auto" ? rc.recipe.sets.pinoraNiche : "";
  const pinoraTypes = rc.recipe.sets.pinoraTypes.filter((t) => allowedPinoraTypes(pinoraNiche || "auto").includes(t));
  // Pinora делается только подборкам: в чисто блоговом прогоне типы Pinora не нужны.
  if (perPagePinora > 0 && ideaTodo.length && !pinoraTypes.length) return { fatal: `В настройках прогона включены Pinora-пины, но не выбран ни один тип Pinora${pinoraNiche ? ` для ниши «${nicheLabel(pinoraNiche)}»` : " (для ниши «авто» нужны универсальные типы)"}.` };
  const exclusions = await prisma.pinStyleExclusion.findMany({ where: { siteId: rc.site.id, kind: "ai" }, select: { topic: true, styleId: true } });

  const existing = await prisma.pinRunItem.groupBy({ by: ["pageId", "engine"], where: { runId: rc.run.id, status: { notIn: ["REMOVED"] } }, _count: { _all: true } });
  const countOf = (pageId: string, engine: "OPENAI" | "PINORA") => existing.find((e) => e.pageId === pageId && e.engine === engine)?._count._all ?? 0;

  const usedCounts = new Map<string, number>();
  const prior = await prisma.pinRunItem.groupBy({ by: ["styleId"], where: { runId: rc.run.id, engine: "OPENAI" }, _count: { _all: true } });
  for (const p of prior) if (p.styleId) usedCounts.set(p.styleId, p._count._all);

  // Чисто блоговый набор подборкам не нужен, если в прогоне есть наборы с обычными стилями.
  const withIdeaStyles = sets.filter((s) => (s.styleIds as string[]).some((id) => !isBlogAiStyle(id)));
  const ideaSets = (withIdeaStyles.length ? withIdeaStyles : sets).map((s) => {
    const ids = s.styleIds as string[];
    const noBlog = ids.filter((id) => !isBlogAiStyle(id));
    const nicheStyles = (s.meta as { nicheStyles?: Record<string, string[]> } | null)?.nicheStyles;
    return { id: s.id, name: s.name, topic: s.topic, styleIds: noBlog.length ? noBlog : ids, nicheStyles };
  });
  // Владелец 11.12.2026: два пина на один URL не должны быть одного типа. Семья = стиль без номера варианта
  // (big-type-minimal-1…5): внутри страницы семьи не повторяются, пока в наборе есть другие; учитываем и пины
  // этой страницы в прогоне, и ИИ-пины того же URL из прошлых прогонов сайта (мягко: кончились семьи — берём любую).
  const styleFamily = (id: string) => getAiStyle(id)?.variantOf ?? id;
  const ownStyles = new Map<string, string[]>();
  for (const it of await prisma.pinRunItem.findMany({ where: { runId: rc.run.id, engine: "OPENAI", status: { notIn: ["REMOVED"] }, pageId: { in: ideaTodo.map((p) => p.id) } }, select: { pageId: true, styleId: true } })) {
    if (it.styleId) ownStyles.set(it.pageId, [...(ownStyles.get(it.pageId) ?? []), it.styleId]);
  }
  const priorStyles = new Map<string, string[]>();
  const urlsOf = [...new Set(ideaTodo.map((p) => p.url))];
  for (let i = 0; i < urlsOf.length && perPageAi > 0; i += 300) {
    const rows = await prisma.pinRunItem.findMany({
      where: { siteId: rc.site.id, engine: "OPENAI", status: { notIn: ["REMOVED"] }, runId: { not: rc.run.id }, page: { url: { in: urlsOf.slice(i, i + 300) } } },
      select: { styleId: true, page: { select: { url: true } } },
    });
    for (const r of rows) if (r.styleId) priorStyles.set(r.page.url, [...(priorStyles.get(r.page.url) ?? []), r.styleId]);
  }
  const aiRows = perPageAi > 0
    ? planAiPins({
        pages: ideaTodo.map((p) => ({ id: p.id, topic: p.topic, existingAiCount: countOf(p.id, "OPENAI"), quota: p.pinQuota, existingStyleIds: ownStyles.get(p.id), priorStyleIds: priorStyles.get(p.url), niche: p.niche })),
        familyOf: styleFamily,
        sets: ideaSets,
        exclusions,
        perPage: perPageAi,
        seed: rc.settings.seed,
        usedCounts,
        splitSets: !!rc.recipe.sets.aiSplit,
        setWeights: rc.recipe.sets.aiSplit ? rc.recipe.sets.aiSetWeights : undefined,
      })
    : [];
  // Блоговые статьи — свой набор прогона (recipe.blog.ai), а не общий mix.ai.
  if (perPageBlogAi > 0 && blogTodo.length) {
    const byKind = new Map<string, typeof blogTodo>();
    for (const p of blogTodo) { const k = kinds.get(p.id)!.kind!; byKind.set(k, [...(byKind.get(k) ?? []), p]); }
    // у блоговых стилей по 5 подстилей — одной статье разные стили, а не два подстиля одного
    const familyOf = (id: string) => getAiStyle(id)?.variantOf ?? id;
    // Блоговые стили наборов прогона: есть — выбор ниже идёт только среди них.
    const setBlog = new Set(sets.flatMap((s) => (s.styleIds as string[]).filter((id) => isBlogAiStyle(id))));
    const fromSet = (ids: string[]) => (setBlog.size ? ids.filter((id) => setBlog.has(id)) : ids);
    const universal = fromSet(blogUniversalStyles().map((s) => s.id));
    for (const [kind, list] of byKind) {
      // Не меньше половины ИИ-пинов статьи — универсальные стили (каркас + подстройка под тему), остальное — узкие
      // стили под тип статьи; узких под тип нет — все из универсальных. Без универсальных — стили типа статьи
      // (из набора; в наборе нет стилей этого типа — весь блоговый набор).
      const narrow = fromSet(blogNarrowStylesFor(kind).map((s) => s.id));
      if (!universal.length) {
        const own = fromSet(blogAiStylesFor(kind).map((s) => s.id));
        aiRows.push(...planAiPins({
          pages: list.map((p) => ({ id: p.id, topic: "", existingAiCount: countOf(p.id, "OPENAI"), quota: p.pinQuota })),
          sets: [{ id: "blog", name: "Blog", topic: "", styleIds: own.length ? own : [...setBlog] }],
          exclusions, perPage: perPageBlogAi, seed: hash32(`${rc.settings.seed}|blog|${kind}`), usedCounts, familyOf,
        }));
        continue;
      }
      const quotaOf = (p: (typeof list)[number]) => resolveAiQuota({ quota: p.pinQuota }, perPageBlogAi);
      const uniRows = planAiPins({
        pages: list.map((p) => ({ id: p.id, topic: "", existingAiCount: countOf(p.id, "OPENAI"), quota: narrow.length ? universalShare(quotaOf(p)) : quotaOf(p) })),
        sets: [{ id: "blog", name: "Blog", topic: "", styleIds: universal }],
        exclusions, perPage: perPageBlogAi, seed: hash32(`${rc.settings.seed}|blog-uni|${kind}`), usedCounts, familyOf,
      });
      aiRows.push(...uniRows);
      if (!narrow.length) continue;
      aiRows.push(...planAiPins({
        pages: list.map((p) => {
          const mine = uniRows.filter((r) => r.pageId === p.id);
          return { id: p.id, topic: "", existingAiCount: countOf(p.id, "OPENAI") + mine.length, quota: quotaOf(p), existingStyleIds: mine.map((r) => r.styleId) };
        }),
        sets: [{ id: "blog", name: "Blog", topic: "", styleIds: narrow }],
        exclusions, perPage: perPageBlogAi, seed: hash32(`${rc.settings.seed}|blog|${kind}`), usedCounts, familyOf,
      }));
    }
  }
  const pinoraRows = perPagePinora > 0
    ? planPinoraPins({ pages: ideaTodo.map((p) => ({ id: p.id, niche: pinoraNiche || p.niche || rc.site.niche, existingPinoraCount: countOf(p.id, "PINORA") })), types: pinoraTypes, perPage: perPagePinora, seed: rc.settings.seed })
    : [];

  const siteName = pinSiteName(rc.recipe.text, { linkDomain: rc.recipe.publishing.linkDomain, siteName: rc.settings.siteName });
  const data = [
    ...aiRows.map((r) => ({ runId: rc.run.id, pageId: r.pageId, siteId: rc.site.id, kind: "pin", engine: "OPENAI" as const, styleId: r.styleId, sortOrder: r.sortOrder, styleParams: { setId: r.setId } })),
    ...pinoraRows.map((r) => {
      const page = rc.pageById.get(r.pageId)!;
      const id = `${rc.run.id}|${r.pageId}|pinora|${r.sortOrder}`;
      const tags = decideElements(id, rc.recipe.text);
      const params = buildPinoraParams({ type: r.pinType, niche: r.niche || page.niche || rc.site.niche, seed: hash32(id), tags, keyword: page.keyword, pageTitle: page.pageTitle, siteName, ideaCount: ideaCountFor(page, rc.recipe.text) || undefined, year: tags.year ? pinYearFor(rc.recipe.text, page) : undefined, season: tags.season ? page.seasonWord || page.season : undefined });
      return { runId: rc.run.id, pageId: r.pageId, siteId: rc.site.id, kind: "pin", engine: "PINORA" as const, pinType: r.pinType, sortOrder: 500 + r.sortOrder, styleParams: params as object };
    }),
  ];
  if (data.length) await prisma.pinRunItem.createMany({ data });
  for (const p of todo) {
    const set = aiRows.find((r) => r.pageId === p.id && r.setId !== "blog");
    await prisma.pinRunPage.update({ where: { id: p.id }, data: { plannedAt: new Date(), pinSetId: set?.setId ?? p.pinSetId } });
  }
  await ctx.tick({ done: todo.length, total: todo.length, label: "План построен" });
  const blogAi = aiRows.filter((r) => r.setId === "blog").length;
  return { summary: `план: ${aiRows.length} ИИ${blogAi ? ` (из них блоговых ${blogAi} для ${blogTodo.length} статей)` : ""}, ${pinoraRows.length} Pinora` };
};
