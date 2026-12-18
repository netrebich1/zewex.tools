/**
 * Декор-пачка «2027» (круг 19, 18.12.2026): раскладка mod на фото комнат. Свои виды: gallery — фото в рамах с паспарту и заголовок-постер,
 * chip — карточка-выкраска с цветами фото, mood — мудборд из трёх карточек с образцами краски; свои узоры: рыбья чешуя, терраццо, лён.
 * Остальные виды общие с женской пачкой (studioMod27.ts), без вырезанных фигур. Цвета: краски года 2027 (Celery, Soulful Sage, Webster Green,
 * Cottage Door, Rose Earth, шоколад), Pantone Aqua Splash, баклажан, терракота, яркие Palazzo Pop. У каждого шаблона 3 палитры и 3 шрифта.
 * Круг 19б: triptych — ширма из трёх створок, pane — окно с переплётом, tag — бирка на шнурке, stamp — почтовая марка,
 * film — плёнка из трёх кадров, numfill — огромная цифра с фото внутри.
 * Владелец утвердил 18.12.2026 («Добавить все»).
 */
import type { CanvasPalette } from "./recipe";
import type { StudioSpec } from "./studio";

type V = { id: string; spec: StudioSpec; pals: CanvasPalette[] };
type Pl = [string, string, string, Partial<CanvasPalette>?];
type Fo = [string, number, number?, number?, string?]; // семейство, кегль, вес, сжатие, рукописный для акцента
const SANS = "Montserrat", PF = "Playfair Display", LG = "League Gothic";
const up = (max: number, min: number, leading = 1, weight = 400, tracking = 0) => ({ case: "upper" as const, weight, max, min, leading, tracking });
const tc = (max: number, min: number, leading = 1.08, weight = 700) => ({ case: "title" as const, weight, max, min, leading });
const lumOf = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const onAcc = (accent: string, given?: string) => (given && ratio(given, accent) >= 3 ? given : ratio("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#141414");
/** Цифра числа идей доходит до рендера, только если у стиля есть number: ставим его всем шаблонам с цифрой в наборе. */
const mkV = (id: string, spec0: StudioSpec, pals: Pl[], alts: Fo[], _year?: "line" | "title"): V => {
  const spec: StudioSpec = { ...spec0, number: spec0.number ?? "above" };
  return {
    id,
    pals: pals.map((x, i) => ({ id: `i27-${id}-${i + 1}`, name: `${id} ${i + 1}`, bg: x[0], fg: x[1], accent: x[2], soft: x[0], ...(x[3] || {}), onAccent: onAcc(x[2], x[3]?.onAccent) })),
    spec: { ...spec, rotate: true, fontPool: alts.map(([fam, max, w, sq, scr]) => ({ fonts: { ...spec.fonts, title: fam, ...(scr ? { script: scr } : {}) }, title: { ...spec.title, max, min: Math.round(max * 0.5), weight: w ?? spec.title.weight }, ...(sq ? { squeeze: sq } : {}) })) },
  };
};
type Mod = NonNullable<StudioSpec["mod"]>;
const M = (kind: Mod["kind"], extra: Omit<Mod, "kind"> = {}) => ({ layout: "mod" as const, mod: { kind, ...extra } });
const BIG = { mode: "full" as const, accent: "year" as const, numberHero: true, inlineNumber: true };
const BIGF = { mode: "full" as const, accent: "focus" as const, numberHero: true, inlineNumber: true };
const BK = { onAccent: "#1B1B1B" };
// Светлые «стены»: текст тёмный на карточке soft.
const CALM: Pl[] = [["#DDE5D0", "#1F2A1F", "#4F6B45", { accent2: "#B9C9A8", soft: "#FFFDF7" }], ["#E9DFCF", "#2A211B", "#8A4B2D", { accent2: "#CDBFA5", soft: "#FFFDF7" }], ["#D5E3EC", "#16263A", "#2F5D8A", { accent2: "#A9C6DE", soft: "#FFFFFF" }]];
const WARM: Pl[] = [["#E8CFC6", "#3A1F1B", "#A4473A", { accent2: "#D9B3A6", soft: "#FFFAF5" }], ["#F1E3B8", "#2A2108", "#8A6A12", { accent2: "#E3CF8E", soft: "#FFFDF4" }], ["#E4E9B8", "#23301A", "#5C7A29", { accent2: "#C9D48A", soft: "#FFFEF6" }]];
const DEEP: Pl[] = [["#1F4E3D", "#1B2A22", "#1F4E3D", { accent2: "#3F7A62", soft: "#FBF7EC" }], ["#3B2A20", "#2A1B12", "#A4552D", { accent2: "#6B4A36", soft: "#FBF3E6" }], ["#3D1F3A", "#2A1428", "#7A2E6E", { accent2: "#6B3A66", soft: "#FBF1F6" }]];
const POP: Pl[] = [["#1F3FD6", "#0F1B33", "#D9331F", { accent2: "#F2C230", soft: "#FFFDF5" }], ["#D9331F", "#3A0F0A", "#1F3FD6", { accent2: "#F2C230", soft: "#FFFDF5" }], ["#0E7C66", "#0B2A22", "#C8452B", { accent2: "#F2C230", soft: "#FFFDF5" }]];
const AQUA: Pl[] = [["#BFE9E6", "#0B2A33", "#0B6B73", { accent2: "#8DD3CF", soft: "#FFFFFF" }], ["#F6D9CF", "#3A1F1B", "#C8452B", { accent2: "#EDB9A8", soft: "#FFFFFF" }], ["#E1D9F2", "#2B2440", "#5B3FA6", { accent2: "#C7B8EA", soft: "#FFFFFF" }]];
const CREAM: Pl[] = [["#FAF4E8", "#2A211B", "#A4473A", { accent2: "#E3D6BE", soft: "#FFFFFF" }], ["#FAF4E8", "#1F2A1F", "#3F6B45", { accent2: "#CFDCC0", soft: "#FFFFFF" }], ["#FAF4E8", "#16263A", "#2F5D8A", { accent2: "#C3D6E6", soft: "#FFFFFF" }]];
// Цветные блоки: белый или кремовый текст на глубоком цвете.
const BLOCK: Pl[] = [["#1F4E3D", "#FFFFFF", "#F2D9A0", BK], ["#3B2A20", "#FFF6EA", "#E8B27A", BK], ["#3D1F3A", "#FFFFFF", "#F0BFD9", BK]];
const BLOCK2: Pl[] = [["#A4472A", "#FFFFFF", "#FFE2B8", BK], ["#23406B", "#FFFFFF", "#F2C230", BK], ["#4F5B2E", "#FFFFFF", "#F1E3B8", BK]];
const LIGHTB: Pl[] = [["#FAF4E8", "#2A211B", "#A4473A"], ["#EEF3EA", "#1F2A1F", "#3F6B45"], ["#EDF3F8", "#16263A", "#2F5D8A"]];

const VARIANTS: Record<string, V[]> = {
  // 1. Буквы-наклейки с толстой каймой по фото.
  st: [
    mkV("serif", { ...M("sticker"), big: BIG, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(150, 76, 1.04), cta: "pill" }, [["#FFFFFF", "#1F4E3D", "#A4473A"], ["#FFFFFF", "#3B2A20", "#C8452B"], ["#FFFFFF", "#23406B", "#A4473A"]], [["Abril Fatface", 140, 400], ["Yeseva One", 130, 400]], "title"),
    mkV("caps", { ...M("sticker", { flip: true }), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(190, 90, 1.08), cta: "pill" }, [["#FFFFFF", "#1B1B1B", "#C8452B"], ["#FFFFFF", "#1B1B1B", "#0E7C66"], ["#FFFFFF", "#1B1B1B", "#1F3FD6"]], [[LG, 250], ["Oswald", 180, 700]], "title"),
    mkV("deep", { ...M("sticker", { inv: true }), big: BIG, fonts: { title: "Poppins", sans: SANS }, title: tc(150, 76, 1.04, 800), cta: "pill" }, [["#FFFFFF", "#1F4E3D", "#F2D9A0", BK], ["#FFFFFF", "#3D1F3A", "#F0BFD9", BK], ["#FFFFFF", "#3B2A20", "#E8B27A", BK]], [["Bricolage Grotesque", 150, 800], ["Manrope", 140, 800]], "title"),
    mkV("black", { ...M("sticker", { inv: true, flip: true }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(136, 70, 1.08), cta: "pill" }, [["#FFFFFF", "#1B1B1B", "#F2C230", BK], ["#FFFFFF", "#1B1B1B", "#BFE9E6", BK], ["#FFFFFF", "#1B1B1B", "#E4E9B8", BK]], [["Unbounded", 108, 800], ["Anton", 180]], "title"),
  ],
  // 2. Строки на бумажных лентах.
  tp: [
    mkV("mono", { ...M("tape"), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(96, 52, 1, 700), cta: "pill" }, [["#FBF7EC", "#1B1B1B", "#A4473A"], ["#FBF7EC", "#1B1B1B", "#3F6B45"], ["#FBF7EC", "#1B1B1B", "#2F5D8A"]], [["JetBrains Mono", 96, 800], ["Roboto Mono", 96, 700]], "title"),
    mkV("serif", { ...M("tape", { align: "left" }), big: BIG, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(120, 62, 1), cta: "pill" }, [["#FFFDF8", "#2A211B", "#A4473A"], ["#FFFDF8", "#1F2A1F", "#1F4E3D"], ["#FFFDF8", "#2A1428", "#7A2E6E"]], [[PF, 116, 700], ["Abril Fatface", 110, 400]], "title"),
    mkV("green", { ...M("tape", { inv: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(190, 96, 1), cta: "pill" }, [["#1F4E3D", "#FFFFFF", "#C8452B"], ["#3B2A20", "#FFFFFF", "#A4552D"], ["#23406B", "#FFFFFF", "#C8452B"]], [["Anton", 150], ["Oswald", 150, 700]], "title"),
    mkV("sand", { ...M("tape", { align: "left" }), big: BIG, fonts: { title: "Poppins", sans: SANS }, title: tc(112, 58, 1, 800), cta: "pill" }, [["#E9DFCF", "#2A211B", "#FFFFFF", { onAccent: "#2A211B" }], ["#DDE5D0", "#1F2A1F", "#FFFFFF", { onAccent: "#1F2A1F" }], ["#E8CFC6", "#3A1F1B", "#FFFFFF", { onAccent: "#3A1F1B" }]], [["Bricolage Grotesque", 112, 800], ["Manrope", 106, 800]], "title"),
    mkV("bold", { ...M("tape"), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(104, 54, 1), cta: "pill" }, [["#FFFFFF", "#1B1B1B", "#F2C230", BK], ["#FFFFFF", "#1B1B1B", "#BFE9E6", BK], ["#FFFFFF", "#1B1B1B", "#E8B27A", BK]], [["Unbounded", 88, 800], ["Jost", 120, 800]], "title"),
  ],
  // 3. Мягкое цветное свечение у края фото.
  au: [
    mkV("forest", { ...M("aura"), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(130, 66, 1.06), cta: "pill" }, [["#173B2E", "#FFFFFF", "#5C7A29", { accent2: "#E3CF8E", onAccent: "#FFFFFF" }], ["#2A1B12", "#FFFFFF", "#A4552D", { accent2: "#F2C230", onAccent: "#FFFFFF" }], ["#2A1428", "#FFFFFF", "#7A2E6E", { accent2: "#F0BFD9", onAccent: "#FFFFFF" }]], [[PF, 126, 700], ["Abril Fatface", 118, 400]], "title"),
    mkV("clay", { ...M("aura"), big: BIG, fonts: { title: LG, sans: SANS }, title: up(230, 110, 1), cta: "pill" }, [["#8A3A1F", "#FFFFFF", "#D9792B", { accent2: "#F2C230", onAccent: "#1B1B1B" }], ["#16335C", "#FFFFFF", "#0B6B73", { accent2: "#8DD3CF", onAccent: "#FFFFFF" }], ["#3F4A1F", "#FFFFFF", "#8A8A2B", { accent2: "#F1E3B8", onAccent: "#1B1B1B" }]], [["Anton", 170], ["Oswald", 170, 700]], "title"),
    mkV("light", { ...M("aura"), big: BIGF, fonts: { title: "Bricolage Grotesque", sans: SANS }, title: tc(130, 66, 1.06, 800), cta: "pill" }, [["#FBF3E6", "#2A211B", "#E8B27A", { accent2: "#F6D9CF" }], ["#EEF6F0", "#1F2A1F", "#B9D7B0", { accent2: "#E4E9B8" }], ["#EDF5FA", "#16263A", "#A9D3E6", { accent2: "#BFE9E6" }]], [["Poppins", 124, 800], ["Manrope", 124, 800]], "title"),
    mkV("italic", { ...M("aura", { flip: true }), big: { ...BIGF, italicAccent: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(130, 66, 1.06, 700), cta: "pill" }, [["#1F2A44", "#FFFFFF", "#2F5D8A", { accent2: "#C8452B", onAccent: "#FFFFFF" }], ["#3A1F1B", "#FFFFFF", "#A4473A", { accent2: "#E8B27A", onAccent: "#FFFFFF" }], ["#1B3A36", "#FFFFFF", "#0B6B73", { accent2: "#E4E9B8", onAccent: "#FFFFFF" }]], [["DM Serif Display", 130, 400], ["Bodoni Moda", 124, 800]], "title"),
  ],
  // 4. Узорная рамка и карточка с заголовком.
  fr: [
    mkV("scallop", { ...M("frame", { pat: "scallop" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(120, 60, 1.06), cta: "pill" }, CALM, [[PF, 116, 700], ["Yeseva One", 106, 400]], "title"),
    mkV("terrazzo", { ...M("frame", { pat: "terrazzo" }), big: BIG, fonts: { title: "Poppins", sans: SANS }, title: tc(116, 60, 1.04, 800), cta: "pill" }, AQUA, [["Bricolage Grotesque", 116, 800], ["Jost", 124, 800]], "title"),
    mkV("linen", { ...M("frame", { pat: "linen", pos: "top" }), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(124, 62, 1.04, 800), cta: "pill" }, WARM, [["Prata", 108, 400], ["DM Serif Display", 124, 400]], "title"),
    mkV("stripes", { ...M("frame", { pat: "stripes" }), big: BIGF, fonts: { title: "Abril Fatface", sans: SANS }, title: tc(124, 62, 1.04), cta: "pill" }, CREAM, [["Bodoni Moda", 120, 800], [PF, 120, 700]], "title"),
    mkV("checker", { ...M("frame", { pat: "checker", pos: "top" }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(220, 100, 1), cta: "pill" }, [["#FBF7EC", "#1B1B1B", "#A4473A", { accent2: "#1F4E3D", soft: "#FFFFFF" }], ["#FBF7EC", "#1B1B1B", "#C8452B", { accent2: "#3B2A20", soft: "#FFFFFF" }], ["#FBF7EC", "#1B1B1B", "#1F3FD6", { accent2: "#23406B", soft: "#FFFFFF" }]], [["Anton", 160], ["Oswald", 150, 700]], "title"),
    mkV("plaid", { ...M("frame", { pat: "plaid" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(120, 60, 1.06), cta: "pill" }, DEEP, [[PF, 116, 700], ["Abril Fatface", 110, 400]], "title"),
    mkV("grid", { ...M("frame", { pat: "grid", pos: "top" }), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(86, 48, 1.1, 700), cta: "pill" }, CREAM, [["JetBrains Mono", 86, 800], ["Jost", 116, 800]], "title"),
  ],
  // 5. Цветной блок и косая бегущая строка.
  tk: [
    mkV("deep", { ...M("ticker"), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(128, 64, 1.04), cta: "pill" }, BLOCK, [["Abril Fatface", 120, 400], [PF, 124, 700]], "title"),
    mkV("clay", { ...M("ticker", { pos: "top" }), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(200, 96, 1.02), cta: "pill" }, BLOCK2, [[LG, 260], ["Oswald", 180, 700]], "title"),
    mkV("cream", { ...M("ticker", { flip: true }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(126, 64, 1.04, 800), cta: "pill" }, LIGHTB, [["Bricolage Grotesque", 126, 800], ["Manrope", 120, 800]], "title"),
    mkV("bodoni", { ...M("ticker", { flip: true }), big: BIG, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(118, 60, 1.06, 800), cta: "pill" }, LIGHTB, [[PF, 118, 800], ["Prata", 100, 400]], "title"),
    mkV("pop", { ...M("ticker"), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(120, 60, 1.04), cta: "pill" }, [["#F2C230", "#1B1B1B", "#1B1B1B"], ["#BFE9E6", "#0B2A33", "#0B2A33"], ["#E4E9B8", "#23301A", "#23301A"]], [["Unbounded", 98, 800], ["Jost", 130, 800]], "title"),
  ],
  // 6. Карточка от угла и наклейка-звезда.
  co: [
    mkV("cream", { ...M("corner"), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(150, 74, 1.04), cta: "pill" }, LIGHTB, [[PF, 144, 700], ["Yeseva One", 132, 400]], "title"),
    mkV("deep", { ...M("corner", { flip: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(240, 110, 1), cta: "pill" }, BLOCK, [["Anton", 190], ["Oswald", 190, 700]], "title"),
    mkV("white", { ...M("corner"), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(140, 70, 1.04, 800), cta: "pill" }, [["#FFFFFF", "#1B1B1B", "#C8452B"], ["#FFFFFF", "#1B1B1B", "#0E7C66"], ["#FFFFFF", "#1B1B1B", "#1F3FD6"]], [["Bricolage Grotesque", 140, 800], ["Manrope", 134, 800]], "title"),
    mkV("clay", { ...M("corner"), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(150, 74, 1.04, 800), cta: "pill" }, BLOCK2, [["Abril Fatface", 140, 400], ["DM Serif Display", 150, 400]], "title"),
    mkV("pop", { ...M("corner"), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(136, 68, 1.04), cta: "pill" }, [["#1F3FD6", "#FFFFFF", "#F2C230", BK], ["#C8321F", "#FFFFFF", "#FFE2B8", BK], ["#0E7C66", "#FFFFFF", "#F2C230", BK]], [["Unbounded", 112, 800], ["Jost", 150, 800]], "title"),
  ],
  // 7. Бенто-коллажи на 2, 3, 4 и 6 фото.
  be: [
    mkV("four-top", { ...M("bento", { n: 4 }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(118, 60, 1.04), cta: "pill" }, [["#FAF4E8", "#1B1B1B", "#1F4E3D", { accent2: "#F2D9A0" }], ["#FAF4E8", "#1B1B1B", "#A4472A", { accent2: "#FFE2B8" }], ["#FAF4E8", "#1B1B1B", "#23406B", { accent2: "#F2C230" }]], [[PF, 112, 700], ["Abril Fatface", 108, 400]], "title"),
    mkV("four-mid", { ...M("bento", { n: 4, pos: "mid" }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(190, 96, 1), cta: "pill" }, [["#1B1B1B", "#FFFFFF", "#C8452B", { accent2: "#FFE2B8" }], ["#1F2A1F", "#FFFFFF", "#E4E9B8", { accent2: "#1F2A1F", onAccent: "#1B1B1B" }], ["#2A211B", "#FFFFFF", "#E8B27A", { accent2: "#2A211B", onAccent: "#1B1B1B" }]], [["Anton", 150], ["Oswald", 150, 700]], "title"),
    mkV("four-bottom", { ...M("bento", { n: 4, pos: "bottom" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(110, 58, 1.04, 800), cta: "pill" }, [["#DDE5D0", "#1F2A1F", "#1F4E3D", { accent2: "#E4E9B8" }], ["#E8CFC6", "#3A1F1B", "#7A2E2A", { accent2: "#F6D9CF" }], ["#D5E3EC", "#16263A", "#23406B", { accent2: "#BFE9E6" }]], [["Bricolage Grotesque", 110, 800], ["Manrope", 106, 800]], "title"),
    mkV("three-top", { ...M("bento", { n: 3 }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(108, 56, 1.04), cta: "pill" }, [["#FFFFFF", "#1B1B1B", "#F2C230", { accent2: "#C8452B", onAccent: "#1B1B1B" }], ["#FFFFFF", "#1B1B1B", "#BFE9E6", { accent2: "#0B6B73", onAccent: "#0B2A33" }], ["#FFFFFF", "#1B1B1B", "#E4E9B8", { accent2: "#3F6B45", onAccent: "#23301A" }]], [["Unbounded", 90, 800], ["Jost", 124, 800]], "title"),
    mkV("three-bottom", { ...M("bento", { n: 3, pos: "bottom", flip: true }), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(118, 60, 1.04, 800), cta: "pill" }, [["#3D1F3A", "#FFFFFF", "#F0BFD9", { accent2: "#7A2E6E", onAccent: "#2A1428" }], ["#1F4E3D", "#FFFFFF", "#F2D9A0", { accent2: "#A4552D", onAccent: "#1B2A22" }], ["#3B2A20", "#FFFFFF", "#F6D9CF", { accent2: "#A4473A", onAccent: "#2A1B12" }]], [[PF, 116, 800], ["DM Serif Display", 120, 400]], "title"),
    mkV("three-mid", { ...M("bento", { n: 3, pos: "mid" }), big: { ...BIGF, italicAccent: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(118, 60, 1.04, 700), cta: "pill" }, [["#FAF4E8", "#2A211B", "#A4473A", { accent2: "#FFE2B8" }], ["#EEF3EA", "#1F2A1F", "#3F6B45", { accent2: "#F1E3B8" }], ["#EDF3F8", "#16263A", "#2F5D8A", { accent2: "#F2D9A0" }]], [["DM Serif Display", 118, 400], ["Lora", 110, 600]], "title"),
    mkV("six-top", { ...M("bento", { n: 6 }), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(170, 86, 1.02), cta: "pill" }, [["#FFFFFF", "#1B1B1B", "#1F4E3D", { accent2: "#F2D9A0" }], ["#FFFFFF", "#1B1B1B", "#A4472A", { accent2: "#FFE2B8" }], ["#FFFFFF", "#1B1B1B", "#23406B", { accent2: "#F2C230" }]], [[LG, 220], ["Oswald", 160, 700]], "title"),
    mkV("six-mid", { ...M("bento", { n: 6, pos: "mid" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(100, 54, 1.04, 800), cta: "pill" }, [["#E9DFCF", "#2A211B", "#3B2A20", { accent2: "#E8B27A" }], ["#DDE5D0", "#1F2A1F", "#4F5B2E", { accent2: "#F1E3B8" }], ["#E1D9F2", "#2B2440", "#3D1F3A", { accent2: "#F0BFD9" }]], [["Bricolage Grotesque", 100, 800], ["Manrope", 96, 800]], "title"),
    mkV("two-top", { ...M("bento", { n: 2 }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(120, 62, 1.04), cta: "pill" }, [["#FAF4E8", "#1B1B1B", "#C8623B", { accent2: "#3B2A20", onAccent: "#1B1B1B" }], ["#FAF4E8", "#1B1B1B", "#8DAE7A", { accent2: "#1F4E3D", onAccent: "#1B1B1B" }], ["#FAF4E8", "#1B1B1B", "#8DB7D6", { accent2: "#23406B", onAccent: "#1B1B1B" }]], [["Abril Fatface", 112, 400], [PF, 116, 700]], "title"),
  ],
  // 8. Два фото лесенкой.
  du: [
    mkV("cream", { ...M("duo"), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(124, 62, 1.04), cta: "pill" }, LIGHTB, [[PF, 120, 700], ["Abril Fatface", 112, 400]], "title"),
    mkV("linen", { ...M("duo", { pat: "linen", flip: true }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(116, 60, 1.04, 800), cta: "pill" }, CALM, [["Bricolage Grotesque", 116, 800], ["Manrope", 110, 800]], "title"),
    mkV("scallop", { ...M("duo", { pat: "scallop", pos: "top" }), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(120, 60, 1.04, 800), cta: "pill" }, AQUA, [[PF, 116, 700], ["DM Serif Display", 120, 400]], "title"),
    mkV("deep", { ...M("duo", { pos: "top" }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(220, 100, 1), cta: "pill" }, BLOCK, [["Anton", 160], ["Oswald", 150, 700]], "title"),
  ],
  // 9. Доски из фото-карточек на разных фонах.
  bo: [
    mkV("linen4", { ...M("board", { n: 4, pat: "linen" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(116, 60, 1.04), cta: "pill" }, CALM, [[PF, 112, 700], ["Abril Fatface", 106, 400]], "title"),
    mkV("kraft4", { ...M("board", { n: 4, pat: "paper", pos: "top" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(108, 56, 1.04, 800), cta: "pill" }, [["#D9B88A", "#2A1B10", "#A4472A", { accent2: "#FFFFFF", soft: "#FFFDF8" }], ["#CBB79A", "#16301F", "#1F4E3D", { accent2: "#FFFFFF", soft: "#FFFDF8" }], ["#E8D5C0", "#2A1428", "#7A2E6E", { accent2: "#FFFFFF", soft: "#FFFDF8" }]], [["Bricolage Grotesque", 108, 800], ["Manrope", 104, 800]], "title"),
    mkV("terrazzo4", { ...M("board", { n: 4, pat: "terrazzo", pos: "bottom" }), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(170, 86, 1.02), cta: "pill" }, AQUA, [[LG, 220], ["Oswald", 150, 700]], "title"),
    mkV("scallop6", { ...M("board", { n: 6, pat: "scallop" }), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(108, 56, 1.04, 800), cta: "pill" }, WARM, [[PF, 104, 700], ["DM Serif Display", 108, 400]], "title"),
    mkV("grid6", { ...M("board", { n: 6, pat: "grid", pos: "top" }), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(76, 44, 1.1, 700), cta: "pill" }, CREAM, [["JetBrains Mono", 76, 800], ["Jost", 104, 800]], "title"),
    mkV("green3", { ...M("board", { n: 3, pat: "plaid" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(116, 60, 1.04), cta: "pill" }, DEEP, [[PF, 112, 700], ["Yeseva One", 102, 400]], "title"),
    mkV("stripes4", { ...M("board", { n: 4, pat: "stripes", flip: true }), big: BIGF, fonts: { title: "Abril Fatface", sans: SANS }, title: tc(112, 58, 1.04), cta: "pill" }, CREAM, [["Bodoni Moda", 110, 800], ["DM Serif Display", 112, 400]], "title"),
    mkV("checker3", { ...M("board", { n: 3, pat: "checker", pos: "top" }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(200, 96, 1), cta: "pill" }, [["#FBF7EC", "#1B1B1B", "#A4473A", { accent2: "#E9DFCF", soft: "#FFFFFF" }], ["#FBF7EC", "#1B1B1B", "#1F4E3D", { accent2: "#DDE5D0", soft: "#FFFFFF" }], ["#FBF7EC", "#1B1B1B", "#23406B", { accent2: "#D5E3EC", soft: "#FFFFFF" }]], [["Anton", 150], ["Oswald", 150, 700]], "title"),
  ],
  // 10. Галерейная стена: фото в рамах с паспарту.
  ga: [
    mkV("sage4", { ...M("gallery", { n: 4 }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(118, 60, 1.04), cta: "pill" }, [["#B9C9A8", "#1F2A1F", "#3F6B45", { accent2: "#A6B894", soft: "#FFFDF7" }], ["#D9B3A6", "#3A1F1B", "#A4473A", { accent2: "#CFA596", soft: "#FFFAF5" }], ["#A9C6DE", "#16263A", "#2F5D8A", { accent2: "#98B8D2", soft: "#FFFFFF" }]], [[PF, 114, 700], ["Abril Fatface", 108, 400]], "title"),
    mkV("green4", { ...M("gallery", { n: 4, inv: true, flip: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(200, 96, 1), cta: "pill" }, [["#1F4E3D", "#1B2A22", "#A4552D", { accent2: "#1A4435", soft: "#FBF7EC" }], ["#3D1F3A", "#2A1428", "#7A2E6E", { accent2: "#351A33", soft: "#FBF1F6" }], ["#23406B", "#16263A", "#C8452B", { accent2: "#1E385F", soft: "#FFFDF5" }]], [["Anton", 150], ["Oswald", 150, 700]], "title"),
    mkV("linen4", { ...M("gallery", { n: 4, pat: "linen" }), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(120, 60, 1.04, 800), cta: "pill" }, [["#E9DFCF", "#2A211B", "#8A4B2D", { accent2: "#CDBFA5", soft: "#FFFDF7" }], ["#E4E9B8", "#23301A", "#5C7A29", { accent2: "#C9D48A", soft: "#FFFEF6" }], ["#F6D9CF", "#3A1F1B", "#C8452B", { accent2: "#EDB9A8", soft: "#FFFFFF" }]], [[PF, 116, 800], ["Prata", 100, 400]], "title"),
    mkV("white3", { ...M("gallery", { n: 3 }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(112, 58, 1.04, 800), cta: "pill" }, [["#FAF4E8", "#1B1B1B", "#C8452B", { accent2: "#E3D6BE", soft: "#FFFFFF" }], ["#FAF4E8", "#1B1B1B", "#1F4E3D", { accent2: "#CFDCC0", soft: "#FFFFFF" }], ["#FAF4E8", "#1B1B1B", "#1F3FD6", { accent2: "#C3D6E6", soft: "#FFFFFF" }]], [["Bricolage Grotesque", 112, 800], ["Manrope", 106, 800]], "title"),
    mkV("clay3", { ...M("gallery", { n: 3, pos: "bottom", flip: true, inv: true }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(118, 60, 1.04), cta: "pill" }, [["#A4472A", "#3A0F0A", "#A4472A", { accent2: "#96401F", soft: "#FFF8EE" }], ["#4F5B2E", "#23301A", "#4F5B2E", { accent2: "#465227", soft: "#FFFEF6" }], ["#3B2A20", "#2A1B12", "#A4552D", { accent2: "#33241B", soft: "#FBF3E6" }]], [["Abril Fatface", 108, 400], [PF, 114, 700]], "title"),
    mkV("stripes3", { ...M("gallery", { n: 3, pat: "stripes" }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(104, 54, 1.04), cta: "pill" }, CREAM, [["Unbounded", 86, 800], ["Jost", 120, 800]], "title"),
  ],
  // 11. Карточка-выкраска: цвета комнаты и заголовок.
  ch: [
    mkV("serif", { ...M("chip"), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(128, 64, 1.04), cta: "pill" }, [["#FFFFFF", "#2A211B", "#A4473A", { soft: "#FFFFFF" }], ["#FFFFFF", "#1F2A1F", "#3F6B45", { soft: "#FFFFFF" }], ["#FFFFFF", "#16263A", "#2F5D8A", { soft: "#FFFFFF" }]], [[PF, 124, 700], ["Abril Fatface", 116, 400]], "title"),
    mkV("caps", { ...M("chip", { flip: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(220, 100, 1), cta: "pill" }, [["#FFFFFF", "#1B1B1B", "#C8452B", { soft: "#FFFFFF" }], ["#FFFFFF", "#1B1B1B", "#0E7C66", { soft: "#FFFFFF" }], ["#FFFFFF", "#1B1B1B", "#1F3FD6", { soft: "#FFFFFF" }]], [["Anton", 160], ["Oswald", 160, 700]], "title"),
    mkV("cream", { ...M("chip"), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(120, 62, 1.04, 800), cta: "pill" }, [["#FBF7EC", "#2A211B", "#8A4B2D", { soft: "#FBF7EC" }], ["#FBF7EC", "#1F2A1F", "#1F4E3D", { soft: "#FBF7EC" }], ["#FBF7EC", "#2A1428", "#7A2E6E", { soft: "#FBF7EC" }]], [["Bricolage Grotesque", 120, 800], ["Manrope", 114, 800]], "title"),
    mkV("mono", { ...M("chip", { flip: true }), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(88, 48, 1.1, 700), cta: "pill" }, [["#FFFFFF", "#1B1B1B", "#A4473A", { soft: "#FFFFFF" }], ["#FFFFFF", "#1B1B1B", "#3F6B45", { soft: "#FFFFFF" }], ["#FFFFFF", "#1B1B1B", "#2F5D8A", { soft: "#FFFFFF" }]], [["JetBrains Mono", 88, 800], ["Jost", 118, 800]], "title"),
    mkV("bodoni", { ...M("chip"), big: { ...BIGF, italicAccent: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(126, 64, 1.04, 700), cta: "pill" }, [["#1B1B1B", "#FFFFFF", "#E8B27A", { soft: "#1B1B1B", onAccent: "#1B1B1B" }], ["#1F4E3D", "#FFFFFF", "#F2D9A0", { soft: "#1F4E3D", onAccent: "#1B1B1B" }], ["#3D1F3A", "#FFFFFF", "#F0BFD9", { soft: "#3D1F3A", onAccent: "#1B1B1B" }]], [["Bodoni Moda", 120, 800], ["DM Serif Display", 126, 400]], "title"),
  ],
  // 12. Мудборд: три фото-карточки, выкраски и бирка с заголовком.
  mo: [
    mkV("linen", { ...M("mood", { pat: "linen" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(116, 60, 1.04), cta: "pill" }, CALM, [[PF, 112, 700], ["Abril Fatface", 106, 400]], "title"),
    mkV("grid", { ...M("mood", { pat: "grid", flip: true }), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(80, 46, 1.1, 700), cta: "pill" }, CREAM, [["JetBrains Mono", 80, 800], ["Jost", 108, 800]], "title"),
    mkV("kraft", { ...M("mood", { pat: "paper", pos: "bottom" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(108, 56, 1.04, 800), cta: "pill" }, [["#D9B88A", "#2A1B10", "#A4472A", { accent2: "#FFFFFF", soft: "#FFFDF8" }], ["#CBB79A", "#16301F", "#1F4E3D", { accent2: "#FFFFFF", soft: "#FFFDF8" }], ["#E8D5C0", "#2A1428", "#7A2E6E", { accent2: "#FFFFFF", soft: "#FFFDF8" }]], [["Bricolage Grotesque", 108, 800], ["Manrope", 104, 800]], "title"),
    mkV("terrazzo", { ...M("mood", { pat: "terrazzo", flip: true }), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(116, 60, 1.04, 800), cta: "pill" }, AQUA, [[PF, 112, 700], ["DM Serif Display", 116, 400]], "title"),
    mkV("deep", { ...M("mood", { pat: "solid" }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(200, 96, 1), cta: "pill" }, DEEP, [["Anton", 150], ["Oswald", 150, 700]], "title"),
  ],
  // Круг 19б (18.12.2026): приёмы, которых в декоре не было. Владелец утвердил 18.12.2026 («Добавить все»).
  // 13. Ширма: одно фото за тремя створками.
  tr: [
    mkV("cream", { ...M("triptych"), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(130, 64, 1.04), cta: "pill" }, LIGHTB, [[PF, 124, 700], ["Abril Fatface", 116, 400]], "title"),
    mkV("deep", { ...M("triptych", { pos: "top" }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(230, 104, 1), cta: "pill" }, BLOCK, [["Anton", 170], ["Oswald", 160, 700]], "title"),
    mkV("linen", { ...M("triptych", { pat: "linen" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(120, 62, 1.04, 800), cta: "pill" }, CALM, [["Bricolage Grotesque", 120, 800], ["Manrope", 114, 800]], "title"),
    mkV("clay", { ...M("triptych", { pos: "top" }), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(126, 64, 1.04, 800), cta: "pill" }, BLOCK2, [[PF, 122, 800], ["DM Serif Display", 126, 400]], "title"),
  ],
  // 14. Окно с переплётом: фото за рамой, заголовок под подоконником.
  pn: [
    mkV("white", { ...M("pane", { inv: true }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(126, 64, 1.04), cta: "pill" }, [["#DDE5D0", "#1F2A1F", "#3F6B45"], ["#E8CFC6", "#3A1F1B", "#A4473A"], ["#D5E3EC", "#16263A", "#2F5D8A"]], [[PF, 122, 700], ["Abril Fatface", 114, 400]], "title"),
    mkV("black", { ...M("pane"), big: BIG, fonts: { title: LG, sans: SANS }, title: up(220, 100, 1), cta: "pill" }, [["#FAF4E8", "#1B1B1B", "#C8452B"], ["#FAF4E8", "#1B1B1B", "#1F4E3D"], ["#FAF4E8", "#1B1B1B", "#1F3FD6"]], [["Anton", 160], ["Oswald", 160, 700]], "title"),
    mkV("deep", { ...M("pane", { inv: true, pos: "top" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(118, 60, 1.04, 800), cta: "pill" }, BLOCK, [["Bricolage Grotesque", 118, 800], ["Manrope", 112, 800]], "title"),
    mkV("clay", { ...M("pane", { inv: true }), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(124, 62, 1.04, 800), cta: "pill" }, BLOCK2, [[PF, 120, 800], ["Prata", 104, 400]], "title"),
  ],
  // 15. Бирка на шнурке поверх фото.
  tg: [
    mkV("kraft", { ...M("tag"), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(124, 62, 1.04), cta: "pill" }, [["#E2C79E", "#2A1B10", "#A4472A"], ["#D9CBB3", "#16301F", "#1F4E3D"], ["#EAD8C6", "#2A1428", "#7A2E6E"]], [[PF, 120, 700], ["Abril Fatface", 112, 400]], "title"),
    mkV("cream", { ...M("tag", { flip: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(210, 100, 1), cta: "pill" }, [["#FBF7EC", "#1B1B1B", "#C8452B"], ["#FBF7EC", "#1B1B1B", "#0E7C66"], ["#FBF7EC", "#1B1B1B", "#1F3FD6"]], [["Anton", 156], ["Oswald", 156, 700]], "title"),
    mkV("green", { ...M("tag"), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(120, 62, 1.04, 800), cta: "pill" }, BLOCK, [[PF, 116, 800], ["DM Serif Display", 122, 400]], "title"),
    mkV("mono", { ...M("tag", { flip: true }), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(84, 46, 1.1, 700), cta: "pill" }, [["#FBF7EC", "#1B1B1B", "#A4473A"], ["#F1E3B8", "#2A2108", "#8A4B2D"], ["#DDE5D0", "#1F2A1F", "#3F6B45"]], [["JetBrains Mono", 84, 800], ["Jost", 112, 800]], "title"),
    mkV("clay", { ...M("tag"), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(112, 58, 1.04, 800), cta: "pill" }, BLOCK2, [["Bricolage Grotesque", 112, 800], ["Manrope", 106, 800]], "title"),
  ],
  // 16. Почтовая марка на конверте авиапочты.
  sp: [
    mkV("airmail", { ...M("stamp"), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(124, 62, 1.04), cta: "pill" }, [["#FBF7EC", "#16263A", "#C8321F", { accent2: "#23406B" }], ["#FBF7EC", "#1F2A1F", "#A4472A", { accent2: "#1F4E3D" }], ["#FBF7EC", "#2A1428", "#C8452B", { accent2: "#7A2E6E" }]], [[PF, 120, 700], ["Abril Fatface", 112, 400]], "title"),
    mkV("caps", { ...M("stamp", { pos: "top", flip: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(210, 100, 1), cta: "pill" }, [["#FFFFFF", "#1B1B1B", "#C8321F", { accent2: "#1F3FD6" }], ["#FFFFFF", "#1B1B1B", "#0E7C66", { accent2: "#E0A419" }], ["#FFFFFF", "#1B1B1B", "#A4472A", { accent2: "#3B2A20" }]], [["Anton", 156], ["Oswald", 156, 700]], "title"),
    mkV("mono", { ...M("stamp"), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(84, 46, 1.1, 700), cta: "pill" }, [["#F1E3B8", "#2A2108", "#A4472A", { accent2: "#3B2A20" }], ["#E9DFCF", "#2A211B", "#23406B", { accent2: "#A4473A" }], ["#DDE5D0", "#1F2A1F", "#1F4E3D", { accent2: "#A4552D" }]], [["JetBrains Mono", 84, 800], ["Jost", 112, 800]], "title"),
    mkV("soft", { ...M("stamp", { pos: "top" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(114, 60, 1.04, 800), cta: "pill" }, [["#F6D9CF", "#3A1F1B", "#C8452B", { accent2: "#FFFFFF" }], ["#BFE9E6", "#0B2A33", "#0B6B73", { accent2: "#FFFFFF" }], ["#E1D9F2", "#2B2440", "#5B3FA6", { accent2: "#FFFFFF" }]], [["Bricolage Grotesque", 114, 800], ["Manrope", 108, 800]], "title"),
  ],
  // 17. Плёнка: три кадра на ленте с перфорацией.
  fm: [
    mkV("kraft", { ...M("film", { pat: "paper" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(116, 60, 1.04), cta: "pill" }, [["#D9B88A", "#2A1B10", "#A4472A", { accent2: "#FFFFFF", soft: "#FFFDF8" }], ["#CBB79A", "#16301F", "#1F4E3D", { accent2: "#FFFFFF", soft: "#FFFDF8" }], ["#E8D5C0", "#2A1428", "#7A2E6E", { accent2: "#FFFFFF", soft: "#FFFDF8" }]], [[PF, 112, 700], ["Abril Fatface", 106, 400]], "title"),
    mkV("cream", { ...M("film", { pat: "solid", pos: "top", flip: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(200, 96, 1), cta: "pill" }, CREAM, [["Anton", 150], ["Oswald", 150, 700]], "title"),
    mkV("linen", { ...M("film", { pat: "linen", flip: true }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(108, 56, 1.04, 800), cta: "pill" }, CALM, [["Bricolage Grotesque", 108, 800], ["Manrope", 104, 800]], "title"),
    mkV("mono", { ...M("film", { pat: "grid", pos: "top" }), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(78, 44, 1.1, 700), cta: "pill" }, CREAM, [["JetBrains Mono", 78, 800], ["Jost", 106, 800]], "title"),
  ],
  // 18. Огромная цифра с фото внутри.
  nf: [
    mkV("cream", { ...M("numfill"), big: BIGF, fonts: { title: "Abril Fatface", sans: SANS }, title: tc(116, 60, 1.04), cta: "pill" }, LIGHTB, [["Anton", 150], ["Archivo Black", 100, 400]], "title"),
    mkV("deep", { ...M("numfill"), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(150, 76, 1.02), cta: "pill" }, BLOCK, [[LG, 200], ["Archivo Black", 96, 400]], "title"),
    mkV("linen", { ...M("numfill", { pat: "linen" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(110, 58, 1.04, 900), cta: "pill" }, [["#DDE5D0", "#1F2A1F", "#3F6B45", { accent2: "#B9C9A8" }], ["#E9DFCF", "#2A211B", "#8A4B2D", { accent2: "#CDBFA5" }], ["#D5E3EC", "#16263A", "#2F5D8A", { accent2: "#A9C6DE" }]], [["Bricolage Grotesque", 110, 800], ["Archivo Black", 98, 400]], "title"),
    mkV("pop", { ...M("numfill"), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(100, 54, 1.04), cta: "pill" }, [["#F2C230", "#1B1B1B", "#C8321F"], ["#BFE9E6", "#0B2A33", "#0B6B73"], ["#F6D9CF", "#3A1F1B", "#C8452B"]], [["Unbounded", 84, 800], ["Anton", 150]], "title"),
  ],
};

const GROUP_NAME: Record<string, string> = {
  st: "Буквы-наклейки", tp: "Строки на лентах", au: "Свечение у края", fr: "Узорная рамка", tk: "Блок и бегущая строка", co: "Карточка от угла",
  be: "Бенто-коллаж", du: "Два фото лесенкой", bo: "Доска из карточек", ga: "Галерея в рамах", ch: "Карточка-выкраска", mo: "Мудборд",
  tr: "Ширма из трёх створок", pn: "Окно с переплётом", tg: "Бирка на шнурке", sp: "Почтовая марка", fm: "Плёнка", nf: "Цифра с фото",
};
/** Приставка id стилей этой пачки (после `zxi:`). */
export const DECOR_MOD27_PREFIX = "m27-";
export const DECOR_MOD27_STYLES: Array<{ id: string; name: string; studio: StudioSpec; palettes: CanvasPalette[] }> = Object.entries(VARIANTS).flatMap(([group, list]) =>
  list.map((v) => ({ id: `${DECOR_MOD27_PREFIX}${group}-${v.id}`, name: `${GROUP_NAME[group] ?? group}, ${v.id}`, studio: v.spec, palettes: v.pals.map((p) => ({ ...p, id: `i27-${group}-${p.id.slice(4)}`, name: `decor ${group} ${p.name}` })) })));
/** Тематический набор декора для шаблона пачки: коллажи — всё на 2+ фото; крупный текст — наклейки и свечение; остальное — «стекло и таблички». */
export function decorMod27Group(studio: StudioSpec, photos: number): "glass" | "type" | "collage" {
  return photos > 1 ? "collage" : studio.mod?.kind === "sticker" || studio.mod?.kind === "aura" ? "type" : "glass";
}
