/**
 * Загрузка съёма позиций аккаунтами-наблюдателями (Dolphin) в «Подбор ключей» → «Позиции».
 *   npx tsx scripts/keywords/import-positions.ts --round=2026-12-15 --observer=allposition1 <out.jsonl> [--shots=<папка со скринами>]
 * Поле v строки — вариант запроса ("" или "2027": тот же ключ с годом).
 * Файл пишет сборщик на ПК (keyword-data/positions-night/collect.cjs): строка = один ключ: {t, id, q, total, pins[], ours[], shot}.
 * Повторный запуск безопасен: ключ, уже загруженный за этот заход этим наблюдателем, пропускается (скрин дописывается).
 * Место = порядковый номер пина среди пинов без рекламы. «Наш» = домен ссылки из раздела «Сайты».
 */
import { readFileSync, existsSync } from "node:fs";
import { basename, join } from "node:path";
import { prisma } from "@/lib/db";
import { ownedDomainList } from "@/lib/keywords/work";
import { writeFileAtomic } from "@/lib/pins/storage";

const args = process.argv.slice(2);
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
const file = args.find((a) => !a.startsWith("--"));
const round = opt("round"), observer = opt("observer"), shotsDir = opt("shots");
if (!file || !/^\d{4}-\d{2}-\d{2}$/.test(round) || !observer) throw new Error("Нужны файл, --round=ГГГГ-ММ-ДД и --observer=имя");

type Pin = { ad?: number; id?: string; link?: string; dom?: string; t?: string; c?: string; s?: number | null; v?: number; st?: number; u?: string; img?: string; b?: string; f?: number | null };
type Row = { t: string; id: string; q: string; v?: string; total: number; pins: Pin[]; shot?: { file?: string } | null };
const hostOf = (u: string | undefined) => { try { return u ? new URL(u).hostname.toLowerCase().replace(/^www\./, "") : ""; } catch { return ""; } };

async function main() {
  const rows = readFileSync(file!, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l) as Row; } catch { return null; } }).filter((r): r is Row => !!r && !!r.id);
  const owned = new Set(await ownedDomainList());
  const have = new Map((await prisma.kwPosCheck.findMany({ where: { round, observer }, select: { id: true, keywordId: true, variant: true, shot: true } })).map((c) => [`${c.keywordId}|${c.variant}`, c]));
  const known = new Set((await prisma.kwKeyword.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true } })).map((k) => k.id));
  let added = 0, skipped = 0, shots = 0, withUs = 0;
  for (const r of rows) {
    if (!known.has(r.id) || !r.pins?.length) { skipped++; continue; } // пустой ответ (ограничение Pinterest) не грузим: ключ снимется повторно
    let shot: string | null = null;
    const local = r.shot?.file ? join(shotsDir || ".", basename(r.shot.file.replace(/\\/g, "/"))) : "";
    const variant = (r.v ?? "").slice(0, 8);
    const ex = have.get(`${r.id}|${variant}`);
    if (local && shotsDir && existsSync(local) && !ex?.shot) {
      shot = `keywords/shots/${round}/${observer}/${basename(local)}`;
      await writeFileAtomic(shot, readFileSync(local));
      shots++;
    }
    if (ex) { if (shot) await prisma.kwPosCheck.update({ where: { id: ex.id }, data: { shot } }); skipped++; continue; }
    const org = (r.pins ?? []).filter((p) => !p.ad);
    const pins = org.map((p, i) => {
      const domain = hostOf(p.link) || (p.dom && /\./.test(p.dom) ? p.dom.replace(/^www\./, "") : "");
      return {
        position: i + 1, pinId: p.id ? String(p.id).slice(0, 32) : null, link: p.link || null, domain: domain ? domain.slice(0, 190) : null, title: p.t ? p.t.slice(0, 255) : null,
        createdAt: p.c ? new Date(p.c) : null, saves: typeof p.s === "number" ? p.s : null, video: !!p.v, story: !!p.st, pinner: p.u ? p.u.slice(0, 120) : null, imageUrl: p.img || null, board: p.b ? p.b.slice(0, 190) : null, followers: typeof p.f === "number" ? p.f : null, ours: !!domain && owned.has(domain),
      };
    });
    const ours = pins.filter((p) => p.ours);
    if (ours.length) withUs++;
    await prisma.kwPosCheck.create({
      data: {
        keywordId: r.id, observer, round, variant, takenAt: new Date(r.t), total: r.pins?.length ?? 0, ads: (r.pins ?? []).filter((p) => p.ad).length,
        video: org.filter((p) => p.v).length, story: org.filter((p) => p.st).length, noLink: org.filter((p) => !p.link).length,
        ourBest: ours.length ? ours[0].position : null, ourCount: ours.length, shot, pins: { create: pins },
      },
    });
    added++;
  }
  console.log(`${observer} · заход ${round}: в файле ${rows.length}, загружено ${added} (из них с нашими сайтами ${withUs}), пропущено ${skipped}, скринов ${shots}`);
}
main().finally(() => prisma.$disconnect());
