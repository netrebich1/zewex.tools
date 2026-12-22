/**
 * Подаватель волн для замены на новый Canvas (2026-12-18): раз в 15 минут по cron берёт из очереди следующие сайты
 * и создаёт им прогон-замену (scripts/pins/replace-run.ts), пока хватает места и мест воркера.
 *   npx tsx scripts/pins/replace-queue.ts [--dry]
 * Очередь: <PINS_STORAGE_DIR>/pins/replace-queue.json — { paused?, maxActive, minPortalGb, minWpGb, items: [{ domain, args, state, runId?, note? }] }
 * (state: queued → started | failed). Правила одного прохода:
 *  — на диске портала свободно не меньше minPortalGb (Canvas сначала рисуется здесь);
 *  — прогонов-замен в работе меньше maxActive;
 *  — на сервере сайта (раздел «Серверы») свободно не меньше minWpGb; если меньше 20 ГБ — на этом сервере один прогон-замена за раз
 *    (картинки старых пинов удаляются только в конце прогона, до этого новые лежат рядом со старыми);
 *  — сайт, сервер которого порталу неизвестен, идёт только с пометкой "anyServer": true.
 */
import { execFileSync } from "child_process";
import { readFileSync, statfsSync, writeFileSync } from "fs";
import { join } from "path";
import { prisma } from "@/lib/db";

type Item = { domain: string; args: string[]; state: "queued" | "started" | "failed"; runId?: string; note?: string; anyServer?: boolean; at?: string; clean?: "pending" | "done"; cleanNote?: string };
/** noCleanup: прогоны создаются без удаления картинок (пока идёт сверка пробного сайта); после снятия флага подаватель добирает удаление сам. */
type Queue = { paused?: boolean; noCleanup?: boolean; maxActive: number; minPortalGb: number; minWpGb: number; items: Item[] };

const STORAGE = process.env.PINS_STORAGE_DIR || join(process.cwd(), "storage");
const FILE = join(STORAGE, "pins", "replace-queue.json");
const dry = process.argv.includes("--dry");
const host = (name: string) => name.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const stamp = () => new Date().toISOString().slice(0, 16);

async function main() {
  const q = JSON.parse(readFileSync(FILE, "utf8")) as Queue;
  if (q.paused) return console.log(`${stamp()} очередь на паузе`);
  await launch(q);
  await cleanup(q);
}

