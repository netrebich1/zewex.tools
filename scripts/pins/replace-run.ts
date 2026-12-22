/**
 * Прогон-замена (2026-12-18, слово владельца): на сайте будущие старые Canvas-пины меняются на новые Canvas,
 * фото-пинов остаётся не больше 2 на статью, остальные будущие фото тоже меняются на новые Canvas.
 * Новые пины встают на даты и доски старых (этап schedule, src/lib/pins/runs/replace.ts), старые снимаются
 * (REMOVED, в Pinterest не уходят), их картинки удаляются из медиатеки сайта. Залитые пины не трогаются.
 *
 *   npx tsx scripts/pins/replace-run.ts <домен> --runs=<id,id…> [--extra=N] [--from=YYYY-MM-DD] [--keep=2]
 *       [--per-day=N] [--insert-total=N] [--start=YYYY-MM-DD] [--apply]
 *   npx tsx scripts/pins/replace-run.ts <домен> --clean [--apply]   — добрать удаление картинок снятых пинов
 *
 * --runs          прогоны-источники (их статьи и их будущие пины); только этого сайта
 * --extra=N       сверх замены добавить N Canvas на каждую статью (встают в расписание как обычный прогон)
 * --from          не трогать пины раньше этого дня (по умолчанию — через 3 дня от сегодня)
 * --per-day       сколько добавочных пинов в день; с --insert-total — «вклинить» с общим лимитом дня
 * --no-cleanup    картинки снятых пинов с сайта не удалять (потом отдельно: --clean --apply)
 * --set=ИМЯ      набор Canvas сайта, из которого рисовать (по умолчанию «Женский Canvas»; декор — «Декор Canvas»)
 * --exports-since=ISO  не считать выгрузки файлов раньше этого момента (только по слову владельца; см. ReplaceCfg)
 * Без --apply только печатает план.
 */
import { setDefaultResultOrder } from "dns";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { mergeRecipe, type RunSettings } from "@/lib/pins/types";
import { enqueueJob } from "@/lib/pins/jobs";
import { hash32 } from "@/lib/pins/plan/seed";
import { addDays } from "@/lib/pins/schedule/math";
import { dayKey, TZ } from "@/lib/pins/runs/stats";
import { cleanupReplacedMedia, replacePlan, type ReplaceCfg } from "@/lib/pins/runs/replace";
import type { WpCreds } from "@/lib/pins/wp/client";

setDefaultResultOrder("ipv4first");
const flag = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const has = (k: string) => process.argv.includes(`--${k}`);
const FORBIDDEN = ["mavinton.com", "aurora-styles.com"];
/** Набор новых Canvas: по умолчанию женский; декор-сайты — `--set=Декор Canvas` (2026-12-19, слово владельца). */
const SET_NAME = flag("set") ?? "Женский Canvas";

