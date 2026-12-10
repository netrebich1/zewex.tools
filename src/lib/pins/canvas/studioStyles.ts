/**
 * Studio-стили (2026-12): готовые композиции рендера canvas/studio.ts на 1 и на 4 фото,
 * разделённые по аудитории сайта.
 *
 *  - `zxw:*`, категория `studio-women`, тег `aud:women` — женские сайты (мода, бьюти, ногти, причёски, свадьба);
 *  - `zxk:*`, категория `studio-kids`, тег `aud:kids` — детские статьи (одежда, причёски, праздники).
 *
 * Тег `aud:<аудитория>` читает этап canvas (worker/stages/canvas.ts → canvas/audience.ts): стиль с таким тегом
 * идёт только на страницы своей аудитории. Мужские стили добавляются так же — тегом `aud:men`.
 */
import type { CanvasPalette } from "./recipe";
import type { StudioSpec } from "./studio";
import { studioPhotoCount } from "./studio";
import type { StyleSpec } from "./styleSpec";

export const AUDIENCE_TAG_PREFIX = "aud:";
export type StyleAudience = "women" | "kids" | "men";

const P = (id: string, name: string, bg: string, fg: string, accent: string, soft: string, onAccent: string, accent2?: string): CanvasPalette =>
  ({ id, name, bg, fg, accent, soft, onAccent, ...(accent2 ? { accent2 } : {}) });

/** Женские палитры: тёплые нейтральные и приглушённые, без кислотных цветов. */
const WP = {
  ivory: P("st-ivory", "Ivory + caramel", "#FAF6F0", "#2A2522", "#A8744F", "#EFE6DA", "#FFFFFF"),
  blush: P("st-blush", "Blush + rose", "#F8ECE8", "#3A2A2A", "#B5606A", "#F0DAD5", "#FFFFFF"),
  sage: P("st-sage", "Sage", "#EEF1E8", "#2B3329", "#6F8463", "#DDE4D3", "#FFFFFF"),
  mocha: P("st-mocha", "Mocha", "#EDE3D9", "#3B2B22", "#8A5A44", "#E0D2C4", "#FFFFFF"),
  dusty: P("st-dusty-blue", "Dusty blue", "#E9EEF2", "#24303A", "#5F7C93", "#D8E1E8", "#FFFFFF"),
  lilac: P("st-lilac", "Lilac", "#F1ECF5", "#2F2838", "#8A6BA8", "#E3DAEB", "#FFFFFF"),
  terra: P("st-terracotta", "Terracotta cream", "#F7EEE6", "#3A2620", "#B8623F", "#EEDCCD", "#FFFFFF"),
  noir: P("st-noir", "Noir + champagne", "#1F1B1A", "#F6EFE7", "#D9B38C", "#2E2826", "#1F1B1A"),
  burgundy: P("st-burgundy", "Burgundy", "#5B1F2B", "#FBEFEA", "#E8C4A6", "#6C2A37", "#3A1019"),
  olive: P("st-deep-olive", "Deep olive", "#3E4A36", "#F5F1E6", "#DCC9A3", "#4B5842", "#2A3324"),
};

/** Детские палитры: светлые пастельные с одним живым акцентом и вторым цветом для конфетти. */
const KP = {
  butter: P("st-k-butter", "Butter + coral", "#FFF4D6", "#2F2A3A", "#E8603A", "#FFE9AE", "#FFFFFF", "#5BBFB5"),
  mint: P("st-k-mint", "Mint", "#E3F5EE", "#23403A", "#2B927C", "#CDEBE0", "#FFFFFF", "#FFB84D"),
  sky: P("st-k-sky", "Sky", "#E4F1FB", "#1F3550", "#3B82C4", "#CFE5F6", "#FFFFFF", "#FF8FA3"),
  gum: P("st-k-bubblegum", "Bubblegum", "#FFE6EC", "#45283A", "#DB4A73", "#FFD0DB", "#FFFFFF", "#6CC5D8"),
  lavender: P("st-k-lavender", "Lavender", "#EFE8FB", "#322A4D", "#7C5CC4", "#DED2F5", "#FFFFFF", "#FFC857"),
  peach: P("st-k-peach", "Peach", "#FFEDE1", "#43302A", "#E2683A", "#FFDAC6", "#FFFFFF", "#58B89C"),
  navy: P("st-k-navy-sun", "Navy + sun", "#243B6B", "#FFFFFF", "#FFC94A", "#2F4A82", "#243B6B", "#FF8FA3"),
  teal: P("st-k-teal", "Teal + sun", "#177E89", "#FFFFFF", "#FFD166", "#1F909C", "#12444A", "#FFFFFF"),
  berry: P("st-k-berry", "Berry", "#B8336A", "#FFFFFF", "#FFD6A5", "#C7477B", "#5A1232", "#FFFFFF"),
};

