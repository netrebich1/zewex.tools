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
/** Метка пачки «Новый Canvas» — по ней стили пачки отличаются от старых общих. */
export const CANVAS_NEW_TAG = "canvas-new";
export const STYLE_AUDIENCES = ["women", "kids", "men", "tattoo", "wedding"] as const;
export type StyleAudience = (typeof STYLE_AUDIENCES)[number];
const AUD_NAME: Record<StyleAudience, string> = { women: "Женские", kids: "Детские", men: "Мужские", tattoo: "Тату", wedding: "Свадьба" };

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
  const count = studioPhotoCount(studio.layout);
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

/** Аудитория стиля по тегу `aud:*`; null — стиль общий. */
export function styleAudience(tags: string[] | undefined): StyleAudience | null {
  const tg = (tags ?? []).find((x) => x.startsWith(AUDIENCE_TAG_PREFIX));
  const v = tg?.slice(AUDIENCE_TAG_PREFIX.length) as StyleAudience | undefined;
  return v && STYLE_AUDIENCES.includes(v) ? v : null;
}

const TATTOO_RE = /\b(tattoos?|tatt?oo\w*|inked?)\b|\bтату\w*/i;
const WEDDING_RE = /\b(wedding\w*|brid(e|es|al)|bridesmaids?|grooms?(men)?|engagement|honeymoon|elopement)\b|\b(свадеб\w*|свадьб\w*|невест\w*)\b/i;
const KIDS_RE = /\b(kids?|child(ren)?|toddlers?|baby (girl|boy)s?|boys?|tweens?|kindergarten|preschool|daughters?|newborns?|infants?|little (girl|boy)s?|school girls?)\b|\b(дет(и|ей|ям|ск\w*)|малыш\w*|девоч\w*|мальчик\w*|школ\w*|подрост\w*)\b/i;
const MEN_RE = /\b(men'?s?|mens|guys?|beards?|male|gentlemen|boyfriend|husband)\b|\b(мужск\w*|мужчин\w*|бород\w*)\b/i;

/**
 * Аудитория страницы для Canvas по словам ключа/заголовка/подниши: тату → свадьба → детская → мужская
 * (ещё и по аудитории прогона) → иначе женская. «mix» считается женской (общие женские сайты).
 */
export function pageAudience(runAudience: string | undefined, ...text: Array<string | null | undefined>): StyleAudience {
  const s = text.filter(Boolean).join(" ").replace(/[-_]/g, " ");
  if (TATTOO_RE.test(s)) return "tattoo";
  if (WEDDING_RE.test(s)) return "wedding";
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
