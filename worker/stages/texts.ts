import { itemYear, pinSiteName } from "@/lib/pins/prompts/elements";
import { applyYear } from "@/lib/pins/texts/rules";
import { prisma } from "@/lib/db";
import { generatePinTexts, type TextItem } from "@/lib/pins/texts/generate";
import { dedupeTitles } from "@/lib/pins/texts/dedupe";
import { AiError } from "@/lib/pins/ai/errors";
import { LIMITS } from "@/lib/pins/types";
import type { StageHandler } from "./index";
import { chunk, failItem, loadRunCtx, notRetryYet, okPatch, type ItemOutcome } from "./_shared";

/** Этап texts: заголовок, описание и alt для одобренных пинов с картинкой; затем уникализация заголовков прогона. */
/** Тип блоговой статьи для текстов пина (сохранён на этапе meta); подборкам — ничего. */
const ARTICLE_TYPES: Record<string, string> = { how_to: "step-by-step how-to guide", tips: "tips list", checklist: "checklist", fix: "problem and fix guide", explain: "explainer (why / what is)", compare: "comparison / buying guide", recipe: "recipe", plan: "plan / program" };
function articleFor(page: { articleKind: string; kindInfo: unknown }): TextItem["article"] {
  if (!page.articleKind || page.articleKind === "ideas") return undefined;
  const info = (page.kindInfo ?? {}) as { count?: number | null; points?: string[] };
  return { type: ARTICLE_TYPES[page.articleKind] ?? "how-to article", count: info.count ?? null, points: Array.isArray(info.points) ? info.points.map(String) : [] };
}

export const texts: StageHandler = async (ctx) => {
  const rc = await loadRunCtx(ctx);
  const items = await prisma.pinRunItem.findMany({
    where: {
      runId: rc.run.id, status: "READY", moderation: "APPROVED",
      AND: [
        { OR: [{ title: "" }, { description: "" }, { altText: "" }] },
        { OR: [{ imagePath: { not: "" } }, { sourceImageUrl: { not: "" } }] },
        notRetryYet(),
      ],
    },
    orderBy: { sortOrder: "asc" },
    include: { page: { select: { keyword: true, topic: true, pageTitle: true, h1: true, url: true, finalUrl: true, season: true, seasonWord: true, boards: true, articleKind: true, kindInfo: true } } },
  });
  await ctx.tick({ done: 0, total: items.length, label: "Тексты" });
  const acc: ItemOutcome = { retry: 0 };
  let done = 0;
  // minBoards > 0 (владелец 03.12): пины статьи по кругу раздаются по её доскам (1-й пин — 1-я доска, 2-й — 2-я…), а не все в первую.
  const slot = new Map<string, number>();
  if ((Number(rc.recipe.boards.minBoards) || 0) > 0 && items.length) {
    const all = await prisma.pinRunItem.findMany({ where: { runId: rc.run.id, pageId: { in: [...new Set(items.map((i) => i.pageId))] } }, orderBy: { sortOrder: "asc" }, select: { id: true, pageId: true } });
    const seen = new Map<string, number>();
    for (const x of all) { const n = seen.get(x.pageId) ?? 0; slot.set(x.id, n); seen.set(x.pageId, n + 1); }
  }
  const boardOf = (it: (typeof items)[number]): string => {
    if (it.boardName) return it.boardName;
    const bs = (it.page.boards as string[]) ?? [];
    return bs.length ? bs[(slot.get(it.id) ?? 0) % bs.length] : "";
  };

  for (const group of chunk(items, 30)) {
    if (ctx.signal.aborted || acc.fatal) break;
    const input: TextItem[] = group.map((it) => ({
      id: it.id,
      keyword: it.page.keyword,
      topic: it.page.topic,
      pageTitle: it.page.pageTitle,
      h1: it.page.h1,
      url: it.page.finalUrl || it.page.url,
      boardName: boardOf(it),
      kind: it.kind === "photo" ? "photo" : "pin",
      engine: it.engine,
      prompt: it.prompt || undefined,
      season: it.page.season || undefined,
      seasonWord: it.page.seasonWord || undefined,
      year: itemYear(it, it.page, rc.recipe.text),
      article: articleFor(it.page),
    }));
    try {
      const res = await generatePinTexts(rc.ai, {
        items: input,
        language: rc.recipe.text.language,
        hashtags: rc.recipe.text.percents.hashtags > 0,
        hashtagShare: rc.recipe.text.percents.hashtags,
        audience: rc.recipe.text.audience,
        siteName: pinSiteName(rc.recipe.text, { linkDomain: rc.recipe.publishing.linkDomain, siteName: rc.settings.siteName }),
      }, { signal: ctx.signal });
      for (const it of group) {
        const t = res.get(it.id);
        if (t?.title) {
          const boardName = boardOf(it);
          await prisma.pinRunItem.update({ where: { id: it.id }, data: { title: t.title.slice(0, LIMITS.title), description: t.description.slice(0, LIMITS.description), altText: t.altText.slice(0, LIMITS.alt), boardName, ...okPatch } });
        } else {
          await failItem(it, "texts", new AiError({ code: "empty", kind: "transient", message: "Модель не вернула текст для этого пина" }, 502), acc);
        }
      }
    } catch (e) {
      if (e instanceof AiError && e.cls.kind === "fatal_run") return { fatal: e.cls.message };
      if (ctx.signal.aborted) throw ctx.signal.reason instanceof Error ? ctx.signal.reason : e;
      for (const it of group) await failItem(it, "texts", e, acc);
    }
    done += group.length;
    await ctx.tick({ done, total: items.length, label: `Тексты ${done}/${items.length}` });
  }

  // уникализация заголовков в рамках прогона (одна выгрузка = одни файлы)
  if (!ctx.signal.aborted && !acc.fatal) {
    const rows = await prisma.pinRunItem.findMany({ where: { runId: rc.run.id, status: "READY", moderation: "APPROVED", title: { not: "" } }, select: { id: true, title: true, engine: true, styleParams: true, page: { select: { keyword: true, topic: true, pageTitle: true, h1: true } } } });
    try {
      const renamed = await dedupeTitles(rc.ai, rows.map((r) => ({ id: r.id, title: r.title, keyword: r.page.keyword })), { signal: ctx.signal });
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const [id, title] of renamed) {
        const row = byId.get(id);
        // переписанный заголовок держит тот же год, что и исходный (или остаётся без года)
        const fixed = row ? applyYear(title, itemYear(row, row.page, rc.recipe.text), { ensure: true, max: LIMITS.title }) : title;
        await prisma.pinRunItem.update({ where: { id }, data: { title: fixed.slice(0, LIMITS.title) } });
      }
      if (renamed.size) ctx.log(`titles deduped: ${renamed.size}`);
    } catch (e) {
      if (e instanceof AiError && e.cls.kind === "fatal_run") return { fatal: e.cls.message };
      ctx.log("dedupe failed", e);
    }
  }
  if (acc.fatal) return { fatal: acc.fatal };
  return { retryLater: acc.retry, summary: `тексты: ${done}, отложено ${acc.retry}` };
};
