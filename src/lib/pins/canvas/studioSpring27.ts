/**
 * Весенний круг 2027 (26.12.2026), женские темы: раскладка spr — «под ИИ-пин» на реальном фото (обложка, размытый фон, ореол, стеклянные
 * строки), топики с плакатным заголовком, текстовые пины, фото + много текста, коллажи на 4 и 6 фото, новые форматы (строка поиска,
 * диалог, кадр и вставка, доска, записка). Цвета: Pantone Aqua Splash и палитра NYFW весна/лето 2027 (Hibiscus, Dragon Fire, Rosy Future,
 * Lavender Oil, Daiquiri Green, Waterfall, Princess Blue, Anise Flower, Langoustino, Chili Pepper), Pinterest Predicts 2027 (Royalberry, Moss Boss).
 * Круг 3 того же дня (аудит): стеклянная панель, крупный заголовок без лишнего, эхо-контур, число-наклейка, мелко и крупно, плашка в центре
 * на 4 и 6 фото, скрапбук, клетка — стоят в конце VARIANTS. У каждого шаблона 3 палитры и 3 шрифта, меняются по seed.
 * Владелец утвердил все 186 шаблонов 26.12.2026.
 */
import type { CanvasPalette } from "./recipe";
import type { StudioSpec } from "./studio";

