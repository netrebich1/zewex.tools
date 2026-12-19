import { prisma } from "@/lib/db";
import { renderPin } from "@/lib/pins/canvas";
import { toRecipe, type StyleSpec } from "@/lib/pins/canvas/styleSpec";
import { CATALOG_LIB, harvestCandidates, seedCuratedStyles, upgradeCatalogSpecs } from "@/lib/pins/canvas/catalog";
import { testPhotos, KIDS_TEST_PHOTO_URLS, AUDIENCE_TEST_PHOTO_URLS } from "@/lib/pins/canvas/photos";
import { styleAudience } from "@/lib/pins/canvas/studioStyles";
import { previewRel, writeFileAtomic } from "@/lib/pins/storage";
import { makeThumb } from "@/lib/pins/images";
import type { StageHandler } from "./index";

/**
 * Этап previews: (опционально) собрать кандидатов каталога и отрисовать превью
 * каждого стиля на 1, 2 и 4 фото. Рендер по одному: 2 ядра.
 */
const PREVIEW_TITLE = { kids: "Cute Little Girl Hairstyles", women: "Chic Fall Outfit Ideas", men: "Casual Fall Outfits For Men", tattoo: "Small Tattoo Ideas", wedding: "Elegant Wedding Hairstyles", interior: "Cozy Living Room Ideas" } as const;

export const previews: StageHandler = async (ctx) => {
  const opts = (ctx.job.options as { harvest?: boolean; force?: boolean } | null) ?? {};
  if (opts.harvest) {
    const h = await harvestCandidates();
    ctx.log(`harvest: groups ${h.groups}, created ${h.created}, skipped ${h.skipped}`);
    const c = await seedCuratedStyles();
    ctx.log(`curated: created ${c.created}, updated ${c.updated}${c.invalid.length ? `, invalid: ${c.invalid.join(" | ")}` : ""}`);
    const up = await upgradeCatalogSpecs();
    ctx.log(`specs upgraded: ${up}`);
  }
  const rows = await prisma.pinCanvasStyle.findMany({ where: { libraryId: CATALOG_LIB, isActive: true, ...(opts.force ? {} : { previewPath: null }) }, orderBy: { sortOrder: "asc" } });
  await ctx.tick({ done: 0, total: rows.length, label: "Превью стилей" });
  if (!rows.length) return { summary: "превью готовы" };
  const photos = await testPhotos(ctx.signal);
  // Стили аудитории показываем на фото своей темы и с её заголовком (детские, мужские, тату, свадьба, интерьер).
  const audPhotos = new Map<string, Buffer[]>();
  const poolFor = async (aud: string | null): Promise<Buffer[]> => {
    const urls = aud === "kids" ? KIDS_TEST_PHOTO_URLS : aud && aud in AUDIENCE_TEST_PHOTO_URLS ? [...AUDIENCE_TEST_PHOTO_URLS[aud as keyof typeof AUDIENCE_TEST_PHOTO_URLS]] : null;
    if (!urls) return photos;
    if (!audPhotos.has(aud!)) audPhotos.set(aud!, await testPhotos(ctx.signal, urls).catch(() => photos));
    return audPhotos.get(aud!)!;
  };
  let done = 0, failed = 0;
  for (const row of rows) {
    if (ctx.signal.aborted) break;
    const spec = row.data as unknown as StyleSpec;
    const rev = spec.rev ?? 1;
    let firstRel = "";
    for (const count of [1, 2, 4] as const) {
      const n = spec.counts.includes(count) ? count : spec.counts.filter((c) => c <= count).pop() ?? spec.counts[0];
      try {
        const recipe = toRecipe(spec, 7, n);
        const aud = styleAudience(spec.tags);
        const pool = await poolFor(aud);
        const r = await renderPin({ recipe, photos: pool.slice(0, n), texts: { title: aud ? PREVIEW_TITLE[aud] : "Cozy Fall Living Room Ideas", kicker: "Inspiration", cta: "See all ideas", domain: "example.com", number: n >= 2 ? "12" : undefined }, seed: 7 });
        // Новое имя файла у превью на фото аудитории — чтобы браузер не показал старую картинку из кэша.
        const rel = previewRel(row.id.replace(/[^a-z0-9_-]/gi, "_"), count, aud && aud !== "women" && aud !== "kids" ? `${rev}a` : rev);
        await writeFileAtomic(rel, await makeThumb(r.jpeg, 600));
        if (!firstRel) firstRel = rel;
      } catch (e) {
        ctx.log(`preview failed ${row.id} x${count}`, e);
      }
    }
    if (firstRel) await prisma.pinCanvasStyle.update({ where: { id: row.id }, data: { previewPath: firstRel } });
    else failed++;
    done++;
    await ctx.tick({ done, total: rows.length, label: `Превью ${done}/${rows.length}` });
  }
  if (ctx.signal.aborted) throw ctx.signal.reason instanceof Error ? ctx.signal.reason : new Error("aborted");
  return { summary: `превью: ${done - failed} ок, ${failed} с ошибкой` };
};