type Title = StudioSpec["title"];
const serif = (max: number, weight = 700, over: Partial<Title> = {}): Title => ({ case: "title", weight, max: Math.round(max * 1.3), min: Math.round(max * 0.7), leading: 1.1, ...over });
const caps = (max: number, weight = 600, tracking = 4, over: Partial<Title> = {}): Title => ({ case: "upper", weight, max: Math.round(max * 1.25), min: Math.round(max * 0.7), leading: 1.16, tracking, ...over });
const round = (max: number, weight = 800, over: Partial<Title> = {}): Title => ({ case: "title", weight, max: Math.round(max * 1.3), min: Math.round(max * 0.7), leading: 1.08, ...over });

function style(aud: StyleAudience, id: string, name: string, studio: StudioSpec, palettes: CanvasPalette[]): { id: string; category: string; spec: StyleSpec } {
  const prefix = aud === "women" ? "Женские" : aud === "kids" ? "Детские" : "Мужские";
  const count = studioPhotoCount(studio.layout);
  return {
    id, category: `studio-${aud}`,
    spec: {
      rev: 5, name: `${prefix} · ${count} фото · ${name}`, tags: ["zewex", "studio", `${AUDIENCE_TAG_PREFIX}${aud}`],
      counts: [count], layout: "lay-bottom-editorial",
      pair: `studio-${id.replace(/[^a-z0-9]+/gi, "-")}`,
      fonts: { display: studio.fonts.title, sans: studio.fonts.sans, body: studio.fonts.sans, ...(studio.fonts.script ? { script: studio.fonts.script } : {}) },
      palettes, color: "palette",
      title: { font: "display", case: studio.title.case, weight: studio.title.weight, align: studio.align ?? "center", maxLines: 3 },
      ...(studio.number ? { number: { kit: "num-plain", place: "np-above", mode: "optional" as const } } : {}),
      cta: { kit: "cta-text-solid", arrow: "none", case: "upper" },
      domain: "dom-plain", shadow: "none", studio,
    },
  };
}
const w = (id: string, name: string, studio: StudioSpec, ...p: CanvasPalette[]) => style("women", `zxw:${id}`, name, studio, p);
const k = (id: string, name: string, studio: StudioSpec, ...p: CanvasPalette[]) => style("kids", `zxk:${id}`, name, studio, p);

