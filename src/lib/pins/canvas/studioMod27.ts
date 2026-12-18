/**
 * Пачка «2027» (круг 18, 18.12.2026), женские темы: раскладка mod — буквы-наклейки, строки на бумажных лентах, цветное свечение,
 * узорные рамки (шотландка, шахматка, клетка, горох, полосы), блок с бегущей строкой, карточка от угла, бенто-коллажи на 2/3/4/6 фото,
 * два фото лесенкой, доски из фото-карточек, доска и наклейка с вырезанной фигурой. Цвета по Pinterest Predicts 2027 (Royalberry,
 * Plaidstruck, Moss Boss), Pinterest Palette (хурма, васаби, нефрит), Pantone Aqua Splash, WGSN (Luminous Blue, Energy Orange, Pop Pink).
 * У каждого шаблона 3 палитры и 3 шрифта, меняются по seed. Владелец утвердил 18.12.2026; «хромовые» буквы он отклонил — не возвращать.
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
    pals: pals.map((x, i) => ({ id: `m27-${id}-${i + 1}`, name: `${id} ${i + 1}`, bg: x[0], fg: x[1], accent: x[2], soft: x[0], ...(x[3] || {}), onAccent: onAcc(x[2], x[3]?.onAccent) })),
    spec: { ...spec, rotate: true, fontPool: alts.map(([fam, max, w, sq, scr]) => ({ fonts: { ...spec.fonts, title: fam, ...(scr ? { script: scr } : {}) }, title: { ...spec.title, max, min: Math.round(max * 0.5), weight: w ?? spec.title.weight }, ...(sq ? { squeeze: sq } : {}) })) },
  };
};
type Mod = NonNullable<StudioSpec["mod"]>;
const M = (kind: Mod["kind"], extra: Omit<Mod, "kind"> = {}) => ({ layout: "mod" as const, mod: { kind, ...extra } });
const BIG = { mode: "full" as const, accent: "year" as const, numberHero: true, inlineNumber: true };
const BIGF = { mode: "full" as const, accent: "focus" as const, numberHero: true, inlineNumber: true };
const BK = { onAccent: "#141414" };
const PLAID: Pl[] = [["#0F766E", "#12312E", "#F4D03F", { accent2: "#0A4F4A", soft: "#FFFDF5" }], ["#B3123F", "#3A0F1C", "#FFD9A0", { accent2: "#5B1A6E", soft: "#FFF8F2" }], ["#1F3FD6", "#0F1B33", "#FFD91A", { accent2: "#0F1B6B", soft: "#FFFFFF" }]];
const NEON: Pl[] = [["#FFE94A", "#141414", "#FF2E93", { accent2: "#19B37A", soft: "#FFFFFF" }], ["#C6FF3D", "#141414", "#FF4FA3", { accent2: "#2D5BFF", soft: "#FFFFFF" }], ["#FFC2D9", "#2A0A14", "#5B1A6E", { accent2: "#E5342A", soft: "#FFFFFF" }]];
const GRIDP: Pl[] = [["#FFFDF5", "#14213D", "#E5342A", { accent2: "#9CC4F2", soft: "#FFFFFF" }], ["#FFFDF5", "#14213D", "#2D5BFF", { accent2: "#F4B8CC", soft: "#FFFFFF" }], ["#FFFDF5", "#14213D", "#FF2E93", { accent2: "#B9DDB0", soft: "#FFFFFF" }]];
const PASTEL: Pl[] = [["#FFE3EE", "#3A0F1C", "#C1121F", { accent2: "#FFC2D9", soft: "#FFFFFF" }], ["#E7F3FF", "#0F1B33", "#1F3FD6", { accent2: "#CFE5FF", soft: "#FFFFFF" }], ["#FFF6CC", "#2A1B00", "#E5342A", { accent2: "#FFE98A", soft: "#FFFFFF" }]];
const DOTS: Pl[] = [["#FF8FC4", "#3A0F1C", "#C1121F", { accent2: "#FFFFFF", soft: "#FFFFFF" }], ["#85CED1", "#0B2A33", "#0B4F6C", { accent2: "#FFFFFF", soft: "#FFFFFF" }], ["#FFD23F", "#2A1B00", "#E5342A", { accent2: "#FFFFFF", soft: "#FFFFFF" }]];
const STRIPE: Pl[] = [["#FFFFFF", "#2A0A14", "#C1121F", { accent2: "#F4B8CC", soft: "#FFFFFF" }], ["#FFFFFF", "#0F1B33", "#1F3FD6", { accent2: "#BFE3FF", soft: "#FFFFFF" }], ["#FFFFFF", "#14261A", "#1F6B3A", { accent2: "#CFE8B8", soft: "#FFFFFF" }]];
const AURAL: Pl[] = [["#FFF1F6", "#3A1626", "#FF2E93", { accent2: "#FFB347", soft: "#FFFFFF" }], ["#EEF7FF", "#16233F", "#2D5BFF", { accent2: "#C9B8FF", soft: "#FFFFFF" }], ["#F4FBE8", "#1F2A1F", "#0E7C66", { accent2: "#D7F26B", soft: "#FFFFFF" }]];
const KRAFT: Pl[] = [["#D9B88A", "#2A1B10", "#C1121F", { accent2: "#FFFFFF", soft: "#FFFDF8" }], ["#E8D5C0", "#2B2440", "#5B1A6E", { accent2: "#7A5AC8", soft: "#FFFDF8" }], ["#CBB79A", "#16301F", "#1F4E3D", { accent2: "#FFFFFF", soft: "#FFFDF8" }]];

const VARIANTS: Record<string, V[]> = {
  // 1. Буквы-наклейки с толстой каймой по фото.
  st: [
    mkV("pop", { ...M("sticker"), big: BIG, fonts: { title: "Poppins", sans: SANS }, title: tc(150, 76, 1.04, 900), cta: "pill" }, [["#FFFFFF", "#FF2E93", "#141414"], ["#FFFFFF", "#2D5BFF", "#141414"], ["#FFFFFF", "#E5342A", "#141414"]], [["Bricolage Grotesque", 150, 800], ["Rubik One", 126, 400]], "title"),
    mkV("caps", { ...M("sticker", { flip: true }), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(190, 90, 1.08), cta: "pill" }, [["#FFFFFF", "#141414", "#E5342A"], ["#FFFFFF", "#141414", "#2D5BFF"], ["#FFFFFF", "#141414", "#D61F69"]], [[LG, 250], ["Big Shoulders Display", 200, 800]], "title"),
    mkV("berry", { ...M("sticker", { inv: true }), big: BIG, fonts: { title: "Baloo 2", sans: SANS }, title: tc(150, 76, 1.02, 800), cta: "pill" }, [["#FFFFFF", "#5B1A6E", "#FF8FC4"], ["#FFFFFF", "#C1121F", "#FFE14A"], ["#FFFFFF", "#0F5C4E", "#C6FF3D"]], [["M PLUS Rounded 1c", 140, 800], ["Kanit", 150, 800]], "title"),
    mkV("black", { ...M("sticker", { inv: true, flip: true }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(136, 70, 1.08), cta: "pill" }, [["#FFFFFF", "#141414", "#FFD91A", BK], ["#FFFFFF", "#141414", "#FF8FC4", BK], ["#FFFFFF", "#141414", "#85CED1", BK]], [["Unbounded", 108, 800], ["Dela Gothic One", 116, 400]], "title"),
    mkV("hand", { ...M("sticker"), big: BIG, fonts: { title: "Shantell Sans", sans: SANS }, title: tc(150, 76, 1.04, 800), cta: "pill" }, [["#FFFFFF", "#1F3FD6", "#E5342A"], ["#FFFFFF", "#0E7C66", "#FF2E93"], ["#FFFFFF", "#7A1F8A", "#FF6B2C"]], [["Caveat Brush", 190, 400], ["Pangolin", 150, 400]], "title"),
    mkV("serif", { ...M("sticker", { flip: true }), big: BIG, fonts: { title: "Abril Fatface", sans: SANS }, title: tc(150, 76, 1.04), cta: "pill" }, [["#FFFFFF", "#C1121F", "#141414"], ["#FFFFFF", "#5B1A6E", "#D7263D"], ["#FFFFFF", "#1F4E3D", "#B5651D"]], [["DM Serif Display", 150, 400], ["Yeseva One", 130, 400]], "title"),
  ],
  // 3. Строки на бумажных лентах.
  tp: [
    mkV("mono", { ...M("tape"), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(96, 52, 1, 700), cta: "pill" }, [["#FFF8E7", "#1B1B1B", "#E5342A"], ["#FFF8E7", "#1B1B1B", "#2D5BFF"], ["#FFF8E7", "#1B1B1B", "#0E7C66"]], [["JetBrains Mono", 96, 800], ["Roboto Mono", 96, 700]], "title"),
    mkV("bold", { ...M("tape"), big: BIG, fonts: { title: "Poppins", sans: SANS }, title: tc(112, 58, 1, 800), cta: "pill" }, [["#FFFFFF", "#141414", "#FFD91A", BK], ["#FFFFFF", "#141414", "#FF4FA3"], ["#FFFFFF", "#141414", "#C6FF3D", BK]], [["Bricolage Grotesque", 112, 800], ["Manrope", 106, 800]], "title"),
    mkV("night", { ...M("tape", { inv: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(190, 96, 1), cta: "pill" }, [["#141414", "#FFFFFF", "#FF2E93"], ["#141414", "#FFFFFF", "#2D5BFF"], ["#141414", "#FFFFFF", "#E5342A"]], [["Anton", 150], ["Oswald", 150, 700]], "title"),
    mkV("serif", { ...M("tape", { align: "left" }), big: BIG, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(120, 62, 1), cta: "pill" }, [["#FFFDF8", "#2A211B", "#C1121F"], ["#FFFDF8", "#2A211B", "#5B1A6E"], ["#FFFDF8", "#2A211B", "#1F4E3D"]], [[PF, 116, 700], ["Abril Fatface", 110, 400]], "title"),
    mkV("kraft", { ...M("tape", { align: "left" }), big: BIG, fonts: { title: "Shantell Sans", sans: SANS }, title: tc(110, 58, 1, 800), cta: "pill" }, [["#D9B88A", "#2A1B10", "#FFFFFF", { onAccent: "#2A1B10" }], ["#F3C6D3", "#3A1626", "#FFFFFF", { onAccent: "#3A1626" }], ["#BFD8C2", "#16301F", "#FFFFFF", { onAccent: "#16301F" }]], [["Pangolin", 110, 400], ["Balsamiq Sans", 106, 700]], "title"),
  ],
  // 4. Яркое свечение у края фото.
  au: [
    mkV("berry", { ...M("aura"), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(130, 66, 1.06, 800), cta: "pill" }, [["#3B0F4F", "#FFFFFF", "#FF2E63", { accent2: "#FF9A3D", onAccent: "#141414" }], ["#0B2A6B", "#FFFFFF", "#2DD4FF", { accent2: "#B388FF", onAccent: "#141414" }], ["#06402B", "#FFFFFF", "#C6FF3D", { accent2: "#2DD4BF", onAccent: "#141414" }]], [["Bricolage Grotesque", 130, 800], ["Manrope", 124, 800]], "title"),
    mkV("sunset", { ...M("aura"), big: BIG, fonts: { title: LG, sans: SANS }, title: up(230, 110, 1), cta: "pill" }, [["#B3123F", "#FFFFFF", "#FF7A1A", { accent2: "#FFD23F", onAccent: "#141414" }], ["#5B1A8B", "#FFFFFF", "#FF4FA3", { accent2: "#FFB347", onAccent: "#141414" }], ["#0F5C8A", "#FFFFFF", "#19D3C5", { accent2: "#C6FF3D", onAccent: "#141414" }]], [["Anton", 170], ["Big Shoulders Display", 190, 900]], "title"),
    mkV("serif", { ...M("aura", { flip: true }), big: { ...BIGF, italicAccent: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(130, 66, 1.06, 700), cta: "pill" }, [["#2A0A2E", "#FFFFFF", "#C2185B", { accent2: "#7A5AC8", onAccent: "#141414" }], ["#0F1B33", "#FFFFFF", "#2D5BFF", { accent2: "#19D3C5", onAccent: "#141414" }], ["#3A1005", "#FFFFFF", "#FF5C34", { accent2: "#FFB347", onAccent: "#141414" }]], [["DM Serif Display", 130, 400], ["Bodoni Moda", 124, 800]], "title"),
    mkV("light", { ...M("aura"), big: BIGF, fonts: { title: "Bricolage Grotesque", sans: SANS }, title: tc(130, 66, 1.06, 800), cta: "pill" }, [["#FFF1F6", "#3A1626", "#FF8FC4", { accent2: "#FFB347" }], ["#EEF7FF", "#16233F", "#9CC4F2", { accent2: "#C9B8FF" }], ["#F4FBE8", "#1F2A1F", "#D7F26B", { accent2: "#9BE3C1" }]], [["Space Grotesk", 124, 700], ["Poppins", 124, 800]], "title"),
    mkV("neon", { ...M("aura", { flip: true }), big: BIG, fonts: { title: "Unbounded", sans: SANS }, title: up(96, 50, 1.12, 800), cta: "pill" }, [["#101014", "#FFFFFF", "#FF2E93", { accent2: "#2D5BFF", onAccent: "#141414" }], ["#101014", "#FFFFFF", "#C6FF3D", { accent2: "#19D3C5", onAccent: "#141414" }], ["#101014", "#FFFFFF", "#FF6B2C", { accent2: "#B388FF", onAccent: "#141414" }]], [["Dela Gothic One", 96, 400], ["Archivo Black", 110, 400]], "title"),
  ],
  // 5. Узорная рамка и карточка с заголовком.
  fr: [
    mkV("plaid", { ...M("frame", { pat: "plaid" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(120, 60, 1.06), cta: "pill" }, PLAID, [[PF, 116, 700], ["Yeseva One", 106, 400]], "title"),
    mkV("neon", { ...M("frame", { pat: "plaid" }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(108, 56, 1.06), cta: "pill" }, NEON, [["Anton", 150], ["Bricolage Grotesque", 118, 800]], "title"),
    mkV("checker", { ...M("frame", { pat: "checker" }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(220, 100, 1), cta: "pill" }, [["#FFFFFF", "#141414", "#E5342A", { accent2: "#141414", soft: "#FFFFFF" }], ["#FFE3EE", "#2A0A14", "#C1121F", { accent2: "#FF4FA3", soft: "#FFFFFF" }], ["#E7F3FF", "#0F1B33", "#E5342A", { accent2: "#2D5BFF", soft: "#FFFFFF" }]], [["Anton", 160], ["Oswald", 150, 700]], "title"),
    mkV("grid", { ...M("frame", { pat: "grid", pos: "top" }), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(86, 48, 1.1, 700), cta: "pill" }, GRIDP, [["JetBrains Mono", 86, 800], ["Space Grotesk", 108, 700]], "title"),
    mkV("dots", { ...M("frame", { pat: "dots" }), big: BIGF, fonts: { title: "Baloo 2", sans: SANS }, title: tc(124, 62, 1.02, 800), cta: "pill" }, DOTS, [["Poppins", 116, 800], ["Kanit", 120, 800]], "title"),
    mkV("stripes", { ...M("frame", { pat: "stripes", pos: "top" }), big: BIGF, fonts: { title: "Abril Fatface", sans: SANS }, title: tc(124, 62, 1.04), cta: "pill" }, STRIPE, [["Bodoni Moda", 120, 800], ["DM Serif Display", 124, 400]], "title"),
  ],
  // 6. Цветной блок и косая бегущая строка.
  tk: [
    mkV("night", { ...M("ticker"), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(200, 96, 1.02), cta: "pill" }, [["#141414", "#FFFFFF", "#FFD91A", BK], ["#141414", "#FFFFFF", "#FF4FA3", BK], ["#141414", "#FFFFFF", "#C6FF3D", BK]], [[LG, 260], ["Big Shoulders Display", 200, 900]], "title"),
    mkV("white", { ...M("ticker", { flip: true }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(126, 64, 1.04, 800), cta: "pill" }, [["#FFFFFF", "#141414", "#E5342A"], ["#FFFFFF", "#141414", "#2D5BFF"], ["#FFFFFF", "#141414", "#0E7C66"]], [["Bricolage Grotesque", 126, 800], ["Manrope", 120, 800]], "title"),
    mkV("berry", { ...M("ticker", { pos: "top" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(128, 64, 1.04), cta: "pill" }, [["#5B1A6E", "#FFFFFF", "#FF5C34", BK], ["#0B4F6C", "#FFFFFF", "#F4D03F", BK], ["#B3123F", "#FFFFFF", "#FFD9A0", BK]], [["Abril Fatface", 120, 400], [PF, 124, 700]], "title"),
    mkV("acid", { ...M("ticker"), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(120, 60, 1.04), cta: "pill" }, [["#E9F056", "#1B1B1B", "#141414"], ["#FF5C34", "#141414", "#141414"], ["#85CED1", "#0B2A33", "#0B2A33"]], [["Unbounded", 98, 800], ["Rubik One", 114, 400]], "title"),
    mkV("blush", { ...M("ticker", { flip: true }), big: BIG, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(118, 60, 1.06, 800), cta: "pill" }, [["#FFF1F6", "#3A1626", "#FF2E93"], ["#EEF7FF", "#16233F", "#2D5BFF"], ["#F6F1E7", "#2A211B", "#B5651D"]], [[PF, 118, 800], ["Abril Fatface", 108, 400]], "title"),
  ],
  // 7. Карточка от угла и наклейка-звезда.
  co: [
    mkV("white", { ...M("corner"), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(140, 70, 1.04, 800), cta: "pill" }, [["#FFFFFF", "#141414", "#E5342A"], ["#FFFFFF", "#141414", "#2D5BFF"], ["#FFFFFF", "#141414", "#FF2E93"]], [["Bricolage Grotesque", 140, 800], ["Manrope", 134, 800]], "title"),
    mkV("night", { ...M("corner", { flip: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(240, 110, 1), cta: "pill" }, [["#141414", "#FFFFFF", "#FFD91A", BK], ["#141414", "#FFFFFF", "#C6FF3D", BK], ["#141414", "#FFFFFF", "#FF8FC4", BK]], [["Anton", 190], ["Oswald", 190, 700]], "title"),
    mkV("cream", { ...M("corner"), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(150, 74, 1.04), cta: "pill" }, [["#FFF8E7", "#2A211B", "#C1121F"], ["#F1ECF9", "#2B2440", "#7A5AC8"], ["#EEF3EA", "#1F2A1F", "#1F6B3A"]], [[PF, 144, 700], ["Yeseva One", 132, 400]], "title"),
    mkV("pop", { ...M("corner", { flip: true }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(136, 68, 1.04), cta: "pill" }, [["#FF2E93", "#FFFFFF", "#141414"], ["#2D5BFF", "#FFFFFF", "#FFD91A", BK], ["#0E7C66", "#FFFFFF", "#FFD9E6", BK]], [["Unbounded", 112, 800], ["Dela Gothic One", 122, 400]], "title"),
    mkV("royal", { ...M("corner"), big: BIGF, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(150, 74, 1.04, 800), cta: "pill" }, [["#5B1A6E", "#FFFFFF", "#FF5C34", BK], ["#3A1005", "#FFF1E6", "#FFB347", BK], ["#0F1B33", "#FFFFFF", "#19D3C5", BK]], [["Abril Fatface", 140, 400], ["DM Serif Display", 150, 400]], "title"),
  ],
  // 8. Бенто-коллажи на 2, 3, 4 и 6 фото.
  be: [
    mkV("four-top", { ...M("bento", { n: 4 }), big: BIG, fonts: { title: "Poppins", sans: SANS }, title: tc(110, 58, 1.04, 800), cta: "pill" }, [["#FFF8E7", "#141414", "#E5342A", { accent2: "#FFE14A" }], ["#EEF7FF", "#141414", "#2D5BFF", { accent2: "#FFD91A" }], ["#F4FBE8", "#141414", "#0E7C66", { accent2: "#FFD9E6" }]], [["Bricolage Grotesque", 110, 800], ["Manrope", 106, 800]], "title"),
    mkV("four-mid", { ...M("bento", { n: 4, pos: "mid" }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(190, 96, 1), cta: "pill" }, [["#141414", "#FFFFFF", "#FF2E93", { accent2: "#FFE14A" }], ["#141414", "#FFFFFF", "#C6FF3D", { accent2: "#141414", onAccent: "#141414" }], ["#141414", "#FFFFFF", "#FF6B2C", { accent2: "#141414", onAccent: "#141414" }]], [["Anton", 150], ["Oswald", 150, 700]], "title"),
    mkV("four-bottom", { ...M("bento", { n: 4, pos: "bottom" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(118, 60, 1.04), cta: "pill" }, [["#F3C6D3", "#2A0A14", "#5B1A6E", { accent2: "#FFB3D1" }], ["#BFE3FF", "#0F1B33", "#0F1B33", { accent2: "#7DD3FC" }], ["#D9E8C5", "#16301F", "#1F4E3D", { accent2: "#E9F056" }]], [[PF, 112, 700], ["Abril Fatface", 108, 400]], "title"),
    mkV("three-top", { ...M("bento", { n: 3 }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(108, 56, 1.04), cta: "pill" }, [["#FFFFFF", "#E5342A", "#141414", { accent2: "#FFD91A" }], ["#FFFFFF", "#FF2E93", "#141414", { accent2: "#FF8FC4" }], ["#FFFFFF", "#0E7C66", "#141414", { accent2: "#C6FF3D" }]], [["Unbounded", 90, 800], ["Rubik One", 104, 400]], "title"),
    mkV("three-bottom", { ...M("bento", { n: 3, pos: "bottom", flip: true }), big: BIGF, fonts: { title: "Bricolage Grotesque", sans: SANS }, title: tc(116, 60, 1.04, 800), cta: "pill" }, [["#5B1A6E", "#FFFFFF", "#FF5C34", { accent2: "#FFE8D9", onAccent: "#141414" }], ["#0B4F6C", "#FFFFFF", "#F4D03F", { accent2: "#0B2A33", onAccent: "#141414" }], ["#2F4F2F", "#FFFFFF", "#E9F056", { accent2: "#1F2A1F", onAccent: "#141414" }]], [["Poppins", 110, 800], ["Kanit", 116, 800]], "title"),
    mkV("three-mid", { ...M("bento", { n: 3, pos: "mid" }), big: { ...BIGF, italicAccent: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(118, 60, 1.04, 700), cta: "pill" }, [["#FFF1F6", "#3A1626", "#FF2E93", { accent2: "#FFE14A" }], ["#F6F1E7", "#2A211B", "#B5651D", { accent2: "#FFFFFF" }], ["#EEF3EA", "#1F2A1F", "#3F7A4A", { accent2: "#FFFFFF" }]], [["DM Serif Display", 118, 400], ["Lora", 110, 600]], "title"),
    mkV("six-top", { ...M("bento", { n: 6 }), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(170, 86, 1.02), cta: "pill" }, [["#FFFFFF", "#141414", "#2D5BFF", { accent2: "#FFD91A" }], ["#FFFFFF", "#141414", "#E5342A", { accent2: "#FFE14A" }], ["#FFFFFF", "#141414", "#0E7C66", { accent2: "#FFD9E6" }]], [[LG, 220], ["Big Shoulders Display", 170, 900]], "title"),
    mkV("six-mid", { ...M("bento", { n: 6, pos: "mid" }), big: BIG, fonts: { title: "Poppins", sans: SANS }, title: tc(100, 54, 1.04, 800), cta: "pill" }, [["#FFF8E7", "#E5342A", "#141414", { accent2: "#FFD91A" }], ["#1B1B1B", "#FFD91A", "#FFFFFF", { accent2: "#E5342A", onAccent: "#141414" }], ["#F1ECF9", "#2B2440", "#7A5AC8", { accent2: "#FFE14A" }]], [["Bricolage Grotesque", 100, 800], ["Manrope", 96, 800]], "title"),
    mkV("two-top", { ...M("bento", { n: 2 }), big: BIG, fonts: { title: "Unbounded", sans: SANS }, title: up(92, 50, 1.1, 800), cta: "pill" }, [["#85CED1", "#FFFFFF", "#0B2A33", { accent2: "#F4D03F" }], ["#FF8FC4", "#FFFFFF", "#3A0F1C", { accent2: "#FFE14A" }], ["#E9F056", "#FFFFFF", "#141414", { accent2: "#FF4FA3" }]], [["Dela Gothic One", 96, 400], ["Archivo Black", 108, 400]], "title"),
  ],
  // 9. Два фото лесенкой.
  du: [
    mkV("white", { ...M("duo"), big: BIG, fonts: { title: LG, sans: SANS }, title: up(220, 100, 1), cta: "pill" }, [["#FFFFFF", "#141414", "#E5342A"], ["#FFFFFF", "#141414", "#2D5BFF"], ["#FFFFFF", "#141414", "#FF2E93"]], [["Anton", 160], ["Oswald", 150, 700]], "title"),
    mkV("grid", { ...M("duo", { pat: "grid", flip: true }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(116, 60, 1.04, 800), cta: "pill" }, GRIDP, [["Bricolage Grotesque", 116, 800], ["Manrope", 110, 800]], "title"),
    mkV("checker", { ...M("duo", { pat: "checker", pos: "top" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(120, 60, 1.04), cta: "pill" }, PASTEL, [[PF, 116, 700], ["Abril Fatface", 110, 400]], "title"),
    mkV("night", { ...M("duo", { pos: "top" }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(112, 58, 1.04), cta: "pill" }, [["#141414", "#FFFFFF", "#FFD91A", BK], ["#3B0F4F", "#FFFFFF", "#FF8FC4", BK], ["#0F1B33", "#FFFFFF", "#19D3C5", BK]], [["Unbounded", 92, 800], ["Dela Gothic One", 100, 400]], "title"),
  ],
  // 10. Доски из фото-карточек на разных фонах.
  bo: [
    mkV("grid4", { ...M("board", { n: 4, pat: "grid" }), big: BIGF, fonts: { title: "Shantell Sans", sans: SANS }, title: tc(108, 56, 1.04, 800), cta: "pill" }, GRIDP, [["Poppins", 104, 800], ["Bricolage Grotesque", 108, 800]], "title"),
    mkV("kraft4", { ...M("board", { n: 4, pat: "paper", pos: "top" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(116, 60, 1.04), cta: "pill" }, KRAFT, [[PF, 112, 700], ["Abril Fatface", 106, 400]], "title"),
    mkV("plaid4", { ...M("board", { n: 4, pat: "plaid", pos: "bottom" }), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(170, 86, 1.02), cta: "pill" }, PLAID, [[LG, 220], ["Oswald", 150, 700]], "title"),
    mkV("dots6", { ...M("board", { n: 6, pat: "dots" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(100, 54, 1.04, 800), cta: "pill" }, DOTS, [["Baloo 2", 106, 800], ["Kanit", 102, 800]], "title"),
    mkV("aura6", { ...M("board", { n: 6, pat: "aura", pos: "top" }), big: { ...BIGF, italicAccent: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(110, 58, 1.04, 700), cta: "pill" }, AURAL, [["DM Serif Display", 110, 400], ["Lora", 104, 600]], "title"),
    mkV("checker3", { ...M("board", { n: 3, pat: "checker" }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(200, 96, 1), cta: "pill" }, [["#FFFFFF", "#141414", "#FF2E93", { accent2: "#FFE3EE", soft: "#FFFFFF" }], ["#FFFFFF", "#141414", "#2D5BFF", { accent2: "#E3F0FF", soft: "#FFFFFF" }], ["#FFFFFF", "#141414", "#0E7C66", { accent2: "#EAF6D8", soft: "#FFFFFF" }]], [["Anton", 150], ["Big Shoulders Display", 180, 900]], "title"),
    mkV("night3", { ...M("board", { n: 3, pat: "grid", pos: "top" }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(108, 56, 1.04), cta: "pill" }, [["#1B1B1B", "#141414", "#FFD91A", { accent2: "#FFFFFF", soft: "#FFFDF5", onAccent: "#141414" }], ["#1B1B1B", "#141414", "#FF4FA3", { accent2: "#FFFFFF", soft: "#FFFDF5" }], ["#1B1B1B", "#141414", "#C6FF3D", { accent2: "#FFFFFF", soft: "#FFFDF5", onAccent: "#141414" }]], [["Unbounded", 90, 800], ["Rubik One", 104, 400]], "title"),
    mkV("stripes4", { ...M("board", { n: 4, pat: "stripes", flip: true }), big: BIGF, fonts: { title: "Abril Fatface", sans: SANS }, title: tc(112, 58, 1.04), cta: "pill" }, STRIPE, [["Bodoni Moda", 110, 800], ["DM Serif Display", 112, 400]], "title"),
    mkV("paper6", { ...M("board", { n: 6, pat: "paper", pos: "bottom" }), big: BIG, fonts: { title: "IBM Plex Mono", sans: SANS }, title: up(76, 44, 1.1, 700), cta: "pill" }, [["#F6F1E7", "#2A211B", "#B5651D", { accent2: "#D9B88A", soft: "#FFFFFF" }], ["#F1ECF9", "#2B2440", "#7A5AC8", { accent2: "#C9B8FF", soft: "#FFFFFF" }], ["#EEF3EA", "#1F2A1F", "#3F7A4A", { accent2: "#B9DDB0", soft: "#FFFFFF" }]], [["JetBrains Mono", 76, 800], ["Space Grotesk", 96, 700]], "title"),
  ],
  // 11. Доска с вырезанной фигурой и двумя карточками.
  cb: [
    mkV("wc-dots", { ...M("cutboard", { pat: "dots" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(104, 56, 1.04, 800), cta: "pill" }, PASTEL, [["Bricolage Grotesque", 104, 800], ["Manrope", 100, 800]], "title"),
    mkV("wc-grid", { ...M("cutboard", { pat: "grid", flip: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(190, 96, 1), cta: "pill" }, GRIDP, [["Anton", 150], ["Oswald", 150, 700]], "title"),
    mkV("wc-plaid", { ...M("cutboard", { pat: "plaid" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(110, 58, 1.04), cta: "pill" }, PLAID, [[PF, 106, 700], ["Abril Fatface", 102, 400]], "title"),
    mkV("wc-aura", { ...M("cutboard", { pat: "aura", flip: true }), big: BIGF, fonts: { title: "Bricolage Grotesque", sans: SANS }, title: tc(108, 56, 1.04, 800), cta: "pill" }, AURAL, [["Poppins", 104, 800], ["Space Grotesk", 104, 700]], "title"),
  ],
  // 12. Фигура-наклейка на узорном фоне.
  cs: [
    mkV("wc-checker", { ...M("cutsticker", { pat: "checker" }), big: BIGF, fonts: { title: "Poppins", sans: SANS }, title: tc(120, 60, 1.04, 800), cta: "pill" }, PASTEL, [["Bricolage Grotesque", 120, 800], ["Manrope", 114, 800]], "title"),
    mkV("wc-neon", { ...M("cutsticker", { pat: "plaid", flip: true }), big: BIG, fonts: { title: "Archivo Black", sans: SANS }, title: up(108, 56, 1.04), cta: "pill" }, NEON, [["Unbounded", 90, 800], ["Anton", 150]], "title"),
    mkV("wc-bright", { ...M("cutsticker", { pat: "solid", flip: true }), big: BIG, fonts: { title: LG, sans: SANS }, title: up(260, 120, 0.98), cta: "pill" }, [["#FF2E93", "#FFFFFF", "#FFE14A", BK], ["#2D5BFF", "#FFFFFF", "#FFD91A", BK], ["#E5342A", "#FFFFFF", "#FFE14A", BK]], [["Anton", 180], ["Big Shoulders Display", 210, 900]], "title"),
    mkV("wc-aura", { ...M("cutsticker", { pat: "aura" }), big: BIGF, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(130, 66, 1.04), cta: "pill" }, AURAL, [[PF, 124, 700], ["Abril Fatface", 118, 400]], "title"),
    mkV("wc-grid", { ...M("cutsticker", { pat: "grid" }), big: BIGF, fonts: { title: "Shantell Sans", sans: SANS }, title: tc(116, 60, 1.04, 800), cta: "pill" }, GRIDP, [["Poppins", 110, 800], ["Baloo 2", 116, 800]], "title"),
    mkV("wc-stripes", { ...M("cutsticker", { pat: "stripes", flip: true }), big: BIGF, fonts: { title: "Abril Fatface", sans: SANS }, title: tc(120, 60, 1.04), cta: "pill" }, STRIPE, [["Bodoni Moda", 116, 800], ["DM Serif Display", 120, 400]], "title"),
    mkV("wc-kraft", { ...M("cutsticker", { pat: "paper" }), big: BIG, fonts: { title: "Anton", sans: SANS }, title: up(190, 96, 1.02), cta: "pill" }, KRAFT, [[LG, 240], ["Oswald", 160, 700]], "title"),
  ],
};

const GROUP_NAME: Record<string, string> = {
  st: "Буквы-наклейки", tp: "Строки на лентах", au: "Свечение у края", fr: "Узорная рамка", tk: "Блок и бегущая строка", co: "Карточка от угла",
  be: "Бенто-коллаж", du: "Два фото лесенкой", bo: "Доска из карточек", cb: "Доска с фигурой", cs: "Фигура-наклейка",
};
/** Приставка id стилей этой пачки (после `zxw:`). */
export const MOD27_PREFIX = "m27-";
export const MOD27_STYLES: Array<{ id: string; name: string; studio: StudioSpec; palettes: CanvasPalette[] }> = Object.entries(VARIANTS).flatMap(([group, list]) =>
  list.map((v) => ({ id: `${MOD27_PREFIX}${group}-${v.id}`, name: `${GROUP_NAME[group] ?? group}, ${v.id}`, studio: v.spec, palettes: v.pals.map((p) => ({ ...p, id: `m27-${group}-${p.id.slice(4)}`, name: `${group} ${p.name}` })) })));
