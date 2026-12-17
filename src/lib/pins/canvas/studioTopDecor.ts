/**
 * Декор-база «Новый Canvas» (17.12.2026). Отбор раскладок — по разбору 144 самых кликаемых пинов 15 декор-сайтов
 * (аналитика Pinterest, PrjTopPin от 10.12.2026: наши ИИ-пины, пины PinOra tobi / collage / tipo / color_story и старые пины сайтов):
 *  - матовое стекло и табличка с заголовком по центру или сверху фото комнаты;
 *  - цветная шапка или лента с крупным заголовком и фото под ней;
 *  - сверхкрупный набор по спокойной стене, цифра идей первой строкой;
 *  - тонкая антиква по тёмному крупному плану;
 *  - коллаж из 3–6 фото с шапкой, лентой посередине или печатью в центре; образцы цветов (color story).
 * Оформление своё: палитры интерьерные (лён, грейдж, шалфей, терракота, хвоя, графит с латунью, бордо, тёмно-синий),
 * шрифты — спокойные антиквы и узкие плакатные гротески; без сердечек и звёздочек (spec.plain).
 * Не берём: шаблоны с вырезанной фигурой (в интерьере нет фигуры в рост), скрапбук, наклейки, «поп»-плакаты, фотобудку, пузыри.
 */
import type { CanvasPalette } from "./recipe";
import type { StudioSpec } from "./studio";
import { TOP_STYLES } from "./studioTop";
import { LIKED_STYLES } from "./studioLiked";