export const STUDIO_STYLES: Array<{ id: string; category: string; spec: StyleSpec }> = [
  /* ====================== Женские · 1 фото ====================== */
  w("panel-serif", "Панель, антиква", { layout: "panel", pos: "bottom", fonts: { title: "Playfair Display", sans: "Jost" }, title: serif(96), decor: "diamond", cta: "text", number: "above" }, WP.ivory, WP.blush, WP.sage, WP.mocha),
  w("panel-script", "Панель, рукописное слово", { layout: "panel", pos: "bottom", fonts: { title: "Cormorant Garamond", sans: "Montserrat", script: "Great Vibes" }, title: caps(84, 600, 4, { scriptLast: true }), cta: "outline" }, WP.blush, WP.ivory, WP.lilac, WP.terra),
  w("overlay-editorial", "Текст на фото", { layout: "overlay", fonts: { title: "Prata", sans: "Jost" }, title: serif(100, 400, { leading: 1.14 }), cta: "outline", number: "badge" }, WP.noir, WP.burgundy, WP.olive, WP.mocha),
  w("card-frame", "Карточка в рамке", { layout: "card", fonts: { title: "Bona Nova", sans: "Montserrat" }, title: serif(90), decor: "frame", radius: 0, cta: "text", number: "badge" }, WP.ivory, WP.sage, WP.dusty, WP.blush),
  w("arch-window", "Окно-арка", { layout: "window", shape: "arch", fonts: { title: "Forum", sans: "Jost" }, title: caps(84, 400, 3), cta: "pill" }, WP.sage, WP.terra, WP.lilac, WP.ivory),
  w("label-luxe", "Ярлык на фото", { layout: "label", fonts: { title: "Jost", sans: "Jost" }, title: caps(70, 500, 7), decor: "diamond", cta: "text" }, WP.ivory, WP.noir, WP.burgundy, WP.mocha),
  w("top-color", "Цветная шапка", { layout: "panel", pos: "top", invert: true, fonts: { title: "Yeseva One", sans: "Montserrat" }, title: serif(92, 400), cta: "outline", number: "above" }, WP.blush, WP.sage, WP.dusty, WP.terra),

  /* ====================== Женские · 4 фото ====================== */
  w("grid-label", "Сетка и ярлык", { layout: "grid-label", fonts: { title: "Playfair Display", sans: "Jost" }, title: serif(84), decor: "frame", gutter: 8, cta: "text", number: "above" }, WP.ivory, WP.blush, WP.noir, WP.sage),
  w("header-script", "Шапка, рукописное слово", { layout: "header-grid", fonts: { title: "Cormorant Garamond", sans: "Montserrat", script: "Great Vibes" }, title: caps(80, 600, 4, { scriptLast: true }), radius: 0, gutter: 12, number: "badge" }, WP.ivory, WP.lilac, WP.terra, WP.sage),
  w("hero-row", "Большое фото и ряд", { layout: "hero-row", fonts: { title: "Prata", sans: "Jost" }, title: serif(84, 400, { leading: 1.14 }), decor: "diamond", cta: "text", gutter: 8 }, WP.mocha, WP.ivory, WP.dusty, WP.blush),
  w("band-middle", "Цветная лента по центру", { layout: "band-middle", invert: true, fonts: { title: "Jost", sans: "Jost" }, title: caps(76, 600, 5), cta: "outline", gutter: 8, number: "badge" }, WP.blush, WP.sage, WP.burgundy, WP.olive),
  w("hero-side", "Большое слева, три справа", { layout: "hero-side", fonts: { title: "Bona Nova", sans: "Montserrat" }, title: serif(86), cta: "pill", gutter: 8, number: "badge" }, WP.ivory, WP.sage, WP.blush, WP.noir),
  w("arches", "Четыре арки", { layout: "windows", shape: "arch", fonts: { title: "Forum", sans: "Jost" }, title: caps(72, 400, 3), cta: "text" }, WP.sage, WP.terra, WP.blush, WP.ivory),

  /* ====================== Детские · 1 фото ====================== */
  k("panel-scallop", "Панель с фестонами", { layout: "panel", pos: "bottom", fonts: { title: "Baloo 2", sans: "Nunito" }, title: round(104), decor: "scallop", cta: "pill", number: "above" }, KP.butter, KP.mint, KP.sky, KP.gum),
  k("top-stars", "Шапка со звёздами", { layout: "panel", pos: "top", fonts: { title: "Shantell Sans", sans: "Nunito" }, title: round(92), decor: "stars", cta: "pill" }, KP.lavender, KP.peach, KP.sky, KP.mint),
  k("card-round", "Круглая карточка", { layout: "card", fonts: { title: "Nunito", sans: "Nunito" }, title: round(92, 900), radius: 52, decor: "dots", cta: "pill", number: "badge" }, KP.butter, KP.gum, KP.mint, KP.lavender),
  k("overlay-bold", "Текст на фото", { layout: "overlay", fonts: { title: "M PLUS Rounded 1c", sans: "Nunito" }, title: round(104, 800), cta: "pill", number: "badge" }, KP.navy, KP.teal, KP.berry, KP.sky),
  k("window-round", "Окно с конфетти", { layout: "window", shape: "round", radius: 90, fonts: { title: "Comfortaa", sans: "Nunito" }, title: round(84, 700, { leading: 1.14 }), decor: "dots", cta: "pill" }, KP.peach, KP.mint, KP.lavender, KP.butter),
  k("color-band", "Яркая панель", { layout: "panel", pos: "bottom", invert: true, fonts: { title: "Montserrat Alternates", sans: "Nunito" }, title: round(92), decor: "scallop", cta: "outline", number: "above" }, KP.navy, KP.teal, KP.berry),

  /* ====================== Детские · 4 фото ====================== */
  k("grid-sticker", "Сетка и стикер", { layout: "grid-label", fonts: { title: "Baloo 2", sans: "Nunito" }, title: round(92), radius: 60, gutter: 12, decor: "dots", cta: "pill", number: "above" }, KP.butter, KP.sky, KP.gum, KP.mint),
  k("header-round", "Шапка и круглые фото", { layout: "header-grid", fonts: { title: "Nunito", sans: "Nunito" }, title: round(88, 900), radius: 44, gutter: 18, decor: "stars", number: "badge" }, KP.mint, KP.lavender, KP.peach, KP.sky),
  k("hero-row", "Большое фото и ряд", { layout: "hero-row", fonts: { title: "Balsamiq Sans", sans: "Nunito" }, title: round(88, 700), decor: "dots", cta: "pill", gutter: 10 }, KP.gum, KP.butter, KP.sky, KP.peach),
  k("band-scallop", "Лента с фестонами", { layout: "band-middle", invert: true, fonts: { title: "Shantell Sans", sans: "Nunito" }, title: round(84), decor: "scallop", gutter: 10, number: "badge" }, KP.navy, KP.teal, KP.berry),
  k("hero-side", "Большое слева, три справа", { layout: "hero-side", fonts: { title: "M PLUS Rounded 1c", sans: "Nunito" }, title: round(92, 800), decor: "scallop", cta: "pill", gutter: 10, number: "badge" }, KP.mint, KP.butter, KP.lavender, KP.gum),
  k("windows-round", "Четыре окна", { layout: "windows", shape: "round", radius: 56, fonts: { title: "Comfortaa", sans: "Nunito", script: "Pacifico" }, title: round(72, 700, { leading: 1.14, scriptLast: true }), decor: "dots" }, KP.peach, KP.sky, KP.mint, KP.butter),
];