type V = { id: string; spec: StudioSpec; pals: CanvasPalette[] };
type Pl = [string, string, string, Partial<CanvasPalette>?];
type Fo = [string, number, number?, number?]; // семейство, кегль, вес, сжатие
const SANS = "Montserrat", PF = "Playfair Display", LG = "League Gothic", BG = "Bricolage Grotesque";
const up = (max: number, leading = 1, weight = 400, tracking = 0) => ({ case: "upper" as const, weight, max, min: Math.round(max * 0.5), leading, tracking });
const tc = (max: number, leading = 1.06, weight = 700) => ({ case: "title" as const, weight, max, min: Math.round(max * 0.5), leading });
const lumOf = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const onAcc = (accent: string, given?: string) => (given && ratio(given, accent) >= 3 ? given : ratio("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#141414");
const mkV = (id: string, spec0: StudioSpec, pals: Pl[], alts: Fo[]): V => {
  const spec: StudioSpec = { ...spec0, number: spec0.number ?? "above" };
  return {
    id,
    pals: pals.map((x, i) => ({ id: `s27-${id}-${i + 1}`, name: `${id} ${i + 1}`, bg: x[0], fg: x[1], accent: x[2], soft: x[0], ...(x[3] || {}), onAccent: onAcc(x[2], x[3]?.onAccent) })),
    spec: { ...spec, rotate: true, fontPool: alts.map(([fam, max, w, sq]) => ({ fonts: { ...spec.fonts, title: fam }, title: { ...spec.title, max, min: Math.round(max * 0.5), weight: w ?? spec.title.weight }, ...(sq ? { squeeze: sq } : {}) })) },
  };
};
type Spr = NonNullable<StudioSpec["spr"]>;
const S = (kind: Spr["kind"], extra: Omit<Spr, "kind"> = {}) => ({ layout: "spr" as const, spr: { kind, ...extra } });
const Y = { mode: "full" as const, accent: "year" as const };
const F = { mode: "full" as const, accent: "focus" as const };
const N = { mode: "full" as const, accent: "number" as const };
const fo = (title: string) => ({ title, sans: SANS });

// Палитры. Поверх фото (белый текст, важен только акцент).
const OV_WARM: Pl[] = [["#FFFFFF", "#141414", "#F37E9B"], ["#FFFFFF", "#141414", "#FFD166"], ["#FFFFFF", "#141414", "#FD8A5E"]];
const OV_COOL: Pl[] = [["#FFFFFF", "#141414", "#85CED1"], ["#FFFFFF", "#141414", "#C9D77E"], ["#FFFFFF", "#141414", "#C3A6CD"]];
const OV_MIX: Pl[] = [["#FFFFFF", "#141414", "#FFD166"], ["#FFFFFF", "#141414", "#85CED1"], ["#FFFFFF", "#141414", "#F37E9B"]];
// Белые и кремовые.
const WHITE: Pl[] = [["#FFFFFF", "#141414", "#DE3848", { accent2: "#F37E9B" }], ["#FFFFFF", "#0F1B33", "#1F4FD6", { accent2: "#85CED1" }], ["#FFFFFF", "#14261A", "#FD652D", { accent2: "#C9D77E" }]];
const WHITE2: Pl[] = [["#FFFFFF", "#1E1030", "#6B2FA0", { accent2: "#C3A6CD" }], ["#FFFFFF", "#0B2A33", "#0E8C84", { accent2: "#85CED1" }], ["#FFFFFF", "#2A0A14", "#C2185B", { accent2: "#F37E9B" }]];
const CREAM: Pl[] = [["#FFFBF2", "#2A1B10", "#CA6C56", { accent2: "#F4E3B5" }], ["#FFFBF2", "#1F2A1F", "#2E7D5B", { accent2: "#C9D77E" }], ["#FFFBF2", "#2B1B3A", "#6B2FA0", { accent2: "#C3A6CD" }]];
// Пастельные поля.
const PASTEL: Pl[] = [["#FFE3EA", "#3A0F1C", "#C2185B", { accent2: "#F37E9B" }], ["#D9F1F2", "#0B2A33", "#00539C", { accent2: "#3AB0A2" }], ["#FBEFC4", "#2A1B00", "#DE3848", { accent2: "#FD652D" }]];
const PASTEL2: Pl[] = [["#ECE0F3", "#2B1B3A", "#6B2FA0", { accent2: "#F37E9B" }], ["#EAF1C8", "#1F2A12", "#2E6B2A", { accent2: "#FD652D" }], ["#FFE4D6", "#3A1A0C", "#D9431F", { accent2: "#85CED1" }]];
// Яркие поля (текстовые пины, плитки).
const BOLD: Pl[] = [["#DE3848", "#FFFFFF", "#FFE9A8", { accent2: "#9B1B30" }], ["#00539C", "#FFFFFF", "#C9D77E", { accent2: "#85CED1" }], ["#5B1A6E", "#FFFFFF", "#FF9DB5", { accent2: "#C3A6CD" }]];
const BOLD2: Pl[] = [["#3F5B2A", "#FFFFFF", "#F4E3B5", { accent2: "#C9D77E" }], ["#FD652D", "#1A0E08", "#FFFFFF", { accent2: "#FFE9A8", onAccent: "#141414" }], ["#85CED1", "#0B2A33", "#9B1B30", { accent2: "#FFFFFF" }]];
// Белое поле и яркая плитка (коллажи с цветными плитками): акцент — цвет плитки.
const TILE: Pl[] = [["#FFFFFF", "#141414", "#DE3848", { accent2: "#FFE9A8" }], ["#FFFFFF", "#0F1B33", "#00539C", { accent2: "#C9D77E" }], ["#FFFFFF", "#1E1030", "#5B1A6E", { accent2: "#F7C4D2" }]];
const TILE2: Pl[] = [["#FFFBF2", "#14261A", "#2E7D5B", { accent2: "#F4E3B5" }], ["#FFFBF2", "#2A1B10", "#FD652D", { accent2: "#FFE9A8", onAccent: "#141414" }], ["#FFFBF2", "#0B2A33", "#3AB0A2", { accent2: "#FFFFFF", onAccent: "#0B2A33" }]];
const TILE3: Pl[] = [["#FFF1F4", "#3A0F1C", "#F37E9B", { accent2: "#FFFFFF", onAccent: "#3A0F1C" }], ["#F2F7DC", "#1F2A12", "#C9D77E", { accent2: "#FFFFFF", onAccent: "#1F2A12" }], ["#F1E9F6", "#2B1B3A", "#C3A6CD", { accent2: "#FFFFFF", onAccent: "#2B1B3A" }]];
// Записки.
const NOTE: Pl[] = [["#FFF3A6", "#1E1E1E", "#DE3848", { accent2: "#85CED1" }], ["#FFD3E0", "#1E1E1E", "#6B2FA0", { accent2: "#FFE9A8" }], ["#D7F2E6", "#1E1E1E", "#00539C", { accent2: "#F37E9B" }]];
const BRUT: Pl[] = [["#FFFFFF", "#141414", "#DE3848"], ["#FFF3A6", "#141414", "#1F4FD6"], ["#FFFFFF", "#141414", "#2E7D5B"]];
const BRUT2: Pl[] = [["#FFE3EA", "#141414", "#C2185B"], ["#D9F1F2", "#141414", "#00539C"], ["#EAF1C8", "#141414", "#FD652D", { onAccent: "#141414" }]];

const VARIANTS: Record<string, V[]> = {
  /* ===== А. «Под ИИ-пин» на реальном фото ===== */
  // А1. Обложка журнала.
  cv: [
    mkV("bodoni", { ...S("cover"), big: F, fonts: fo("Bodoni Moda"), title: tc(120, 1.04, 800), cta: "pill" }, OV_WARM, [[PF, 118, 800], ["DM Serif Display", 122, 400]]),
    mkV("fat", { ...S("cover", { inv: true }), big: Y, fonts: fo("Abril Fatface"), title: tc(118, 1.04, 400), cta: "pill" }, OV_MIX, [["Yeseva One", 112, 400], ["Prata", 108, 400]]),
    mkV("caps", { ...S("cover"), big: Y, fonts: fo(LG), title: up(190, 1), cta: "pill" }, OV_COOL, [["Anton", 150], ["Oswald", 150, 700]]),
    mkV("fine", { ...S("cover", { inv: true }), big: F, fonts: fo("Noto Serif Display"), title: tc(118, 1.04, 800), cta: "outline" }, OV_COOL, [["Cormorant Garamond", 132, 700], ["Playfair Display", 116, 700]]),
    mkV("grotesk", { ...S("cover"), big: N, fonts: fo(BG), title: tc(116, 1.04, 800), cta: "pill" }, OV_WARM, [["Poppins", 110, 800], ["Manrope", 110, 800]]),
  ],
  // А2. Размытый фон и резкий кадр-карточка.
  dr: [
    mkV("serif", { ...S("dream"), big: F, fonts: fo("DM Serif Display"), title: tc(118, 1.04, 400), cta: "pill" }, OV_WARM, [[PF, 114, 700], ["Abril Fatface", 110, 400]]),
    mkV("caps", { ...S("dream"), big: Y, fonts: fo(LG), title: up(190, 1), cta: "pill" }, OV_MIX, [["Anton", 150], ["Bebas Neue", 170]]),
    mkV("light", { ...S("dream", { inv: true }), big: F, fonts: fo("Poppins"), title: tc(110, 1.04, 800), cta: "pill" }, WHITE, [[BG, 112, 800], ["Manrope", 108, 800]]),
    mkV("light-serif", { ...S("dream", { inv: true, pos: "bottom" }), big: Y, fonts: fo("Bodoni Moda"), title: tc(116, 1.04, 800), cta: "pill" }, WHITE2, [[PF, 114, 800], ["Yeseva One", 108, 400]]),
    mkV("low", { ...S("dream", { pos: "bottom" }), big: N, fonts: fo(BG), title: tc(114, 1.04, 800), cta: "pill" }, OV_COOL, [["Poppins", 108, 800], ["Space Grotesk", 110, 700]]),
  ],
  // А3. Ореол: заголовок со свечением, тонкая рамка, блёстки.
  gl: [
    mkV("serif", { ...S("glow"), big: F, fonts: fo(PF), title: tc(120, 1.04, 800), cta: "pill" }, OV_WARM, [["Bodoni Moda", 120, 800], ["DM Serif Display", 122, 400]]),
    mkV("caps", { ...S("glow"), big: Y, fonts: fo("Anton"), title: up(150, 1.02), cta: "pill" }, OV_MIX, [[LG, 196], ["Oswald", 150, 700]]),
    mkV("round", { ...S("glow"), big: F, fonts: fo("Baloo 2"), title: tc(122, 1.02, 800), cta: "pill" }, OV_COOL, [["M PLUS Rounded 1c", 112, 800], ["Nunito", 114, 900]]),
    mkV("grotesk", { ...S("glow"), big: N, fonts: fo("Poppins"), title: tc(112, 1.04, 800), cta: "pill" }, OV_COOL, [[BG, 114, 800], ["Manrope", 110, 800]]),
    mkV("fat", { ...S("glow"), big: Y, fonts: fo("Abril Fatface"), title: tc(116, 1.04, 400), cta: "pill" }, OV_WARM, [["Yeseva One", 110, 400], ["Bodoni Moda", 118, 900]]),
  ],
  // А4. Стеклянные строки.
  gs: [
    mkV("dark", { ...S("glasslines"), big: Y, fonts: fo("Poppins"), title: tc(96, 1.04, 700), cta: "pill" }, OV_MIX, [[BG, 98, 700], ["Manrope", 94, 800]]),
    mkV("dark-left", { ...S("glasslines", { flip: true }), big: F, fonts: fo(PF), title: tc(100, 1.04, 700), cta: "pill" }, OV_WARM, [["DM Serif Display", 104, 400], ["Bodoni Moda", 100, 700]]),
    mkV("light", { ...S("glasslines", { inv: true }), big: F, fonts: fo(BG), title: tc(98, 1.04, 800), cta: "pill" }, WHITE, [["Poppins", 94, 800], ["Space Grotesk", 96, 700]]),
    mkV("light-serif", { ...S("glasslines", { inv: true, flip: true }), big: Y, fonts: fo("DM Serif Display"), title: tc(104, 1.04, 400), cta: "pill" }, WHITE2, [[PF, 100, 800], ["Abril Fatface", 96, 400]]),
    mkV("caps", { ...S("glasslines"), big: Y, fonts: fo("Oswald"), title: up(110, 1.02, 700), cta: "pill" }, OV_COOL, [["Anton", 112], [LG, 150]]),
  ],

  /* ===== Б. Топики ===== */
  // Б1. Фото и цветной блок с плакатным заголовком.
  tb: [
    mkV("red", { ...S("topicbar", { num: "leaf" }), big: Y, fonts: fo(LG), title: up(200, 0.98), cta: "text" }, BOLD, [["Anton", 150], ["Bebas Neue", 180]]),
    mkV("white", { ...S("topicbar", { num: "leaf" }), big: F, fonts: fo("Anton"), title: up(150, 1), cta: "text" }, WHITE, [[LG, 200], ["Oswald", 150, 700]]),
    mkV("top-bold", { ...S("topicbar", { pos: "top" }), big: Y, fonts: fo("Archivo Black"), title: up(110, 1.02), cta: "text" }, BOLD2, [["Poppins", 108, 900], ["Anton", 150]]),
    mkV("serif", { ...S("topicbar"), big: F, fonts: fo("Abril Fatface"), title: tc(120, 1.04, 400), cta: "text" }, PASTEL, [["DM Serif Display", 124, 400], ["Bodoni Moda", 120, 900]]),
    mkV("top-cream", { ...S("topicbar", { pos: "top", num: "leaf" }), big: F, fonts: fo(BG), title: tc(116, 1.04, 800), cta: "text" }, CREAM, [["Poppins", 110, 800], ["Manrope", 110, 800]]),
    mkV("pastel-caps", { ...S("topicbar"), big: N, fonts: fo("Oswald"), title: up(150, 1, 700), cta: "text" }, PASTEL2, [["Anton", 150], [LG, 200]]),
  ],
  // Б2. Светлый пин: плакатный заголовок и фото в скруглённом окне.
  tt: [
    mkV("white-caps", { ...S("topictop"), big: Y, fonts: fo(LG), title: up(200, 0.98) }, WHITE, [["Anton", 150], ["Oswald", 150, 700]]),
    mkV("white-serif", { ...S("topictop", { num: "pill" }), big: F, fonts: fo("Bodoni Moda"), title: tc(120, 1.04, 800) }, WHITE2, [[PF, 118, 800], ["DM Serif Display", 122, 400]]),
    mkV("cream-low", { ...S("topictop", { pos: "bottom" }), big: F, fonts: fo("Abril Fatface"), title: tc(118, 1.04, 400) }, CREAM, [["Yeseva One", 112, 400], ["DM Serif Display", 122, 400]]),
    mkV("pastel", { ...S("topictop", { num: "pill" }), big: Y, fonts: fo("Poppins"), title: tc(112, 1.04, 900) }, PASTEL, [[BG, 114, 800], ["Archivo Black", 104, 400]]),
    mkV("pastel-low", { ...S("topictop", { pos: "bottom", num: "pill" }), big: N, fonts: fo("Anton"), title: up(150, 1) }, PASTEL2, [[LG, 200], ["Bebas Neue", 180]]),
  ],
  // Б3. Слово, обведённое от руки.
  sc: [
    mkV("white", { ...S("scribble"), big: F, fonts: fo("Poppins"), title: tc(112, 1.04, 800), cta: "text" }, WHITE, [[BG, 114, 800], ["Manrope", 110, 800]]),
    mkV("serif", { ...S("scribble"), big: Y, fonts: fo(PF), title: tc(116, 1.04, 800), cta: "text" }, WHITE2, [["DM Serif Display", 120, 400], ["Bodoni Moda", 116, 800]]),
    mkV("caps-top", { ...S("scribble", { flip: true }), big: F, fonts: fo("Anton"), title: up(140, 1.02), cta: "text" }, WHITE, [[LG, 186], ["Oswald", 140, 700]]),
    mkV("cream", { ...S("scribble"), big: F, fonts: fo("Abril Fatface"), title: tc(112, 1.04, 400), cta: "text" }, CREAM, [["Yeseva One", 106, 400], ["DM Serif Display", 118, 400]]),
    mkV("pastel-top", { ...S("scribble", { flip: true }), big: Y, fonts: fo(BG), title: tc(112, 1.04, 800), cta: "text" }, PASTEL, [["Poppins", 108, 800], ["Space Grotesk", 108, 700]]),
  ],
  // Б4. Строки-полосы во всю ширину.
  ba: [
    mkV("white", { ...S("bars"), big: Y, fonts: fo(LG), title: up(200, 1), cta: "pill" }, WHITE, [["Anton", 150], ["Bebas Neue", 180]]),
    mkV("white-f", { ...S("bars"), big: F, fonts: fo("Archivo Black"), title: up(108, 1), cta: "pill" }, WHITE2, [["Poppins", 106, 900], ["Anton", 150]]),
    mkV("inset", { ...S("bars", { flip: true }), big: F, fonts: fo("Abril Fatface"), title: tc(116, 1, 400), cta: "pill" }, CREAM, [["DM Serif Display", 120, 400], ["Bodoni Moda", 116, 900]]),
    mkV("pastel", { ...S("bars"), big: Y, fonts: fo("Poppins"), title: tc(110, 1, 900), cta: "pill" }, PASTEL, [[BG, 112, 800], ["Manrope", 108, 800]]),
    mkV("bold", { ...S("bars", { flip: true }), big: N, fonts: fo("Anton"), title: up(150, 1), cta: "pill" }, BOLD, [[LG, 200], ["Oswald", 150, 700]]),
  ],

  /* ===== В. Текстовые пины ===== */
  // В1. Цветная плёнка, плакатный заголовок и окно с кадром.
  ve: [
    mkV("red", { ...S("veil"), big: Y, fonts: fo(LG), title: up(210, 0.98), cta: "outline" }, BOLD, [["Anton", 160], ["Bebas Neue", 190]]),
    mkV("white", { ...S("veil"), big: F, fonts: fo("Anton"), title: up(160, 1), cta: "outline" }, WHITE, [[LG, 210], ["Oswald", 160, 700]]),
    mkV("pastel-serif", { ...S("veil"), big: F, fonts: fo("Abril Fatface"), title: tc(124, 1.02, 400), cta: "outline" }, PASTEL, [["DM Serif Display", 128, 400], ["Bodoni Moda", 124, 900]]),
    mkV("moss", { ...S("veil"), big: Y, fonts: fo("Archivo Black"), title: up(112, 1), cta: "outline" }, BOLD2, [["Poppins", 110, 900], ["Anton", 160]]),
    mkV("pastel-grotesk", { ...S("veil"), big: N, fonts: fo(BG), title: tc(120, 1.02, 800), cta: "outline" }, PASTEL2, [["Poppins", 114, 800], ["Manrope", 114, 800]]),
  ],
  // В2. Карточка с жёсткой тенью.
  br: [
    mkV("white", { ...S("brut"), big: F, fonts: fo("Archivo Black"), title: up(104, 1.02) }, BRUT, [["Poppins", 102, 900], ["Anton", 140]]),
    mkV("caps", { ...S("brut", { flip: true }), big: Y, fonts: fo("Anton"), title: up(140, 1.02) }, BRUT, [[LG, 186], ["Oswald", 140, 700]]),
    mkV("pastel", { ...S("brut", { inv: true }), big: F, fonts: fo(BG), title: tc(110, 1.04, 800) }, BRUT2, [["Poppins", 106, 800], ["Space Grotesk", 106, 700]]),
    mkV("serif", { ...S("brut", { inv: true, flip: true }), big: Y, fonts: fo("Abril Fatface"), title: tc(110, 1.04, 400) }, BRUT2, [["DM Serif Display", 114, 400], ["Yeseva One", 104, 400]]),
    mkV("round", { ...S("brut"), big: N, fonts: fo("Baloo 2"), title: tc(114, 1.02, 800) }, BRUT, [["M PLUS Rounded 1c", 104, 800], ["Nunito", 108, 900]]),
  ],
  // В3. Буквы-окна.
  kn: [
    mkV("white", { ...S("knock"), big: Y, fonts: fo("Anton"), title: up(170, 1) }, WHITE, [["Archivo Black", 118, 400], ["Bowlby One SC", 112, 400]]),
    mkV("cream", { ...S("knock"), big: Y, fonts: fo("Archivo Black"), title: up(118, 1) }, CREAM, [["Anton", 170], ["Alfa Slab One", 112, 400]]),
    mkV("low", { ...S("knock", { pos: "bottom" }), big: Y, fonts: fo("Poppins"), title: up(118, 1, 900) }, WHITE2, [["Anton", 170], ["Archivo Black", 118, 400]]),
    mkV("pastel", { ...S("knock"), big: Y, fonts: fo("Alfa Slab One"), title: up(112, 1) }, PASTEL, [["Anton", 170], ["Poppins", 118, 900]]),
    mkV("pastel-low", { ...S("knock", { pos: "bottom" }), big: Y, fonts: fo("Anton"), title: up(170, 1) }, PASTEL2, [["Archivo Black", 118, 400], ["Bowlby One SC", 112, 400]]),
  ],

  /* ===== Г. Одно фото и много текста ===== */
  // Г1. Журнальная карточка.
  ed: [
    mkV("white", { ...S("editorial"), big: F, fonts: fo(PF), title: tc(104, 1.06, 800), cta: "text" }, WHITE, [["DM Serif Display", 108, 400], ["Bodoni Moda", 104, 800]]),
    mkV("grotesk", { ...S("editorial"), big: Y, fonts: fo("Poppins"), title: tc(100, 1.06, 800), cta: "text" }, WHITE2, [[BG, 102, 800], ["Manrope", 98, 800]]),
    mkV("cream-top", { ...S("editorial", { flip: true }), big: F, fonts: fo("Abril Fatface"), title: tc(102, 1.06, 400), cta: "text" }, CREAM, [["Yeseva One", 96, 400], ["DM Serif Display", 108, 400]]),
    mkV("pastel", { ...S("editorial"), big: F, fonts: fo(BG), title: tc(102, 1.06, 800), cta: "text" }, PASTEL, [["Poppins", 98, 800], ["Space Grotesk", 100, 700]]),
    mkV("caps-top", { ...S("editorial", { flip: true }), big: Y, fonts: fo("Oswald"), title: up(110, 1.04, 700), cta: "text" }, PASTEL2, [["Anton", 112], [LG, 150]]),
  ],
  // Г2. Текст по глубокому цвету фото.
  so: [
    mkV("serif", { ...S("story"), big: F, fonts: fo("DM Serif Display"), title: tc(108, 1.06, 400), cta: "pill" }, OV_WARM, [[PF, 104, 800], ["Abril Fatface", 100, 400]]),
    mkV("grotesk", { ...S("story"), big: Y, fonts: fo("Poppins"), title: tc(100, 1.06, 800), cta: "pill" }, OV_COOL, [[BG, 102, 800], ["Manrope", 98, 800]]),
    mkV("center", { ...S("story", { flip: true }), big: F, fonts: fo("Bodoni Moda"), title: tc(106, 1.06, 800), cta: "pill" }, OV_MIX, [[PF, 104, 800], ["Yeseva One", 98, 400]]),
    mkV("caps", { ...S("story"), big: Y, fonts: fo("Oswald"), title: up(112, 1.04, 700), cta: "pill" }, OV_MIX, [["Anton", 114], [LG, 152]]),
  ],
  // Г3. Заголовок и три плитки с подписями.
  fa: [
    mkV("white", { ...S("facts"), big: F, fonts: fo("Poppins"), title: tc(104, 1.06, 800), cta: "text" }, WHITE, [[BG, 106, 800], ["Manrope", 102, 800]]),
    mkV("serif", { ...S("facts"), big: Y, fonts: fo("Abril Fatface"), title: tc(106, 1.06, 400), cta: "text" }, WHITE2, [["DM Serif Display", 112, 400], ["Bodoni Moda", 108, 900]]),
    mkV("caps", { ...S("facts", { inv: true }), big: Y, fonts: fo(LG), title: up(180, 1), cta: "text" }, CREAM, [["Anton", 140], ["Oswald", 140, 700]]),
    mkV("pastel-top", { ...S("facts", { flip: true }), big: F, fonts: fo(BG), title: tc(104, 1.06, 800), cta: "text" }, PASTEL, [["Poppins", 100, 800], ["Space Grotesk", 102, 700]]),
    mkV("pastel-caps", { ...S("facts", { inv: true, flip: true }), big: N, fonts: fo("Anton"), title: up(140, 1), cta: "text" }, PASTEL2, [[LG, 180], ["Bebas Neue", 170]]),
  ],

  /* ===== Д. Коллажи на 4 фото ===== */
  // Д1. «Вертушка».
  pw: [
    mkV("white", { ...S("pinwheel"), big: Y, fonts: fo(LG), title: up(190, 1), cta: "text" }, WHITE, [["Anton", 146], ["Oswald", 146, 700]]),
    mkV("white-serif", { ...S("pinwheel", { flip: true }), big: F, fonts: fo("Abril Fatface"), title: tc(112, 1.04, 400), cta: "text" }, WHITE2, [["DM Serif Display", 116, 400], ["Bodoni Moda", 112, 900]]),
    mkV("cream-low", { ...S("pinwheel", { pos: "bottom" }), big: F, fonts: fo(BG), title: tc(110, 1.04, 800), cta: "text" }, CREAM, [["Poppins", 106, 800], ["Manrope", 106, 800]]),
    mkV("pastel", { ...S("pinwheel"), big: F, fonts: fo("Poppins"), title: tc(108, 1.04, 900), cta: "text" }, PASTEL, [[BG, 110, 800], ["Archivo Black", 100, 400]]),
    mkV("pastel-low", { ...S("pinwheel", { pos: "bottom", flip: true }), big: Y, fonts: fo("Anton"), title: up(146, 1), cta: "text" }, PASTEL2, [[LG, 190], ["Bebas Neue", 176]]),
    mkV("bold", { ...S("pinwheel"), big: Y, fonts: fo("Archivo Black"), title: up(104, 1.02), cta: "text" }, BOLD, [["Poppins", 102, 900], ["Anton", 146]]),
  ],
  // Д2. Сетка плиток: 4 фото и цветные плитки.
  t2: [
    mkV("white", { ...S("tiles2"), big: Y, fonts: fo(LG), title: up(170, 1), cta: "text" }, TILE, [["Anton", 132], ["Oswald", 132, 700]]),
    mkV("white-flip", { ...S("tiles2", { flip: true }), big: F, fonts: fo("Poppins"), title: tc(96, 1.04, 800), cta: "text" }, TILE, [[BG, 98, 800], ["Manrope", 94, 800]]),
    mkV("cream", { ...S("tiles2"), big: F, fonts: fo("Abril Fatface"), title: tc(98, 1.04, 400), cta: "text" }, TILE2, [["DM Serif Display", 104, 400], ["Yeseva One", 94, 400]]),
    mkV("tall", { ...S("tiles2", { v: 2 }), big: Y, fonts: fo("Anton"), title: up(132, 1), cta: "text" }, TILE, [[LG, 170], ["Bebas Neue", 156]]),
    mkV("tall-flip", { ...S("tiles2", { v: 2, flip: true }), big: F, fonts: fo(BG), title: tc(98, 1.04, 800), cta: "text" }, TILE2, [["Poppins", 94, 800], ["Space Grotesk", 96, 700]]),
    mkV("pastel", { ...S("tiles2", { flip: true }), big: Y, fonts: fo("Archivo Black"), title: up(92, 1.02), cta: "text" }, TILE3, [["Poppins", 92, 900], ["Anton", 132]]),
  ],
  // Д3. Лента крест-накрест.
  cr: [
    mkV("red", { ...S("cross4"), big: Y, fonts: fo(LG), title: up(190, 1) }, TILE, [["Anton", 146], ["Oswald", 146, 700]]),
    mkV("serif", { ...S("cross4", { flip: true }), big: F, fonts: fo("Abril Fatface"), title: tc(110, 1.04, 400) }, TILE, [["DM Serif Display", 114, 400], ["Bodoni Moda", 110, 900]]),
    mkV("green", { ...S("cross4", { pos: "top" }), big: F, fonts: fo("Poppins"), title: tc(104, 1.04, 800) }, TILE2, [[BG, 106, 800], ["Manrope", 102, 800]]),
    mkV("pastel", { ...S("cross4"), big: Y, fonts: fo("Archivo Black"), title: up(100, 1.02) }, TILE3, [["Poppins", 98, 900], ["Anton", 146]]),
    mkV("low", { ...S("cross4", { pos: "bottom", flip: true }), big: Y, fonts: fo("Anton"), title: up(146, 1) }, TILE2, [[LG, 190], ["Bebas Neue", 176]]),
  ],
  // Д4. Цветные клетки (4 фото).
  pa: [
    mkV("pink", { ...S("pastel"), big: Y, fonts: fo(LG), title: up(190, 1), cta: "text" }, [["#FFFFFF", "#2A0A14", "#DE3848", { accent2: "#85CED1" }], ["#FFFFFF", "#0F1B33", "#1F4FD6", { accent2: "#FD8A5E" }], ["#FFFFFF", "#1E1030", "#6B2FA0", { accent2: "#C9D77E" }]], [["Anton", 146], ["Oswald", 146, 700]]),
    mkV("mid", { ...S("pastel", { pos: "mid" }), big: F, fonts: fo("Poppins"), title: tc(106, 1.04, 800), cta: "text" }, [["#FFFFFF", "#14261A", "#2E7D5B", { accent2: "#F37E9B" }], ["#FFFFFF", "#2A0A14", "#C2185B", { accent2: "#FFD166" }], ["#FFFFFF", "#0B2A33", "#0E8C84", { accent2: "#C3A6CD" }]], [[BG, 108, 800], ["Manrope", 104, 800]]),
    mkV("serif", { ...S("pastel"), big: F, fonts: fo("Abril Fatface"), title: tc(110, 1.04, 400), cta: "text" }, [["#FFFBF2", "#2A1B10", "#CA6C56", { accent2: "#C9D77E" }], ["#FFFBF2", "#2B1B3A", "#6B2FA0", { accent2: "#FFD166" }], ["#FFFBF2", "#0B2A33", "#00539C", { accent2: "#F37E9B" }]], [["DM Serif Display", 114, 400], ["Bodoni Moda", 110, 900]]),
    mkV("low", { ...S("pastel", { pos: "bottom" }), big: Y, fonts: fo("Anton"), title: up(146, 1), cta: "text" }, [["#FFFFFF", "#141414", "#FD652D", { accent2: "#C3A6CD" }], ["#FFFFFF", "#141414", "#DE3848", { accent2: "#C9D77E" }], ["#FFFFFF", "#141414", "#1F4FD6", { accent2: "#F37E9B" }]], [[LG, 190], ["Bebas Neue", 176]]),
    mkV("mid-serif", { ...S("pastel", { pos: "mid" }), big: Y, fonts: fo("Bodoni Moda"), title: tc(112, 1.04, 800), cta: "text" }, [["#FFFFFF", "#2A0A14", "#C2185B", { accent2: "#85CED1" }], ["#FFFFFF", "#14261A", "#2E7D5B", { accent2: "#FFD166" }], ["#FFFFFF", "#1E1030", "#6B2FA0", { accent2: "#FD8A5E" }]], [[PF, 110, 800], ["DM Serif Display", 114, 400]]),
    mkV("grotesk-low", { ...S("pastel", { pos: "bottom" }), big: N, fonts: fo(BG), title: tc(108, 1.04, 800), cta: "text" }, [["#FFFBF2", "#0B2A33", "#0E8C84", { accent2: "#F37E9B" }], ["#FFFBF2", "#2A1B10", "#DE3848", { accent2: "#85CED1" }], ["#FFFBF2", "#1F2A12", "#2E6B2A", { accent2: "#C3A6CD" }]], [["Poppins", 104, 800], ["Space Grotesk", 106, 700]]),
  ],
  // Д5. Фото-марки.
  sm: [
    mkV("pink", { ...S("stamps4"), big: Y, fonts: fo("Abril Fatface"), title: tc(110, 1.04, 400), cta: "text" }, PASTEL, [["DM Serif Display", 114, 400], ["Bodoni Moda", 110, 900]]),
    mkV("caps", { ...S("stamps4"), big: Y, fonts: fo(LG), title: up(190, 1), cta: "text" }, PASTEL2, [["Anton", 146], ["Oswald", 146, 700]]),
    mkV("mid", { ...S("stamps4", { pos: "mid" }), big: F, fonts: fo("Poppins"), title: tc(104, 1.04, 800), cta: "text" }, PASTEL, [[BG, 106, 800], ["Manrope", 102, 800]]),
    mkV("bold", { ...S("stamps4"), big: Y, fonts: fo("Anton"), title: up(146, 1), cta: "text" }, BOLD, [[LG, 190], ["Bebas Neue", 176]]),
    mkV("bold-mid", { ...S("stamps4", { pos: "mid" }), big: F, fonts: fo("DM Serif Display"), title: tc(112, 1.04, 400), cta: "text" }, BOLD2, [[PF, 108, 800], ["Abril Fatface", 106, 400]]),
  ],
  // Д6. Текстовый пин с четырьмя мини-фото.
  th: [
    mkV("red", { ...S("thumbs"), big: Y, fonts: fo(LG), title: up(210, 0.98), cta: "outline" }, BOLD, [["Anton", 160], ["Bebas Neue", 190]]),
    mkV("white", { ...S("thumbs"), big: F, fonts: fo("Anton"), title: up(160, 1), cta: "outline" }, WHITE, [[LG, 210], ["Oswald", 160, 700]]),
    mkV("serif", { ...S("thumbs"), big: F, fonts: fo("Abril Fatface"), title: tc(122, 1.02, 400), cta: "outline" }, PASTEL, [["DM Serif Display", 126, 400], ["Bodoni Moda", 122, 900]]),
    mkV("moss", { ...S("thumbs"), big: Y, fonts: fo("Archivo Black"), title: up(110, 1), cta: "outline" }, BOLD2, [["Poppins", 108, 900], ["Anton", 160]]),
    mkV("grotesk", { ...S("thumbs"), big: N, fonts: fo(BG), title: tc(118, 1.02, 800), cta: "outline" }, PASTEL2, [["Poppins", 112, 800], ["Manrope", 112, 800]]),
  ],

  /* ===== Е. Коллажи на 6 фото ===== */
  // Е1. Шесть фото вокруг карточки.
  r6: [
    mkV("white", { ...S("ring6"), big: Y, fonts: fo(LG), title: up(170, 1), cta: "text" }, WHITE, [["Anton", 130], ["Oswald", 130, 700]]),
    mkV("red", { ...S("ring6", { inv: true }), big: Y, fonts: fo("Anton"), title: up(130, 1), cta: "text" }, TILE, [[LG, 170], ["Bebas Neue", 156]]),
    mkV("serif", { ...S("ring6"), big: F, fonts: fo("Abril Fatface"), title: tc(98, 1.04, 400), cta: "text" }, CREAM, [["DM Serif Display", 102, 400], ["Bodoni Moda", 98, 900]]),
    mkV("green", { ...S("ring6", { inv: true }), big: F, fonts: fo("Poppins"), title: tc(94, 1.04, 800), cta: "text" }, TILE2, [[BG, 96, 800], ["Manrope", 92, 800]]),
    mkV("pastel", { ...S("ring6", { inv: true }), big: Y, fonts: fo("Archivo Black"), title: up(90, 1.02), cta: "text" }, TILE3, [["Poppins", 90, 900], ["Anton", 130]]),
  ],
  // Е2. Сетка 3×3 с двумя цветными плитками.
  t6: [
    mkV("red", { ...S("tiles6"), big: Y, fonts: fo(LG), title: up(180, 1), cta: "text" }, TILE, [["Anton", 138], ["Oswald", 138, 700]]),
    mkV("low", { ...S("tiles6", { flip: true }), big: F, fonts: fo("Poppins"), title: tc(100, 1.04, 800), cta: "text" }, TILE, [[BG, 102, 800], ["Manrope", 98, 800]]),
    mkV("cream", { ...S("tiles6"), big: F, fonts: fo("Abril Fatface"), title: tc(102, 1.04, 400), cta: "text" }, TILE2, [["DM Serif Display", 108, 400], ["Yeseva One", 98, 400]]),
    mkV("mid", { ...S("tiles6", { v: 2 }), big: Y, fonts: fo("Anton"), title: up(138, 1), cta: "text" }, TILE2, [[LG, 180], ["Bebas Neue", 164]]),
    mkV("pastel", { ...S("tiles6", { flip: true }), big: Y, fonts: fo("Archivo Black"), title: up(96, 1.02), cta: "text" }, TILE3, [["Poppins", 96, 900], ["Anton", 138]]),
  ],
  // Е3. Цветные клетки (6 фото).
  p6: [
    mkV("top", { ...S("pastel", { n: 6 }), big: Y, fonts: fo(LG), title: up(180, 1), cta: "text" }, [["#FFFFFF", "#2A0A14", "#DE3848", { accent2: "#85CED1" }], ["#FFFFFF", "#0F1B33", "#1F4FD6", { accent2: "#FD8A5E" }], ["#FFFFFF", "#1E1030", "#6B2FA0", { accent2: "#C9D77E" }]], [["Anton", 138], ["Oswald", 138, 700]]),
    mkV("mid", { ...S("pastel", { n: 6, pos: "mid" }), big: F, fonts: fo("Poppins"), title: tc(100, 1.04, 800), cta: "text" }, [["#FFFFFF", "#14261A", "#2E7D5B", { accent2: "#F37E9B" }], ["#FFFFFF", "#2A0A14", "#C2185B", { accent2: "#FFD166" }], ["#FFFFFF", "#0B2A33", "#0E8C84", { accent2: "#C3A6CD" }]], [[BG, 102, 800], ["Manrope", 98, 800]]),
    mkV("low", { ...S("pastel", { n: 6, pos: "bottom" }), big: F, fonts: fo("Abril Fatface"), title: tc(104, 1.04, 400), cta: "text" }, [["#FFFBF2", "#2A1B10", "#CA6C56", { accent2: "#C9D77E" }], ["#FFFBF2", "#2B1B3A", "#6B2FA0", { accent2: "#FFD166" }], ["#FFFBF2", "#0B2A33", "#00539C", { accent2: "#F37E9B" }]], [["DM Serif Display", 108, 400], ["Bodoni Moda", 104, 900]]),
  ],
  // Е4. Текстовый пин с шестью мини-фото.
  h6: [
    mkV("blue", { ...S("thumbs", { n: 6 }), big: Y, fonts: fo(LG), title: up(210, 0.98), cta: "outline" }, BOLD, [["Anton", 160], ["Bebas Neue", 190]]),
    mkV("white", { ...S("thumbs", { n: 6 }), big: F, fonts: fo("Poppins"), title: tc(114, 1.02, 900), cta: "outline" }, WHITE2, [[BG, 116, 800], ["Archivo Black", 106, 400]]),
    mkV("pastel", { ...S("thumbs", { n: 6 }), big: F, fonts: fo("Abril Fatface"), title: tc(120, 1.02, 400), cta: "outline" }, PASTEL2, [["DM Serif Display", 124, 400], ["Bodoni Moda", 120, 900]]),
  ],

  /* ===== Ж. Новые форматы ===== */
  // Ж1. Строка поиска.
  sb: [
    mkV("dark", { ...S("searchbar"), big: Y, fonts: fo("Poppins"), title: tc(110, 1.04, 800), cta: "pill" }, [["#FFFFFF", "#141414", "#F37E9B"], ["#FFFFFF", "#141414", "#FFD166"], ["#FFFFFF", "#141414", "#85CED1"]], [[BG, 112, 800], ["Manrope", 108, 800]]),
    mkV("dark-serif", { ...S("searchbar"), big: F, fonts: fo("DM Serif Display"), title: tc(118, 1.04, 400), cta: "pill" }, [["#FFFBF2", "#141414", "#FD8A5E"], ["#FFFBF2", "#141414", "#C9D77E"], ["#FFFBF2", "#141414", "#C3A6CD"]], [[PF, 114, 800], ["Abril Fatface", 110, 400]]),
    mkV("light", { ...S("searchbar", { inv: true }), big: F, fonts: fo(BG), title: tc(112, 1.04, 800), cta: "text" }, WHITE, [["Poppins", 108, 800], ["Space Grotesk", 108, 700]]),
    mkV("light-caps", { ...S("searchbar", { inv: true }), big: Y, fonts: fo(LG), title: up(190, 1), cta: "text" }, WHITE2, [["Anton", 146], ["Oswald", 146, 700]]),
    mkV("pastel", { ...S("searchbar", { inv: true }), big: Y, fonts: fo("Abril Fatface"), title: tc(114, 1.04, 400), cta: "text" }, PASTEL, [["DM Serif Display", 118, 400], ["Bodoni Moda", 114, 900]]),
  ],
  // Ж2. Диалог: вопрос и ответ.
  ak: [
    mkV("pink", { ...S("ask"), big: Y, fonts: fo("Poppins"), title: tc(96, 1.06, 800), cta: "pill" }, [["#FFFFFF", "#141414", "#DE3848", { accent2: "#FFE9A8" }], ["#FFFFFF", "#141414", "#1F4FD6", { accent2: "#C9D77E" }], ["#FFFFFF", "#141414", "#6B2FA0", { accent2: "#F7C4D2" }]], [[BG, 98, 800], ["Manrope", 94, 800]]),
    mkV("serif", { ...S("ask"), big: F, fonts: fo("DM Serif Display"), title: tc(104, 1.06, 400), cta: "pill" }, [["#FFFFFF", "#141414", "#2E7D5B", { accent2: "#F4E3B5" }], ["#FFFFFF", "#141414", "#C2185B", { accent2: "#FFE9A8" }], ["#FFFFFF", "#141414", "#00539C", { accent2: "#85CED1" }]], [[PF, 100, 800], ["Abril Fatface", 96, 400]]),
    mkV("round", { ...S("ask"), big: F, fonts: fo("Baloo 2"), title: tc(104, 1.04, 800), cta: "pill" }, [["#FFFFFF", "#141414", "#F37E9B", { accent2: "#FFFFFF", onAccent: "#3A0F1C" }], ["#FFFFFF", "#141414", "#85CED1", { accent2: "#FFFFFF", onAccent: "#0B2A33" }], ["#FFFFFF", "#141414", "#FFD166", { accent2: "#FFFFFF", onAccent: "#2A1B00" }]], [["M PLUS Rounded 1c", 94, 800], ["Nunito", 98, 900]]),
    mkV("caps", { ...S("ask"), big: Y, fonts: fo("Oswald"), title: up(108, 1.04, 700), cta: "pill" }, [["#FFFFFF", "#141414", "#FD652D", { accent2: "#FFE9A8", onAccent: "#141414" }], ["#FFFFFF", "#141414", "#5B1A6E", { accent2: "#FF9DB5" }], ["#FFFFFF", "#141414", "#0E8C84", { accent2: "#FFE9A8" }]], [["Anton", 110], [LG, 146]]),
  ],
  // Ж3. Кадр и вставка: большое фото и второе фото в рамке.
  zm: [
    mkV("white", { ...S("zoom"), big: Y, fonts: fo(LG), title: up(196, 1), cta: "text" }, WHITE, [["Anton", 150], ["Oswald", 150, 700]]),
    mkV("serif", { ...S("zoom"), big: F, fonts: fo("Abril Fatface"), title: tc(116, 1.04, 400), cta: "text" }, WHITE2, [["DM Serif Display", 120, 400], ["Bodoni Moda", 116, 900]]),
    mkV("cream", { ...S("zoom"), big: F, fonts: fo(BG), title: tc(112, 1.04, 800), cta: "text" }, CREAM, [["Poppins", 108, 800], ["Manrope", 108, 800]]),
    mkV("pastel", { ...S("zoom"), big: Y, fonts: fo("Poppins"), title: tc(110, 1.04, 900), cta: "text" }, PASTEL, [[BG, 112, 800], ["Archivo Black", 102, 400]]),
    mkV("bold", { ...S("zoom"), big: Y, fonts: fo("Anton"), title: up(150, 1), cta: "text" }, BOLD, [[LG, 196], ["Bebas Neue", 180]]),
  ],
  // Ж4. «Доска»: обложка из трёх фото.
  bu: [
    mkV("white", { ...S("boardui"), big: Y, fonts: fo("Poppins"), title: tc(100, 1.06, 800) }, WHITE, [[BG, 102, 800], ["Manrope", 98, 800]]),
    mkV("serif", { ...S("boardui", { flip: true }), big: F, fonts: fo("DM Serif Display"), title: tc(108, 1.06, 400) }, WHITE2, [[PF, 104, 800], ["Abril Fatface", 100, 400]]),
    mkV("cream", { ...S("boardui"), big: F, fonts: fo(BG), title: tc(102, 1.06, 800) }, CREAM, [["Poppins", 98, 800], ["Space Grotesk", 100, 700]]),
    mkV("pastel", { ...S("boardui", { flip: true }), big: Y, fonts: fo("Abril Fatface"), title: tc(102, 1.06, 400) }, PASTEL, [["DM Serif Display", 108, 400], ["Bodoni Moda", 104, 900]]),
  ],
  // Ж5. Записка со скотчем.
  nt: [
    mkV("brush", { ...S("note"), big: Y, fonts: fo("Caveat Brush"), title: tc(120, 1.02, 400), cta: "pill" }, NOTE, [["Shantell Sans", 92, 800], ["Balsamiq Sans", 92, 700]]),
    mkV("marker", { ...S("note", { flip: true }), big: F, fonts: fo("Shantell Sans"), title: tc(92, 1.04, 800), cta: "pill" }, NOTE, [["Caveat Brush", 120, 400], ["Balsamiq Sans", 90, 700]]),
    mkV("print", { ...S("note"), big: F, fonts: fo("Poppins"), title: tc(90, 1.04, 800), cta: "pill" }, NOTE, [[BG, 92, 800], ["Balsamiq Sans", 90, 700]]),
    mkV("serif", { ...S("note", { flip: true }), big: Y, fonts: fo("DM Serif Display"), title: tc(98, 1.04, 400), cta: "pill" }, [["#FFFDF5", "#1E1E1E", "#DE3848", { accent2: "#F37E9B" }], ["#FFFDF5", "#1E1E1E", "#00539C", { accent2: "#85CED1" }], ["#FFFDF5", "#1E1E1E", "#2E7D5B", { accent2: "#C9D77E" }]], [[PF, 94, 800], ["Abril Fatface", 90, 400]]),
  ],

  /* ===== Круг 3 (аудит 26.12): аналоги самых кликабельных форматов. Номера идут после 141, чтобы прежние не сдвинулись. ===== */
  // А5. Стеклянная панель (ИИ frosted-glass-cover, ×4,01).
  gc: [
    mkV("dark", { ...S("glasscard"), big: Y, fonts: fo("Poppins"), title: tc(112, 1.04, 800), cta: "pill" }, OV_MIX, [[BG, 114, 800], ["Manrope", 110, 800]]),
    mkV("dark-serif", { ...S("glasscard", { flip: true }), big: F, fonts: fo("DM Serif Display"), title: tc(120, 1.04, 400), cta: "pill" }, OV_WARM, [[PF, 116, 800], ["Bodoni Moda", 118, 800]]),
    mkV("light", { ...S("glasscard", { inv: true }), big: F, fonts: fo(BG), title: tc(114, 1.04, 800), cta: "pill" }, WHITE, [["Poppins", 110, 800], ["Space Grotesk", 110, 700]]),
    mkV("light-serif", { ...S("glasscard", { inv: true, flip: true }), big: Y, fonts: fo("Abril Fatface"), title: tc(116, 1.04, 400), cta: "pill" }, WHITE2, [["DM Serif Display", 120, 400], [PF, 116, 800]]),
    mkV("tint-caps", { ...S("glasscard", { v: 2 }), big: Y, fonts: fo(LG), title: up(196, 1), cta: "pill" }, OV_COOL, [["Anton", 150], ["Oswald", 150, 700]]),
    mkV("tint-left", { ...S("glasscard", { v: 2, flip: true }), big: N, fonts: fo("Anton"), title: up(150, 1), cta: "pill" }, OV_WARM, [[LG, 196], ["Bebas Neue", 180]]),
  ],
  // А6. Крупный заголовок и ничего лишнего (ИИ big-type-minimal, ×4,04).
  bm: [
    mkV("caps", { ...S("bigmin"), big: Y, fonts: fo(LG), title: up(200, 0.98), cta: "pill" }, OV_MIX, [["Anton", 156], ["Bebas Neue", 186]]),
    mkV("grotesk", { ...S("bigmin"), big: F, fonts: fo("Poppins"), title: tc(116, 1.02, 900), cta: "pill" }, OV_WARM, [[BG, 118, 800], ["Archivo Black", 108, 400]]),
    mkV("serif", { ...S("bigmin"), big: Y, fonts: fo("Abril Fatface"), title: tc(120, 1.02, 400), cta: "pill" }, OV_COOL, [["DM Serif Display", 124, 400], ["Bodoni Moda", 120, 900]]),
    mkV("white-caps", { ...S("bigmin", { inv: true }), big: Y, fonts: fo("Anton"), title: up(156, 1), cta: "text" }, WHITE, [[LG, 200], ["Oswald", 156, 700]]),
    mkV("white-serif", { ...S("bigmin", { inv: true }), big: F, fonts: fo("Bodoni Moda"), title: tc(120, 1.02, 900), cta: "text" }, WHITE2, [[PF, 118, 800], ["Abril Fatface", 116, 400]]),
    mkV("white-grotesk", { ...S("bigmin", { inv: true }), big: N, fonts: fo(BG), title: tc(118, 1.02, 800), cta: "text" }, WHITE, [["Poppins", 114, 900], ["Manrope", 114, 800]]),
  ],
  // Б5. Эхо-контур (наш Canvas echo-outline, 152 клика).
  ec: [
    mkV("white", { ...S("echo"), big: Y, fonts: fo("Anton"), title: up(156, 1), cta: "text" }, WHITE, [["Archivo Black", 110, 400], ["Bebas Neue", 186]]),
    mkV("bold", { ...S("echo"), big: Y, fonts: fo("Archivo Black"), title: up(110, 1), cta: "text" }, BOLD, [["Anton", 156], ["Poppins", 110, 900]]),
    mkV("pastel-low", { ...S("echo", { pos: "bottom" }), big: F, fonts: fo("Poppins"), title: up(110, 1, 900), cta: "text" }, PASTEL, [["Anton", 156], ["Archivo Black", 110, 400]]),
    mkV("cream-low", { ...S("echo", { pos: "bottom" }), big: Y, fonts: fo("Bebas Neue"), title: up(186, 1), cta: "text" }, CREAM, [["Anton", 156], ["Oswald", 156, 700]]),
    mkV("moss", { ...S("echo"), big: F, fonts: fo("Oswald"), title: up(156, 1, 700), cta: "text" }, BOLD2, [["Anton", 156], ["Archivo Black", 110, 400]]),
  ],
  // Б6. Число-наклейка (наш Canvas number-sticker, 80 кликов).
  sk: [
    mkV("dark", { ...S("sticker"), big: Y, fonts: fo(LG), title: up(196, 1), cta: "pill" }, [["#FFFFFF", "#141414", "#FFD166", { onAccent: "#141414" }], ["#FFFFFF", "#141414", "#F37E9B", { onAccent: "#141414" }], ["#FFFFFF", "#141414", "#85CED1", { onAccent: "#141414" }]], [["Anton", 150], ["Oswald", 150, 700]]),
    mkV("dark-serif", { ...S("sticker", { flip: true }), big: F, fonts: fo("Abril Fatface"), title: tc(118, 1.04, 400), cta: "pill" }, [["#FFFFFF", "#141414", "#DE3848"], ["#FFFFFF", "#141414", "#1F4FD6"], ["#FFFFFF", "#141414", "#6B2FA0"]], [["DM Serif Display", 122, 400], ["Bodoni Moda", 118, 900]]),
    mkV("white", { ...S("sticker", { inv: true }), big: F, fonts: fo("Poppins"), title: tc(112, 1.04, 900), cta: "text" }, WHITE, [[BG, 114, 800], ["Archivo Black", 104, 400]]),
    mkV("white-caps", { ...S("sticker", { inv: true }), big: Y, fonts: fo("Anton"), title: up(150, 1), cta: "text" }, WHITE2, [[LG, 196], ["Bebas Neue", 180]]),
    mkV("pastel", { ...S("sticker", { inv: true, flip: true }), big: Y, fonts: fo("Abril Fatface"), title: tc(116, 1.04, 400), cta: "text" }, PASTEL, [["DM Serif Display", 120, 400], ["Yeseva One", 110, 400]]),
  ],
  // Б7. Мелко и крупно (наш Canvas small-big, 53 клика).
  sg: [
    mkV("white", { ...S("smallbig"), big: F, fonts: fo("Anton"), title: up(120, 1), cta: "text" }, WHITE, [[LG, 150], ["Archivo Black", 96, 400]]),
    mkV("white-serif", { ...S("smallbig"), big: F, fonts: fo("Abril Fatface"), title: tc(104, 1, 400), cta: "text" }, WHITE2, [["DM Serif Display", 110, 400], ["Bodoni Moda", 106, 900]]),
    mkV("bold-low", { ...S("smallbig", { pos: "bottom" }), big: F, fonts: fo("Archivo Black"), title: up(96, 1), cta: "text" }, BOLD, [["Anton", 120], ["Poppins", 98, 900]]),
    mkV("pastel-low", { ...S("smallbig", { pos: "bottom" }), big: F, fonts: fo("Poppins"), title: tc(100, 1, 900), cta: "text" }, PASTEL, [[BG, 104, 800], ["Baloo 2", 110, 800]]),
    mkV("cream", { ...S("smallbig"), big: F, fonts: fo("Bodoni Moda"), title: tc(106, 1, 900), cta: "text" }, CREAM, [[PF, 104, 800], ["Yeseva One", 98, 400]]),
  ],
  // Д7. Плашка в центре, 4 фото (ИИ center-badge-quad, ×1,54).
  b4: [
    mkV("white", { ...S("badge"), big: Y, fonts: fo(LG), title: up(180, 1), cta: "text" }, WHITE, [["Anton", 138], ["Oswald", 138, 700]]),
    mkV("white-serif", { ...S("badge"), big: F, fonts: fo("Abril Fatface"), title: tc(106, 1.04, 400), cta: "text" }, WHITE2, [["DM Serif Display", 110, 400], ["Bodoni Moda", 106, 900]]),
    mkV("color", { ...S("badge", { inv: true }), big: Y, fonts: fo("Anton"), title: up(138, 1), cta: "text" }, TILE, [[LG, 180], ["Bebas Neue", 166]]),
    mkV("color-grotesk", { ...S("badge", { inv: true }), big: F, fonts: fo("Poppins"), title: tc(100, 1.04, 800), cta: "text" }, TILE2, [[BG, 102, 800], ["Manrope", 98, 800]]),
    mkV("glass", { ...S("badge", { v: 2 }), big: Y, fonts: fo("Poppins"), title: tc(100, 1.04, 800), cta: "text" }, [["#FFFFFF", "#141414", "#C2185B", { accent2: "#FFE9A8" }], ["#FFFFFF", "#141414", "#00539C", { accent2: "#C9D77E" }], ["#FFFFFF", "#141414", "#2E6B4E", { accent2: "#F4E3B5" }]], [[BG, 102, 800], ["Archivo Black", 94, 400]]),
    mkV("pastel", { ...S("badge", { inv: true }), big: Y, fonts: fo("Archivo Black"), title: up(96, 1.02), cta: "text" }, TILE3, [["Poppins", 96, 900], ["Anton", 138]]),
  ],
  // Е5. Плашка в центре, 6 фото.
  b6: [
    mkV("white", { ...S("badge", { n: 6 }), big: Y, fonts: fo("Anton"), title: up(138, 1), cta: "text" }, WHITE, [[LG, 180], ["Oswald", 138, 700]]),
    mkV("color", { ...S("badge", { n: 6, inv: true }), big: F, fonts: fo("Poppins"), title: tc(100, 1.04, 800), cta: "text" }, TILE, [[BG, 102, 800], ["Manrope", 98, 800]]),
    mkV("serif", { ...S("badge", { n: 6 }), big: F, fonts: fo("Abril Fatface"), title: tc(106, 1.04, 400), cta: "text" }, CREAM, [["DM Serif Display", 110, 400], ["Bodoni Moda", 106, 900]]),
    mkV("glass", { ...S("badge", { n: 6, v: 2 }), big: Y, fonts: fo(LG), title: up(180, 1), cta: "text" }, [["#FFFFFF", "#141414", "#5B1A6E", { accent2: "#FF9DB5" }], ["#FFFFFF", "#141414", "#9B1B30", { accent2: "#FFE9A8" }], ["#FFFFFF", "#141414", "#0E6E68", { accent2: "#C9D77E" }]], [["Anton", 138], ["Bebas Neue", 166]]),
  ],
  // Ж6. Скрапбук: два снимка на скотче.
  sp: [
    mkV("brush", { ...S("scrap"), big: Y, fonts: fo("Caveat Brush"), title: tc(128, 1.02, 400), cta: "text" }, [["#FFFBF2", "#1E1E1E", "#DE3848", { accent2: "#85CED1" }], ["#FFFBF2", "#1E1E1E", "#6B2FA0", { accent2: "#FFD166" }], ["#FFFBF2", "#1E1E1E", "#00539C", { accent2: "#F37E9B" }]], [["Shantell Sans", 98, 800], ["Balsamiq Sans", 98, 700]]),
    mkV("marker-top", { ...S("scrap", { pos: "top", flip: true }), big: F, fonts: fo("Shantell Sans"), title: tc(98, 1.04, 800), cta: "text" }, [["#FFF1F4", "#1E1E1E", "#C2185B", { accent2: "#C9D77E" }], ["#EAF6F6", "#1E1E1E", "#0E8C84", { accent2: "#FFD166" }], ["#F6F1DC", "#1E1E1E", "#D9431F", { accent2: "#C3A6CD" }]], [["Caveat Brush", 128, 400], ["Balsamiq Sans", 96, 700]]),
    mkV("serif", { ...S("scrap", { flip: true }), big: Y, fonts: fo("DM Serif Display"), title: tc(108, 1.04, 400), cta: "text" }, CREAM, [[PF, 104, 800], ["Abril Fatface", 100, 400]]),
    mkV("print-top", { ...S("scrap", { pos: "top" }), big: F, fonts: fo("Poppins"), title: tc(98, 1.04, 800), cta: "text" }, WHITE2, [[BG, 100, 800], ["Balsamiq Sans", 96, 700]]),
  ],
  // Ж7. Клетка (Pinterest Predicts 2027: Plaidstruck).
  pl: [
    mkV("pink", { ...S("plaid"), big: Y, fonts: fo("Abril Fatface"), title: tc(108, 1.04, 400), cta: "text" }, [["#FFFFFF", "#3A0F1C", "#F37E9B", { accent2: "#DE3848" }], ["#FFFFFF", "#0B2A33", "#85CED1", { accent2: "#00539C" }], ["#FFFFFF", "#1F2A12", "#C9D77E", { accent2: "#2E7D5B" }]], [["DM Serif Display", 112, 400], ["Bodoni Moda", 108, 900]]),
    mkV("caps", { ...S("plaid"), big: Y, fonts: fo(LG), title: up(180, 1), cta: "text" }, [["#FFFFFF", "#2B1B3A", "#C3A6CD", { accent2: "#6B2FA0" }], ["#FFFFFF", "#2A1B00", "#FFD166", { accent2: "#FD652D" }], ["#FFFFFF", "#3A0F1C", "#F7C4D2", { accent2: "#C2185B" }]], [["Anton", 138], ["Oswald", 138, 700]]),
    mkV("top", { ...S("plaid", { pos: "top" }), big: F, fonts: fo("Poppins"), title: tc(100, 1.04, 800), cta: "text" }, [["#FFFFFF", "#0B2A33", "#85CED1", { accent2: "#F37E9B" }], ["#FFFFFF", "#3A0F1C", "#F37E9B", { accent2: "#85CED1" }], ["#FFFFFF", "#1F2A12", "#C9D77E", { accent2: "#FD8A5E" }]], [[BG, 102, 800], ["Baloo 2", 108, 800]]),
    mkV("royalberry", { ...S("plaid"), big: F, fonts: fo("Bodoni Moda"), title: tc(108, 1.04, 900), cta: "text" }, [["#FFFFFF", "#2B0F2E", "#B58AC9", { accent2: "#9F0F18" }], ["#FFFFFF", "#1C2408", "#B0B853", { accent2: "#354712" }], ["#FFFFFF", "#0F1B33", "#9DB8F2", { accent2: "#1F4FD6" }]], [[PF, 106, 800], ["Yeseva One", 100, 400]]),
  ],
};

export const SPR27_GROUP_NAME: Record<string, string> = {
  gc: "Стеклянная панель", bm: "Крупный заголовок, ничего лишнего", ec: "Эхо-контур", sk: "Число-наклейка", sg: "Мелко и крупно",
  b4: "Плашка в центре (4 фото)", b6: "Плашка в центре (6 фото)", sp: "Скрапбук (2 фото)", pl: "Клетка",
  cv: "Обложка журнала", dr: "Размытый фон и кадр", gl: "Ореол", gs: "Стеклянные строки",
  tb: "Топик: блок с заголовком", tt: "Топик: светлый", sc: "Слово, обведённое от руки", ba: "Строки-полосы",
  ve: "Текст: плёнка и окно", br: "Текст: карточка с тенью", kn: "Текст: буквы-окна",
  ed: "Журнальная карточка", so: "Текст по фото", fa: "Три плитки с подписями",
  pw: "Вертушка (4 фото)", t2: "Плитки (4 фото)", cr: "Лента крест-накрест (4 фото)", pa: "Цветные клетки (4 фото)", sm: "Фото-марки (4 фото)", th: "Текст и 4 мини-фото",
  r6: "Вокруг карточки (6 фото)", t6: "Плитки 3×3 (6 фото)", p6: "Цветные клетки (6 фото)", h6: "Текст и 6 мини-фото",
  sb: "Строка поиска", ak: "Диалог", zm: "Кадр и вставка", bu: "Доска из трёх фото", nt: "Записка",
};
/** Раздел (буква из задания владельца) для каждой группы. */
export const SPR27_SECTION: Record<string, string> = {
  gc: "А", bm: "А", ec: "Б", sk: "Б", sg: "Б", b4: "Д", b6: "Е", sp: "Ж", pl: "Ж",
  cv: "А", dr: "А", gl: "А", gs: "А", tb: "Б", tt: "Б", sc: "Б", ba: "Б", ve: "В", br: "В", kn: "В", ed: "Г", so: "Г", fa: "Г",
  pw: "Д", t2: "Д", cr: "Д", pa: "Д", sm: "Д", th: "Д", r6: "Е", t6: "Е", p6: "Е", h6: "Е", sb: "Ж", ak: "Ж", zm: "Ж", bu: "Ж", nt: "Ж",
};
/** Приставка id стилей этой пачки (после `zxw:`). */
export const SPR27_PREFIX = "s27-";
export const SPR27_STYLES: Array<{ id: string; group: string; name: string; studio: StudioSpec; palettes: CanvasPalette[] }> = Object.entries(VARIANTS).flatMap(([group, list]) =>
  list.map((v) => ({ id: `${SPR27_PREFIX}${group}-${v.id}`, group, name: `${SPR27_GROUP_NAME[group] ?? group}, ${v.id}`, studio: v.spec, palettes: v.pals.map((p) => ({ ...p, id: `s27-${group}-${p.id.slice(4)}`, name: `${group} ${p.name}` })) })));
