import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { scheduleItems, type ScheduleItem } from "@/lib/pins/schedule/plan";
import { TZ, dayKey } from "@/lib/pins/runs/stats";
import { growthQuota, rangeQuota } from "@/lib/pins/schedule/growth";
import { overDays } from "@/lib/pins/schedule/redistribute";
import { startOfDay } from "@/lib/pins/schedule/math";
import { applyReschedule } from "@/lib/pins/runs/reschedule";
import { MAX_DAY_PINS } from "@/lib/pins/types";
import type { StageHandler } from "./index";
import { loadRunCtx } from "./_shared";
import { decryptSecret } from "@/lib/crypto";
import type { WpCreds } from "@/lib/pins/wp/client";
import { applyReplace, cleanupReplacedMedia, type ReplaceCfg } from "@/lib/pins/runs/replace";

/** Этап schedule: даты публикации для загруженных и одобренных пинов с учётом других прогонов сайта. */
export const schedule: StageHandler = async (ctx) => {
  const rc = await loadRunCtx(ctx);
  // Прогон-замена (settings.replace): готовые новые Canvas сначала встают на даты старых пинов своих статей,
  // старые снимаются, их картинки удаляются с сайта; что осталось без даты — раскладывается ниже как обычно.
  const rep = (rc.run.settings as { replace?: ReplaceCfg }).replace;
  let repNote = "";
  if (rep?.sourceRunIds?.length) {
    const r = await applyReplace(rc.run.id, rc.site.id, rep);
    repNote = `замена с ${r.cutoff}: ${r.swapped} (старый Canvas ${r.removedCanvas}, фото ${r.removedPhotos}), сверх замены ${r.extras}`;
    try {
      const connId = rc.recipe.publishing.wpConnectionId || rc.site.wpConnectionId;
      const conn = connId ? await prisma.siteAccess.findUnique({ where: { id: connId } }) : null;
      if (conn && !rep.noCleanup) {
        const creds: WpCreds = { baseUrl: conn.mediaBaseUrl || conn.baseUrl, username: conn.mediaUsername || conn.username, appPassword: decryptSecret(conn.mediaAppPasswordEnc || conn.appPasswordEnc) };
        const c = await cleanupReplacedMedia(rc.site.id, creds, { signal: ctx.signal });
        repNote += `; с сайта удалено картинок ${c.deleted + c.missing}, пропущено ${c.skipped}, осталось ${c.left}`;
      }
    } catch (e) {
      ctx.log("replace: чистка медиатеки не прошла", e);
    }
    ctx.log(`schedule: ${repNote}`);
  }
  const rows = await prisma.pinRunItem.findMany({
    where: { runId: rc.run.id, status: "READY", moderation: "APPROVED", wpMediaUrl: { not: "" }, title: { not: "" } },
    select: { id: true, pageId: true, scheduledAt: true, scheduleFixed: true },
    orderBy: { sortOrder: "asc" },
  });
  const need = rows.filter((r) => !r.scheduledAt).length;
  await ctx.tick({ done: 0, total: need, label: "Расписание" });
  if (!need) return { summary: repNote || "все пины уже с датами" };

  const byPage = new Map<string, ScheduleItem[]>();
  for (const r of rows) byPage.set(r.pageId, [...(byPage.get(r.pageId) ?? []), { id: r.id, scheduledAt: r.scheduledAt, scheduleFixed: r.scheduleFixed }]);
  // Нагрузка сайта читается и даты пишутся под блокировкой строки сайта: два прогона одного сайта
  // не могут одновременно заполнить один день до лимита дважды.
  const out = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM PinSite WHERE id = ${rc.site.id} FOR UPDATE`;
    const loadRows = await tx.pinRunItem.findMany({
      where: { siteId: rc.site.id, scheduledAt: { not: null }, moderation: { not: "REJECTED" }, status: { notIn: ["POOL", "REMOVED"] }, runId: { not: rc.run.id } },
      select: { scheduledAt: true },
    });
    const load = new Map<string, number>();
    for (const r of loadRows) if (r.scheduledAt) load.set(dayKey(r.scheduledAt), (load.get(dayKey(r.scheduledAt)) ?? 0) + 1);
    const sch = rc.recipe.schedule;
    const insert = sch.dailyMode === "insert";
    // «Вклинить» с общим лимитом дня (23.11, thestylehack): новый прогон берёт N–M в день, пока есть чужие пины
    // впереди — они после сдвига добирают день до insertTotal; когда чужие кончаются, прогон сам идёт по insertTotal.
    let insertQuota: ((off: number) => number) | undefined;
    if (insert && sch.insertTotal > 0) {
      const range = sch.pinsPerDayMax > sch.pinsPerDay ? rangeQuota(sch.pinsPerDay, sch.pinsPerDayMax, rc.settings.seed) : () => sch.pinsPerDay;
      let others = 0;
      for (const [d, n] of load) if (d >= dayKey(new Date())) others += n;
      const mixDays: number[] = [];
      for (let off = 0, left = others; left > 0 && off < 800; off++) { const q = Math.min(sch.insertTotal, range(off)); mixDays.push(q); left -= sch.insertTotal - q; }
      insertQuota = (off) => (off < mixDays.length ? mixDays[off] : sch.insertTotal);
    }
    const res = scheduleItems({
      itemsByPage: byPage,
      existingLoad: load,
      pinsPerDay: sch.pinsPerDay,
      mode: sch.dailyMode === "dates" ? "dates" : "fixed",
      // «Плавный рост»: норма этого прогона по ступеням (15 → 20 → 30…), после последней — её норма.
      // «От N до M в день»: у каждого дня своя случайная норма из диапазона (повторяемо по сиду прогона).
      quotaAt: insertQuota ? insertQuota : sch.dailyMode === "growth" && sch.growth.length ? (off) => growthQuota(sch.growth, off)
        : sch.dailyMode === "fixed" && sch.pinsPerDayMax > sch.pinsPerDay ? rangeQuota(sch.pinsPerDay, sch.pinsPerDayMax, rc.settings.seed) : undefined,
      // «Вклинить в график»: пины прогона встают поверх чужих, день может дойти до 200 (сверх 100 — публикация сразу).
      siteDayLimit: insert ? MAX_DAY_PINS : undefined,
      lastDate: rc.recipe.schedule.lastDate || undefined,
      windowDays: rc.recipe.schedule.windowDays,
      perPagePerDay: rc.recipe.schedule.perPagePerDay,
      perPageStrict: !!sch.perPageStrict,
      // Блоговая статья — не больше 1 пина в день (мягко: норма дня важнее), пины статьи расходятся по дням.
      pageCaps: new Map(rc.pages.filter((p) => p.articleKind && p.articleKind !== "ideas").map((p) => [p.id, 1] as const)),
      firstPinWindowDays: rc.recipe.schedule.firstPinWindowDays,
      stepMinDays: rc.recipe.schedule.stepMinDays,
      stepMaxDays: rc.recipe.schedule.stepMaxDays,
      startFrom: rc.recipe.schedule.startFrom,
      now: new Date(),
      seed: rc.settings.seed,
      tz: TZ,
    });
    // Даты пишем пачками по 500 одним UPDATE … CASE: прогон до 3000 статей даёт десятки тысяч пинов.
    const entries = [...res.assignments.entries()];
    for (let i = 0; i < entries.length; i += 500) {
      const part = entries.slice(i, i + 500);
      await tx.$executeRaw`UPDATE PinRunItem SET scheduledAt = CASE id ${Prisma.join(part.map(([id, at]) => Prisma.sql`WHEN ${id} THEN ${at}`), " ")} END WHERE id IN (${Prisma.join(part.map(([id]) => id))})`;
    }
    // «Вклинить» с общим лимитом дня: пины других прогонов с первого дня этого прогона сдвигаются вперёд,
    // чтобы в дне было не больше insertTotal (пины этого прогона, закреплённые и залитые дни стоят на месте).
    let shifted = 0;
    if (insert && sch.insertTotal > 0 && res.assignments.size) {
      const pv = await applyReschedule({ siteId: rc.site.id, from: res.firstDay, plan: { mode: "flat", perDay: sch.insertTotal }, keepRunId: rc.run.id, withUndated: false, ...(sch.perPageStrict ? { perPagePerDay: sch.perPagePerDay, perPageStrict: true } : {}) }, tx);
      shifted = pv.changed;
    }
    // Дни сайта, где после раскладки больше 100: сверх 100 Pinterest публикует сразу (плашка у прогона).
    const after = await tx.pinRunItem.findMany({ where: { siteId: rc.site.id, scheduledAt: { gte: startOfDay(res.firstDay, TZ) }, moderation: { not: "REJECTED" }, status: { notIn: ["POOL", "REMOVED"] } }, select: { scheduledAt: true } });
    const per = new Map<string, number>();
    for (const r of after) if (r.scheduledAt) per.set(dayKey(r.scheduledAt), (per.get(dayKey(r.scheduledAt)) ?? 0) + 1);
    return { ...res, shifted, over: overDays(per, res.firstDay) };
  }, { timeout: 600_000, maxWait: 30_000 });
  const done = out.assignments.size;
  // Что пришлось изменить из-за общего лимита сайта — сохраняем в настройках прогона, интерфейс покажет это рядом с прогоном.
  const fresh = await prisma.pinRun.findUnique({ where: { id: rc.run.id }, select: { settings: true } });
  const immediate = out.over.reduce((n, d) => n + d.immediate, 0);
  const report = out.limitReport || out.unscheduled.length || immediate || out.shifted
    ? { moved: out.limitReport?.moved ?? 0, days: out.limitReport?.days ?? [], limit: out.limitReport?.limit ?? 100, unscheduled: out.unscheduled.length, lastDay: out.lastDay, at: new Date().toISOString(),
        shifted: out.shifted, overDays: out.over.map((d) => d.day), immediate }
    : null;
  await prisma.pinRun.update({ where: { id: rc.run.id }, data: { settings: { ...((fresh?.settings as object) ?? {}), scheduleReport: report } as object } });
  await ctx.tick({ done, total: need, label: `Расписание ${done}/${need}` });
  const note = (out.limitReport ? `; лимит ${out.limitReport.limit}/день: перенесено ${out.limitReport.moved}` : "") + (out.unscheduled.length ? `; без даты: ${out.unscheduled.length}` : "")
    + (out.shifted ? `; сдвинуто пинов других прогонов: ${out.shifted}` : "") + (immediate ? `; сверх 100 в день (сразу): ${immediate} в ${out.over.length} дн.` : "");
  return { summary: `${repNote ? repNote + "; " : ""}даты: ${done} (${out.firstDay} … ${out.lastDay})${note}` };
};
