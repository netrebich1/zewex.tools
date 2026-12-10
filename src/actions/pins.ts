"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { canAccessTeam } from "@/lib/pins/runs/actions";
import { canAccessPinSite, canAccessRun, canAccessSiteAccess, canEditSiteAccess } from "@/lib/sites/access";
import { redirect } from "next/navigation";
import { canManageTeam, requireUser } from "@/lib/auth";
import { forSitesTab } from "@/lib/permissions";
import { createRun, continueRun, deleteRun, parseUrls, redoMissing, skipFailed, stopRun } from "@/lib/pins/runs/actions";
import { foreignHosts, siteDomains } from "@/lib/pins/siteDomains";
import type { ModerationMode } from "@/lib/pins/types";
import { parseBoardLine } from "@/lib/pins/boards";
import { ARTICLE_KINDS, ARTICLE_KIND_LABELS, type ArticleInfo, type ArticleKind } from "@/lib/pins/articleKind";
import { Prisma } from "@prisma/client";
import { listAiStyles, KIDS_AI_CATEGORY, MEN_AI_CATEGORY, TATTOO_AI_CATEGORY, WEDDING_AI_CATEGORY } from "@/lib/pins/prompts/aiStyles";
import { studioSets } from "@/lib/pins/canvas/studioStyles";

export type FormState = { error?: string; ok?: string };
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fail = (e: unknown): FormState => ({ error: e instanceof Error ? e.message : String(e) });

export async function launchRun(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const fromList = f.getAll("urlList").map(String).filter(Boolean);
  const parsed = parseUrls(fromList.length ? fromList.join("\n") : str(f, "urls"));
  const invalid = parsed.invalid;
  let urls = parsed.urls;
  if (invalid.length) return { error: `Не похоже на ссылки: ${invalid.slice(0, 3).join(", ")}${invalid.length > 3 ? "…" : ""}` };
  const mode = str(f, "moderationMode") as ModerationMode;
  let runId: string;
  try {
    const siteId = str(f, "siteId");
    const site = await prisma.pinSite.findUnique({ where: { id: siteId }, select: { name: true, recipe: true, teamId: true, wpConnectionId: true, isActive: true, sets: { select: { id: true } } } });
    if (!site || !(await canAccessPinSite(me, site))) return { error: "Сайт не найден" };
    if (!site.isActive) return { error: "Сайт в архиве: верните его из архива в разделе «Сайты»" };
    // Настройки этого прогона: рецепт сайта как основа, поля формы — поверх.
    const recipe = recipeFromForm(f, site.recipe, { allowedSetIds: new Set(site.sets.map((x) => x.id)) });
    // Ссылки не вставлены, источник — WordPress: подтягиваем статьи по фильтру рецепта прямо при запуске.
    // Список статей был показан, но ничего не выбрано — не подбираем молча по фильтру.
    if (!urls.length && f.get("urlsExplicit") === "1") return { error: "Не выбрано ни одной статьи: отметьте статьи в списке или нажмите «Сбросить выбор»." };
    if (!urls.length && recipe.pages.source === "wp") {
      const got = await sitePostsBySource(me, siteId, recipe.pages);
      if (!got.urls.length) {
        return { error: got.found ? `WordPress вернул ${got.found} статей, но все они уже были в прогонах (${got.skippedUsed}). Расширьте период или снимите «пропускать использованные».` : "По фильтру WordPress ничего не найдено: проверьте период, категории и тип записей." };
      }
      urls = got.urls;
    }
    if (!urls.length) return { error: "Добавьте хотя бы одну ссылку" };
    // Ссылки на чужой домен (статьи другого сайта) — только с явным подтверждением в форме.
    const conn = site.wpConnectionId || recipe.publishing.wpConnectionId
      ? await prisma.siteAccess.findUnique({ where: { id: (recipe.publishing.wpConnectionId || site.wpConnectionId)! }, select: { baseUrl: true, linkDomain: true, mediaDomain: true } })
      : null;
    const foreign = foreignHosts(urls, siteDomains([site.name, conn?.baseUrl, conn?.linkDomain, recipe.publishing.linkDomain]));
    if (foreign.length && f.get("foreignOk") !== "on") {
      const n = foreign.reduce((s, x) => s + x.count, 0);
      return { error: `${n} из ${urls.length} ссылок ведут не на сайт ${site.name}: ${foreign.slice(0, 3).map((x) => `${x.host} (${x.count})`).join(", ")}. Проверьте сайт и ссылки. Если так и задумано — отметьте подтверждение в форме.` };
    }
    const r = await createRun(me, { siteId, urls, name: str(f, "name"), recipe, moderationMode: ["required", "auto", "sample"].includes(mode) ? mode : undefined, stepByStep: f.get("stepByStep") === "on" });
    runId = r.runId;
  } catch (e) { return fail(e); }
  redirect(`/pinterest/pins/runs/${runId}`);
}

