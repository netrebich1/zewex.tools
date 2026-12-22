import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { addDays, dayKey, keyParts, zonedParts } from "@/lib/pins/schedule/math";
import { TZ } from "@/lib/pins/runs/stats";
import { deleteMedia, mediaInfo, type WpCreds } from "@/lib/pins/wp/client";

/**
 * Замена старых пинов новыми Canvas (2026-12-18, слово владельца): прогон-замена рисует новые Canvas-пины для статей
 * старых прогонов сайта, а на этапе schedule они встают на даты ещё не залитых старых пинов тех же статей:
 * старый Canvas меняется весь, фото-пинов остаётся не больше `keepPhotos` на статью (вместе с уже вышедшими).
 * Заменённые старые пины получают статус REMOVED (строки остаются, rejectReason = "replaced:<id нового>") —
 * в Pinterest они не уходят; их картинки потом удаляются из медиатеки сайта.
 * Лишние новые пины (старых на статье оказалось меньше) остаются без даты — их расставит обычное расписание.
 */
export type ReplaceCfg = {
  /** Прогоны-источники: только их пины можно снимать. */
  sourceRunIds: string[];
  /** Сколько фото-пинов оставить на статью (считая уже залитые и те, что выйдут до границы). */
  keepPhotos: number;
  /** Не трогать пины раньше этого дня (YYYY-MM-DD, часовой пояс расписания). */
  from?: string;
  /** Не удалять картинки снятых пинов с сайта на этапе schedule (пробный прогон: сначала сверка, потом `replace-run.ts --clean`). */
  noCleanup?: boolean;
  /**
   * Выгрузки файлов, сделанные раньше этого момента (ISO), не считаются: на их дни пины всё равно идут агентом
   * (так на woman-trend.com: 26.10.2026 разом выгружены файлы до 15.02, а заливка шла по дням). Только по слову владельца.
   */
  exportsSince?: string;
};

export type ReplaceSlot = { id: string; engine: "CANVAS" | "PHOTO"; scheduledAt: Date; boardName: string; wpMediaId: string | null };
export type ReplacePlan = {
  /** Граница: пины с датой раньше не трогаем. */
  cutoff: Date;
  /** По адресу статьи: какие старые пины можно снять (по возрастанию даты) и сколько фото остаётся. */
  byUrl: Map<string, { slots: ReplaceSlot[]; keptPhotos: number; oldCanvas: number; oldPhotos: number }>;
};

/** Новые студийные Canvas (zxw:, zxk:, zxm:…) — это уже «новый Canvas», их не меняем. */
const isNewCanvas = (styleId: string | null) => /^zx[a-z]:/.test(styleId ?? "");

/** Первый день, с которого можно менять: завтра, а вечером (после 18:00) — послезавтра; не раньше cfg.from. */
export function replaceCutoff(now: Date, from?: string): Date {
  const today = dayKey(now, TZ);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false }).format(now));
  let key = addDays(today, hour >= 18 ? 2 : 1);
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from) && from > key) key = from;
  return midnight(key);
}

/** Полночь дня `key` в поясе расписания. Свой расчёт: `startOfDay` из schedule/math уходит на 2–4 часа раньше полуночи. */
function midnight(key: string): Date {
  const { year, month, day } = keyParts(key);
  const naive = Date.UTC(year, month - 1, day);
  const p = zonedParts(new Date(naive), TZ);
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - naive;
  return new Date(naive - offset);
}

type Db = PrismaClient | Prisma.TransactionClient;