/** Аудитория стиля по тегу `aud:*`; null — стиль общий. */
export function styleAudience(tags: string[] | undefined): StyleAudience | null {
  const t = (tags ?? []).find((x) => x.startsWith(AUDIENCE_TAG_PREFIX));
  const v = t?.slice(AUDIENCE_TAG_PREFIX.length);
  return v === "women" || v === "kids" || v === "men" ? v : null;
}

const KIDS_RE = /\b(kids?|child(ren)?|toddlers?|baby (girl|boy)s?|boys?|tweens?|kindergarten|preschool|daughters?|newborns?|infants?|little (girl|boy)s?|school girls?|flower girls?)\b|\b(дет(и|ей|ям|ск\w*)|малыш\w*|девоч\w*|мальчик\w*|школ\w*|подрост\w*)\b/i;
const MEN_RE = /\b(men'?s?|mens|guys?|beards?|male|gentlemen|boyfriend|husband|groom(smen)?)\b|\b(мужск\w*|мужчин\w*|бород\w*)\b/i;

/**
 * Аудитория страницы для Canvas: детская — по словам ключа/заголовка/подниши (kids-*), мужская — по
 * аудитории прогона либо словам, иначе женская. «mix» считается женской (общие женские сайты).
 */
export function pageAudience(runAudience: string | undefined, ...text: Array<string | null | undefined>): StyleAudience {
  const s = text.filter(Boolean).join(" ").replace(/[-_]/g, " ");
  if (KIDS_RE.test(s)) return "kids";
  if (runAudience === "men" || MEN_RE.test(s)) return "men";
  return "women";
}

/**
 * Стили для страницы данной аудитории: общие (без тега) + свои. Если у аудитории есть свои стили и это не
 * женская аудитория — только свои (общие стили сделаны под женские сайты).
 */
export function stylesForAudience<T extends { spec: { tags?: string[] } }>(styles: T[], aud: StyleAudience): T[] {
  const own = styles.filter((s) => styleAudience(s.spec.tags) === aud);
  const common = styles.filter((s) => !styleAudience(s.spec.tags));
  if (aud !== "women" && own.length) return own;
  const list = [...common, ...own];
  return list.length ? list : styles.filter((s) => styleAudience(s.spec.tags) === null);
}