/** Правка настроек прогона: только когда он не выполняется; действует на этапы, которые ещё не прошли. */
export async function updateRunSettings(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  try {
    const run = await prisma.pinRun.findUnique({ where: { id }, include: { site: { select: { id: true, teamId: true, wpConnectionId: true, sets: { select: { id: true } } } } } });
    if (!run || !run.site || !(await canAccessRun(me, run))) throw new Error("Прогон не найден");
    if (["QUEUED", "RUNNING"].includes(run.status)) throw new Error("Прогон выполняется: остановите его, затем меняйте настройки");
    const base = run.settings as Record<string, unknown>;
    const recipe = recipeFromForm(f, base, { allowedSetIds: new Set(run.site.sets.map((x) => x.id)) });
    await prisma.pinRun.update({ where: { id }, data: { settings: { ...base, ...recipe } as object } });
  } catch (e) { return fail(e); }
  revalidatePath(`/pinterest/pins/runs/${id}`);
  return { ok: "Настройки прогона сохранены. Они применятся к этапам, которые ещё не прошли." };
}

export async function continueRunAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  try {
    const stage = await continueRun(me, id);
    revalidatePath(`/pinterest/pins/runs/${id}`);
    return { ok: stage === "moderation" ? "Прогон ждёт модерации" : stage === "ready" ? "Прогон завершён" : `Запущен этап «${stage}»` };
  } catch (e) { return fail(e); }
}

export async function stopRunAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  try {
    const ok = await stopRun(me, id);
    revalidatePath(`/pinterest/pins/runs/${id}`);
    return ok ? { ok: "Остановка запрошена: воркер завершит текущую порцию" } : { error: "Сейчас ничего не выполняется" };
  } catch (e) { return fail(e); }
}

export async function redoMissingAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  try {
    const n = await redoMissing(me, id);
    revalidatePath(`/pinterest/pins/runs/${id}`);
    return { ok: `Снова в работе: ${n} пинов` };
  } catch (e) { return fail(e); }
}

export async function skipFailedAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  try {
    const n = await skipFailed(me, id);
    revalidatePath(`/pinterest/pins/runs/${id}`);
    return { ok: `Пропущено: ${n} пинов без картинки` };
  } catch (e) { return fail(e); }
}

export async function deleteRunAction(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  try { await deleteRun(me, id); } catch (e) { return fail(e); }
  // Запас по дням, выгрузка и списки считаются из пинов — после удаления их нужно перечитать.
  for (const p of ["/pinterest/pins", "/pinterest/pins/runs", "/pinterest/pins/export", "/pinterest/pins/moderation", "/pinterest/pins/sites"]) revalidatePath(p);
  const back = str(f, "back");
  redirect(back.startsWith("/pinterest/pins") ? back : "/pinterest/pins/runs");
}

/* ---------- Сайт: рецепт, доски ---------- */
import { mergeRecipe } from "@/lib/pins/types";
import { sitePostsBySource } from "@/lib/pins/wp/posts";
import { recipeFromForm } from "@/lib/pins/recipeForm";

const num = (f: FormData, k: string, def: number, min = 0, max = 1000) => {
  const n = Number(String(f.get(k) ?? "").replace(",", "."));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
};

async function siteForUser(me: Awaited<ReturnType<typeof requireUser>>, id: string) {
  const site = await prisma.pinSite.findUnique({ where: { id } });
  if (!site || !(await canAccessPinSite(me, site))) throw new Error("Сайт не найден");
  return site;
}

