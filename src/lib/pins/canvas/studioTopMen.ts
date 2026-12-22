/**
 * Мужская база «Новый Canvas» (16.12.2026): переделка женских пачек studioTop.ts (tp-*) и studioLiked.ts (lk-*) под мужские сайты.
 * Раскладки те же (они проверены на наших топ-пинах и выдаче), а характер другой:
 *  - шрифты: брусковые и плотные гротески вместо тонких антикв и рукописных; курсивный акцент и «последнее слово от руки» выключены;
 *  - цвета: розовые, сиреневые и пастельные тона переведены в ржавый, тёмно-синий, песочный и каменный (светлота сохранена — читаемость та же);
 *  - украшения: без сердечек, звёздочек, кругов за фигурой и скрапбука (spec.plain).
 * Что не берём для мужских: арочные окна, скрапбук с розовой бумагой.
 */
import type { CanvasPalette } from "./recipe";
import type { StudioSpec } from "./studio";
import { TOP_STYLES } from "./studioTop";
import { LIKED_STYLES } from "./studioLiked";

const hash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };

/* ---------- цвет ---------- */
const toHsl = (hex: string): [number, number, number] => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
const toHex = (h: number, s: number, l: number): string => {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return "#" + [r, g, b].map((v) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
};
/** Женский тон → мужской: меняется оттенок и насыщенность, светлота остаётся (контраст текста не ломается). */
export function menColor(hex: string, variant = 0): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const [h, s, l] = toHsl(hex);
  if (s < 0.08) return hex.toUpperCase();
  const pastel = l > 0.8;
  if (h >= 300 && h < 350) return pastel ? toHex(36, Math.min(s, 0.32), l) : toHex([16, 28, 8][variant % 3], Math.min(1, s * 0.92), l);        // розовый, фуксия → ржавый / янтарь
  if (h >= 255 && h < 300) return pastel ? toHex(212, Math.min(s, 0.2), l) : toHex([218, 205, 228][variant % 3], Math.min(1, s * 0.9), l);     // сиреневый, фиолетовый → синий
  if ((h >= 350 || h < 14) && pastel) return toHex(34, Math.min(s, 0.3), l);                                                                  // розово-красная пастель → песок
  if (h >= 14 && h < 32 && l > 0.86) return toHex(38, Math.min(s, 0.3), l);                                                                    // персик → песок
  if (h >= 120 && h < 175 && pastel) return toHex(h > 150 ? 150 : 95, Math.min(s, 0.22), l);                                                   // мята → шалфей
  return hex.toUpperCase();
}
const lumOf = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const menPalette = (p: CanvasPalette, id: string, k: number): CanvasPalette => {
  const c = (x: string | undefined) => (x ? menColor(x, k) : x);
  const accent = c(p.accent)!, on = c(p.onAccent)!, fg = c(p.fg)!;
  // Смена оттенка чуть сдвигает яркость: если текст на фоне стал читаться хуже, чем в исходной палитре, двигаем светлоту фона.
  let bg = c(p.bg)!;
  if (ratio(p.fg, p.bg) >= 4.5) for (let i = 0; i < 24 && ratio(fg, bg) < 4.6; i++) { const [h, s, l] = toHsl(bg); bg = toHex(h, s, lumOf(fg) > lumOf(bg) ? Math.max(0, l - 0.02) : Math.min(1, l + 0.02)); }
  return { ...p, id: `m-${p.id}`, name: `men ${p.name}`, bg, fg, accent, soft: c(p.soft)!, ...(p.accent2 ? { accent2: c(p.accent2) } : {}),
    onAccent: ratio(on, accent) >= 3 ? on : ratio("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#141414" };
};

/* ---------- шрифты ---------- */
/** Замены: [семейство, вес]. Плотные гротески и брусковые вместо тонких антикв и мягких гротесков. */
const FONT_MAP: Record<string, Array<[string, number]>> = {
  "Poppins": [["Inter Tight", 800], ["Kanit", 700], ["Archivo", 800]],
  "Manrope": [["Space Grotesk", 700], ["Inter Tight", 800]],
  "Jost": [["Archivo", 800], ["Chivo", 800]],
  "Montserrat": [["Inter Tight", 800], ["Archivo", 800]],
  "Cormorant Garamond": [["Roboto Slab", 700], ["Bitter", 700]],
  "Bodoni Moda": [["DM Serif Display", 400], ["Roboto Slab", 800]],
  "Prata": [["Bitter", 700], ["IBM Plex Serif", 700]],
  "Abril Fatface": [["Alfa Slab One", 400]],
  "Lora": [["Bitter", 700]],
  "Playfair Display": [["Roboto Slab", 700]],
  "Yeseva One": [["Alfa Slab One", 400]],
  "Tenor Sans": [["Space Grotesk", 700]],
  "Unbounded": [["Archivo Black", 400]],
  "Caveat": [["Caveat Brush", 400]],
  "Shantell Sans": [["Caveat Brush", 400]],
  "Gloria Hallelujah": [["Caveat Brush", 400]],
};
const menFont = (fam: string, key: string): [string, number | null] => { const alts = FONT_MAP[fam]; if (!alts) return [fam, null]; const a = alts[hash(key) % alts.length]; return [a[0], a[1]]; };
const menSans = (fam: string) => (fam === "Montserrat" || fam === "Poppins" || fam === "Manrope" || fam === "Jost" ? "Inter" : fam);

type FT = { fonts: StudioSpec["fonts"]; title: StudioSpec["title"] };
const menType = <T extends FT>(x: T, key: string): T => {
  const [fam, w] = menFont(x.fonts.title, key);
  const script = x.fonts.script ? menFont(x.fonts.script, key + "s")[0] : undefined;
  return { ...x, fonts: { ...x.fonts, title: fam, sans: menSans(x.fonts.sans), ...(script ? { script } : {}) }, title: { ...x.title, weight: w ?? x.title.weight, scriptLast: false } };
};

/* ---------- шаблон ---------- */
const SKIP = /(^tp-stickers-paper-pink$)|(^tp-q[abc]-arch)|(^lk-scrap-)/;
function menSpec(id: string, s: StudioSpec): StudioSpec {
  const base = menType(s, id);
  return {
    ...base,
    plain: true,
    ...(s.fontPool ? { fontPool: s.fontPool.map((f, i) => menType(f, `${id}|${i}`)) } : {}),
    ...(s.big ? { big: { ...s.big, italicAccent: false, italicAlt: false } } : {}),
    ...(s.poster ? { poster: { ...s.poster, orb: false } } : {}),
  } as StudioSpec;
}

export const MEN_TOP_STYLES: Array<{ id: string; name: string; studio: StudioSpec; palettes: CanvasPalette[] }> = [...TOP_STYLES, ...LIKED_STYLES]
  .filter((x) => !SKIP.test(x.id))
  .map((x) => ({ id: x.id, name: x.name, studio: menSpec(x.id, x.studio), palettes: x.palettes.map((p, k) => menPalette(p, x.id, k + hash(x.id))) }));
