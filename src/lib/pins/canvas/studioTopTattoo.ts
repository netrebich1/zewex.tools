/**
 * Тату-база «Новый Canvas» (16.12.2026). Не копия женских: из пачек tp-* и lk-* взяты только раскладки, где
 * татуировка видна крупно (сетки, большое фото с подписями, белые коллажи, текст поверх фото), а оформление своё:
 *  - палитры собраны вручную под тату: чёрная тушь, кость и пергамент, бычья кровь, трафаретный фиолетовый,
 *    олдскул (красный, горчичный, зелёный), тёмно-синий и хвойный; розовых и пастельных нет;
 *  - шрифты: сжатые плакатные (Anton, League Gothic, Bebas), старая антиква и капитель (Old Standard, Playfair SC,
 *    Cormorant SC), брусковый Alfa Slab — те же семейства, что в утверждённых тату-шаблонах zxt:*;
 *  - без сердечек, звёздочек и кругов (spec.plain), без «последнего слова от руки».
 * Не берём: шаблоны с вырезанной фигурой в полный рост (для тату нужен крупный план кожи, а не силуэт),
 * арки, кружки, скрапбук и наклейки.
 */
import type { CanvasPalette } from "./recipe";
import type { StudioSpec } from "./studio";
import { TOP_STYLES } from "./studioTop";
import { LIKED_STYLES } from "./studioLiked";

const hash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
const lumOf = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const satOf = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };

