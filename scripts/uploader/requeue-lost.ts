/**
 * Пропавшие пины (Pinterest принял файл, но не создал их; см. src/lib/uploader/fact.ts) — снова в очередь, В НАЧАЛО
 * (решение владельца 22.12.2026). На сайте: будущие незалитые пины сдвигаются на D дней вперёд (D = пропавших / пинов в день),
 * пропавшие встают на освободившиеся дни с `--start` (по 100 в день, 08:00–21:59), отметка «залит» с них снимается.
 *
 * Пропавший = есть в итоговой сверке (fact.final) задания заливки и его нет в списке пинов аккаунта по заголовку
 * за весь период (повторная проверка — чтобы не залить дважды).
 *
 *   npx tsx scripts/uploader/requeue-lost.ts --team PinOra --from 2026-11-23 --start 2026-12-23          — пробный (ничего не пишет)
 *   npx tsx scripts/uploader/requeue-lost.ts --team PinOra --from 2026-11-23 --start 2026-12-23 --apply  — записать
 *   … --sites a.com,b.com вместо --team — только эти сайты; --min 20 — пропустить сайты, где пропавших меньше 20
 * Откат: файл storage/pins/requeue-lost-<время>.json (старые даты и отметки) — scripts/uploader/requeue-lost.ts --undo <файл>.
 */
import { writeFileSync, readFileSync, mkdirSync } from "fs";
import path from "path";
import { prisma } from "@/lib/db";
import { TZ } from "@/lib/pins/runs/stats";
import { addDays, dayKey, spreadEven, startOfDay, zonedToUtc, DAY_START_MIN, DAY_LAST_MIN } from "@/lib/pins/schedule/math";
import { fetchCreatedPins, normTitle, type UplFact } from "@/lib/uploader/fact";
import { liveImages } from "@/lib/uploader/requeue";

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const apply = process.argv.includes("--apply");
const undo = arg("--undo");

