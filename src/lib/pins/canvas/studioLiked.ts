/**
 * Canvas по образцам стилей, которые отметил владелец (11.12.2026): 14 семейств по 5 шаблонов, женские темы.
 * У каждого шаблона своя подборка: 3 палитры одного настроения и 3 шрифта одного характера;
 * меняются по seed (rotate + fontPool в studio.ts), а не подбираются под фото.
 * Семейства «Яркий поп» и «Мазок кисти» ставят фигуру без фона (canvas/cutout.ts); если фото не фигура в рост
 * или вырезка не прошла проверку — рисуются обычным фото сбоку на ровном поле.
 */
import type { CanvasPalette } from "./recipe";
import type { StudioSpec } from "./studio";

type V = { id: string; spec: StudioSpec; pals: CanvasPalette[] };
type Pl = [string, string, string, Partial<CanvasPalette>?];
type Fo = [string, number, number?, number?, string?]; // семейство, кегль, вес, сжатие, рукописный для акцента
const SANS = "Montserrat", PF = "Playfair Display";
const up = (max: number, min: number, leading = 1, weight = 400, tracking = 0) => ({ case: "upper" as const, weight, max, min, leading, tracking });
const side = (extra: object = {}) => ({ mode: "side" as const, solid: true, ...extra });
const tc = (max: number, min: number, leading = 1.08, weight = 700) => ({ case: "title" as const, weight, max, min, leading });
const lumOf = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Цвет текста на акценте: заданный, если читается, иначе белый или почти чёрный — что контрастнее. */
const onAcc = (accent: string, given?: string) => (given && ratio(given, accent) >= 3 ? given : ratio("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#141414");
const mkV = (id: string, spec: StudioSpec, pals: Pl[], alts: Fo[], _year?: "line" | "title"): V => ({
  id,
  pals: pals.map((x, i) => ({ id: `lk-${id}-${i + 1}`, name: `${id} ${i + 1}`, bg: x[0], fg: x[1], accent: x[2], soft: x[0], ...(x[3] || {}), onAccent: onAcc(x[2], x[3]?.onAccent) })),
  spec: { ...spec, rotate: true, fontPool: alts.map(([fam, max, w, sq, scr]) => ({ fonts: { ...spec.fonts, title: fam, ...(scr ? { script: scr } : {}) }, title: { ...spec.title, max, min: Math.round(max * 0.5), weight: w ?? spec.title.weight }, ...(sq ? { squeeze: sq } : {}) })) },
});

const VARIANTS: Record<string, V[]> = {
  // 1. Bold Pop Beauty — фигура без фона на ярком поле, огромная цифра, наклейка.
  pop: [
    mkV("hot-pink", { layout: "bigtype", big: side({ numberHero: true, accent: "year", sticker: "NEW" }), fonts: { title: "Anton", sans: SANS }, title: up(290, 120, 1.02), cta: "pill", ctaMode: "tab", number: "above" },
      [["#FFE3EE", "#2A0F1C", "#FF2E88", { accent2: "#FFD23F" }], ["#FFF0D6", "#2A1A0F", "#FF5A1F", { accent2: "#FF2E88" }], ["#F3E4FF", "#22103A", "#8A2BE2", { accent2: "#FFD23F" }]], [["League Gothic", 360], ["Bebas Neue", 340]]),
    mkV("cobalt-yellow", { layout: "bigtype", big: side({ numberHero: true, accent: "number", sticker: "TOP PICKS" }), fonts: { title: "League Gothic", sans: SANS }, title: up(360, 140, 0.98), cta: "pill", ctaMode: "tab", number: "above" },
      [["#1238B0", "#FFFFFF", "#FFD81A", { accent2: "#FF4D6D" }], ["#0F5C4D", "#FFFFFF", "#FFE14A", { accent2: "#FF7A59" }], ["#5B1FA6", "#FFFFFF", "#FFD84A", { accent2: "#3EE0C5" }]], [["Antonio", 280, 700], ["Fjalla One", 270]]),
    mkV("red-black", { layout: "bigtype", big: side({ numberHero: true, accent: "number", sticker: "HOT LIST" }), fonts: { title: "Anton", sans: SANS }, title: up(290, 120, 1.02), cta: "pill", ctaMode: "tab", number: "above" },
      [["#B3121B", "#FFFFFF", "#FFD9A0", { accent2: "#111111" }], ["#141414", "#FFFFFF", "#FF3B3B", { accent2: "#FF3B3B" }], ["#7A0F2B", "#FFFFFF", "#FFC2D1", { accent2: "#111111" }]], [["Oswald", 250, 700], ["Bebas Neue", 340]]),
    mkV("lemon-pop", { layout: "bigtype", big: side({ numberHero: true, accent: "year", sticker: "MUST SEE", flip: true }), fonts: { title: "League Gothic", sans: SANS }, title: up(360, 140, 0.98), cta: "pill", ctaMode: "tab", number: "above" },
      [["#FFE45C", "#151515", "#E0115F", { accent2: "#151515" }], ["#C8F169", "#14210F", "#E0115F", { accent2: "#14210F" }], ["#FFB8D2", "#1A1014", "#D0021B", { accent2: "#1A1014" }]], [["Anton", 290], ["Sofia Sans Extra Condensed", 350, 800]]),
    mkV("white-cutout", { layout: "bigtype", big: side({ numberHero: true, accent: "year", sticker: "NEW" }), fonts: { title: "Oswald", sans: SANS }, title: up(250, 110, 1.04, 700), cta: "pill", ctaMode: "tab", number: "above" },
      [["#FFFFFF", "#0E2A5C", "#E11D48", { accent2: "#E11D48" }], ["#FFFFFF", "#14342B", "#FF5A1F", { accent2: "#FF5A1F" }], ["#FFFFFF", "#3B0D4F", "#FF2E88", { accent2: "#FF2E88" }]], [["League Gothic", 360], ["Barlow Condensed", 300, 800]]),
  ],
  // 2. Peach Brushstroke Poster — фигура на мягком поле, мазки кисти за ней, антиква + рукописное слово.
  brushposter: [
    mkV("cream-peach", { layout: "bigtype", big: side({ numberHero: true, accent: "focus", italicAccent: true, orb: "brush" }), fonts: { title: "Playfair Display", sans: SANS, script: "Parisienne" }, title: tc(190, 90, 1.0, 700), cta: "text", ctaMode: "none", number: "above" },
      [["#FBF1E6", "#3A2A22", "#D9825B"], ["#F6EEE3", "#33302A", "#B8875A"], ["#FFF4EC", "#402A2A", "#E07A6B"]], [["Cormorant Garamond", 220, 700, undefined, "Great Vibes"], ["DM Serif Display", 190, 400, undefined, "Marck Script"]]),
    mkV("sage-peach", { layout: "bigtype", big: side({ numberHero: true, accent: "focus", italicAccent: true, orb: "brush", flip: true }), fonts: { title: "DM Serif Display", sans: SANS, script: "Great Vibes" }, title: tc(190, 90, 1.0, 400), cta: "text", ctaMode: "none", number: "above" },
      [["#E3E8DA", "#2B3326", "#C97B56"], ["#DDE7E1", "#24332E", "#B5704F"], ["#E9E4D4", "#3A3524", "#A8693C"]], [["Playfair Display", 190, 700, undefined, "Parisienne"], ["Prata", 170, 400, undefined, "Marck Script"]]),
    mkV("terracotta", { layout: "bigtype", big: side({ numberHero: true, accent: "focus", italicAccent: true, orb: "brush" }), fonts: { title: "Cormorant Garamond", sans: SANS, script: "Parisienne" }, title: tc(220, 100, 0.98, 700), cta: "text", ctaMode: "none", number: "above" },
      [["#B4553A", "#FFF6EC", "#FFE2C7"], ["#A6573F", "#FFF3E6", "#FFD9B8"], ["#A2603F", "#FFF8F0", "#FFE9D2"]], [["Playfair Display", 190, 700, undefined, "Great Vibes"], ["Yeseva One", 170, 400, undefined, "Marck Script"]]),
    mkV("soft-black", { layout: "bigtype", big: side({ accent: "focus", orb: "brush" }), fonts: { title: "Montserrat", sans: SANS }, title: tc(170, 80, 1.02, 800), cta: "text", ctaMode: "none" },
      [["#F7EFE8", "#1E1A18", "#C7754F"], ["#F4EEE9", "#1E1A18", "#B0685C"], ["#F3EFE6", "#1E1A18", "#A8874F"]], [["Poppins", 170, 800], ["Jost", 180, 700]]),
    mkV("coral-warm", { layout: "bigtype", big: side({ numberHero: true, accent: "focus", italicAccent: true, orb: "brush", flip: true }), fonts: { title: "Yeseva One", sans: SANS, script: "Parisienne" }, title: tc(170, 80, 1.0, 400), cta: "text", ctaMode: "none", number: "above" },
      [["#FBE6DC", "#3A1F1A", "#E2583E"], ["#FDEBD9", "#3A2416", "#E0732E"], ["#F9E1E4", "#3A1A24", "#D6456B"]], [["Abril Fatface", 170, 400, undefined, "Great Vibes"], ["Playfair Display", 190, 800, undefined, "Parisienne"]]),
  ],
  // 3. Cutout Sticker Board / Collage Cutout Board — доска-скрапбук: карточки со скотчем, наклейка с цифрой.
  scrap: [
    mkV("cream-paper", { layout: "deco-multi", deco: { kind: "scrap", pos: "top" }, big: { mode: "full", accent: "focus", mark: "highlight" }, fonts: { title: "Anton", sans: SANS }, title: up(150, 80, 1.04), cta: "text", ctaMode: "none" },
      [["#F4EBDD", "#1E1A17", "#E0452B"], ["#EFE6D2", "#1F2A1C", "#2E8B57"], ["#F6EEE6", "#1B1B2E", "#3B5BDB"]], [["Archivo Black", 112], ["Alfa Slab One", 108]]),
    mkV("pop-candy", { layout: "deco-multi", deco: { kind: "scrap", pos: "top", flip: true }, big: { mode: "full", accent: "focus" }, fonts: { title: "Bowlby One SC", sans: SANS }, title: up(104, 60, 1.06), cta: "text", ctaMode: "none" },
      [["#FFE9F1", "#2A1020", "#FF3D8B"], ["#E9F7FF", "#0F2233", "#FF5A1F"], ["#FFF6C9", "#2A2410", "#7B2FF7"]], [["Rubik Mono One", 88], ["Archivo Black", 112]]),
    mkV("mono-doodle", { layout: "deco-multi", deco: { kind: "scrap", pos: "bottom" }, big: { mode: "full", accent: "focus", mark: "highlight" }, fonts: { title: "League Gothic", sans: SANS }, title: up(190, 100, 1.0), cta: "text", ctaMode: "none" },
      [["#ECECE6", "#151515", "#7AC74F"], ["#EFEFEF", "#111111", "#FF4D6D"], ["#F2EFE9", "#111111", "#F2B705"]], [["Anton", 150], ["Bebas Neue", 180]]),
    mkV("lavender-fun", { layout: "deco-multi", deco: { kind: "scrap", pos: "top" }, big: { mode: "full", accent: "focus", italicAccent: true }, fonts: { title: "DM Serif Display", sans: SANS, script: PF }, title: tc(132, 70, 1.04, 400), cta: "text", ctaMode: "none" },
      [["#E6DAF5", "#2A1E3A", "#7B4FB5"], ["#DDEBF7", "#15263A", "#3B6FB5"], ["#F7DDE6", "#3A1826", "#C2457A"]], [["Yeseva One", 120], ["Abril Fatface", 122]]),
    mkV("red-black", { layout: "deco-multi", deco: { kind: "scrap", pos: "bottom", flip: true }, big: { mode: "full", accent: "focus", mark: "box" }, fonts: { title: "Alfa Slab One", sans: SANS }, title: up(108, 60, 1.06), cta: "text", ctaMode: "none" },
      [["#F3ECE2", "#141414", "#C1121F"], ["#EDE7DC", "#141414", "#0B6E4F"], ["#F1EAE0", "#141414", "#C2410C"]], [["Anton", 150], ["Bowlby One SC", 100]]),
  ],
  // 4. Center-Badge Quad — сетка 2×2 и печать по центру.
  badge: [
    mkV("classic-pink", { layout: "badge-quad", badgeShape: "plaque", fonts: { title: "Playfair Display", sans: SANS }, title: tc(64, 40, 1.14, 500), number: "above", cta: "pill" },
      [["#FFF7F4", "#3A2028", "#8E2C48"], ["#FFF8EF", "#3A2A1C", "#9A5B2E"], ["#F8F4FF", "#2A2040", "#6B3FA0"]], [["Prata", 58], ["Cormorant Garamond", 78, 700]], "title"),
    mkV("bold-black", { layout: "badge-quad", badgeShape: "plaque", fonts: { title: "Oswald", sans: SANS }, title: up(62, 40, 1.14, 600), number: "above", cta: "pill" },
      [["#FFFFFF", "#111111", "#C4161C"], ["#FFFFFF", "#111111", "#E85D04"], ["#141414", "#FFFFFF", "#FFD23F", { onAccent: "#141414" }]], [["League Gothic", 86], ["Anton", 58]], "title"),
    mkV("soft-botanical", { layout: "badge-quad", badgeShape: "scallop", fonts: { title: "Cormorant Garamond", sans: SANS }, title: tc(80, 46, 1.06, 700), number: "above", cta: "pill" },
      [["#F4F1E4", "#33402E", "#6B8F5A"], ["#F6EDE4", "#4A3328", "#B5704F"], ["#EEF3F1", "#24403A", "#3F8F7F"]], [["Lora", 60, 700], ["Instrument Serif", 78, 400]], "title"),
    mkV("cream-gold", { layout: "badge-quad", badgeShape: "ticket", fonts: { title: "Poppins", sans: SANS }, title: up(54, 36, 1.14, 700), number: "above", cta: "pill" },
      [["#FBF3E2", "#2A2118", "#B98A2E"], ["#F7EEE8", "#2A1E1E", "#B5654A"], ["#F1F0EA", "#1F2A2A", "#4F7F7A"]], [["Montserrat", 52, 800], ["Jost", 58, 700]], "title"),
    mkV("cool-editorial", { layout: "badge-quad", badgeShape: "diamond", fonts: { title: "Montserrat", sans: SANS }, title: up(50, 34, 1.14, 800), number: "above", cta: "text" },
      [["#F3F5F7", "#1B2430", "#3A5BA0"], ["#F5F3F0", "#26221E", "#7A5C3E"], ["#F0F4F2", "#1B2B26", "#2F7F6B"]], [["Inter Tight", 52, 800], ["Poppins", 50, 700]], "title"),
  ],
  // 5. Hero + Labeled Strip — большое фото с набором и лента из четырёх кадров, полоса «сохранить» внизу.
  herostrip: [
    mkV("sunny-pink", { layout: "collage", collage: { grid: "hero3", text: "hero" }, big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: up(120, 64, 1.04, 800), cta: "text", gutter: 8 },
      [["#CB4736", "#FFFFFF", "#FFE2A8"], ["#D13861", "#FFFFFF", "#FFF1B8"], ["#A46537", "#FFFFFF", "#FFE9C9"]], [["Montserrat", 116, 800], ["Archivo Black", 108]]),
    mkV("beach-warm", { layout: "collage", collage: { grid: "hero3", text: "hero" }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "League Gothic", sans: SANS }, title: up(200, 100, 1.0), cta: "text", gutter: 8 },
      [["#F6EAD9", "#3A2A1C", "#3BB3AB"], ["#F3E6D6", "#3A2416", "#F0A35E"], ["#EFE8DC", "#2B3326", "#9CCB7A"]], [["Bebas Neue", 190], ["Antonio", 160, 700]]),
    mkV("mono-bold", { layout: "collage", collage: { grid: "hero3", text: "hero" }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Anton", sans: SANS }, title: up(160, 84, 1.02), cta: "text", gutter: 6 },
      [["#111111", "#FFFFFF", "#FF4D5E"], ["#111111", "#FFFFFF", "#FFD23F"], ["#FFFFFF", "#111111", "#FF4D5E"]], [["Oswald", 136, 700], ["Archivo Black", 108]]),
    mkV("lavender-soft", { layout: "collage", collage: { grid: "hero3", text: "hero" }, big: { mode: "full", accent: "focus", italicAccent: true }, fonts: { title: "Cormorant Garamond", sans: SANS, script: "Parisienne" }, title: up(124, 66, 1.06, 600, 4), cta: "text", gutter: 10 },
      [["#E4DAF0", "#3A2E4A", "#D9C7F2"], ["#E9E2D6", "#3A3026", "#F0DDBE"], ["#DCE8E4", "#27403A", "#BFE6DA"]], [["Forum", 112, 400], ["Tenor Sans", 100, 400]]),
    mkV("cobalt-punch", { layout: "collage", collage: { grid: "hero3", text: "hero" }, big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true, mark: "box" }, fonts: { title: "Montserrat", sans: SANS }, title: up(110, 60, 1.06, 800), cta: "text", gutter: 8 },
      [["#1238B0", "#FFFFFF", "#FFD81A"], ["#0B7A6E", "#FFFFFF", "#FFE14A"], ["#B3123A", "#FFFFFF", "#FFD9A0"]], [["Poppins", 112, 800], ["Unbounded", 84, 700]]),
  ],
  // 6. Bold Overlay Single + CTA — одно фото, крупный цветной набор или плашка поверх.
  overlaycta: [
    mkV("yellow-punch", { layout: "bigtype", big: { mode: "center", numberHero: true, inlineNumber: true, colorText: true }, fonts: { title: "League Gothic", sans: SANS }, title: up(250, 120, 1.0), cta: "pill", ctaMode: "tab" },
      [["#111111", "#FFFFFF", "#FFD21F"], ["#111111", "#FFFFFF", "#FF8A1A"], ["#111111", "#FFFFFF", "#B8F03A"]], [["Anton", 200], ["Bebas Neue", 240]]),
    mkV("pink-magazine", { layout: "bigtype", big: { mode: "side", numberHero: true, accent: "number", squeeze: 0.62 }, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(300, 120, 1.02, 900), cta: "pill", ctaMode: "tab", number: "above" },
      [["#F6EFEA", "#1A1416", "#FF2E7E"], ["#F6EFEA", "#1A1416", "#E0312E"], ["#F3EEF8", "#1A1420", "#7B2FF7"]], [["Playfair Display", 270, 900, 0.7], ["Abril Fatface", 250, 400, 0.72]]),
    mkV("black-block", { layout: "bigtype", big: { mode: "ribbon", numberHero: true, inlineNumber: true }, fonts: { title: "League Gothic", sans: SANS }, title: up(180, 92, 1.0), cta: "pill", ctaMode: "tab" },
      [["#FFFFFF", "#111111", "#111111"], ["#FFFFFF", "#111111", "#7A0F2B"], ["#FFFFFF", "#111111", "#14301F"]], [["Anton", 136], ["Oswald", 124, 700]]),
    mkV("coral-clean", { layout: "bigtype", big: { mode: "center", wide: true, colorText: true }, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(150, 80, 1.04, 400), cta: "pill", ctaMode: "tab" },
      [["#1B1512", "#FFFFFF", "#FF8A73"], ["#1B1512", "#FFFFFF", "#F6C177"], ["#1B1512", "#FFFFFF", "#F2A7C3"]], [["Playfair Display", 146, 700], ["Yeseva One", 132]]),
    mkV("cobalt-bold", { layout: "bigtype", big: { mode: "ribbon", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(112, 60, 1.06, 800), cta: "pill", ctaMode: "tab" },
      [["#FFFFFF", "#111111", "#1238B0"], ["#FFFFFF", "#111111", "#0B7A6E"], ["#FFFFFF", "#111111", "#6A1FB5"]], [["Montserrat", 108, 800], ["Archivo Black", 100]]),
  ],
  // 7. Big Type Minimal — одно фото и сверхкрупный узкий набор.
  bigminimal: [
    mkV("ink-on-cream", { layout: "bigtype", big: { mode: "side", accent: "first" }, fonts: { title: "League Gothic", sans: SANS }, title: up(380, 150, 0.96), cta: "text", ctaMode: "none" },
      [["#F3EBDD", "#151515", "#E8553A"], ["#F1ECE4", "#151515", "#1E9AA0"], ["#F4E9E6", "#151515", "#C2185B"]], [["Bebas Neue", 350], ["Antonio", 290, 700]]),
    mkV("white-bold", { layout: "bigtype", big: { mode: "full", accent: "year" }, fonts: { title: "League Gothic", sans: SANS }, title: up(300, 130, 0.98), cta: "text", ctaMode: "none", align: "left" },
      [["#111111", "#FFFFFF", "#FFD21F"], ["#111111", "#FFFFFF", "#FF4D6D"], ["#111111", "#FFFFFF", "#7DF9C1"]], [["Anton", 240], ["Fjalla One", 230]]),
    mkV("electric-blue", { layout: "bigtype", big: { mode: "side", accent: "first", flip: true }, fonts: { title: "Bebas Neue", sans: SANS }, title: up(350, 140, 0.98), cta: "text", ctaMode: "none" },
      [["#0B1020", "#FFFFFF", "#4F86FF"], ["#16101C", "#FFFFFF", "#FF5FA2"], ["#0C1A18", "#FFFFFF", "#2FD6B5"]], [["League Gothic", 380], ["Oswald", 260, 700]]),
    mkV("hot-pink-pop", { layout: "bigtype", big: { mode: "full", accent: "year" }, fonts: { title: "Poppins", sans: SANS }, title: up(170, 90, 1.02, 800), cta: "text", ctaMode: "none", align: "left" },
      [["#1B1416", "#FFFFFF", "#FF2E88"], ["#1B1614", "#FFFFFF", "#FFB000"], ["#141B14", "#FFFFFF", "#8AE234"]], [["Montserrat", 164, 800], ["Archivo Black", 150]]),
    mkV("serif-accent", { layout: "bigtype", big: { mode: "side", accent: "year", italicAlt: true, alt: true, squeeze: 0.56 }, fonts: { title: "Playfair Display", sans: SANS, script: PF }, title: up(330, 150, 0.98, 800), cta: "text", ctaMode: "none" },
      [["#EFE6DA", "#1F1A16", "#C4532A"], ["#F0E6E4", "#1F1618", "#8E2C48"], ["#E6ECE4", "#161F1A", "#2F6F5E"]], [["Bodoni Moda", 340, 800, 0.52], ["DM Serif Display", 320, 400, 0.6]]),
  ],
  // 8. Swipe Carousel Look — карточка по центру, края соседних кадров, точки.
  carousel: [
    mkV("clean-white", { layout: "deco-multi", deco: { kind: "carousel" }, big: { mode: "full", accent: "year" }, fonts: { title: "Montserrat", sans: SANS }, title: up(104, 56, 1.06, 800), cta: "outline", ctaMode: "tab" },
      [["#FFFFFF", "#111111", "#111111"], ["#FFFFFF", "#111111", "#E11D48"], ["#FAFAF7", "#1B1B1B", "#2F6BFF"]], [["Poppins", 104, 800], ["Inter Tight", 108, 800]]),
    mkV("soft-beige", { layout: "deco-multi", deco: { kind: "carousel", radius: 46 }, big: { mode: "full", accent: "year" }, fonts: { title: "Tenor Sans", sans: SANS }, title: up(100, 56, 1.1, 400, 3), cta: "outline", ctaMode: "tab" },
      [["#EFE6D8", "#3A2E24", "#9A6B4A"], ["#F1E9E4", "#3A2A2A", "#B0685C"], ["#E9E7DC", "#2E3326", "#6F7F4F"]], [["Jost", 104, 500], ["Forum", 112, 400]]),
    mkV("charcoal", { layout: "deco-multi", deco: { kind: "carousel" }, big: { mode: "full", accent: "year" }, fonts: { title: "Poppins", sans: SANS }, title: tc(104, 58, 1.08, 600), cta: "outline", ctaMode: "tab" },
      [["#1F1F21", "#FFFFFF", "#FFFFFF"], ["#1F1F21", "#FFFFFF", "#FFD9A0"], ["#16202B", "#FFFFFF", "#9AD1FF"]], [["Manrope", 104, 700], ["Onest", 104, 700]]),
    mkV("mint-fresh", { layout: "deco-multi", deco: { kind: "carousel", radius: 60 }, big: { mode: "full", accent: "focus", italicAccent: true }, fonts: { title: "DM Serif Display", sans: SANS, script: PF }, title: tc(116, 60, 1.04, 400), cta: "pill", ctaMode: "tab" },
      [["#DDEEDD", "#1F3A2A", "#2E8B57"], ["#D9EEF0", "#123A40", "#1E8C96"], ["#EEF0D8", "#343A1A", "#7A8C2E"]], [["Prata", 100], ["Playfair Display", 112, 700]]),
    mkV("lilac", { layout: "deco-multi", deco: { kind: "carousel", radius: 50 }, big: { mode: "full", accent: "focus" }, fonts: { title: "Poppins", sans: SANS }, title: tc(104, 58, 1.08, 700), cta: "pill", ctaMode: "tab" },
      [["#E3D9F7", "#2E1F57", "#6B3FD1"], ["#F7D9E8", "#571F3C", "#D13F85"], ["#D9E6F7", "#1F3557", "#3F7BD1"]], [["Montserrat", 100, 700], ["Nunito", 108, 800]]),
  ],
  // 9. Soft Blur Glass — матовая карточка на фото.
  softglass: [
    mkV("milky", { layout: "glass", glass: { pos: "bottom" }, fonts: { title: "Tenor Sans", sans: SANS }, title: up(84, 48, 1.12, 400, 4), cta: "text" },
      [["#F4EEE6", "#3A3028", "#8A6A50"], ["#EFEDE8", "#2E2E2E", "#6E6E6E"], ["#F3ECE9", "#3A2A2A", "#A06A5E"]], [["Jost", 88, 500], ["Forum", 94, 400]], "title"),
    mkV("smoky", { layout: "glass", glass: { pos: "bottom", dark: true }, fonts: { title: "Montserrat", sans: SANS }, title: up(72, 44, 1.14, 600, 3), cta: "text" },
      [["#1C1C1E", "#FFFFFF", "#FFFFFF"], ["#1E1A22", "#FFFFFF", "#D8C7FF"], ["#14201E", "#FFFFFF", "#BFEBD9"]], [["Poppins", 72, 600], ["Inter Tight", 76, 700]], "title"),
    mkV("peach-glow", { layout: "glass", glass: { pos: "center" }, fonts: { title: "Poppins", sans: SANS }, title: up(70, 44, 1.14, 600, 2), cta: "text" },
      [["#F6D9C6", "#3A2218", "#C2623A"], ["#F6E3C6", "#3A2C18", "#C28A2E"], ["#F6CFCF", "#3A1818", "#C23A4A"]], [["Jost", 78, 600], ["Manrope", 70, 700]], "title"),
    mkV("sky", { layout: "glass", glass: { pos: "bottom" }, fonts: { title: "Poppins", sans: SANS }, title: tc(92, 52, 1.1, 700), cta: "pill" },
      [["#D6E6F7", "#12284A", "#2F5FB5"], ["#D6F0F0", "#103A3A", "#1E8C96"], ["#E2DAF7", "#2A1E4A", "#6B4FB5"]], [["Montserrat", 88, 700], ["Nunito", 94, 800]], "title"),
    mkV("rose-frost", { layout: "glass", glass: { pos: "center" }, fonts: { title: "DM Serif Display", sans: SANS }, title: tc(104, 56, 1.06, 400), cta: "pill" },
      [["#F3D3DC", "#4A1226", "#B02A55"], ["#F3DCD3", "#4A2412", "#B0552A"], ["#E9D3F3", "#36124A", "#8A2AB0"]], [["Playfair Display", 100, 700], ["Prata", 90]], "title"),
  ],
  // 10. Цветной блок сверху + фото (Cobalt / Tomato / Forest / Butter / Plum).
  blocktop: [
    mkV("magenta", { layout: "bigtype", big: { mode: "band-top", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: up(104, 58, 1.06, 800), cta: "pill", ctaMode: "tab" },
      [["#E6007E", "#FFFFFF", "#FFFFFF"], ["#D14100", "#FFFFFF", "#FFFFFF"], ["#7B2FF7", "#FFFFFF", "#FFFFFF"]], [["Montserrat", 100, 800], ["Archivo Black", 96]]),
    mkV("tomato", { layout: "bigtype", big: { mode: "band-top", numberHero: true, inlineNumber: true, accent: "year" }, fonts: { title: "Anton", sans: SANS }, title: up(140, 80, 1.04), cta: "pill", ctaMode: "tab" },
      [["#D9261C", "#FFFFFF", "#FFE6A8"], ["#C2410C", "#FFFFFF", "#FFE6A8"], ["#B3123A", "#FFFFFF", "#FFD9C2"]], [["League Gothic", 184], ["Oswald", 124, 700]]),
    mkV("forest", { layout: "bigtype", big: { mode: "band-top", numberHero: true, inlineNumber: true, accent: "year" }, fonts: { title: "Montserrat", sans: SANS }, title: up(100, 56, 1.06, 800), cta: "pill", ctaMode: "tab" },
      [["#14301F", "#FFFFFF", "#B8F03A"], ["#0F2A3A", "#FFFFFF", "#7DE3FF"], ["#2A1438", "#FFFFFF", "#F7B8FF"]], [["Poppins", 104, 800], ["Inter Tight", 108, 800]]),
    mkV("butter", { layout: "bigtype", big: { mode: "band-top", numberHero: true, inlineNumber: true }, fonts: { title: "Archivo Black", sans: SANS }, title: up(96, 56, 1.06), cta: "pill", ctaMode: "tab" },
      [["#FFD23F", "#151515", "#151515"], ["#B8F03A", "#14210F", "#14210F"], ["#FFB8D2", "#1A1014", "#1A1014"]], [["Poppins", 104, 800], ["Montserrat", 100, 800]]),
    mkV("plum", { layout: "bigtype", big: { mode: "band-top", numberHero: true, inlineNumber: true, accent: "year" }, fonts: { title: "Poppins", sans: SANS }, title: up(104, 58, 1.06, 800), cta: "pill", ctaMode: "tab" },
      [["#4A1040", "#FFFFFF", "#FFC2E2"], ["#40104A", "#FFFFFF", "#E2C2FF"], ["#10404A", "#FFFFFF", "#C2F3FF"]], [["Montserrat", 100, 800], ["Unbounded", 78, 700]]),
  ],
  // 11. Headline Stack + Photo Row — заголовок на полпина, под ним ряд из трёх фото.
  stackrow: [
    mkV("snow", { layout: "collage", collage: { grid: "cols3", text: "top", tall: true, margin: 44 }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Montserrat", sans: SANS }, title: up(150, 80, 1.02, 800), cta: "text", ctaMode: "tab", gutter: 14 },
      [["#FFFFFF", "#111111", "#111111"], ["#FFFFFF", "#111111", "#E11D48"], ["#FFFFFF", "#0E2A5C", "#0E2A5C"]], [["Archivo Black", 140], ["Poppins", 150, 800]]),
    mkV("oat", { layout: "collage", collage: { grid: "cols3", text: "top", tall: true, margin: 44 }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Archivo Black", sans: SANS }, title: up(140, 76, 1.02), cta: "text", ctaMode: "tab", gutter: 14 },
      [["#EFE6D8", "#4A2E1E", "#4A2E1E"], ["#EDE6DA", "#2E3A26", "#2E3A26"], ["#F1E4DE", "#4A1E28", "#4A1E28"]], [["Bricolage Grotesque", 150, 800], ["Montserrat", 146, 800]]),
    mkV("ink-blue", { layout: "collage", collage: { grid: "cols3", text: "top", tall: true, margin: 44 }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: up(150, 80, 1.02, 800), cta: "text", ctaMode: "tab", gutter: 14 },
      [["#0E1A3A", "#FFFFFF", "#FF8A5B"], ["#111111", "#FFFFFF", "#FFD23F"], ["#1F0E3A", "#FFFFFF", "#FF8AD0"]], [["Montserrat", 146, 800], ["Inter Tight", 156, 800]]),
    mkV("lemon", { layout: "collage", collage: { grid: "cols3", text: "top", tall: true, margin: 44 }, big: { mode: "full", numberHero: true, inlineNumber: true }, fonts: { title: "Archivo Black", sans: SANS }, title: up(140, 76, 1.02), cta: "text", ctaMode: "tab", gutter: 14 },
      [["#FFE600", "#111111", "#111111"], ["#C6F432", "#111111", "#111111"], ["#FF9EC4", "#111111", "#111111"]], [["Montserrat", 146, 800], ["Anton", 190]]),
    mkV("orchid", { layout: "collage", collage: { grid: "cols3", text: "top", tall: true, margin: 44, radius: 18 }, big: { mode: "full", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: up(150, 80, 1.02, 800), cta: "text", ctaMode: "tab", gutter: 14 },
      [["#E7D4F7", "#3A1466", "#3A1466"], ["#D4E3F7", "#143066", "#143066"], ["#F7D4E3", "#66143A", "#66143A"]], [["Montserrat", 146, 800], ["Nunito", 156, 900]]),
  ],
  // 12. Split Screen Compare — два фото бок о бок, узкая шапка, номера.
  split: [
    mkV("white-line", { layout: "collage", collage: { grid: "cols2", text: "top", slim: true, numbered: true }, big: { mode: "full", accent: "year" }, fonts: { title: "Montserrat", sans: SANS }, title: up(64, 36, 1.0, 800, 5), cta: "pill", ctaMode: "tab", gutter: 6 },
      [["#FFFFFF", "#111111", "#111111"], ["#FFFFFF", "#111111", "#E11D48"], ["#FBF7F0", "#2A2018", "#8A5A3A"]], [["Poppins", 64, 700], ["Jost", 70, 700]]),
    mkV("black-line", { layout: "collage", collage: { grid: "cols2", text: "top", slim: true, numbered: true }, big: { mode: "full", accent: "year" }, fonts: { title: "League Gothic", sans: SANS }, title: up(96, 50, 1.0, 400, 3), cta: "pill", ctaMode: "tab", gutter: 6 },
      [["#111111", "#FFFFFF", "#FFFFFF"], ["#111111", "#FFFFFF", "#FFD23F"], ["#2A1A22", "#FFFFFF", "#F2A7C3"]], [["Bebas Neue", 90], ["Oswald", 72, 600]]),
    mkV("cream-rose", { layout: "collage", collage: { grid: "cols2", text: "top", slim: true, numbered: true }, big: { mode: "full", accent: "year" }, fonts: { title: "Tenor Sans", sans: SANS }, title: up(64, 36, 1.0, 400, 5), cta: "pill", ctaMode: "tab", gutter: 6 },
      [["#F6E6E0", "#3A1F24", "#C2455A"], ["#F3E9DD", "#3A2A1C", "#B5704F"], ["#EDE6F3", "#2A1E3A", "#7B4FB5"]], [["Jost", 68, 600], ["Forum", 74, 400]]),
    mkV("blue-lime", { layout: "collage", collage: { grid: "cols2", text: "top", slim: true, numbered: true }, big: { mode: "full", accent: "year" }, fonts: { title: "Poppins", sans: SANS }, title: up(64, 36, 1.0, 700, 5), cta: "pill", ctaMode: "tab", gutter: 6 },
      [["#12233F", "#FFFFFF", "#C8F03A"], ["#3F1232", "#FFFFFF", "#FFD23F"], ["#123F36", "#FFFFFF", "#FFB8D2"]], [["Montserrat", 62, 800], ["Inter Tight", 66, 800]]),
    mkV("sand", { layout: "collage", collage: { grid: "cols2", text: "bottom", slim: true, numbered: true }, big: { mode: "full", accent: "year" }, fonts: { title: "Montserrat", sans: SANS }, title: up(62, 36, 1.0, 700, 6), cta: "pill", ctaMode: "none", gutter: 6 },
      [["#D9C3A5", "#3A2A1C", "#3A2A1C"], ["#D9B8AE", "#3A1F1C", "#3A1F1C"], ["#C3CDB4", "#2A331F", "#2A331F"]], [["Jost", 68, 600], ["Tenor Sans", 62, 400]]),
  ],
  // 13. Сетки из мужских примеров, переведённые на женские темы: печать-круг, страница каталога, полоса по центру, мозаика, встык.
  grids: [
    mkV("round-badge", { layout: "badge-quad", badgeShape: "scallop", fonts: { title: "Oswald", sans: SANS }, title: up(70, 44, 1.1, 700), number: "above", cta: "pill" },
      [["#151515", "#FFFFFF", "#E7B98A", { onAccent: "#151515" }], ["#2A1A22", "#FFFFFF", "#F2A7C3", { onAccent: "#2A1A22" }], ["#1A2A24", "#FFFFFF", "#BFE3C9", { onAccent: "#1A2A24" }]], [["League Gothic", 96], ["Anton", 66]], "title"),
    mkV("catalog-page", { layout: "collage", collage: { grid: "quad", text: "bottom", margin: 60 }, big: { mode: "full", accent: "year" }, fonts: { title: "Playfair Display", sans: SANS }, title: tc(120, 64, 1.06, 500), cta: "pill", ctaMode: "arrow", gutter: 14 },
      [["#FFFFFF", "#1A1A1A", "#1A1A1A"], ["#FBF7F0", "#2A2018", "#8A5A3A"], ["#F7F7F5", "#1A1A1A", "#B02A55"]], [["Cormorant Garamond", 140, 600], ["Prata", 108]]),
    mkV("strip-middle", { layout: "collage", collage: { grid: "g32", text: "middle" }, big: { mode: "full", accent: "year" }, fonts: { title: "League Gothic", sans: SANS }, title: up(150, 80, 1.0), cta: "text", ctaMode: "none", gutter: 6 },
      [["#151515", "#FFFFFF", "#FFFFFF"], ["#FFFFFF", "#151515", "#C2455A"], ["#2A1A22", "#FFFFFF", "#F2A7C3"]], [["Bebas Neue", 144], ["Oswald", 108, 600]]),
    mkV("mosaic", { layout: "collage", collage: { grid: "mosaic6", text: "bottom" }, big: { mode: "full", accent: "year" }, fonts: { title: "Poppins", sans: SANS }, title: tc(110, 60, 1.06, 700), cta: "outline", ctaMode: "tab", gutter: 8 },
      [["#17191C", "#FFFFFF", "#FFFFFF"], ["#FFFFFF", "#17191C", "#E0452B"], ["#1F1420", "#FFFFFF", "#F7B8D8"]], [["Montserrat", 108, 800], ["Manrope", 110, 800]]),
    mkV("butt-overlay", { layout: "collage", collage: { grid: "quad", text: "overlay" }, big: { mode: "full", accent: "year" }, fonts: { title: "Cormorant Garamond", sans: SANS }, title: up(124, 66, 1.08, 600, 3), cta: "outline", ctaMode: "none", gutter: 0 },
      [["#000000", "#FFFFFF", "#F2D7B6"], ["#000000", "#FFFFFF", "#F7C6D9"], ["#000000", "#FFFFFF", "#CFE8D5"]], [["Forum", 112, 400], ["Prata", 96, 400]]),
  ],
  // 14. Текстовый — заголовок по затемнённому фото (и «крупный вопрос» из Giant Question Hook).
  texton: [
    mkV("bridal-serif", { layout: "bigtype", big: { mode: "center", wide: true, accent: "year" }, fonts: { title: "Cormorant Garamond", sans: SANS }, title: tc(160, 84, 1.04, 600), cta: "outline", ctaMode: "arrow" },
      [["#111111", "#FFFFFF", "#F2D7B6"], ["#111111", "#FFFFFF", "#F7C6D9"], ["#111111", "#FFFFFF", "#D9E8C8"]], [["Prata", 124], ["Playfair Display", 136, 500]]),
    mkV("bold-hook", { layout: "bigtype", big: { mode: "center", wide: true, accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "League Gothic", sans: SANS }, title: up(230, 120, 1.0), cta: "pill", ctaMode: "arrow" },
      [["#111111", "#FFFFFF", "#FFD21F"], ["#111111", "#FFFFFF", "#FF8A3D"], ["#111111", "#FFFFFF", "#7DF9C1"]], [["Anton", 180], ["Bebas Neue", 220]]),
    mkV("mono-drama", { layout: "bigtype", big: { mode: "center", wide: true, accent: "year", tint: "mono", numberHero: true, inlineNumber: true }, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(150, 80, 1.04, 800), cta: "outline", ctaMode: "arrow" },
      [["#111111", "#FFFFFF", "#FFFFFF"], ["#111111", "#FFFFFF", "#E8C39E"], ["#111111", "#FFFFFF", "#F2A7C3"]], [["Playfair Display", 140, 800], ["Abril Fatface", 132]]),
    mkV("glacier", { layout: "bigtype", big: { mode: "center", wide: true, accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(140, 76, 1.06, 700), cta: "outline", ctaMode: "arrow" },
      [["#0E1A2B", "#FFFFFF", "#9AD1FF"], ["#0E1A2B", "#FFFFFF", "#BFEBD9"], ["#0E1A2B", "#FFFFFF", "#E2C7FF"]], [["Montserrat", 134, 700], ["Manrope", 138, 800]]),
    mkV("script-accent", { layout: "bigtype", big: { mode: "center", wide: true, accent: "focus", italicAccent: true }, fonts: { title: "Playfair Display", sans: SANS, script: "Parisienne" }, title: tc(150, 80, 1.04, 700), cta: "outline", ctaMode: "arrow" },
      [["#111111", "#FFFFFF", "#FFC9A8"], ["#111111", "#FFFFFF", "#F7B8D8"], ["#111111", "#FFFFFF", "#FFE3A3"]], [["DM Serif Display", 150, 400, undefined, "Great Vibes"], ["Yeseva One", 132, 400, undefined, "Marck Script"]]),
  ],
};

const GROUP_NAME: Record<string, string> = {
  scrap: "Доска-скрапбук", badge: "Печать по центру", herostrip: "Большое фото и лента", overlaycta: "Крупный текст по фото",
  bigminimal: "Сверхкрупный набор", carousel: "Карусель", softglass: "Матовое стекло", blocktop: "Цветной блок сверху",
  pop: "Яркий поп (фигура без фона)", brushposter: "Мазок кисти (фигура без фона)", stackrow: "Заголовок и ряд фото", split: "Два фото рядом", grids: "Сетки", texton: "Заголовок по фото",
};
/** Приставка id стилей этой пачки (после `zxw:`). */
export const LIKED_PREFIX = "lk-";
export const LIKED_STYLES: Array<{ id: string; name: string; studio: StudioSpec; palettes: CanvasPalette[] }> = Object.entries(VARIANTS).flatMap(([group, list]) =>
  list.map((v) => ({ id: `${LIKED_PREFIX}${group}-${v.id}`, name: `${GROUP_NAME[group] ?? group}, ${v.id}`, studio: v.spec, palettes: v.pals.map((p) => ({ ...p, id: `lk-${group}-${p.id.slice(3)}`, name: `${group} ${p.name}` })) })));