export async function saveRecipe(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  try {
    const site = await siteForUser(me, id);
    const r = mergeRecipe(site.recipe);
    // Чужие id не принимаем: доступ WordPress — только своей команды, наборы — только этого сайта.
    // Доступ WordPress меняется только у сайтов без привязки (у привязанных он задан самим доступом).
    const wpId = f.has("wpConnectionId") ? str(f, "wpConnectionId") : (site.wpConnectionId ?? "");
    if (wpId && !(await canAccessSiteAccess(me, wpId))) throw new Error("Доступ WordPress недоступен вашей команде");
    const ownSets = new Set((await prisma.pinSet.findMany({ where: { siteId: id }, select: { id: true } })).map((s) => s.id));
    const next = recipeFromForm(f, r, { allowedSetIds: ownSets, wpConnectionId: wpId || null });
    await prisma.pinSite.update({ where: { id }, data: { recipe: next, name: f.has("name") ? str(f, "name") || site.name : site.name, niche: f.has("niche") ? str(f, "niche") : site.niche, wpConnectionId: next.publishing.wpConnectionId } });
    if (next.publishing.wpConnectionId) revalidatePath(`/sites/${next.publishing.wpConnectionId}`);
  } catch (e) { return fail(e); }
  revalidatePath(`/sites/${id}`);
  revalidatePath("/sites");
  revalidatePath(`/pinterest/pins/sites/${id}`);
  return { ok: "Настройки сайта сохранены" };
}

export async function saveBoards(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  try {
    await siteForUser(me, id);
    // «Название [блог]» / «Название [идеи]» — для каких статей доска (PinBoard.purpose), без пометки — для всех.
    const seen = new Set<string>();
    const rows = str(f, "boards").split(/\r?\n/).map(parseBoardLine).filter((b): b is NonNullable<typeof b> => {
      if (!b || seen.has(b.name)) return false;
      seen.add(b.name);
      return true;
    });
    await prisma.$transaction(async (tx) => {
      await tx.pinBoard.deleteMany({ where: { siteId: id } });
      if (rows.length) await tx.pinBoard.createMany({ data: rows.map((b, i) => ({ siteId: id, name: b.name, purpose: b.purpose, sortOrder: i })) });
    });
  } catch (e) { return fail(e); }
  revalidatePath(`/sites/${id}`);
  revalidatePath(`/pinterest/pins/sites/${id}`);
  return { ok: "Доски сохранены" };
}

/** Включить Pinterest Pins для сайта: создаёт PinSite с рецептом по умолчанию, привязанный к доступу WordPress. */
export async function enablePinsForSite(_p: FormState, f: FormData): Promise<FormState> {
  // Вызывается с вкладки «Сайты»: право «все сайты только там» действует как «все сайты».
  const me = forSitesTab(await requireUser());
  const accessId = str(f, "accessId");
  try {
    const access = await prisma.siteAccess.findUnique({ where: { id: accessId } });
    if (!access || !(await canAccessSiteAccess(me, accessId))) throw new Error("Сайт не найден");
    if (!(await canEditSiteAccess(me, accessId))) throw new Error("Подключать инструменты может лидер команды-владельца или админ");
    const exists = await prisma.pinSite.findFirst({ where: { wpConnectionId: accessId } });
    if (exists) throw new Error("Pinterest Pins уже включён");
    const base = access.name.toLowerCase().replace(/^https?:\/\//, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "site";
    const taken = await prisma.pinSite.count({ where: { teamId: access.teamId, slug: base } });
    const slug = taken ? `${base}-${Date.now().toString(36)}` : base;
    const recipe = mergeRecipe({ publishing: { wpConnectionId: accessId, linkDomain: access.linkDomain ?? "", photoLinkPercent: 40 } });
    const site = await prisma.pinSite.create({ data: { teamId: access.teamId, name: access.name, slug, recipe, wpConnectionId: accessId, createdById: me.id } });
    // ИИ-наборы новых групп («Новые мужские», «Новые детские», «Новые тату», «Новые свадебные») есть у каждого сайта; в рецепт не включаются — выбираются в прогоне
    for (const [name, category] of [["Новые мужские", MEN_AI_CATEGORY], ["Новые детские", KIDS_AI_CATEGORY], ["Новые тату", TATTOO_AI_CATEGORY], ["Новые свадебные", WEDDING_AI_CATEGORY]] as const) {
      const ids = listAiStyles(category).map((s) => s.id);
      if (ids.length) await prisma.pinSet.create({ data: { siteId: site.id, name, topic: "", setKind: "ai", styleIds: ids, pinCount: ids.length } });
    }
    // Canvas-наборы пачки «3» по нишам («Женские 3», «Детские 3»…): тоже у каждого сайта, в рецепт не включаются.
    for (const set of studioSets()) await prisma.pinSet.create({ data: { siteId: site.id, name: set.name, topic: "", setKind: "canvas", styleIds: set.styleIds, pinCount: set.styleIds.length } });
  } catch (e) { return fail(e); }
  revalidatePath(`/sites/${accessId}`);
  revalidatePath("/sites");
  revalidatePath("/pinterest/pins");
  return { ok: "Pinterest Pins включён" };
}

/** Архив сайта: isActive=false прячет его из сервиса, прогоны и настройки сохраняются. */
export async function toggleSiteActive(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  let active = false;
  try {
    const site = await siteForUser(me, id);
    active = !site.isActive;
    await prisma.pinSite.update({ where: { id }, data: { isActive: active } });
    if (site.wpConnectionId) revalidatePath(`/sites/${site.wpConnectionId}`);
  } catch (e) { return fail(e); }
  revalidatePath(`/sites/${id}`);
  revalidatePath("/sites");
  revalidatePath("/pinterest/pins");
  return { ok: active ? "Сайт возвращён из архива" : "Сайт убран в архив" };
}

/* ---------- Стили: наборы ИИ, скрытие стилей ---------- */
export async function saveAiSet(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const siteId = str(f, "siteId");
  const id = str(f, "id");
  const name = str(f, "name");
  const styleIds = [...new Set(f.getAll("styleIds").map(String))];
  if (!name) return { error: "Укажите название набора" };
  if (!styleIds.length) return { error: "Отметьте хотя бы один стиль" };
  try {
    await siteForUser(me, siteId);
    if (id) {
      const r = await prisma.pinSet.updateMany({ where: { id, siteId, setKind: "ai" }, data: { name, topic: str(f, "topic"), styleIds, pinCount: styleIds.length } });
      if (!r.count) throw new Error("Набор не найден");
    } else await prisma.pinSet.create({ data: { siteId, name, topic: str(f, "topic"), setKind: "ai", styleIds, pinCount: styleIds.length } });
  } catch (e) { return fail(e); }
  revalidatePath("/pinterest/pins/styles");
  return { ok: "Набор сохранён" };
}

export async function deleteSet(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "id");
  const set = await prisma.pinSet.findUnique({ where: { id } });
  if (!set) return { error: "Набор не найден" };
  try {
    await siteForUser(me, set.siteId);
    await prisma.pinSet.delete({ where: { id } });
  } catch (e) { return fail(e); }
  revalidatePath("/pinterest/pins/styles");
  return { ok: "Набор удалён" };
}