async function main() {
  const domain = (process.argv[2] ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!domain || domain.startsWith("--")) throw new Error("Укажите домен сайта");
  if (FORBIDDEN.includes(domain)) throw new Error(`${domain}: сайт трогать нельзя`);
  const apply = has("apply");
  const sites = (await prisma.pinSite.findMany({ select: { id: true, name: true, teamId: true, wpConnectionId: true } }))
    .filter((s) => s.name.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") === domain);
  // У inspiration-for-home.com есть пустой дубль без прогонов — берём записи сайта, где прогоны есть.
  const withRuns = sites.length > 1 ? (await Promise.all(sites.map(async (s) => ((await prisma.pinRun.count({ where: { siteId: s.id } })) ? s : null)))).filter((s) => s !== null) : sites;
  if (withRuns.length !== 1) throw new Error(`Сайт ${domain}: найдено ${sites.length}`);
  const site = withRuns[0];

  if (has("clean")) {
    const left = await prisma.pinRunItem.count({ where: { siteId: site.id, status: "REMOVED", uploadedAt: null, rejectReason: { startsWith: "replaced:" }, wpMediaId: { not: null } } });
    console.log(`${domain}: картинок снятых пинов на сайте ${left}`);
    if (!apply || !left) return;
    const conn = site.wpConnectionId ? await prisma.siteAccess.findUnique({ where: { id: site.wpConnectionId } }) : null;
    if (!conn) throw new Error("У сайта нет подключения WordPress");
    const creds: WpCreds = { baseUrl: conn.mediaBaseUrl || conn.baseUrl, username: conn.mediaUsername || conn.username, appPassword: decryptSecret(conn.mediaAppPasswordEnc || conn.appPasswordEnc) };
    console.log(JSON.stringify(await cleanupReplacedMedia(site.id, creds)));
    return;
  }

  const runIds = (flag("runs") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!runIds.length) throw new Error("Нужен --runs=<id,id>");
  const runs = await prisma.pinRun.findMany({ where: { id: { in: runIds } }, orderBy: { createdAt: "desc" } });
  if (runs.length !== runIds.length || runs.some((r) => r.siteId !== site.id)) throw new Error("Прогоны-источники не найдены или не этого сайта");
  if (runs.some((r) => (r.settings as { replace?: unknown }).replace)) throw new Error("Среди источников есть прогон-замена");
  const busy = (await prisma.pinRun.findMany({ where: { siteId: site.id, status: { notIn: ["DONE", "FAILED"] } }, select: { id: true, name: true, settings: true } })).filter((r) => (r.settings as { replace?: unknown }).replace);
  if (busy.length) throw new Error(`У сайта уже идёт прогон-замена «${busy[0].name}»`);

  const extra = Math.max(0, Number(flag("extra") ?? 0) || 0);
  // Граница по умолчанию — через 3 дня: прогон успевает дорисоваться, и число новых пинов сходится с числом снимаемых.
  const from = flag("from") ?? addDays(dayKey(new Date()), 3);
  const cfg: ReplaceCfg = { sourceRunIds: runIds, keepPhotos: Math.max(0, Number(flag("keep") ?? 2)), from, ...(has("no-cleanup") ? { noCleanup: true } : {}), ...(flag("exports-since") ? { exportsSince: flag("exports-since") } : {}) };
  const plan = await replacePlan(prisma, site.id, cfg);

  // Статьи: по адресу берём самую свежую страницу источников (ключ, доски, тема уже определены — повторно не платим).
  const pages = await prisma.pinRunPage.findMany({ where: { runId: { in: runIds }, keyword: { not: "" } }, orderBy: { sortOrder: "asc" } });
  const order = new Map(runs.map((r, i) => [r.id, i] as const));
  const byUrl = new Map<string, (typeof pages)[number]>();
  for (const p of pages) { const cur = byUrl.get(p.url); if (!cur || order.get(p.runId)! < order.get(cur.runId)!) byUrl.set(p.url, p); }
  const rows: Array<{ page: (typeof pages)[number]; quota: number; slots: number }> = [];
  let slots = 0, oldCanvas = 0, oldPhotos = 0, keptPhotos = 0, noPage = 0;
  for (const [url, p] of plan.byUrl) {
    oldCanvas += p.oldCanvas; oldPhotos += p.oldPhotos; keptPhotos += p.keptPhotos;
    if (p.slots.length && !byUrl.has(url)) noPage += p.slots.length;
  }
  for (const [url, page] of byUrl) {
    const n = plan.byUrl.get(url)?.slots.length ?? 0;
    if (n + extra <= 0) continue;
    rows.push({ page, quota: n + extra, slots: n });
    slots += n;
  }
  const total = rows.reduce((s, r) => s + r.quota, 0);

  // Сколько сайт публикует в день сейчас (ближайшие 14 дней от границы) — норма для добавочных пинов.
  const ahead = await prisma.pinRunItem.findMany({ where: { siteId: site.id, scheduledAt: { gte: plan.cutoff }, status: { notIn: ["POOL", "REMOVED"] }, moderation: { not: "REJECTED" } }, select: { scheduledAt: true } });
  const perDay = new Map<string, number>();
  for (const a of ahead) if (a.scheduledAt) perDay.set(dayKey(a.scheduledAt), (perDay.get(dayKey(a.scheduledAt)) ?? 0) + 1);
  const days = [...perDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const typical = Math.min(100, Math.max(0, ...days.slice(0, 14).map((d) => d[1])));
  // Добавочные пины по умолчанию растягиваются на оставшееся расписание сайта (не меньше 14 дней), чтобы дневной шаг сайта не прыгал.
  const spread = Math.min(100, Math.max(5, Math.ceil((total - slots) / Math.max(14, days.length))));
  const dayN = Math.max(1, Number(flag("per-day") ?? 0) || spread);
  const insertTotal = Math.max(0, Number(flag("insert-total") ?? 0) || 0);

  const set = await prisma.pinSet.findFirst({ where: { siteId: site.id, setKind: "canvas", name: SET_NAME }, select: { id: true, styleIds: true } });
  if (!set) throw new Error(`У сайта нет набора «${SET_NAME}»`);
  const quotas = rows.map((r) => r.quota).sort((a, b) => a - b);
  console.log(JSON.stringify({
    site: domain, граница: dayKey(plan.cutoff), статей: rows.length, будущих_старых_Canvas: oldCanvas, будущих_фото: oldPhotos, фото_остаётся: keptPhotos,
    меняем: slots, добавляем: total - slots, всего_новых_Canvas: total, на_статью: `${quotas[0] ?? 0}…${quotas[quotas.length - 1] ?? 0}`, медиана: quotas[Math.floor(quotas.length / 2)] ?? 0,
    без_страницы: noPage, сайт_в_день_сейчас: typical, последний_день: days[days.length - 1]?.[0] ?? "-", добавочные_в_день: total - slots ? dayN : 0, лимит_дня: insertTotal || undefined,
    набор: `${SET_NAME} (${Array.isArray(set.styleIds) ? (set.styleIds as unknown[]).length : 0})`,
  }));
  if (!apply) return;
  if (!rows.length) throw new Error("Менять нечего");

  const base = mergeRecipe(runs[0].settings);
  const median = quotas[Math.floor(quotas.length / 2)] ?? 1;
  const settings = {
    ...base,
    mix: { ai: 0, photos: 0, canvas: Math.max(1, median), pinora: 0 },
    blog: { ...base.blog, mode: "none", ai: 0, canvas: 0, photos: 0 },
    sets: { ...base.sets, aiSetIds: [], canvasSetIds: [set.id], canvasStyleIds: [], pinoraTypes: [], canvasPhotoCounts: [] },
    schedule: {
      ...base.schedule, moderationMode: "auto", dailyMode: insertTotal ? "insert" : "fixed", pinsPerDay: dayN, pinsPerDayMax: 0, insertTotal,
      startFrom: flag("start") ?? dayKey(plan.cutoff), lastDate: "", perPagePerDay: 1, perPageStrict: true,
    },
    siteName: site.name, siteSlug: (runs[0].settings as { siteSlug?: string }).siteSlug ?? "", seed: hash32(`${site.id}|${Date.now()}`), launchedAt: new Date().toISOString(),
    replace: cfg,
  } as unknown as RunSettings;
  const name = `Замена на новый Canvas · ${rows.length} статей · ${total} Canvas${extra ? ` (+${extra} на статью)` : ""}`;
  const run = await prisma.$transaction(async (tx) => {
    const run = await tx.pinRun.create({ data: { teamId: site.teamId, siteId: site.id, createdById: runs[0].createdById, name, autopilot: true, stepByStep: false, status: "DRAFT", stage: "pages", settings: settings as unknown as Prisma.InputJsonValue } });
    await tx.pinRunPage.createMany({
      data: rows.map(({ page: p, quota }, i) => ({
        runId: run.id, url: p.url, finalUrl: p.finalUrl, pageTitle: p.pageTitle, h1: p.h1, keyword: p.keyword, boards: p.boards as Prisma.InputJsonValue, topic: p.topic, niche: p.niche,
        season: p.season, seasonWord: p.seasonWord, imageCount: p.imageCount, sectionImageCount: p.sectionImageCount, featuredImage: p.featuredImage,
        articleKind: p.articleKind, kindSource: p.kindSource, ...(p.kindInfo ? { kindInfo: p.kindInfo as Prisma.InputJsonValue } : {}), status: p.status, canvasQuota: quota, sortOrder: i,
      })),
    });
    return run;
  });
  await enqueueJob(run.id, "meta");
  console.log(`создан прогон ${run.id} «${name}»`);
}

main().then(() => prisma.$disconnect()).then(() => process.exit(0)).catch(async (e) => { console.error(String(e instanceof Error ? e.message : e).slice(0, 900)); await prisma.$disconnect(); process.exit(1); });