/** Новые сайты из очереди. */
async function launch(q: Queue) {
  const left = q.items.filter((i) => i.state === "queued");
  if (!left.length) return console.log(`${stamp()} очередь пуста`);
  const fs = statfsSync(STORAGE);
  const portalGb = (Number(fs.bavail) * Number(fs.bsize)) / 1024 ** 3;
  if (portalGb < q.minPortalGb) return console.log(`${stamp()} на портале свободно ${portalGb.toFixed(1)} ГБ (< ${q.minPortalGb}) — жду`);

  const sites = new Map((await prisma.pinSite.findMany({ select: { id: true, name: true } })).map((s) => [s.id, host(s.name)] as const));
  const open = (await prisma.pinRun.findMany({ where: { status: { notIn: ["DONE", "FAILED"] }, name: { startsWith: "Замена на новый Canvas" } }, select: { id: true, siteId: true, status: true } }));
  const activeDomains = open.map((r) => sites.get(r.siteId ?? "") ?? "");
  const servers = await prisma.server.findMany({ select: { host: true, diskFreeGb: true, checkedAt: true, sites: true } });
  const serverOf = (domain: string) => servers.find((s) => ((s.sites as Array<{ domain: string }> | null) ?? []).some((x) => host(x.domain) === domain));
  let active = open.length;
  const busyOn = new Map<string, number>();
  for (const d of activeDomains) { const s = serverOf(d); if (s) busyOn.set(s.host, (busyOn.get(s.host) ?? 0) + 1); }

  let started = 0;
  for (const it of left) {
    if (active >= q.maxActive) break;
    if (activeDomains.includes(it.domain)) continue;
    const srv = serverOf(it.domain);
    if (!srv && !it.anyServer) { it.note = "сервер сайта порталу неизвестен"; continue; }
    if (srv) {
      const free = srv.diskFreeGb ?? 0, busy = busyOn.get(srv.host) ?? 0;
      if (free < q.minWpGb) { it.note = `${stamp()} на ${srv.host} свободно ${free} ГБ — жду`; continue; }
      if (busy >= (free < 20 ? 1 : 3)) { it.note = `${stamp()} на ${srv.host} уже идёт ${busy}`; continue; }
    }
    if (dry) { console.log(`${stamp()} запустил бы ${it.domain} ${it.args.join(" ")}`); active++; if (srv) busyOn.set(srv.host, (busyOn.get(srv.host) ?? 0) + 1); continue; }
    try {
      const out = execFileSync("npx", ["tsx", "scripts/pins/replace-run.ts", it.domain, ...it.args, ...(q.noCleanup ? ["--no-cleanup"] : []), "--apply"], { encoding: "utf8", timeout: 600_000 });
      if (q.noCleanup) it.clean = "pending";
      it.runId = /создан прогон (\S+)/.exec(out)?.[1];
      it.state = it.runId ? "started" : "failed";
      it.note = out.trim().split("\n").slice(-2).join(" | ").slice(0, 700);
    } catch (e) {
      const err = e as { stderr?: string; message?: string };
      it.state = "failed";
      it.note = String(err.stderr || err.message || e).trim().slice(0, 500);
    }
    it.at = stamp();
    console.log(`${stamp()} ${it.domain}: ${it.state} ${it.runId ?? ""} ${it.state === "failed" ? it.note : ""}`);
    if (it.state === "started") { active++; started++; if (srv) busyOn.set(srv.host, (busyOn.get(srv.host) ?? 0) + 1); }
    writeFileSync(FILE, JSON.stringify(q, null, 1));
  }
  if (!dry) writeFileSync(FILE, JSON.stringify(q, null, 1));
  console.log(`${stamp()} портал ${portalGb.toFixed(1)} ГБ, в работе ${active}, запущено ${started}, в очереди ${q.items.filter((i) => i.state === "queued").length}`);
}

/** Удаление картинок, отложенное на время сверки: по одному сайту за проход, когда его прогон закончен (после запуска новых сайтов — оно долгое). */
async function cleanup(q: Queue) {
  if (!q.noCleanup && !dry) {
    for (const it of q.items.filter((i) => i.clean === "pending" && i.runId)) {
      const run = await prisma.pinRun.findUnique({ where: { id: it.runId! }, select: { status: true } });
      if (run?.status !== "DONE") continue;
      try {
        const out = execFileSync("npx", ["tsx", "scripts/pins/replace-run.ts", it.domain, "--clean", "--apply"], { encoding: "utf8", timeout: 3_000_000 });
        it.cleanNote = `${stamp()} ${out.trim().split("\n").slice(-1)[0].slice(0, 300)}`;
        // Готово, когда на сайте ничего не осталось или остались только те, что защита удалять не даёт (имя не совпало, прикреплены к записи).
        if (/"left":0[,}]/.test(out) || /на сайте 0\s*$/.test(out.trim()) || (/"deleted":0,"missing":0/.test(out) && /"failed":0/.test(out))) it.clean = "done";
      } catch (e) {
        it.cleanNote = `${stamp()} сбой: ${String((e as { stderr?: string; message?: string }).stderr || (e as Error).message).slice(0, 300)}`;
      }
      console.log(`${stamp()} ${it.domain}: удаление картинок — ${it.cleanNote}`);
      writeFileSync(FILE, JSON.stringify(q, null, 1));
      break;
    }
  }
}

main().then(() => prisma.$disconnect()).then(() => process.exit(0)).catch(async (e) => { console.error(String(e instanceof Error ? e.message : e).slice(0, 900)); await prisma.$disconnect(); process.exit(1); });
