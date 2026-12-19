import { readFile } from "fs/promises";
import { safeFetch } from "../fetch";
import { prepareForCanvas, sha1 } from "../images";
import { absPath, exists, writeFileAtomic } from "../storage";

/** Фото статьи для рендера: кэш на диске pins/photos/<sha1(url)>.jpg (≤1600 px). */
export async function cachedPhoto(url: string, signal?: AbortSignal): Promise<Buffer> {
  const rel = `pins/photos/${sha1(url)}.jpg`;
  if (await exists(rel)) return readFile(absPath(rel));
  const res = await safeFetch(url, { accept: "image/*", timeoutMs: 25_000, signal });
  if (!res.ok) throw new Error(`Фото недоступно (HTTP ${res.status})`);
  const jpeg = await prepareForCanvas(res.body, 1600);
  await writeFileAtomic(rel, jpeg);
  return jpeg;
}

/** Нейтральные тестовые фото для превью стилей (сайты владельца). */
export const TEST_PHOTO_URLS = [
  "https://zorvianix.com/wp-content/uploads/2025/08/short-fall-nails-trends-2025-20.webp",
  "https://zorvianix.com/wp-content/uploads/2025/08/fall-hairstyles-for-women-over-50-ideas-2025-16.webp",
  "https://beautydaily.com.ua/wp-content/uploads/2026/08/zhinochi-stylni-obrazy-na-osin-9.webp",
  "https://zorvianix.com/wp-content/uploads/2025/08/fall-gel-nails-designs-2025-20.webp",
  "https://zorvianix.com/wp-content/uploads/2025/07/fall-fashion-outfits-ideas-2025-for-women-60-9.webp",
  "https://beautydaily.com.ua/wp-content/uploads/2026/06/summer-haircuts-for-women-over-30-8.webp",
];

/** Детские тестовые фото — для превью стилей с тегом aud:kids. */
export const KIDS_TEST_PHOTO_URLS = [
  "https://beauty-and-fashion.com/wp-content/uploads/2026/12/stunning-little-girl-hairstyles-braids-buns-2027-5-54895765.jpg",
  "https://beauty-and-fashion.com/wp-content/uploads/2026/12/classy-kids-hairstyles-school-parties-light-2027-14-f1986457.jpg",
  "https://beauty-and-fashion.com/wp-content/uploads/2026/12/stunning-little-girl-hairstyles-braids-buns-2027-22-b5f533a4.jpg",
  "https://beauty-and-fashion.com/wp-content/uploads/2026/12/classy-kids-hairstyles-school-parties-light-2027-3-ee4550ce.jpg",
  "https://beauty-and-fashion.com/wp-content/uploads/2026/12/stunning-little-girl-hairstyles-braids-buns-2027-19-9e69bce3.jpg",
  "https://beauty-and-fashion.com/wp-content/uploads/2026/12/classy-kids-hairstyles-school-parties-light-2027-11-3564b1bd.jpg",
];

/** Тестовые фото остальных аудиторий (2026-12-19, слово владельца: превью шаблона — на фото своей темы). Фото статей сайтов владельца. */
export const AUDIENCE_TEST_PHOTO_URLS = {
  interior: [
    "https://homedesingideas.com/wp-content/uploads/2026/12/beautiful-living-room-wall-decor-walls-boho-plants-2027-9-d714abe9.jpg",
    "https://my-home-ideas.com/wp-content/uploads/2026/11/classy-living-room-tv-wall-ideas-homes-marble-2027-1-29383d59.jpg",
    "https://homedesingideas.com/wp-content/uploads/2026/12/lovely-small-living-room-ideas-apartment-dwellers-2027-10-655a82e8.jpg",
    "https://accent4home.com/wp-content/uploads/2026/12/stunning-living-room-wall-ideas-bold-texture-eclectic-2027-11-d0d4eea1.jpg",
    "https://my-home-ideas.com/wp-content/uploads/2026/11/cute-earthy-living-room-ideas-stone-fireplaces-2027-3-d23a2756.jpg",
    "https://my-home-ideas.com/wp-content/uploads/2026/11/simple-living-room-inspo-modern-farmhouse-2027-24-07c607f1.jpg",
  ],
  tattoo: [
    "https://besttattoo.wiki/wp-content/uploads/2026/12/botanical-tattoo-designs-realism-2027-26-f9dbd7e3.jpg",
    "https://besttattoo.wiki/wp-content/uploads/2026/12/geisha-tattoo-designs-realism-sleeve-13-9d104bc2.jpg",
    "https://besttattoo.wiki/wp-content/uploads/2026/12/hand-tattoo-designs-for-women-2027-18-55fc3466.jpg",
    "https://besttattoo.wiki/wp-content/uploads/2026/12/bald-eagle-tattoo-designs-showcasing-flight-2027-4-b6a00f07.jpg",
    "https://besttattoo.wiki/wp-content/uploads/2026/12/cross-finger-tattoo-stark-black-10-5d1cb426.jpg",
    "https://boldsir.com/wp-content/uploads/2026/12/cover-up-tattoos-for-men-command-attention-panther-2-ed2fa662.jpg",
  ],
  wedding: [
    "https://homyglow.com/wp-content/uploads/2026/11/charming-wedding-hair-bridal-waves-2027-4-b39de38a.jpg",
    "https://fashion-inspo.com/wp-content/uploads/2026/11/chic-wedding-dress-inspiration-big-day-2027-1-a2a6d1fa.jpg",
    "https://riloda.com/wp-content/uploads/2026/11/beautiful-low-bun-wedding-hairstyles-dark-2027-16-3af2fbfe.jpg",
    "https://cute-looks.com/wp-content/uploads/2026/12/elegant-wedding-dress-inspiration-ivory-ballgown-2027-7-4265c53b.jpg",
    "https://glam-styles.com/wp-content/uploads/2026/12/dreamy-wedding-dress-inspiration-big-day-2027-7-b3ad0bfd.jpg",
    "https://fashion-inspo.com/wp-content/uploads/2026/11/beautiful-wedding-hair-hairstyles-big-day-2027-11-334036f4.jpg",
  ],
  men: [
    "https://ideas-4-inspiration.com/wp-content/uploads/2026/12/men-engagement-outfits-rock-navy-three-2027-2-a229673b.jpg",
    "https://woman-trend.com/wp-content/uploads/2026/12/party-outfits-men-next-celebration-2027-26-a71fcad0.jpg",
    "https://qunex.online/wp-content/uploads/2026/12/formal-men-outfits-upgrade-style-2027-8-526c17a4.jpg",
    "https://women-club.online/wp-content/uploads/2026/12/semi-formal-men-outfit-sharp-looks-beige-2027-14-1040373d.jpg",
    "https://thepinkgoose.com/wp-content/uploads/2026/12/mens-layering-outfit-camel-overcoat-2027-18-dfc9bcef.jpg",
    "https://owixiwo.com/wp-content/uploads/2026/12/homecoming-outfits-men-highschool-guys-navy-2027-28-fa2b2481.jpg",
  ],
} as const;

export async function testPhotos(signal?: AbortSignal, urls: string[] = TEST_PHOTO_URLS): Promise<Buffer[]> {
  const out: Buffer[] = [];
  for (const u of urls) {
    try { out.push(await cachedPhoto(u, signal)); } catch { /* пропускаем битое фото */ }
  }
  if (out.length < 4) throw new Error("Не удалось загрузить тестовые фото для превью");
  return out;
}