/** Что на сайте можно заменить прямо сейчас (только чтение). */
export async function replacePlan(db: Db, siteId: string, cfg: ReplaceCfg, now = new Date()): Promise<ReplacePlan> {
  const cutoff = replaceCutoff(now, cfg.from);
  const keep = Math.max(0, Math.floor(cfg.keepPhotos));
  const byUrl: ReplacePlan["byUrl"] = new Map();
  if (!cfg.sourceRunIds.length) return { cutoff, byUrl };
  const old = await db.pinRunItem.findMany({
    where: { siteId, runId: { in: cfg.sourceRunIds }, engine: { in: ["CANVAS", "PHOTO"] }, status: "READY", moderation: { not: "REJECTED" } },
    select: { id: true, engine: true, styleId: true, scheduledAt: true, uploadedAt: true, boardName: true, wpMediaId: true, page: { select: { url: true } } },
  });
  // Дни, на которые файл сайта уже выгружали (вручную или агентом): эти пины могли уйти в Pinterest — не трогаем.
  const since = cfg.exportsSince ? new Date(cfg.exportsSince) : null;
  const exported = new Set((await db.pinExportLog.findMany({ where: { siteId, day: { gte: dayKey(cutoff, TZ) }, ...(since && !isNaN(since.getTime()) ? { createdAt: { gte: since } } : {}) }, select: { day: true } })).map((e) => e.day));
  const acc = new Map<string, { canvas: ReplaceSlot[]; photos: ReplaceSlot[]; photosOut: number }>();
  for (const it of old) {
    const a = acc.get(it.page.url) ?? { canvas: [], photos: [], photosOut: 0 };
    acc.set(it.page.url, a);
    const future = !it.uploadedAt && !!it.scheduledAt && it.scheduledAt >= cutoff && !exported.has(dayKey(it.scheduledAt, TZ));
    if (it.engine === "PHOTO") {
      // Фото без даты не выйдет и в счёт не идёт; залитое или стоящее до границы — уже «вышедшее».
      if (future) a.photos.push({ id: it.id, engine: "PHOTO", scheduledAt: it.scheduledAt!, boardName: it.boardName, wpMediaId: it.wpMediaId });
      else if (it.uploadedAt || it.scheduledAt) a.photosOut++;
    } else if (future && !isNewCanvas(it.styleId)) {
      a.canvas.push({ id: it.id, engine: "CANVAS", scheduledAt: it.scheduledAt!, boardName: it.boardName, wpMediaId: it.wpMediaId });
    }
  }
  const byDate = (x: ReplaceSlot, y: ReplaceSlot) => x.scheduledAt.getTime() - y.scheduledAt.getTime();
  for (const [url, a] of acc) {
    a.photos.sort(byDate);
    // Оставляем ближайшие по дате фото, пока на статье их меньше keep.
    const keptPhotos = Math.min(a.photos.length, Math.max(0, keep - a.photosOut));
    const slots = [...a.canvas, ...a.photos.slice(keptPhotos)].sort(byDate);
    byUrl.set(url, { slots, keptPhotos, oldCanvas: a.canvas.length, oldPhotos: a.photos.length });
  }
  return { cutoff, byUrl };
}

export type ReplaceResult = { swapped: number; removedCanvas: number; removedPhotos: number; extras: number; cutoff: string; media: Array<{ id: string; wpMediaId: string }> };

/**
 * Подмена: готовые новые Canvas-пины прогона встают на даты и доски старых пинов своих статей, старые снимаются.
 * Вызывается с этапа schedule перед обычной раскладкой; под блокировкой строки сайта.
 */