const hash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
const lumOf = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const satOf = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
const mixHex = (a: string, b: string, t: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("").toUpperCase();

/* ---------- палитры: [фон, текст, акцент, второй акцент] ---------- */
type Pal = [string, string, string, string];
const DARK: Pal[] = [
  ["#1F3B2D", "#F5F0E3", "#E2C48A", "#F5F0E3"],   // хвоя + латунь
  ["#24272B", "#F4EFE6", "#D2A85A", "#E8DCC8"],   // графит + латунь
  ["#1C2B45", "#F6F1E7", "#D8B26A", "#A9C4E0"],   // тёмно-синий
  ["#3B2A20", "#F3E7D6", "#D9A066", "#EBD3B0"],   // эспрессо
  ["#5A1A22", "#FBEFEA", "#E8C4A6", "#F3D9A4"],   // бордо
  ["#151515", "#F6F1E7", "#CDA45A", "#F6F1E7"],   // чёрный + золото
  ["#0F4C55", "#F2F5EE", "#F0C98A", "#F2F5EE"],   // глубокий бирюзовый
  ["#3F4A32", "#F6F2E4", "#E3CC96", "#F6F2E4"],   // оливковый
  ["#4A3A33", "#F5ECE2", "#E0B48C", "#F5ECE2"],   // мокко
];
const LIGHT: Pal[] = [
  ["#F4EFE6", "#2B2622", "#B5623C", "#2B2622"],   // лён + терракота
  ["#E9E3D9", "#2E2A25", "#7A5A3C", "#2E2A25"],   // грейдж
  ["#E7ECE2", "#27322A", "#4F6F55", "#27322A"],   // шалфей
  ["#E6D9C6", "#2A1E17", "#8A3F22", "#2A1E17"],   // тёплый беж
  ["#F1E9DA", "#1F3B2D", "#1F3B2D", "#B5623C"],   // песок + хвоя
  ["#E3EBF1", "#1F2D3A", "#3F6785", "#1F2D3A"],   // пыльно-голубой
  ["#F3E4DA", "#3A2620", "#A44A2E", "#3A2620"],   // розовая глина
  ["#EFEBDD", "#2A2A22", "#6B6B2E", "#2A2A22"],   // светлая олива
];
const WHITE: Pal[] = [
  ["#FFFFFF", "#222222", "#B5623C", "#222222"],
  ["#FFFFFF", "#1F3B2D", "#1F3B2D", "#B5623C"],
  ["#FFFFFF", "#24272B", "#A9822F", "#24272B"],
  ["#FFFFFF", "#1C2B45", "#1C2B45", "#B5623C"],
  ["#FFFFFF", "#3A1418", "#8A1F2B", "#3A1418"],
  ["#FFFFFF", "#2E2A25", "#5E7A62", "#2E2A25"],
];
const COLOR: Pal[] = [
  ["#B5623C", "#FFF8F0", "#FFE3CC", "#2B1A12"],   // терракота
  ["#9E2B25", "#FFFFFF", "#F3D9A4", "#FFFFFF"],   // красная лента
  ["#5E7A62", "#FFFFFF", "#F4EBD3", "#1D2A20"],   // шалфей насыщенный
  ["#D9A62E", "#231A05", "#231A05", "#5A1A22"],   // горчичный
  ["#3F6785", "#FFFFFF", "#F1DDB0", "#FFFFFF"],   // синий
  ["#C98F5A", "#241408", "#241408", "#FFF6E8"],   // карамель
];
function decorPalette(src: CanvasPalette, id: string, k: number): CanvasPalette {
  const L = lumOf(src.bg), S = satOf(src.bg);
  const list = L > 0.9 && S < 0.06 ? WHITE : L < 0.12 ? DARK : L > 0.55 ? LIGHT : S > 0.45 ? COLOR : DARK;
  const [bg, fg, accent, accent2] = list[(hash(id) + k * 3) % list.length];
  const onAccent = ratio("#FFFFFF", accent) >= 4.5 ? "#FFFFFF" : ratio("#1B1B1B", accent) >= 4.5 ? "#1B1B1B" : lumOf(accent) > 0.4 ? "#1B1B1B" : "#FFFFFF";
  return { ...src, id: `i-${src.id}`, name: `decor ${src.name}`, bg, fg, accent, soft: mixHex(bg, fg, 0.08), ...(src.accent2 ? { accent2 } : {}), onAccent };
}

/* ---------- шрифты: игривые женские заменяются, спокойные антиквы остаются ---------- */
const SERIF: Array<[string, number]> = [["Playfair Display", 600], ["Cormorant Garamond", 700], ["Prata", 400], ["DM Serif Display", 400], ["Bodoni Moda", 700], ["Lora", 600]];
const POSTER: Array<[string, number]> = [["League Gothic", 400], ["Anton", 400], ["Oswald", 600], ["Archivo Black", 400]];
const CLEAN: Array<[string, number]> = [["Jost", 600], ["Montserrat", 700], ["Manrope", 700], ["Archivo", 700]];
const FONT_CLASS: Record<string, Array<[string, number]>> = {
  "Bowlby One SC": POSTER, "Unbounded": CLEAN, "Alfa Slab One": POSTER, "Bricolage Grotesque": CLEAN, "Poppins": CLEAN,
  "Caveat": SERIF, "Shantell Sans": SERIF, "Gloria Hallelujah": SERIF, "Abril Fatface": SERIF, "Yeseva One": SERIF,
};
type FT = { fonts: StudioSpec["fonts"]; title: StudioSpec["title"] };
const decorType = <T extends FT>(x: T, key: string): T => {
  const alts = FONT_CLASS[x.fonts.title], a = alts ? alts[hash(key) % alts.length] : null;
  const script = x.fonts.script && /^(Gloria Hallelujah|Shantell Sans|Caveat)$/.test(x.fonts.script) ? "Caveat Brush" : x.fonts.script;
  return { ...x, fonts: { ...x.fonts, title: a ? a[0] : x.fonts.title, ...(script ? { script } : {}) }, title: { ...x.title, weight: a ? a[1] : x.title.weight } };
};

/* ---------- отбор раскладок ---------- */
function fits(s: StudioSpec): boolean {
  const po = s.poster, wh = s.white, q = s.quad;
  if (s.layout === "poster" && po && (po.kind === "stage" || po.kind === "behind" || po.kind === "sidelist" || po.kind === "stickers" || po.kind === "outline" || po.kind === "brushline")) return false;
  if (s.layout === "white" && wh && (wh.kind === "cstripe" || wh.kind === "cframe")) return false;
  if (s.big?.mode === "side" && s.big.solid) return false;
  if (s.big?.orb || s.big?.mode === "brush") return false;
  if (q && (q.kind === "bubbles" || q.kind === "booth" || q.kind === "circles")) return false;
  if (s.top?.kind === "checklist") return false;
  return true;
}
const SKIP = /^(lk-scrap-|lk-pop-|lk-brushposter-|tp-wc-|tp-adapt-photo-stage|tp-adapt-photo-behind|tp-adapt-key-brush)/;
/** Сняты после пробной отрисовки на фото комнат (17.12.2026): мелкий или бледный заголовок, чёрно-белое фото, нечитаемое рукописное слово. */
const WEAK = /^(tp-diamond-|tp-qc-quadout-|tp-ta-swash-bold|tp-ta-yearsplit-navy|tp-tb-kraft-tag|tp-tb-tornstrip-|tp-tb-cornernum-dark|tp-wa-white-stair-|lk-herostrip-lavender-soft|lk-overlaycta-pink-magazine|lk-bigminimal-serif-accent|lk-split-|lk-grids-butt-overlay|lk-texton-mono-drama|lk-texton-script-accent|lk-badge-cool-editorial)/;
function decorSpec(id: string, s: StudioSpec): StudioSpec {
  return {
    ...decorType(s, id),
    plain: true,
    ...(s.fontPool ? { fontPool: s.fontPool.map((f, i) => decorType(f, `${id}|${i}`)) } : {}),
    ...(s.poster ? { poster: { ...s.poster, orb: false } } : {}),
  } as StudioSpec;
}

/** Группа шаблона — для трёх тематических наборов декора (см. DECOR_SET_NAMES в studioStyles.ts). */
export type DecorGroup = "glass" | "type" | "collage";
export function decorGroup(id: string, s: StudioSpec, photos: number): DecorGroup {
  if (photos > 1) return /glass/.test(id) ? "glass" : "collage";
  if (s.layout === "glass" || s.layout === "tobi" || /softglass|kraft|swatches|sandwich|blocktop/.test(id)) return "glass";
  return "type";
}

export const DECOR_TOP_STYLES: Array<{ id: string; name: string; studio: StudioSpec; palettes: CanvasPalette[] }> = [...TOP_STYLES, ...LIKED_STYLES]
  .filter((x) => !SKIP.test(x.id) && !WEAK.test(x.id) && fits(x.studio))
  .map((x) => ({ id: x.id, name: x.name, studio: decorSpec(x.id, x.studio), palettes: x.palettes.map((p, k) => decorPalette(p, x.id, k)) }));