async function main() {
  if (undo) {
    const b = JSON.parse(readFileSync(undo, "utf8")) as { sites: Array<{ siteId: string; shiftDays: number; futureIds: string[]; lost: Array<{ id: string; scheduledAt: string | null; uploadedAt: string | null; scheduleFixed: boolean }> }> };
    for (const s of b.sites) {
      for (let i = 0; i < s.futureIds.length; i += 1000) {
        const part = s.futureIds.slice(i, i + 1000);
        await prisma.$executeRawUnsafe(`UPDATE PinRunItem SET scheduledAt = DATE_SUB(scheduledAt, INTERVAL ${s.shiftDays} DAY) WHERE id IN (${part.map(() => "?").join(",")})`, ...part);
      }
      for (const l of s.lost) await prisma.pinRunItem.update({ where: { id: l.id }, data: { scheduledAt: l.scheduledAt ? new Date(l.scheduledAt) : null, uploadedAt: l.uploadedAt ? new Date(l.uploadedAt) : null, scheduleFixed: l.scheduleFixed } });
      console.log(`откат ${s.siteId}: сдвиг −${s.shiftDays} дн. у ${s.futureIds.length}, вернул ${s.lost.length}`);
    }
    return;
  }
  const teamName = arg("--team") ?? "PinOra";
  const from = arg("--from") ?? "2026-11-23";
  const start = arg("--start");
  if (!start) throw new Error("нужен --start YYYY-MM-DD (первый день для пропавших)");
  // --sites a.com,b.com — только эти сайты (любой команды); --min N — не трогать сайт, где пропавших меньше N.
  const only = (arg("--sites") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const min = Number(arg("--min") ?? 0);
  const team = only.length ? null : await prisma.team.findFirstOrThrow({ where: { name: { contains: teamName } }, select: { id: true, name: true } });
  const sites = await prisma.pinSite.findMany({ where: only.length ? { name: { in: only } } : { teamId: team!.id }, select: { id: true, name: true } });
  const accs = new Map((await prisma.uplAccount.findMany({ where: { pinSiteId: { in: sites.map((s) => s.id) } }, select: { pinSiteId: true, pinUsername: true } })).map((a) => [a.pinSiteId, a.pinUsername] as const));
  const backup: { at: string; start: string; sites: unknown[] } = { at: new Date().toISOString(), start, sites: [] };
  let total = 0;
  for (const site of sites) {
    const user = accs.get(site.id);
    const tasks = await prisma.uplTask.findMany({ where: { pinSiteId: site.id, phase: "upload", status: "DONE", day: { gte: from, lt: start } }, select: { day: true, result: true, pinIds: true } });
    const notFinal = tasks.filter((t) => { const f = (t.result as { fact?: UplFact } | null)?.fact; return !f || !f.final; }).map((t) => t.day);
    // --fresh: день ещё без итоговой сверки — берём все пины его файла, чьё время выхода прошло больше часа назад;
    // вышедшие отсеет повторная проверка по списку аккаунта ниже.
    const fresh = process.argv.includes("--fresh");
    const freshIds = fresh ? tasks.filter((t) => { const f = (t.result as { fact?: UplFact } | null)?.fact; return !f || !f.final; }).flatMap((t) => (Array.isArray(t.pinIds) ? (t.pinIds as string[]) : [])) : [];
    const duePast = freshIds.length ? (await prisma.pinRunItem.findMany({ where: { id: { in: freshIds }, scheduledAt: { lt: new Date(Date.now() - 3_600_000) } }, select: { id: true } })).map((x) => x.id) : [];
    const cand = [...new Set([...tasks.flatMap((t) => { const f = (t.result as { fact?: UplFact } | null)?.fact; return f?.final && f.found >= 0 ? f.missing : []; }), ...duePast])];
    if (!cand.length) { if (notFinal.length) console.log(`${site.name}: пропавших нет, но не сверены дни ${notFinal.join(", ")}`); continue; }
    if (!user) { console.log(`${site.name}: нет имени аккаунта — пропускаю`); continue; }
    // Повторная проверка по всему периоду: заголовок или ссылка уже есть в Pinterest — не трогаем.
    const pub = await fetchCreatedPins(user, startOfDay(addDays(from, -1), TZ).getTime());
    if (!pub) { console.log(`${site.name}: Pinterest не отдал список пинов — пропускаю`); continue; }
    const pubTitles = new Set(pub.map((p) => p.t));
    const items = await prisma.pinRunItem.findMany({ where: { id: { in: cand } }, select: { id: true, title: true, targetLink: true, status: true, moderation: true, scheduledAt: true, uploadedAt: true, scheduleFixed: true, wpMediaUrl: true } });
    const wanted = items.filter((i) => i.status === "READY" && i.moderation === "APPROVED" && i.wpMediaUrl && !pubTitles.has(normTitle(i.title))).sort((a, b) => (a.scheduledAt?.getTime() ?? 0) - (b.scheduledAt?.getTime() ?? 0));
    // Картинка удалена с сайта (правило «храним 7 дней») — такой пин Pinterest не создаст, в очередь не возвращаем.
    const lost = await liveImages(wanted);
    if (wanted.length !== lost.length) console.log(`${site.name}: без картинки на сайте ${wanted.length - lost.length} — не возвращаю`);
    const skipped = cand.length - wanted.length;
    if (!lost.length) { console.log(`${site.name}: кандидатов ${cand.length}, все уже есть в Pinterest или сняты`); continue; }
    if (lost.length < min) { console.log(`${site.name}: пропавших ${lost.length} — меньше порога ${min}, не трогаю`); continue; }
    // Будущие незалитые пины с первого дня очереди и пинов в день (не больше 100).
    const future = await prisma.pinRunItem.findMany({ where: { siteId: site.id, status: "READY", moderation: "APPROVED", uploadedAt: null, scheduledAt: { gte: startOfDay(start, TZ) } }, select: { id: true, scheduledAt: true } });
    const perDayMap = new Map<string, number>();
    for (const f of future) { const k = dayKey(f.scheduledAt!, TZ); perDayMap.set(k, (perDayMap.get(k) ?? 0) + 1); }
    const perDay = Math.min(100, Math.max(1, ...[...perDayMap.values()].slice(0, 14), lost.length > 0 ? 1 : 0));
    const D = Math.ceil(lost.length / perDay);
    console.log(`${site.name}: пропавших ${lost.length} (не трогаю ${skipped}: уже в Pinterest/сняты)${notFinal.length ? `, не сверены дни ${notFinal.join(", ")}` : ""} | в день ${perDay} → займут ${D} дн. с ${start}, сдвиг ${future.length} будущих пинов на +${D} дн.`);
    total += lost.length;
    if (!apply) continue;
    backup.sites.push({ siteId: site.id, site: site.name, shiftDays: D, futureIds: future.map((f) => f.id), lost: lost.map((l) => ({ id: l.id, scheduledAt: l.scheduledAt?.toISOString() ?? null, uploadedAt: l.uploadedAt?.toISOString() ?? null, scheduleFixed: l.scheduleFixed })) });
    const ids = future.map((f) => f.id);
    for (let i = 0; i < ids.length; i += 1000) {
      const part = ids.slice(i, i + 1000);
      await prisma.$executeRawUnsafe(`UPDATE PinRunItem SET scheduledAt = DATE_ADD(scheduledAt, INTERVAL ${D} DAY) WHERE id IN (${part.map(() => "?").join(",")})`, ...part);
    }
    for (let d = 0; d < D; d++) {
      const chunk = lost.slice(d * perDay, (d + 1) * perDay);
      const day = addDays(start, d);
      const mins = spreadEven(chunk.length, DAY_START_MIN, DAY_LAST_MIN);
      for (let j = 0; j < chunk.length; j++) await prisma.pinRunItem.update({ where: { id: chunk[j].id }, data: { scheduledAt: zonedToUtc(day, mins[j], TZ), uploadedAt: null, scheduleFixed: true } });
    }
  }
  console.log(`итого пропавших в очередь: ${total}${apply ? "" : " (пробный, ничего не записано)"}`);
  if (apply) {
    const dir = path.join(process.env.PINS_STORAGE_DIR || "storage", "pins");
    mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `requeue-lost-${backup.at.replace(/[:.]/g, "-")}.json`);
    writeFileSync(f, JSON.stringify(backup));
    console.log(`откат: ${f}`);
  }
}

main().then(() => prisma.$disconnect()).then(() => process.exit(0)).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