export async function applyReplace(runId: string, siteId: string, cfg: ReplaceCfg, now = new Date()): Promise<ReplaceResult> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM PinSite WHERE id = ${siteId} FOR UPDATE`;
    const plan = await replacePlan(tx, siteId, cfg, now);
    const fresh = await tx.pinRunItem.findMany({
      where: { runId, engine: "CANVAS", status: "READY", moderation: "APPROVED", wpMediaUrl: { not: "" }, title: { not: "" }, scheduledAt: null },
      select: { id: true, page: { select: { url: true } } },
      orderBy: { sortOrder: "asc" },
    });
    const freshByUrl = new Map<string, string[]>();
    for (const f of fresh) freshByUrl.set(f.page.url, [...(freshByUrl.get(f.page.url) ?? []), f.id]);
    const pairs: Array<{ newId: string; old: ReplaceSlot }> = [];
    for (const [url, ids] of freshByUrl) {
      const slots = plan.byUrl.get(url)?.slots ?? [];
      for (let i = 0; i < Math.min(ids.length, slots.length); i++) pairs.push({ newId: ids[i], old: slots[i] });
    }
    for (let i = 0; i < pairs.length; i += 300) {
      const part = pairs.slice(i, i + 300);
      await tx.$executeRaw`UPDATE PinRunItem SET
        scheduledAt = CASE id ${Prisma.join(part.map((p) => Prisma.sql`WHEN ${p.newId} THEN ${p.old.scheduledAt}`), " ")} END,
        boardName = CASE id ${Prisma.join(part.map((p) => Prisma.sql`WHEN ${p.newId} THEN IF(${p.old.boardName} = '', boardName, ${p.old.boardName})`), " ")} END
        WHERE id IN (${Prisma.join(part.map((p) => p.newId))})`;
      await tx.$executeRaw`UPDATE PinRunItem SET status = 'REMOVED',
        rejectReason = CASE id ${Prisma.join(part.map((p) => Prisma.sql`WHEN ${p.old.id} THEN ${"replaced:" + p.newId}`), " ")} END
        WHERE id IN (${Prisma.join(part.map((p) => p.old.id))}) AND uploadedAt IS NULL`;
    }
    return {
      swapped: pairs.length,
      removedCanvas: pairs.filter((p) => p.old.engine === "CANVAS").length,
      removedPhotos: pairs.filter((p) => p.old.engine === "PHOTO").length,
      extras: fresh.length - pairs.length,
      cutoff: dayKey(plan.cutoff, TZ),
      media: pairs.filter((p) => p.old.wpMediaId).map((p) => ({ id: p.old.id, wpMediaId: p.old.wpMediaId! })),
    };
  }, { timeout: 600_000, maxWait: 60_000 });
}

const baseName = (u: string) => { try { return decodeURIComponent(new URL(u).pathname.split("/").pop() ?? ""); } catch { return ""; } };

export type ReplaceCleanup = { deleted: number; missing: number; skipped: number; failed: number; left: number };

/**
 * Картинки снятых заменой пинов удаляются из медиатеки сайта: в Pinterest эти пины не уходили и уже не уйдут.
 * Защиты те же, что у чистки 17.12: имя файла на сайте совпадает с нашим, вложение не прикреплено к записи,
 * у пина нет отметки заливки. Сайт начал отказывать (10 сбоев подряд) — останавливаемся, остаток доберёт повтор.
 */
export async function cleanupReplacedMedia(siteId: string, creds: WpCreds, opts: { signal?: AbortSignal; limit?: number } = {}): Promise<ReplaceCleanup> {
  const rows = await prisma.pinRunItem.findMany({
    where: { siteId, status: "REMOVED", uploadedAt: null, rejectReason: { startsWith: "replaced:" }, wpMediaId: { not: null } },
    select: { id: true, wpMediaId: true, wpMediaUrl: true },
    take: opts.limit ?? 20_000,
  });
  const out: ReplaceCleanup = { deleted: 0, missing: 0, skipped: 0, failed: 0, left: 0 };
  let streak = 0, i = 0;
  const one = async () => {
    while (i < rows.length && streak < 10 && !opts.signal?.aborted) {
      const r = rows[i++];
      try {
        const m = await mediaInfo(creds, r.wpMediaId!, { signal: opts.signal });
        let done = false;
        if (!m) { out.missing++; done = true; }
        else if (!baseName(m.sourceUrl) || baseName(m.sourceUrl) !== baseName(r.wpMediaUrl) || m.post) out.skipped++;
        else { await deleteMedia(creds, r.wpMediaId!, { signal: opts.signal }); out.deleted++; done = true; }
        if (done) await prisma.pinRunItem.update({ where: { id: r.id }, data: { wpMediaId: null } });
        streak = 0;
      } catch {
        out.failed++; streak++;
        await new Promise((res) => setTimeout(res, 3000));
      }
    }
  };
  // 4 запроса сразу: при 2 выходило ~52 картинки в минуту (замер 18.12 на ideas-4-inspiration.com), прогон на 9 тыс. пинов чистился бы 3 часа.
  await Promise.all([one(), one(), one(), one()]);
  out.left = rows.length - out.deleted - out.missing - out.skipped;
  return out;
}