/* ---------- палитры: [фон, текст, акцент, второй акцент] ---------- */
type Pal = [string, string, string, string];
const DARK: Pal[] = [
  ["#0E0E0E", "#F4F1EC", "#C22B2B", "#E8DCC8"],   // тушь + красный
  ["#121212", "#F1ECE3", "#D1A24A", "#C22B2B"],   // тушь + старое золото
  ["#3A0C10", "#F6EDE2", "#E5C9A8", "#D1A24A"],   // бычья кровь
  ["#0F1B2D", "#EAF0F7", "#D9B36A", "#8FB6E0"],   // тёмно-синяя тушь
  ["#14261F", "#EFEADB", "#C9A45C", "#B9C08A"],   // хвойный
  ["#2B2F36", "#EDEDED", "#A9B4C2", "#D1A24A"],   // сланец
  ["#3A2A1E", "#F0E3CE", "#D1A56A", "#E5C9A8"],   // сепия
  ["#12303A", "#EAF1EF", "#8FC7C0", "#E8DCC8"],   // бирюзовая тушь
  ["#1A1526", "#EEEAF6", "#A99BEA", "#E8DCC8"],   // трафаретный фиолетовый, тёмный
];
const LIGHT: Pal[] = [
  ["#EFE9DD", "#161616", "#8A1F1F", "#161616"],   // кость + бычья кровь
  ["#E8DFCF", "#1B1A18", "#1B1A18", "#8A1F1F"],   // пергамент + чёрный
  ["#F1EADB", "#151515", "#B3261E", "#1F5F5B"],   // бумага флэш-листа
  ["#D9D6D0", "#151515", "#7A1E1E", "#151515"],   // зола
  ["#EEEBF4", "#1A1630", "#4A3FA8", "#1A1630"],   // трафаретная бумага
  ["#D8C3A0", "#1A1512", "#6E1A1A", "#1A1512"],   // крафт
  ["#E4E8E3", "#14211D", "#1F5F5B", "#14211D"],   // серо-зелёная бумага
];
const WHITE: Pal[] = [
  ["#FFFFFF", "#111111", "#B3261E", "#111111"],
  ["#FFFFFF", "#111111", "#111111", "#B3261E"],
  ["#FFFFFF", "#15132A", "#4A3FA8", "#15132A"],
  ["#FFFFFF", "#101A18", "#1F5F5B", "#B3261E"],
  ["#FFFFFF", "#1A1210", "#7A1E1E", "#B58A2E"],
];
const COLOR: Pal[] = [
  ["#9E1B1B", "#FFFFFF", "#F3D9A4", "#111111"],   // олдскул красный
  ["#D9A62E", "#141414", "#141414", "#9E1B1B"],   // олдскул горчичный
  ["#1F5A44", "#F6F1E4", "#F0C95A", "#F6F1E4"],   // олдскул зелёный
  ["#1F3A6E", "#F4F1EA", "#E9B949", "#F4F1EA"],   // морской синий
  ["#3D3A8C", "#F4F1FA", "#F0C95A", "#F4F1FA"],   // трафаретный
];
const mixHex = (a: string, b: string, t: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("").toUpperCase();
function tattooPalette(src: CanvasPalette, id: string, k: number): CanvasPalette {
  const L = lumOf(src.bg), S = satOf(src.bg);
  const list = L > 0.9 && S < 0.06 ? WHITE : L < 0.12 ? DARK : L > 0.55 ? LIGHT : S > 0.45 ? COLOR : DARK;
  const [bg, fg, accent, accent2] = list[(hash(id) + k * 3) % list.length];
  const onAccent = ratio("#FFFFFF", accent) >= 4.5 ? "#FFFFFF" : ratio("#141414", accent) >= 4.5 ? "#141414" : lumOf(accent) > 0.4 ? "#141414" : "#FFFFFF";
  return { ...src, id: `t-${src.id}`, name: `tattoo ${src.name}`, bg, fg, accent, soft: mixHex(bg, fg, 0.08), ...(src.accent2 ? { accent2 } : {}), onAccent };
}

/* ---------- шрифты ---------- */
const SERIF: Array<[string, number]> = [["Old Standard TT", 700], ["Playfair Display SC", 700], ["Cormorant SC", 700], ["Bodoni Moda", 800], ["DM Serif Display", 400], ["Yeseva One", 400]];
const SOFT: Array<[string, number]> = [["Barlow Condensed", 700], ["Space Grotesk", 700], ["Oswald", 600], ["Archivo", 800]];
const HEAVY: Array<[string, number]> = [["Alfa Slab One", 400], ["Archivo Black", 400]];
const FONT_CLASS: Record<string, Array<[string, number]>> = {
  "Cormorant Garamond": SERIF, "Bodoni Moda": SERIF, "Prata": SERIF, "DM Serif Display": SERIF, "Abril Fatface": SERIF, "Lora": SERIF, "Playfair Display": SERIF, "Yeseva One": SERIF, "Tenor Sans": SERIF,
  "Poppins": SOFT, "Manrope": SOFT, "Montserrat": SOFT, "Jost": SOFT, "Bricolage Grotesque": SOFT,
  "Bowlby One SC": HEAVY, "Unbounded": HEAVY, "Archivo Black": HEAVY, "Alfa Slab One": HEAVY,
  "Caveat": [["Caveat Brush", 400]], "Shantell Sans": [["Caveat Brush", 400]], "Gloria Hallelujah": [["Caveat Brush", 400]],
};
type FT = { fonts: StudioSpec["fonts"]; title: StudioSpec["title"] };
const tattooType = <T extends FT>(x: T, key: string): T => {
  const alts = FONT_CLASS[x.fonts.title], a = alts ? alts[hash(key) % alts.length] : null;
  const sans = /^(Montserrat|Poppins|Manrope)$/.test(x.fonts.sans) ? "Inter" : x.fonts.sans;
  return { ...x, fonts: { ...x.fonts, title: a ? a[0] : x.fonts.title, sans, ...(x.fonts.script ? { script: "Caveat Brush" } : {}) }, title: { ...x.title, weight: a ? a[1] : x.title.weight, scriptLast: false } };
};

/* ---------- отбор раскладок ---------- */
function fits(s: StudioSpec): boolean {
  const po = s.poster, wh = s.white, q = s.quad;
  if (s.layout === "poster" && po && (po.kind === "stage" || po.kind === "sidelist" || po.kind === "stickers" || (po.kind === "behind" && !po.masthead))) return false;
  if (s.layout === "white" && wh && (wh.kind === "cstripe" || wh.kind === "cframe")) return false;
  if (s.big?.mode === "side" && s.big.solid) return false;
  if (q && (q.kind === "arches" || q.kind === "circles" || q.kind === "bubbles")) return false;
  return true;
}
const SKIP = /(^lk-scrap-)|(-arch)/;
function tattooSpec(id: string, s: StudioSpec): StudioSpec {
  return {
    ...tattooType(s, id),
    plain: true,
    ...(s.fontPool ? { fontPool: s.fontPool.map((f, i) => tattooType(f, `${id}|${i}`)) } : {}),
    ...(s.big ? { big: { ...s.big, italicAccent: false, italicAlt: false } } : {}),
    ...(s.poster ? { poster: { ...s.poster, orb: false } } : {}),
  } as StudioSpec;
}

export const TATTOO_TOP_STYLES: Array<{ id: string; name: string; studio: StudioSpec; palettes: CanvasPalette[] }> = [...TOP_STYLES, ...LIKED_STYLES]
  .filter((x) => !SKIP.test(x.id) && fits(x.studio))
  .map((x) => ({ id: x.id, name: x.name, studio: tattooSpec(x.id, x.studio), palettes: x.palettes.map((p, k) => tattooPalette(p, x.id, k)) }));