/** Скрыть / вернуть стиль для сайта (исключение без темы). */
export async function toggleStyleHidden(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const siteId = str(f, "siteId");
  const styleId = str(f, "styleId");
  const kind = str(f, "kind") === "canvas" ? "canvas" : "ai";
  try {
    const site = await siteForUser(me, siteId);
    const ex = await prisma.pinStyleExclusion.findUnique({ where: { siteId_topic_styleId: { siteId, topic: "", styleId } } });
    if (ex) await prisma.pinStyleExclusion.delete({ where: { id: ex.id } });
    else await prisma.pinStyleExclusion.create({ data: { teamId: site.teamId, siteId, topic: "", styleId, kind, styleName: str(f, "styleName") } });
  } catch (e) { return fail(e); }
  revalidatePath("/pinterest/pins/styles");
  return {};
}

/** Одна «заметка к стилю» для команды (бывшие style_overrides). */
export async function saveStyleNote(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const teamId = str(f, "teamId");
  const styleId = str(f, "styleId");
  if (!canAccessTeam(me, teamId)) return { error: "Нет доступа" };
  const instruction = str(f, "instruction");
  try {
    const existing = await prisma.pinStyleOverride.findFirst({ where: { teamId, styleId, siteId: null } });
    if (existing) await prisma.pinStyleOverride.update({ where: { id: existing.id }, data: { instruction, isActive: !!instruction } });
    else if (instruction) await prisma.pinStyleOverride.create({ data: { teamId, styleId, instruction, isActive: true } });
  } catch (e) { return fail(e); }
  revalidatePath("/pinterest/pins/styles");
  return { ok: "Заметка сохранена" };
}

/* ---------- Canvas-каталог ---------- */
import { enqueueJob } from "@/lib/pins/jobs";
import { validateStyle, type StyleSpec } from "@/lib/pins/canvas/styleSpec";

/** Служебный прогон команды для задач без прогона (превью каталога). */
async function systemRun(teamId: string): Promise<string> {
  const existing = await prisma.pinRun.findFirst({ where: { teamId, name: "__system__" } });
  if (existing) return existing.id;
  const r = await prisma.pinRun.create({ data: { teamId, name: "__system__", autopilot: false, status: "DRAFT", settings: {} } });
  return r.id;
}

