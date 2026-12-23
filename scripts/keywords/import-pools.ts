/**
 * Загрузка пулов ручного сбора (тату, мужская, детская, свадьба, весна, outdoor) в «Подбор ключей».
 *   npx tsx scripts/keywords/import-pools.ts <kw-import.json> [--apply]
 * Файл собирает C:\focus-pomodoro\keyword-data\build_kw_import.py: строка = ключ с нишей, аудиторией, пулом, группой (кластер),
 * частотностью, оценкой в пик, строкой для запуска статей и снимком выдачи (формат SerpAgg). Без --apply только считает.
 * Ключ, который уже есть (по нормализованной форме), не дублируется: ему дописываются пул, аудитория, группа, оценка в пик;
 * частотность и снимок добавляются, только если отличаются от последних. В конце — пересчёт метрик и «В работе».
 */
import { readFileSync } from "node:fs";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { normPhrase } from "@/lib/keywords/metrics";
import { recomputeKeywords, urlHash } from "@/lib/keywords/recompute";
import { syncWork } from "@/lib/keywords/work";
import type { SerpAgg } from "@/lib/keywords/types";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const APPLY = args.includes("--apply");
// --force: у уже существующих ключей заменить строку запуска (Keyword / SEO Keyword / сценарий), группу и сезонность значениями из файла.
const FORCE = args.includes("--force");
if (!file) throw new Error("Укажите файл kw-import.json");

type Row = {
  phrase: string; niche: string; audience: string; pool: string; season: string; cluster: string; kwType: string;
  volume: number | null; peakVolume: number | null; peakMonth: number | null; taken: string;
  articleKeyword: string; seoKeyword: string; focusKeyword: string; scenario: string; mode: string; synonyms: string[]; serp: SerpAgg | null;
};
const rows = JSON.parse(readFileSync(file, "utf8")) as Row[];
const domainOf = (u: string) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; } };
const mergePool = (a: string, b: string) => [...new Set([...a.split(","), ...b.split(",")].filter(Boolean))].join(",").slice(0, 64);

