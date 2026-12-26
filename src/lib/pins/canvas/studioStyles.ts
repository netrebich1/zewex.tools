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
import type { StyleCount, StyleSpec } from "./styleSpec";
import { LIKED_STYLES } from "./studioLiked";
import { TOP_STYLES } from "./studioTop";
import { MOD27_STYLES } from "./studioMod27";
import { SPR27_STYLES } from "./studioSpring27";
import { MEN_TOP_STYLES } from "./studioTopMen";
import { TATTOO_TOP_STYLES } from "./studioTopTattoo";
import { DECOR_TOP_STYLES, decorGroup, type DecorGroup } from "./studioTopDecor";
import { DECOR_MOD27_STYLES, decorMod27Group } from "./studioMod27Decor";

export const AUDIENCE_TAG_PREFIX = "aud:";
/** Метка пачки «Новый Canvas» — по ней стили пачки отличаются от старых общих. */
export const CANVAS_NEW_TAG = "canvas-new";
export const STYLE_AUDIENCES = ["women", "kids", "men", "tattoo", "wedding", "interior"] as const;
export type StyleAudience = (typeof STYLE_AUDIENCES)[number];
const AUD_NAME: Record<StyleAudience, string> = { women: "Женские", kids: "Детские", men: "Мужские", tattoo: "Тату", wedding: "Свадьба", interior: "Интерьер" };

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
  // Pinterest Palette 2026: Cool Blue, Jade, Plum Noir, Wasabi, Persimmon — в приглушённом виде.
  coolblue: P("st-cool-blue", "Cool blue", "#E6F0F8", "#1E2C3A", "#4F86B5", "#D3E3F0", "#FFFFFF"),
  jade: P("st-jade", "Jade", "#E3F1EA", "#1F3A30", "#2F8F6B", "#CFE6DA", "#FFFFFF"),
  plum: P("st-plum-noir", "Plum noir", "#2E1A2B", "#F6ECEF", "#D9A7B8", "#3D2539", "#2E1A2B"),
  wasabi: P("st-wasabi", "Wasabi", "#EEF1D8", "#2F3320", "#7C8B2E", "#E0E5BF", "#FFFFFF"),
  persimmon: P("st-persimmon", "Persimmon", "#FBE9DF", "#3A2018", "#D9532B", "#F4D6C5", "#FFFFFF"),
};

/** Мужские палитры: графит, тёмно-синий, песок, бетон, лес, коньяк. */
const MP = {
  graphite: P("st-m-graphite", "Graphite + amber", "#1E2124", "#F2EFEA", "#E0A458", "#2B2F33", "#1E2124"),
  navy: P("st-m-navy", "Navy + sand", "#1B2A41", "#F4F1EA", "#C9A66B", "#263954", "#1B2A41"),
  sand: P("st-m-sand", "Sand + tobacco", "#EDE6DA", "#23211E", "#8A5A2B", "#DFD5C4", "#FFFFFF"),
  concrete: P("st-m-concrete", "Concrete + steel", "#E9EAEA", "#1C1F22", "#3D5A73", "#D9DCDD", "#FFFFFF"),
  forest: P("st-m-forest", "Forest", "#24372E", "#F3EFE4", "#D8B46A", "#2F463B", "#1A2A22"),
  cognac: P("st-m-cognac", "Cognac", "#F3EADF", "#2A1E17", "#9C4F22", "#E6D6C3", "#FFFFFF"),
  steel: P("st-m-steel", "Steel blue", "#2F3E4E", "#FFFFFF", "#9CC3E6", "#3A4B5D", "#1D2833"),
  black: P("st-m-black", "Black + rust", "#131313", "#FFFFFF", "#E0633A", "#222222", "#FFFFFF"),
};

/** Тату: чернильные тёмные и «бумажные» светлые. */
const TP = {
  ink: P("st-t-ink", "Ink + bone", "#121212", "#F1ECE3", "#C8B8A0", "#1F1F1F", "#121212"),
  bone: P("st-t-bone", "Bone + oxblood", "#EFE9DD", "#161616", "#7A1E1E", "#E2DACB", "#FFFFFF"),
  oxblood: P("st-t-oxblood", "Oxblood", "#5A1414", "#F6EDE2", "#E5C9A8", "#6B1F1F", "#3A0C0C"),
  slate: P("st-t-slate", "Slate", "#2B2F36", "#EDEDED", "#A9B4C2", "#373C45", "#1C1F24"),
  parchment: P("st-t-parchment", "Parchment", "#E8DFCF", "#1B1A18", "#3B3A36", "#DBD0BC", "#F4EEE2"),
  moss: P("st-t-moss", "Moss", "#2C3327", "#EFEBDD", "#B9C08A", "#394233", "#1D2219"),
};