export async function buildCanvasCatalog(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const teamId = str(f, "teamId");
  if (!canAccessTeam(me, teamId)) return { error: "Нет доступа" };
  if (!canManageTeam(me, teamId)) return { error: "Собирать каталог может администратор или лидер команды" };
  try {
    const runId = await systemRun(teamId);
    await enqueueJob(runId, "previews", { harvest: true, force: f.get("force") === "1" });
  } catch (e) { return fail(e); }
  revalidatePath("/pinterest/pins/styles");
  return { ok: "Сборка каталога запущена: кандидаты и превью появятся по мере готовности (несколько минут)" };
}

export async function decideCanvasStyle(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  if (me.role !== "ADMIN" && !me.leadTeamIds.length && (me.perms.teams === "view" || me.perms.teams === "none")) return { error: "Утверждать стили может администратор или лидер команды" };
  const id = str(f, "id");
  const decision = str(f, "decision");
  try {
    if (decision === "approve") {
      const row = await prisma.pinCanvasStyle.findUnique({ where: { id }, select: { data: true } });
      const problems = row ? validateStyle(row.data as unknown as StyleSpec) : ["стиль не найден"];
      if (problems.length) throw new Error(`Стиль нельзя утвердить: ${problems.join("; ")}`);
      await prisma.pinCanvasStyle.update({ where: { id }, data: { isApproved: true, isActive: true } });
    }
    else if (decision === "reject") await prisma.pinCanvasStyle.update({ where: { id }, data: { isApproved: false, isActive: false } });
    else await prisma.pinCanvasStyle.update({ where: { id }, data: { isApproved: false, isActive: true } });
  } catch (e) { return fail(e); }
  revalidatePath("/pinterest/pins/styles");
  return {};
}

export async function saveCanvasSet(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const siteId = str(f, "siteId");
  const id = str(f, "id");
  const name = str(f, "name");
  const styleIds = [...new Set(f.getAll("styleIds").map(String))];
  if (!name) return { error: "Укажите название набора" };
  if (!styleIds.length) return { error: "Отметьте хотя бы один стиль" };
  try {
    await siteForUser(me, siteId);
    if (id) {
      const r = await prisma.pinSet.updateMany({ where: { id, siteId, setKind: "canvas" }, data: { name, styleIds, pinCount: styleIds.length } });
      if (!r.count) throw new Error("Набор не найден");
    } else await prisma.pinSet.create({ data: { siteId, name, setKind: "canvas", styleIds, pinCount: styleIds.length } });
  } catch (e) { return fail(e); }
  revalidatePath("/pinterest/pins/styles");
  return { ok: "Canvas-набор сохранён" };
}

/**
 * Ручной тип статьи в прогоне («Идеи» / тип блоговой статьи): сильнее автоматики, действует на этапы, которые ещё не прошли
 * (доски — на этапе meta, ИИ- и Canvas-пины — на этапах plan/canvas, тексты — на этапе texts).
 */
export async function setPageKind(_p: FormState, f: FormData): Promise<FormState> {
  const me = await requireUser();
  const id = str(f, "pageId");
  const kind = str(f, "articleKind");
  try {
    const page = await prisma.pinRunPage.findUnique({ where: { id }, include: { run: { include: { site: { select: { teamId: true, wpConnectionId: true } } } } } });
    if (!page || !(await canAccessRun(me, page.run))) throw new Error("Страница не найдена");
    if (kind !== "ideas" && !(ARTICLE_KINDS as readonly string[]).includes(kind)) throw new Error("Неизвестный тип статьи");
    const prev = (page.kindInfo ?? null) as ArticleInfo | null;
    const info: ArticleInfo | null = kind === "ideas" ? null : { ...(prev ?? { count: null }), kind: kind as ArticleKind, source: "manual", title: prev?.title || page.h1 || page.pageTitle || undefined };
    await prisma.pinRunPage.update({ where: { id }, data: { articleKind: kind, kindSource: "manual", kindInfo: info ? (info as object) : Prisma.DbNull } });
    revalidatePath(`/pinterest/pins/runs/${page.runId}`);
  } catch (e) { return fail(e); }
  return { ok: kind === "ideas" ? "Отмечено: подборка идей" : `Отмечено: блоговая статья — ${ARTICLE_KIND_LABELS[kind as ArticleKind]}` };
}