async function main() {
  const existing = new Map((await prisma.kwKeyword.findMany({ select: { id: true, norm: true, pool: true, audience: true, clusterId: true, season: true, niche: true, articleKeyword: true } })).map((k) => [k.norm, k]));
  const fresh = rows.filter((r) => !existing.has(normPhrase(r.phrase)));
  const count = (f: (r: Row) => string, list = rows) => { const c: Record<string, number> = {}; for (const r of list) c[f(r)] = (c[f(r)] ?? 0) + 1; return JSON.stringify(c); };
  console.log(`в файле: ${rows.length}; уже есть в инструменте: ${rows.length - fresh.length}; новых: ${fresh.length}`);
  console.log(`новые по пулам: ${count((r) => r.pool, fresh)}`);
  console.log(`новые по нишам: ${count((r) => r.niche, fresh)}; со снимком выдачи в файле: ${rows.filter((r) => r.serp).length}`);
  if (!APPLY) { console.log("Пробный прогон: ничего не записано. Добавьте --apply."); return; }

  // Старые ключи листа Evergreen: пул и аудитория по умолчанию.
  await prisma.$executeRaw`UPDATE KwKeyword SET pool = 'evergreen' WHERE pool = '' AND source = 'sheet'`;
  await prisma.$executeRaw`UPDATE KwKeyword SET audience = 'women' WHERE audience = '' AND niche IN ('nails', 'hair', 'outfits')`;

  // Группы (кластеры): ниша + название.
  const clusters = new Map((await prisma.kwCluster.findMany()).map((c) => [`${c.niche}|${c.name}`, c.id]));
  const clusterId = async (niche: string, name: string) => {
    if (!name) return null;
    const key = `${niche}|${name}`;
    let id = clusters.get(key);
    if (!id) { id = (await prisma.kwCluster.create({ data: { niche: niche.slice(0, 16), name: name.slice(0, 190) } })).id; clusters.set(key, id); }
    return id;
  };
  const accounts = new Map((await prisma.kwAccount.findMany({ select: { id: true, name: true } })).map((a) => [a.name, a.id]));
  const touched = new Set<string>();
  let created = 0, updated = 0, vols = 0, snaps = 0, sameSnaps = 0;
  for (const r of rows) {
    const norm = normPhrase(r.phrase);
    if (!norm) continue;
    const group = r.cluster ? `${r.pool.split(",").pop()}: ${r.cluster}` : "";
    const cid = await clusterId(r.niche || r.pool.split(",")[0], group);
    const line = { articleKeyword: r.articleKeyword || null, seoKeyword: r.seoKeyword || null, scenario: r.scenario || null, mode: r.mode || null };
    const cur = existing.get(norm);
    let id: string;
    if (!cur) {
      id = (await prisma.kwKeyword.create({ data: { phrase: r.phrase, norm, source: "sheet", niche: r.niche, season: r.season, audience: r.audience, pool: r.pool.slice(0, 64), kwType: r.kwType, peakVolume: r.peakVolume, peakMonth: r.peakMonth, clusterId: cid, ...line } })).id;
      created++;
    } else {
      id = cur.id;
      await prisma.kwKeyword.update({
        where: { id },
        data: {
          pool: mergePool(cur.pool, r.pool), kwType: r.kwType || undefined, peakVolume: r.peakVolume ?? undefined, peakMonth: r.peakMonth ?? undefined,
          ...(cur.audience ? {} : { audience: r.audience }), ...(cur.clusterId ? {} : { clusterId: cid }), ...(cur.niche ? {} : { niche: r.niche }),
          ...(cur.season === "none" && r.season !== "none" ? { season: r.season } : {}), ...(cur.articleKeyword ? {} : line),
          ...(FORCE ? { ...line, season: r.season, clusterId: cid ?? undefined, niche: r.niche || undefined } : {}),
        },
      });
      updated++;
    }
    const taken = new Date(`${r.taken}T05:00:00Z`);
    if (r.volume != null) {
      const last = await prisma.kwVolume.findFirst({ where: { keywordId: id }, orderBy: { takenAt: "desc" }, select: { estimate: true, takenAt: true } });
      if (!last || (last.estimate !== r.volume && last.takenAt < taken)) {
        await prisma.kwVolume.create({ data: { keywordId: id, estimate: r.volume, none: false, source: "ads_ui", region: "US", takenAt: taken } });
        vols++; touched.add(id);
      }
    }
    if (r.serp) {
      const { top = [], ta = [], guides = [], acc, ...agg } = r.serp;
      const prev = await prisma.kwSerpSnapshot.findFirst({ where: { keywordId: id }, orderBy: { takenAt: "desc" }, select: { agg: true, takenAt: true, pins: { orderBy: { position: "asc" }, select: { link: true, saves: true } } } });
      const sig = (pins: Array<{ link: string | null; saves: number | null }>, a: Partial<SerpAgg>) => JSON.stringify([a.n, a.ad, a.prod, a.fresh3, a.med, pins.map((p) => [p.link ?? "", p.saves ?? null])]);
      const newSig = sig(top.map(([l, , sv]) => ({ link: l || null, saves: sv === "" ? null : sv })), agg as Partial<SerpAgg>);
      if (prev && (sig(prev.pins, prev.agg as Partial<SerpAgg>) === newSig || prev.takenAt >= taken)) sameSnaps++;
      else {
        await prisma.kwSerpSnapshot.create({
          data: {
            keywordId: id, accountId: accounts.get(acc || "SEO Netrebich") ?? null, takenAt: taken,
            agg: agg as unknown as Prisma.InputJsonValue, typeahead: ta, guides,
            pins: { create: top.map(([link, date, saves], i) => ({ position: i + 1, link: link || null, domain: link ? domainOf(link)?.slice(0, 190) ?? null : null, linkHash: link?.startsWith("http") ? urlHash(link) : null, createdAt: date ? new Date(`${date}T00:00:00Z`) : null, saves: saves === "" || saves == null ? null : Number(saves) })) },
          },
        });
        snaps++; touched.add(id);
      }
    }
  }
  console.log(`записано: новых ключей ${created}, обновлено ${updated}, замеров частотности ${vols}, снимков выдачи ${snaps} (пропущено как прежние: ${sameSnaps})`);
  console.log(`пересчитано ключей: ${await recomputeKeywords([...touched])}`);
  const w = await syncWork();
  console.log(`«В работе»: статей ${w.uses}, ключей ${w.keywords}, из них добавлено в инструмент ${w.created}`);
}
main().finally(() => prisma.$disconnect());