/** Свадьба: белый с золотом, шампань, эвкалипт, пыльная роза, пыльно-голубой. */
const DP = {
  gold: P("st-d-white-gold", "White + gold", "#FFFDF9", "#33302B", "#B08D57", "#F3EDE2", "#FFFFFF"),
  champagne: P("st-d-champagne", "Champagne", "#F4EADB", "#3A3128", "#A67C52", "#EADCC8", "#FFFFFF"),
  eucalyptus: P("st-d-eucalyptus", "Eucalyptus", "#E9EFE9", "#2A352E", "#6E8B74", "#D9E3DA", "#FFFFFF"),
  rose: P("st-d-dusty-rose", "Dusty rose", "#F7E9E7", "#3D2B2C", "#B9727A", "#EFD8D5", "#FFFFFF"),
  blue: P("st-d-dusty-blue", "Dusty blue", "#E8EEF4", "#26323F", "#6C8AA8", "#D6E0EA", "#FFFFFF"),
  blacktie: P("st-d-black-tie", "Black tie", "#1A1A1A", "#F7F2EA", "#D4B483", "#2A2A2A", "#1A1A1A"),
  mauve: P("st-d-mauve", "Mauve", "#EFE6EC", "#3A2B36", "#94687F", "#E2D3DC", "#FFFFFF"),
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
/** Узкий гротеск капсом (Bebas, Oswald, Anton): буквы узкие, поэтому кегль больше. */
const cond = (max: number, weight = 700, tracking = 1.5, over: Partial<Title> = {}): Title => ({ case: "upper", weight, max: Math.round(max * 1.5), min: Math.round(max * 0.8), leading: 1.04, tracking, ...over });
const round = (max: number, weight = 800, over: Partial<Title> = {}): Title => ({ case: "title", weight, max: Math.round(max * 1.3), min: Math.round(max * 0.7), leading: 1.08, ...over });

function style(aud: StyleAudience, id: string, name: string, studio: StudioSpec, palettes: CanvasPalette[]): { id: string; category: string; spec: StyleSpec } {
  const count = studioPhotoCount(studio.layout, studio) as StyleCount;
  return {
    id, category: `studio-${aud}`,
    spec: {
      rev: 6, name: `Новый Canvas · ${AUD_NAME[aud]} · ${count} фото · ${name}`, tags: ["zewex", "studio", CANVAS_NEW_TAG, `${AUDIENCE_TAG_PREFIX}${aud}`],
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
const m = (id: string, name: string, studio: StudioSpec, ...p: CanvasPalette[]) => style("men", `zxm:${id}`, name, studio, p);
const t = (id: string, name: string, studio: StudioSpec, ...p: CanvasPalette[]) => style("tattoo", `zxt:${id}`, name, studio, p);
const d = (id: string, name: string, studio: StudioSpec, ...p: CanvasPalette[]) => style("wedding", `zxd:${id}`, name, studio, p);

const BASE_STYLES: Array<{ id: string; category: string; spec: StyleSpec }> = [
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

  /* ====================== Женские · добавка (2026-12-10) ====================== */
  w("band-serif", "Лента на фото", { layout: "band", fonts: { title: "Instrument Serif", sans: "Jost" }, title: serif(104, 400), decor: "frame", cta: "text", number: "badge" }, WP.ivory, WP.persimmon, WP.jade, WP.plum),
  w("matte-gallery", "Фото в паспарту", { layout: "matte", fonts: { title: "Playfair Display", sans: "Jost" }, title: serif(92, 600), decor: "diamond", cta: "text", number: "badge" }, WP.ivory, WP.coolblue, WP.wasabi, WP.blush),
  w("overlay-bold", "Крупный текст на фото", { layout: "overlay", fonts: { title: "Bricolage Grotesque", sans: "Jost" }, title: serif(100, 800, { leading: 1.04 }), cta: "pill", number: "badge" }, WP.persimmon, WP.plum, WP.jade, WP.noir),
  w("footer-grid", "Сетка и подпись", { layout: "footer-grid", fonts: { title: "Tenor Sans", sans: "Jost" }, title: caps(76, 400, 5), gutter: 10, cta: "outline", number: "badge" }, WP.ivory, WP.coolblue, WP.blush, WP.wasabi),
  w("side-flip", "Три слева, большое справа", { layout: "hero-side", flip: true, fonts: { title: "Instrument Serif", sans: "Jost" }, title: serif(100, 400), decor: "bar", cta: "pill", gutter: 8, number: "badge" }, WP.persimmon, WP.jade, WP.plum, WP.terra),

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
  /* ====================== Детские · добавка (2026-12-10) ====================== */
  k("band-fun", "Лента на фото", { layout: "band", invert: true, fonts: { title: "Baloo 2", sans: "Nunito" }, title: round(100), decor: "dots", cta: "outline", number: "badge" }, KP.navy, KP.teal, KP.berry),
  k("matte-round", "Фото в рамке", { layout: "matte", radius: 48, fonts: { title: "Nunito", sans: "Nunito" }, title: round(92, 900), decor: "stars", cta: "pill", number: "badge" }, KP.butter, KP.sky, KP.gum, KP.mint),
  k("footer-round", "Сетка и подпись", { layout: "footer-grid", radius: 40, gutter: 16, fonts: { title: "Baloo 2", sans: "Nunito" }, title: round(96), decor: "dots", cta: "pill", number: "badge" }, KP.peach, KP.lavender, KP.butter, KP.sky),
  k("side-flip", "Три слева, большое справа", { layout: "hero-side", flip: true, fonts: { title: "Nunito", sans: "Nunito" }, title: round(92, 900), cta: "pill", gutter: 10, number: "badge" }, KP.sky, KP.gum, KP.mint, KP.peach),

  /* ====================== Мужские · 1 фото ====================== */
  m("panel-cond", "Панель, узкий гротеск", { layout: "panel", pos: "bottom", align: "left", fonts: { title: "Oswald", sans: "Inter" }, title: cond(96, 700), decor: "bar", cta: "pill", number: "badge" }, MP.graphite, MP.navy, MP.sand, MP.forest),
  m("overlay-bebas", "Текст на фото", { layout: "overlay", align: "left", fonts: { title: "Bebas Neue", sans: "Inter" }, title: cond(112, 400, 2), decor: "bar", cta: "outline", number: "badge" }, MP.black, MP.graphite, MP.navy, MP.steel),
  m("band-black", "Лента на фото", { layout: "band", fonts: { title: "Archivo Black", sans: "Inter" }, title: caps(72, 400, 1, { leading: 1.08 }), cta: "text", number: "badge" }, MP.black, MP.sand, MP.concrete, MP.forest),
  m("card-slab", "Карточка, брусковый шрифт", { layout: "card", radius: 0, align: "left", fonts: { title: "Roboto Slab", sans: "Inter" }, title: serif(84, 700), decor: "corners", cta: "pill", number: "badge" }, MP.sand, MP.concrete, MP.cognac, MP.graphite),
  m("matte-grotesk", "Фото в паспарту", { layout: "matte", align: "left", fonts: { title: "Space Grotesk", sans: "Inter" }, title: serif(84, 700, { leading: 1.06 }), decor: "bar", cta: "text", number: "badge" }, MP.concrete, MP.sand, MP.graphite, MP.cognac),
  m("top-anton", "Тёмная шапка", { layout: "panel", pos: "top", fonts: { title: "Anton", sans: "Inter" }, title: cond(96, 400, 2), cta: "outline", number: "above" }, MP.graphite, MP.navy, MP.forest, MP.steel),

  /* ====================== Мужские · 4 фото ====================== */
  m("footer-cond", "Сетка и подпись", { layout: "footer-grid", gutter: 8, align: "left", fonts: { title: "Oswald", sans: "Inter" }, title: cond(92, 700), decor: "bar", cta: "pill", number: "badge" }, MP.graphite, MP.sand, MP.navy, MP.concrete),
  m("band-bebas", "Лента по центру", { layout: "band-middle", gutter: 8, fonts: { title: "Bebas Neue", sans: "Inter" }, title: cond(104, 400, 2), cta: "outline", number: "badge" }, MP.black, MP.navy, MP.forest, MP.cognac),
  m("hero-side", "Большое слева, три справа", { layout: "hero-side", gutter: 8, align: "left", fonts: { title: "Barlow Condensed", sans: "Inter" }, title: cond(100, 700), decor: "bar", cta: "pill", number: "badge" }, MP.navy, MP.graphite, MP.sand, MP.steel),
  m("hero-row", "Большое фото и ряд", { layout: "hero-row", gutter: 8, fonts: { title: "Archivo Black", sans: "Inter" }, title: caps(68, 400, 1, { leading: 1.08 }), cta: "text" }, MP.concrete, MP.sand, MP.graphite, MP.cognac),
  m("grid-label", "Сетка и ярлык", { layout: "grid-label", gutter: 8, radius: 0, fonts: { title: "Fjalla One", sans: "Inter" }, title: cond(88, 400, 1.5), decor: "corners", cta: "text", number: "above" }, MP.graphite, MP.sand, MP.forest, MP.black),
  m("header-slab", "Шапка и сетка", { layout: "header-grid", radius: 0, gutter: 10, fonts: { title: "Roboto Slab", sans: "Inter" }, title: serif(80, 700), decor: "bar", number: "badge" }, MP.sand, MP.concrete, MP.navy, MP.cognac),

  /* ====================== Тату · 1 фото ====================== */
  t("overlay-ink", "Текст на фото", { layout: "overlay", fonts: { title: "Bebas Neue", sans: "Inter" }, title: cond(112, 400, 3), cta: "outline", number: "badge" }, TP.ink, TP.oxblood, TP.slate),
  t("panel-oldstyle", "Панель, старая антиква", { layout: "panel", pos: "bottom", fonts: { title: "Old Standard TT", sans: "Jost" }, title: serif(92, 700), decor: "diamond", cta: "text", number: "above" }, TP.ink, TP.parchment, TP.bone, TP.moss),
  t("label-sc", "Ярлык, капитель", { layout: "label", fonts: { title: "Cormorant SC", sans: "Jost" }, title: serif(88, 700, { leading: 1.08 }), decor: "diamond", cta: "text", number: "badge" }, TP.parchment, TP.ink, TP.bone, TP.oxblood),
  t("band-slab", "Лента на фото", { layout: "band", fonts: { title: "Alfa Slab One", sans: "Inter" }, title: serif(78, 400, { leading: 1.1 }), decor: "frame", cta: "text", number: "badge" }, TP.ink, TP.bone, TP.oxblood, TP.slate),
  t("matte-fineline", "Паспарту, строгий капс", { layout: "matte", fonts: { title: "Cormorant Garamond", sans: "Jost" }, title: caps(84, 700, 4), decor: "corners", cta: "outline", number: "badge" }, TP.parchment, TP.ink, TP.slate, TP.bone),

  /* ====================== Тату · 4 фото ====================== */
  t("grid-label", "Сетка и ярлык", { layout: "grid-label", gutter: 6, radius: 0, fonts: { title: "Old Standard TT", sans: "Jost" }, title: serif(84, 700), decor: "frame", cta: "text", number: "above" }, TP.ink, TP.parchment, TP.oxblood, TP.bone),
  t("band-bebas", "Лента по центру", { layout: "band-middle", gutter: 6, fonts: { title: "Bebas Neue", sans: "Inter" }, title: cond(104, 400, 3), cta: "outline", number: "badge" }, TP.ink, TP.oxblood, TP.slate, TP.moss),
  t("footer-sc", "Сетка и подпись", { layout: "footer-grid", gutter: 8, fonts: { title: "Cormorant SC", sans: "Jost" }, title: serif(88, 700, { leading: 1.08 }), decor: "diamond", cta: "text", number: "badge" }, TP.parchment, TP.ink, TP.bone, TP.slate),
  t("hero-side", "Большое слева, три справа", { layout: "hero-side", gutter: 6, fonts: { title: "Alfa Slab One", sans: "Inter" }, title: serif(74, 400, { leading: 1.1 }), cta: "pill", number: "badge" }, TP.ink, TP.oxblood, TP.bone, TP.moss),
  t("hero-row", "Большое фото и ряд", { layout: "hero-row", gutter: 6, fonts: { title: "Syne", sans: "Inter" }, title: caps(68, 800, 2, { leading: 1.08 }), cta: "outline", number: "badge" }, TP.slate, TP.ink, TP.parchment, TP.oxblood),

  /* ====================== Свадьба · 1 фото ====================== */
  d("panel-garamond", "Панель, антиква", { layout: "panel", pos: "bottom", fonts: { title: "Cormorant Garamond", sans: "Montserrat" }, title: serif(104, 600), decor: "diamond", cta: "text", number: "above" }, DP.gold, DP.champagne, DP.eucalyptus, DP.rose),
  d("arch-script", "Арка и рукописное слово", { layout: "window", shape: "arch", fonts: { title: "Cormorant Garamond", sans: "Montserrat", script: "Great Vibes" }, title: caps(80, 600, 4, { scriptLast: true }), cta: "text" }, DP.gold, DP.rose, DP.eucalyptus, DP.blue),
  d("label-tenor", "Ярлык на фото", { layout: "label", fonts: { title: "Tenor Sans", sans: "Montserrat" }, title: caps(68, 400, 6), decor: "diamond", cta: "text", number: "badge" }, DP.gold, DP.champagne, DP.blacktie, DP.mauve),
  d("matte-playfair", "Фото в паспарту", { layout: "matte", fonts: { title: "Playfair Display", sans: "Montserrat" }, title: serif(90, 500), decor: "frame", cta: "text", number: "badge" }, DP.gold, DP.eucalyptus, DP.blue, DP.rose),
  d("overlay-prata", "Текст на фото", { layout: "overlay", fonts: { title: "Prata", sans: "Montserrat" }, title: serif(96, 400, { leading: 1.14 }), cta: "outline", number: "badge" }, DP.blacktie, DP.mauve, DP.champagne),
  d("card-infant", "Карточка в рамке", { layout: "card", radius: 0, fonts: { title: "Cormorant Infant", sans: "Montserrat" }, title: serif(100, 600), decor: "frame", cta: "text", number: "badge" }, DP.gold, DP.rose, DP.blue, DP.champagne),

  /* ====================== Свадьба · 4 фото ====================== */
  d("header-script", "Шапка, рукописное слово", { layout: "header-grid", radius: 0, gutter: 12, fonts: { title: "Cormorant Garamond", sans: "Montserrat", script: "Great Vibes" }, title: caps(78, 600, 4, { scriptLast: true }), number: "badge" }, DP.gold, DP.rose, DP.eucalyptus, DP.mauve),
  d("arches", "Четыре арки", { layout: "windows", shape: "arch", fonts: { title: "Forum", sans: "Montserrat" }, title: caps(72, 400, 3), cta: "text" }, DP.gold, DP.eucalyptus, DP.blue, DP.champagne),
  d("grid-label", "Сетка и ярлык", { layout: "grid-label", gutter: 8, fonts: { title: "Playfair Display", sans: "Montserrat" }, title: serif(84, 500), decor: "frame", cta: "text", number: "above" }, DP.gold, DP.champagne, DP.rose, DP.blacktie),
  d("footer-garamond", "Сетка и подпись", { layout: "footer-grid", gutter: 10, fonts: { title: "Cormorant Garamond", sans: "Montserrat" }, title: serif(100, 600), decor: "diamond", cta: "text", number: "badge" }, DP.gold, DP.eucalyptus, DP.mauve, DP.blue),
  d("hero-row", "Большое фото и ряд", { layout: "hero-row", gutter: 8, fonts: { title: "Prata", sans: "Montserrat" }, title: serif(82, 400, { leading: 1.14 }), decor: "diamond", cta: "text" }, DP.champagne, DP.gold, DP.rose, DP.eucalyptus),
  d("band-tenor", "Лента по центру", { layout: "band-middle", gutter: 8, fonts: { title: "Tenor Sans", sans: "Montserrat" }, title: caps(72, 400, 5), cta: "outline", number: "badge" }, DP.gold, DP.blacktie, DP.eucalyptus, DP.rose),
];

/* ====================== Расширение пачки (2026-12-10): раскладка × шрифтовая пара × палитры ====================== */

/** Дополнительные палитры: тренды 2026 (тёплые земляные, масляно-жёлтый, вишня, матча, шоколад) и контрастные. */
const WP2 = {
  mono: P("st-w-mono", "Cream + black", "#F5F0E8", "#111111", "#111111", "#E8E0D2", "#FFFFFF"),
  espresso: P("st-w-espresso", "Espresso", "#3B2A22", "#F5EBDD", "#D8B892", "#4A362C", "#3B2A22"),
  butter: P("st-w-butter", "Butter yellow", "#FBF3D0", "#3A3320", "#B58A1E", "#F3E7B0", "#FFFFFF"),
  cherry: P("st-w-cherry", "Cherry", "#7A0F1F", "#FCEEEA", "#F3C6B8", "#8C1C2D", "#4A0812"),
  matcha: P("st-w-matcha", "Matcha", "#E4EDD3", "#2A3A1E", "#5F8C3A", "#D3E0BC", "#FFFFFF"),
  sky: P("st-w-sky", "Sky blue", "#DCEBF7", "#1D2F45", "#2F6FA8", "#C6DCEF", "#FFFFFF"),
  pink: P("st-w-pink", "Soft pink + magenta", "#FCE4EC", "#3D1F2B", "#D6336C", "#F8CADA", "#FFFFFF"),
  choco: P("st-w-choco-pink", "Chocolate + pink", "#4A2C2A", "#FCE8E6", "#F2B5B0", "#5A3836", "#4A2C2A"),
  sandolive: P("st-w-sand-olive", "Sand + olive", "#EFE9DC", "#2E3022", "#6B6F3A", "#E0D8C4", "#FFFFFF"),
  aubergine: P("st-w-aubergine", "Aubergine", "#3A2340", "#F4ECF5", "#CDA7D8", "#48304F", "#3A2340"),
};
/** Сочные женские: насыщенный фон с белым текстом и светлый фон с ярким акцентом. Идут вперемешку со спокойными. */
const WP3 = {
  fuchsia: P("st-w-fuchsia", "Fuchsia", "#D81B60", "#FFFFFF", "#FFE1EC", "#E03A76", "#7A0F36"),
  cobalt: P("st-w-cobalt", "Cobalt + sun", "#1F4FD8", "#FFFFFF", "#FFD84D", "#3562E0", "#12307F"),
  orange: P("st-w-orange", "Burnt orange", "#C84B00", "#FFFFFF", "#FFE9C7", "#D65F1A", "#6B2800"),
  emerald: P("st-w-emerald", "Emerald", "#0B7A4B", "#FFFFFF", "#FFE08A", "#16895A", "#064A2D"),
  red: P("st-w-red", "Red", "#C81E2B", "#FFFFFF", "#FFD9C9", "#D43442", "#6E0D14"),
  violet: P("st-w-violet", "Violet + sun", "#6A2BD9", "#FFFFFF", "#FFD166", "#7B43E0", "#3A1480"),
  sunny: P("st-w-sunny", "Sunny + magenta", "#FFD23F", "#1E1A0A", "#B0124F", "#FFE27A", "#FFFFFF"),
  teal: P("st-w-teal", "Teal", "#007480", "#FFFFFF", "#FFE0B2", "#16858F", "#00464D"),
  blackpink: P("st-w-black-pink", "Black + hot pink", "#111111", "#FFFFFF", "#FF4F9A", "#222222", "#111111"),
  whitered: P("st-w-white-red", "White + red", "#FFFFFF", "#161616", "#E11D2E", "#F2F2F2", "#FFFFFF"),
  creamcobalt: P("st-w-cream-cobalt", "Cream + cobalt", "#FAF6EE", "#141B3A", "#1F4FD8", "#ECE6D8", "#FFFFFF"),
  blushfuchsia: P("st-w-blush-fuchsia", "Blush + fuchsia", "#FFE9F0", "#3A0F22", "#D81B60", "#FFD2E0", "#FFFFFF"),
  mintemerald: P("st-w-mint-emerald", "Mint + emerald", "#E6F6EE", "#0E2F21", "#0B7A4B", "#CFEBDD", "#FFFFFF"),
  peachorange: P("st-w-peach-orange", "Peach + orange", "#FFEBDD", "#3A1A08", "#D9480F", "#FFD6BC", "#FFFFFF"),
};
/** Интерьер: тёплые нейтральные, глина, шалфей, плюс тёмные с латунью и пара сочных. */
const IP = {
  white: P("st-i-warm-white", "Warm white + terracotta", "#FBF8F3", "#2B2622", "#B5623C", "#EFE8DD", "#FFFFFF"),
  greige: P("st-i-greige", "Greige", "#E9E3D9", "#2E2A25", "#7A6A55", "#DCD4C6", "#FFFFFF"),
  sage: P("st-i-sage", "Sage", "#E7ECE2", "#27322A", "#5E7A62", "#D6DECF", "#FFFFFF"),
  clay: P("st-i-clay", "Clay", "#A4542F", "#FFF8F0", "#FFE3CC", "#B36642", "#5E2C16"),
  charcoal: P("st-i-charcoal-brass", "Charcoal + brass", "#24272B", "#F4EFE6", "#D2A85A", "#32363B", "#24272B"),
  navy: P("st-i-navy-brass", "Navy + brass", "#1C2B45", "#F6F1E7", "#D8B26A", "#283A58", "#1C2B45"),
  olive: P("st-i-olive", "Olive", "#4A5236", "#F6F2E4", "#E3CC96", "#586142", "#2E341F"),
  sand: P("st-i-sand", "Sand + black", "#F1E9DA", "#1B1B1B", "#1B1B1B", "#E3D8C3", "#FFFFFF"),
  forest: P("st-i-forest", "Forest", "#1F4336", "#F5F0E3", "#E2C48A", "#2A5445", "#122B22"),
  blue: P("st-i-dusty-blue", "Dusty blue", "#E3EBF1", "#1F2D3A", "#4A7391", "#D0DCE6", "#FFFFFF"),
  rust: P("st-i-cream-rust", "Cream + rust", "#FAF1E4", "#33200F", "#C2501C", "#F0E0CA", "#FFFFFF"),
  mustard: P("st-i-mustard", "Mustard", "#E2A72E", "#231A05", "#231A05", "#EBBB58", "#FFFFFF"),
  plum: P("st-i-plum", "Plum", "#4B2440", "#F8EDF1", "#E6B8C8", "#5A304E", "#2E1427"),
  teal: P("st-i-deep-teal", "Deep teal", "#0F4C55", "#F2F5EE", "#F0C98A", "#1A5C66", "#082E34"),
};
const KP2 = {
  lime: P("st-k-lime", "Lemon lime", "#F4F8D0", "#2D3A1A", "#56861A", "#E6EFAE", "#FFFFFF", "#FF8A5B"),
  coral: P("st-k-coral", "Coral", "#FFE3DA", "#4A2A22", "#F0603F", "#FFCDBD", "#FFFFFF", "#3BB3A5"),
  aqua: P("st-k-aqua", "Aqua", "#DDF5F7", "#17414A", "#1697A6", "#C2EBEF", "#FFFFFF", "#FFB03A"),
  sun: P("st-k-sunshine", "Sunshine", "#FFD95A", "#2B2A4C", "#2B2A4C", "#FFE78F", "#FFFFFF", "#EA5455"),
  grape: P("st-k-grape", "Grape", "#5B3FA8", "#FFFFFF", "#FFD166", "#6B4FB8", "#3A2470", "#FFFFFF"),
  candy: P("st-k-candy", "Candy", "#FDE2F3", "#3F2A56", "#9D4EDD", "#F7CBEA", "#FFFFFF", "#FF9F1C"),
  tomato: P("st-k-tomato", "Tomato", "#C93A24", "#FFFFFF", "#FFE8A3", "#D54C36", "#7A1E12", "#FFFFFF"),
};
const MP2 = {
  khaki: P("st-m-khaki", "Khaki + olive", "#D9D4BE", "#22241A", "#565B2E", "#C9C3A8", "#FFFFFF"),
  denim: P("st-m-denim", "Denim", "#DCE4EE", "#172536", "#2B4C7E", "#C9D5E3", "#FFFFFF"),
  burgundy: P("st-m-burgundy", "Burgundy", "#4A1620", "#F4EAE0", "#D9B08C", "#5A2029", "#4A1620"),
  stone: P("st-m-stone", "Stone + black", "#F2F0EB", "#1A1A1A", "#1A1A1A", "#E3E0D8", "#FFFFFF"),
  rust: P("st-m-rust", "Rust", "#B4532A", "#FFF7EE", "#FFE0C2", "#C2623A", "#5C2610"),
  midnight: P("st-m-midnight", "Midnight", "#0F1B2D", "#EAF0F7", "#6FB1E8", "#1A2940", "#0F1B2D"),
  espresso: P("st-m-espresso", "Espresso", "#2E211B", "#F3E9DC", "#D2A679", "#3B2B23", "#2E211B"),
};
const TP2 = {
  blackred: P("st-t-black-red", "Black + red", "#0E0E0E", "#F4F1EC", "#C22B2B", "#1C1C1C", "#FFFFFF"),
  ash: P("st-t-ash", "Ash", "#D9D6D0", "#151515", "#151515", "#C9C5BD", "#F4F1EC"),
  sepia: P("st-t-sepia", "Sepia", "#3A2A1E", "#F0E3CE", "#D1A56A", "#48362A", "#3A2A1E"),
  teal: P("st-t-teal-ink", "Teal ink", "#12303A", "#EAF1EF", "#8FC7C0", "#1B3F4A", "#0B1F26"),
  blush: P("st-t-blush-ink", "Blush + ink", "#F1E3DC", "#1E1716", "#8A3B3B", "#E6D2C8", "#FFFFFF"),
};
const DP2 = {
  pearl: P("st-d-pearl", "Pearl", "#F7F5F0", "#2B2B2B", "#9A8F78", "#ECE8DE", "#FFFFFF"),
  terra: P("st-d-terracotta", "Terracotta", "#F6E7DC", "#3B241B", "#B8683F", "#EDD5C3", "#FFFFFF"),
  lavender: P("st-d-lavender", "Lavender", "#EEEAF6", "#2E2940", "#7D6BB0", "#DED8EE", "#FFFFFF"),
  emerald: P("st-d-emerald", "Emerald + gold", "#143D33", "#F5EFE2", "#D9BE8A", "#1C4B40", "#0E2A23"),
  burgundy: P("st-d-burgundy", "Burgundy + gold", "#5A1626", "#FBEFE8", "#E6C79C", "#6A2233", "#3A0C17"),
  peach: P("st-d-peach", "Peach", "#FBE8DD", "#3D2A22", "#B96A44", "#F4D5C3", "#FFFFFF"),
};

type Kind = "serif" | "caps" | "cond" | "round" | "sans";
/** Шрифтовая пара: заголовок + мелкий текст. k — поправка кегля под ширину букв. */
type Pair = { slug: string; name: string; title: string; sans: string; kind: Kind; weight: number; k?: number; script?: string };
const mkTitle = (p: Pair, base: number): Title => {
  const size = base * (p.k ?? 1);
  if (p.kind === "caps") return caps(size * 0.86, p.weight, 3.5);
  if (p.kind === "cond") return cond(size, p.weight, 1.5);
  if (p.kind === "round") return round(size, p.weight);
  if (p.kind === "sans") return serif(size * 0.94, p.weight, { leading: 1.06 });
  return serif(size, p.weight);
};
const PAIRS: Record<StyleAudience, Pair[]> = {
  women: [
    { slug: "instrument", name: "Instrument Serif", title: "Instrument Serif", sans: "Inter", kind: "serif", weight: 400, k: 1.12 },
    { slug: "bricolage", name: "Bricolage Grotesque", title: "Bricolage Grotesque", sans: "Inter", kind: "sans", weight: 800 },
    { slug: "playfair", name: "Playfair Display", title: "Playfair Display", sans: "Inter", kind: "serif", weight: 700 },
    { slug: "syne", name: "Syne", title: "Syne", sans: "Inter", kind: "sans", weight: 800, k: 0.9 },
    { slug: "cormorant", name: "Cormorant Garamond", title: "Cormorant Garamond", sans: "Montserrat", kind: "serif", weight: 700, k: 1.14 },
    { slug: "manrope", name: "Manrope", title: "Manrope", sans: "Manrope", kind: "sans", weight: 800 },
    { slug: "lora", name: "Lora", title: "Lora", sans: "Nunito Sans", kind: "serif", weight: 600 },
    { slug: "raleway-caps", name: "Raleway, капс", title: "Raleway", sans: "Raleway", kind: "caps", weight: 700 },
    { slug: "yeseva", name: "Yeseva One", title: "Yeseva One", sans: "Mulish", kind: "serif", weight: 400, k: 0.96 },
    { slug: "oswald", name: "Oswald, капс", title: "Oswald", sans: "Inter", kind: "cond", weight: 600 },
    { slug: "spectral", name: "Spectral", title: "Spectral", sans: "Inter", kind: "serif", weight: 600 },
    { slug: "unbounded", name: "Unbounded", title: "Unbounded", sans: "Manrope", kind: "sans", weight: 700, k: 0.74 },
    { slug: "noto-display", name: "Noto Serif Display", title: "Noto Serif Display", sans: "Inter", kind: "serif", weight: 600, k: 1.04 },
  ],
  kids: [
    { slug: "baloo", name: "Baloo 2", title: "Baloo 2", sans: "Nunito", kind: "round", weight: 800 },
    { slug: "nunito", name: "Nunito", title: "Nunito", sans: "Nunito", kind: "round", weight: 900 },
    { slug: "rubik", name: "Rubik", title: "Rubik", sans: "Rubik", kind: "round", weight: 800, k: 0.96 },
    { slug: "shantell", name: "Shantell Sans", title: "Shantell Sans", sans: "Nunito", kind: "round", weight: 800, k: 0.94 },
    { slug: "mplus", name: "M PLUS Rounded", title: "M PLUS Rounded 1c", sans: "Nunito", kind: "round", weight: 800 },
    { slug: "balsamiq", name: "Balsamiq Sans", title: "Balsamiq Sans", sans: "Nunito", kind: "round", weight: 700 },
    { slug: "bricolage", name: "Bricolage Grotesque", title: "Bricolage Grotesque", sans: "Nunito", kind: "round", weight: 800 },
    { slug: "comfortaa", name: "Comfortaa", title: "Comfortaa", sans: "Nunito", kind: "round", weight: 700, k: 0.88 },
    { slug: "alternates", name: "Montserrat Alternates", title: "Montserrat Alternates", sans: "Nunito", kind: "round", weight: 800, k: 0.9 },
    { slug: "pangolin", name: "Pangolin", title: "Pangolin", sans: "Nunito", kind: "round", weight: 400, k: 1.04 },
    { slug: "zenmaru", name: "Zen Maru Gothic", title: "Zen Maru Gothic", sans: "Nunito", kind: "round", weight: 900 },
  ],
  men: [
    { slug: "oswald", name: "Oswald", title: "Oswald", sans: "Inter", kind: "cond", weight: 700 },
    { slug: "inter-tight", name: "Inter Tight", title: "Inter Tight", sans: "Inter", kind: "sans", weight: 800 },
    { slug: "bebas", name: "Bebas Neue", title: "Bebas Neue", sans: "Inter", kind: "cond", weight: 400, k: 1.12 },
    { slug: "bitter", name: "Bitter", title: "Bitter", sans: "Inter", kind: "serif", weight: 700, k: 0.92 },
    { slug: "archivo-narrow", name: "Archivo Narrow", title: "Archivo Narrow", sans: "Archivo", kind: "cond", weight: 700, k: 0.92 },
    { slug: "space", name: "Space Grotesk", title: "Space Grotesk", sans: "Inter", kind: "sans", weight: 700 },
    { slug: "sofia-cond", name: "Sofia Sans Condensed", title: "Sofia Sans Extra Condensed", sans: "Sofia Sans", kind: "cond", weight: 800, k: 1.16 },
    { slug: "archivo-black", name: "Archivo Black", title: "Archivo Black", sans: "Inter", kind: "caps", weight: 400, k: 0.9 },
    { slug: "plex-cond", name: "IBM Plex Sans Condensed", title: "IBM Plex Sans Condensed", sans: "IBM Plex Sans", kind: "cond", weight: 700, k: 0.86 },
    { slug: "kanit", name: "Kanit", title: "Kanit", sans: "Inter", kind: "sans", weight: 700 },
    { slug: "roboto-slab", name: "Roboto Slab", title: "Roboto Slab", sans: "Roboto", kind: "serif", weight: 800, k: 0.9 },
  ],
  tattoo: [
    { slug: "bebas", name: "Bebas Neue", title: "Bebas Neue", sans: "Inter", kind: "cond", weight: 400, k: 1.12 },
    { slug: "cormorant-sc", name: "Cormorant SC", title: "Cormorant SC", sans: "Jost", kind: "serif", weight: 700, k: 1.0 },
    { slug: "anton", name: "Anton", title: "Anton", sans: "Inter", kind: "cond", weight: 400 },
    { slug: "old-standard", name: "Old Standard", title: "Old Standard TT", sans: "Jost", kind: "serif", weight: 700 },
    { slug: "syne", name: "Syne", title: "Syne", sans: "Inter", kind: "sans", weight: 800, k: 0.9 },
    { slug: "spectral-sc", name: "Spectral SC", title: "Spectral SC", sans: "Jost", kind: "serif", weight: 700, k: 0.88 },
    { slug: "plex-mono", name: "IBM Plex Mono", title: "IBM Plex Mono", sans: "IBM Plex Mono", kind: "caps", weight: 700, k: 0.8 },
    { slug: "yeseva", name: "Yeseva One", title: "Yeseva One", sans: "Jost", kind: "serif", weight: 400, k: 0.96 },
    { slug: "oswald", name: "Oswald", title: "Oswald", sans: "Inter", kind: "cond", weight: 600 },
  ],
  interior: [
    { slug: "playfair", name: "Playfair Display", title: "Playfair Display", sans: "Inter", kind: "serif", weight: 600 },
    { slug: "jost-caps", name: "Jost, капс", title: "Jost", sans: "Jost", kind: "caps", weight: 500 },
    { slug: "instrument", name: "Instrument Serif", title: "Instrument Serif", sans: "Inter", kind: "serif", weight: 400, k: 1.12 },
    { slug: "manrope", name: "Manrope", title: "Manrope", sans: "Manrope", kind: "sans", weight: 800 },
    { slug: "cormorant", name: "Cormorant Garamond", title: "Cormorant Garamond", sans: "Montserrat", kind: "serif", weight: 700, k: 1.14 },
    { slug: "tenor-caps", name: "Tenor Sans, капс", title: "Tenor Sans", sans: "Jost", kind: "caps", weight: 400 },
    { slug: "bricolage", name: "Bricolage Grotesque", title: "Bricolage Grotesque", sans: "Inter", kind: "sans", weight: 700 },
    { slug: "lora", name: "Lora", title: "Lora", sans: "Nunito Sans", kind: "serif", weight: 600 },
    { slug: "raleway-caps", name: "Raleway, капс", title: "Raleway", sans: "Raleway", kind: "caps", weight: 700 },
    { slug: "spectral", name: "Spectral", title: "Spectral", sans: "Inter", kind: "serif", weight: 600 },
    { slug: "oswald", name: "Oswald, капс", title: "Oswald", sans: "Inter", kind: "cond", weight: 500 },
  ],
  wedding: [
    { slug: "cormorant", name: "Cormorant Garamond", title: "Cormorant Garamond", sans: "Montserrat", kind: "serif", weight: 600, k: 1.14 },
    { slug: "tenor-caps", name: "Tenor Sans, капс", title: "Tenor Sans", sans: "Montserrat", kind: "caps", weight: 400 },
    { slug: "playfair", name: "Playfair Display", title: "Playfair Display", sans: "Montserrat", kind: "serif", weight: 500 },
    { slug: "instrument", name: "Instrument Serif", title: "Instrument Serif", sans: "Inter", kind: "serif", weight: 400, k: 1.12 },
    { slug: "ebgaramond", name: "EB Garamond", title: "EB Garamond", sans: "Montserrat", kind: "serif", weight: 600, k: 1.08 },
    { slug: "forum-caps", name: "Forum, капс", title: "Forum", sans: "Jost", kind: "caps", weight: 400, k: 1.06 },
    { slug: "prata", name: "Prata", title: "Prata", sans: "Jost", kind: "serif", weight: 400, k: 0.94 },
    { slug: "cormorant-sc", name: "Cormorant SC", title: "Cormorant SC", sans: "Montserrat", kind: "serif", weight: 600, k: 1.0 },
    { slug: "noto-display", name: "Noto Serif Display", title: "Noto Serif Display", sans: "Inter", kind: "serif", weight: 500, k: 1.04 },
    { slug: "bellota", name: "Bellota", title: "Bellota", sans: "Bellota Text", kind: "serif", weight: 700 },
    { slug: "lora", name: "Lora", title: "Lora", sans: "Montserrat", kind: "serif", weight: 500 },
  ],
};

type Decor = NonNullable<StudioSpec["decor"]>;
/** Вкус аудитории: украшения, скругления, выравнивание. */
type Flavor = { d1: Decor; d2: Decor; d3?: Decor; r: number; card: number; shape: "arch" | "round" | null; left: boolean };
const FLAVOR: Record<StyleAudience, Flavor> = {
  women: { d1: "diamond", d2: "frame", d3: "bar", r: 0, card: 26, shape: "arch", left: false },
  kids: { d1: "dots", d2: "stars", d3: "scallop", r: 40, card: 52, shape: "round", left: false },
  men: { d1: "bar", d2: "corners", r: 0, card: 0, shape: null, left: true },
  tattoo: { d1: "diamond", d2: "frame", d3: "corners", r: 0, card: 0, shape: null, left: false },
  wedding: { d1: "diamond", d2: "frame", r: 0, card: 0, shape: "arch", left: false },
  interior: { d1: "diamond", d2: "frame", d3: "bar", r: 0, card: 0, shape: "arch", left: false },
};
type Preset = { key: string; name: string; base: number; make: (fl: Flavor) => Omit<StudioSpec, "fonts" | "title"> | null };
const al = (fl: Flavor) => (fl.left ? { align: "left" as const } : {});
/** Раскладки вперемешку: на 1 фото и на 4 фото по очереди. */
const PRESETS: Preset[] = [
  { key: "panel", name: "Панель", base: 96, make: (fl) => ({ layout: "panel", pos: "bottom", decor: fl.d1, cta: "text", number: "above", ...al(fl) }) },
  { key: "grid-label", name: "Сетка и ярлык", base: 80, make: (fl) => ({ layout: "grid-label", gutter: 8, radius: fl.card, decor: fl.d2, cta: "text", number: "above" }) },
  { key: "panel-card", name: "Фото-карточка", base: 92, make: (fl) => ({ layout: "panel", pos: "bottom", inset: true, radius: fl.r ? 44 : 28, cta: "pill", number: "badge", ...al(fl) }) },
  { key: "strips", name: "Четыре полосы", base: 88, make: (fl) => ({ layout: "strips", gutter: 8, radius: fl.r ? 30 : 0, decor: fl.d3 === "scallop" ? "dots" : fl.d1, cta: "pill", number: "badge", ...al(fl) }) },
  { key: "marker", name: "Заголовок маркером", base: 84, make: (fl) => ({ layout: "highlight", radius: fl.r ? 22 : 0, cta: "pill", number: "badge", align: fl.shape === "arch" ? "center" : "left" }) },
  { key: "footer", name: "Сетка и подпись", base: 88, make: (fl) => ({ layout: "footer-grid", gutter: fl.r ? 14 : 10, radius: fl.r ? 34 : 0, decor: fl.d1, cta: "pill", number: "badge", ...al(fl) }) },
  { key: "top-color", name: "Цветная шапка", base: 92, make: (fl) => ({ layout: "panel", pos: "top", invert: true, cta: "outline", number: "above", ...(fl.d3 === "scallop" ? { decor: "scallop" as const } : {}) }) },
  { key: "grid-marker", name: "Сетка с маркером", base: 76, make: (fl) => ({ layout: "grid-highlight", gutter: 8, radius: fl.r ? 22 : 0, cta: "pill", number: "badge" }) },
  { key: "overlay", name: "Текст на фото", base: 100, make: (fl) => ({ layout: "overlay", cta: "pill", number: "badge", ...al(fl) }) },
  { key: "hero-row", name: "Большое фото и ряд", base: 82, make: (fl) => ({ layout: "hero-row", gutter: 8, decor: fl.d1, cta: "text", ...al(fl) }) },
  { key: "card", name: "Карточка на фото", base: 88, make: (fl) => ({ layout: "card", radius: fl.card, decor: fl.d2, cta: "pill", number: "badge", ...al(fl) }) },
  { key: "band-color", name: "Цветная лента по центру", base: 80, make: (fl) => ({ layout: "band-middle", invert: true, gutter: 8, cta: "outline", number: "badge", ...(fl.d3 === "scallop" ? { decor: "scallop" as const } : {}) }) },
  { key: "band", name: "Лента на фото", base: 96, make: (fl) => ({ layout: "band", decor: fl.d2 === "corners" ? "bar" : fl.d2, cta: "text", number: "badge" }) },
  { key: "side", name: "Большое слева, три справа", base: 86, make: (fl) => ({ layout: "hero-side", gutter: 8, cta: "pill", number: "badge", ...(fl.d3 === "scallop" ? { decor: "scallop" as const } : { decor: fl.d1 }), ...al(fl) }) },
  { key: "matte", name: "Фото в паспарту", base: 88, make: (fl) => ({ layout: "matte", radius: fl.r ? 44 : 0, decor: fl.d1, cta: "text", number: "badge", ...al(fl) }) },
  { key: "side-color", name: "Три слева, большое справа, цвет", base: 86, make: (fl) => ({ layout: "hero-side", flip: true, invert: true, gutter: 8, cta: "outline", number: "badge", ...al(fl) }) },
  { key: "label", name: "Ярлык на фото", base: 72, make: (fl) => ({ layout: "label", radius: fl.r ? 30 : 0, decor: fl.d1, cta: "text", number: "badge" }) },
  { key: "header", name: "Шапка и сетка", base: 80, make: (fl) => ({ layout: "header-grid", radius: fl.r ? 40 : 0, gutter: 12, decor: fl.d1 === "diamond" ? undefined : fl.d1, number: "badge" }) },
  { key: "window", name: "Окно", base: 80, make: (fl) => (fl.shape ? { layout: "window", shape: fl.shape, radius: 80, cta: "pill", ...(fl.r ? { decor: "dots" as const } : {}) } : null) },
  { key: "windows", name: "Четыре окна", base: 70, make: (fl) => (fl.shape ? { layout: "windows", shape: fl.shape, radius: 56, cta: "text", ...(fl.r ? { decor: "stars" as const } : {}) } : null) },
];

function generate(aud: StyleAudience, prefix: string, count: number, palettes: CanvasPalette[], bold: CanvasPalette[] = []): Array<{ id: string; category: string; spec: StyleSpec }> {
  const fl = FLAVOR[aud], pairs = PAIRS[aud], out: Array<{ id: string; category: string; spec: StyleSpec }> = [];
  const presets = PRESETS.filter((p) => p.make(fl));
  for (let j = 0; out.length < count && j < count * 3; j++) {
    const preset = presets[j % presets.length], pair = pairs[(j + Math.floor(j / presets.length) * 3) % pairs.length];
    const id = `${prefix}:g-${preset.key}-${pair.slug}`;
    if (out.some((x) => x.id === id)) continue;
    const base = preset.make(fl)!;
    // Сочные палитры (если заданы) идут через одну со спокойными: у каждого шаблона есть и яркие, и тихие варианты.
    const pal = [0, 1, 2, 3].map((n) => (bold.length && n % 2 ? bold[(j * 2 + (n >> 1)) % bold.length] : palettes[(j * 3 + n * 2) % palettes.length])).filter((x, i, arr) => arr.indexOf(x) === i);
    const studio: StudioSpec = { ...base, fonts: { title: pair.title, sans: pair.sans }, title: mkTitle(pair, preset.base) };
    out.push(style(aud, id, `${preset.name}, ${pair.name}`, studio, pal));
  }
  return out;
}

export const STUDIO_STYLES: Array<{ id: string; category: string; spec: StyleSpec }> = [
  ...BASE_STYLES,
  // Пачка по образцам, отмеченным владельцем (11.12.2026): свои палитры и шрифты у каждого шаблона, см. studioLiked.ts.
  ...LIKED_STYLES.map((x) => style("women", `zxw:${x.id}`, x.name, x.studio, x.palettes)),
  // Пачка по нашим топ-пинам и ночной выдаче (16.12.2026): постеры, коллажи на 4 фото, стекло, белые — см. studioTop.ts.
  ...TOP_STYLES.map((x) => style("women", `zxw:${x.id}`, x.name, x.studio, x.palettes)),
  // Пачка «2027» (18.12.2026): наклейки, ленты, свечение, узорные рамки, бенто, доски — см. studioMod27.ts.
  ...MOD27_STYLES.map((x) => style("women", `zxw:${x.id}`, x.name, x.studio, x.palettes)),
  // Весенний круг 2027 (26.12.2026): раскладка spr, 186 шаблонов — стекло, топики, текстовые, коллажи на 4 и 6 фото, см. studioSpring27.ts.
  ...SPR27_STYLES.map((x) => style("women", `zxw:${x.id}`, x.name, x.studio, x.palettes)),
  ...generate("women", "zxw", 36, [...Object.values(WP2), ...Object.values(WP)], Object.values(WP3)),
  ...generate("kids", "zxk", 32, [...Object.values(KP2), ...Object.values(KP)]),
  // Мужская база по женским пачкам tp-* и lk-* (16.12.2026): свои шрифты, цвета и подписи — см. studioTopMen.ts.
  ...MEN_TOP_STYLES.map((x) => style("men", `zxm:${x.id}`, x.name, x.studio, x.palettes)),
  ...generate("men", "zxm", 24, [...Object.values(MP2), ...Object.values(MP)]),
  // Тату-база (16.12.2026): раскладки с крупным фото из tp-* и lk-*, свои палитры и шрифты — см. studioTopTattoo.ts.
  ...TATTOO_TOP_STYLES.map((x) => style("tattoo", `zxt:${x.id}`, x.name, x.studio, x.palettes)),
  ...generate("tattoo", "zxt", 20, [...Object.values(TP2), ...Object.values(TP)]),
  ...generate("wedding", "zxd", 24, [...Object.values(DP2), ...Object.values(DP)]),
  // Декор-база (17.12.2026): раскладки по разбору топ-пинов декор-сайтов, свои палитры, шрифты и подписи — см. studioTopDecor.ts.
  ...DECOR_TOP_STYLES.map((x) => style("interior", `zxi:${x.id}`, x.name, x.studio, x.palettes)),
  // Декор-пачка «2027» (18.12.2026): галерея в рамах, выкраски, мудборд, узорные рамки, доски, бенто — см. studioMod27Decor.ts.
  ...DECOR_MOD27_STYLES.map((x) => style("interior", `zxi:${x.id}`, x.name, x.studio, x.palettes)),
  ...generate("interior", "zxi", 36, Object.values(IP)),
];

/** Аудитория стиля по тегу `aud:*`; null — стиль общий. */
export function styleAudience(tags: string[] | undefined): StyleAudience | null {
  const tg = (tags ?? []).find((x) => x.startsWith(AUDIENCE_TAG_PREFIX));
  const v = tg?.slice(AUDIENCE_TAG_PREFIX.length) as StyleAudience | undefined;
  return v && STYLE_AUDIENCES.includes(v) ? v : null;
}

const TATTOO_RE = /\b(tattoos?|tatt?oo\w*|inked?)\b|\bтату\w*/i;
const WEDDING_RE = /\b(wedding\w*|brid(e|es|al)|bridesmaids?|grooms?(men)?|engagement|honeymoon|elopement)\b|\b(свадеб\w*|свадьб\w*|невест\w*)\b/i;
const INTERIOR_RE = /\b(rooms?|bedrooms?|bathrooms?|kitchens?|nursery|interiors?|decor\w*|home (office|design|ideas|makeover|styling|renovation)|apartments?|furniture|sofas?|couch(es)?|wallpapers?|paint colors?|cabinets?|countertops?|backsplash|tiles?|flooring|fireplaces?|mantels?|entryway|foyer|hallway|stair\w*|pantry|closet (organization|design|ideas)|basements?|attic|garage|patio|porch|deck|pergola|backyard|front yard|yard|garden (ideas|design|fence|beds?|path\w*|decor\w*|landscap\w*)|gardening|landscap\w*|walkway|driveway|fence|farmhouse|tablescapes?|centerpieces?|wreaths?|curtains?|rugs?|headboards?|bunk beds?|bed frames?|shel(f|ves)|bookshelf|vanity|gallery wall|accent wall|wall (ideas|art|panel\w*|colors?)|house (exterior|plans?|design)|exterior|tiny house)\b|\b(интерьер\w*|декор\w*|гостин\w*|спальн\w*|кухн\w*)\b/i;
const KIDS_RE = /\b(kids?|child(ren)?|toddlers?|baby (girl|boy)s?|boys?|tweens?|kindergarten|preschool|daughters?|newborns?|infants?|little (girl|boy)s?|school girls?)\b|\b(дет(и|ей|ям|ск\w*)|малыш\w*|девоч\w*|мальчик\w*|школ\w*|подрост\w*)\b/i;
const MEN_RE = /\b(men'?s?|mens|guys?|beards?|male|gentlemen|husband)\b|\b(мужск\w*|мужчин\w*|бород\w*)\b/i;

/**
 * Аудитория страницы для Canvas по словам ключа/заголовка/подниши: тату → свадьба → интерьер → детская → мужская
 * (ещё и по аудитории прогона) → иначе женская. «mix» считается женской (общие женские сайты).
 */
export function pageAudience(runAudience: string | undefined, ...text: Array<string | null | undefined>): StyleAudience {
  const s = text.filter(Boolean).join(" ").replace(/[-_]/g, " ");
  if (TATTOO_RE.test(s)) return "tattoo";
  if (WEDDING_RE.test(s)) return "wedding";
  // Слова моды и бьюти сильнее: «garden party dress», «vanity nails» — не интерьер.
  if (INTERIOR_RE.test(s) && !/\b(outfits?|dress(es)?|nails?|manicure|hair\w*|haircuts?|makeup|braids?|shoes|jeans|skirts?)\b/i.test(s)) return "interior";
  if (KIDS_RE.test(s)) return "kids";
  if (runAudience === "men" || MEN_RE.test(s)) return "men";
  return "women";
}

/**
 * Стили для страницы данной аудитории. Не женская аудитория со своими утверждёнными стилями получает только
 * их. Женская — общие (без тега) + женские. Тату и свадьба без своих стилей идут как женские страницы,
 * детские и мужские без своих — на общие.
 */
export function stylesForAudience<T extends { spec: { tags?: string[] } }>(styles: T[], aud: StyleAudience): T[] {
  const own = styles.filter((x) => styleAudience(x.spec.tags) === aud);
  if (aud !== "women" && own.length) return own;
  if (aud === "tattoo" || aud === "wedding") return stylesForAudience(styles, "women");
  const common = styles.filter((x) => !styleAudience(x.spec.tags));
  const list = [...common, ...own];
  return list.length ? list : styles;
}

/**
 * Наборы «Женский Canvas», «Детский Canvas»… (16.12.2026 владелец убрал «3» из названий; в женском — все шаблоны, включая lk-* и tp-*):
 * по одному Canvas-набору на нишу у каждого сайта.
 * Набор в рецепт не включается: без наборов сайт берёт все утверждённые стили и сам делит их по нишам страниц.
 */
export const STUDIO_SET_NAMES: Record<StyleAudience, string> = { women: "Женский Canvas", kids: "Детский Canvas", men: "Мужской Canvas", tattoo: "Тату Canvas", wedding: "Свадебный Canvas", interior: "Декор Canvas" };
/**
 * «Женский весенний Canvas» (26.12.2026): весенний круг zxw:s27-*. Владелец посмотрел тестовые пины и принял шаблоны в работу:
 * они входят в общий «Женский Canvas» и идут в прогоны как обычные женские шаблоны, а отдельный набор оставлен, чтобы их можно было
 * выбрать и посчитать отдельно.
 */
export const SPRING27_SET_NAME = "Женский весенний Canvas";
export const isSpring27Style = (id: string): boolean => id.startsWith("zxw:s27-");
export function studioSets(): Array<{ name: string; styleIds: string[] }> {
  return [
    ...STYLE_AUDIENCES.map((a) => ({ name: STUDIO_SET_NAMES[a], styleIds: STUDIO_STYLES.filter((c) => styleAudience(c.spec.tags) === a).map((c) => c.id) })),
    { name: SPRING27_SET_NAME, styleIds: STUDIO_STYLES.filter((c) => isSpring27Style(c.id)).map((c) => c.id) },
  ];
}

/** Тематические наборы декор-базы (17.12.2026): создаются только на декор-сайтах, в дополнение к общему «Декор Canvas». */
export const DECOR_THEME_SET_NAMES: Record<DecorGroup, string> = { glass: "Декор Canvas · Стекло и таблички", type: "Декор Canvas · Крупный текст", collage: "Декор Canvas · Коллажи" };
export function decorThemeSets(): Array<{ name: string; styleIds: string[] }> {
  const by: Record<DecorGroup, string[]> = { glass: [], type: [], collage: [] };
  for (const x of DECOR_TOP_STYLES) by[decorGroup(x.id, x.studio, studioPhotoCount(x.studio.layout, x.studio))].push(`zxi:${x.id}`);
  for (const x of DECOR_MOD27_STYLES) by[decorMod27Group(x.studio, studioPhotoCount(x.studio.layout, x.studio))].push(`zxi:${x.id}`);
  return (Object.keys(by) as DecorGroup[]).map((g) => ({ name: DECOR_THEME_SET_NAMES[g], styleIds: by[g] }));
}
