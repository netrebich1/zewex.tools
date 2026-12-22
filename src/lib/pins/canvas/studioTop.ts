/**
 * Canvas по разбору наших самых кликаемых пинов и ночной выдачи (круги 15–17, 16.12.2026), женские темы.
 * Постеры (фигура без фона, буквы за фигурой, обводка, мазок, списки), цвет под ключ или под фото (adapt),
 * коллажи на 4 фото (quad4), пины по нашим топовым (top1), стекло и крупный текст с местом и цветом по фото (tobi),
 * чисто белые коллажи и белые пины с вырезанной фигурой (white). У каждого шаблона 3 палитры и 2–3 шрифта, меняются по seed.
 * Владелец утвердил 16.12.2026. Не делать: круглые окна под фото, колонки с вертикальной надписью, списки с галочками.
 */
import type { CanvasPalette } from "./recipe";
import type { StudioSpec } from "./studio";

type V = { id: string; spec: StudioSpec; pals: CanvasPalette[] };
type Pl = [string, string, string, Partial<CanvasPalette>?];
type Fo = [string, number, number?, number?, string?]; // семейство, кегль, вес, сжатие, рукописный для акцента
const SANS = "Montserrat", PF = "Playfair Display", LG = "League Gothic";
const up = (max: number, min: number, leading = 1, weight = 400, tracking = 0) => ({ case: "upper" as const, weight, max, min, leading, tracking });
const tc = (max: number, min: number, leading = 1.08, weight = 700) => ({ case: "title" as const, weight, max, min, leading });
const side = (extra: object = {}) => ({ mode: "side" as const, solid: true, ...extra });
const lumOf = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const onAcc = (accent: string, given?: string) => (given && ratio(given, accent) >= 3 ? given : ratio("#FFFFFF", accent) >= 3 ? "#FFFFFF" : "#141414");
/** Цифра числа идей доходит до рендера, только если у стиля есть number: ставим его всем шаблонам с цифрой в наборе. */
const mkV = (id: string, spec0: StudioSpec, pals: Pl[], alts: Fo[], _year?: "line" | "title"): V => {
  const spec: StudioSpec = { ...spec0, number: spec0.number ?? "above" };
  return {
    id,
    pals: pals.map((x, i) => ({ id: `tp-${id}-${i + 1}`, name: `${id} ${i + 1}`, bg: x[0], fg: x[1], accent: x[2], soft: x[0], ...(x[3] || {}), onAccent: onAcc(x[2], x[3]?.onAccent) })),
    spec: { ...spec, rotate: true, fontPool: alts.map(([fam, max, w, sq, scr]) => ({ fonts: { ...spec.fonts, title: fam, ...(scr ? { script: scr } : {}) }, title: { ...spec.title, max, min: Math.round(max * 0.5), weight: w ?? spec.title.weight }, ...(sq ? { squeeze: sq } : {}) })) },
  };
};
const Q = (kind: NonNullable<StudioSpec["quad"]>["kind"], extra: object = {}) => ({ layout: "quad4" as const, quad: { kind, ...extra } });
const T = (kind: NonNullable<StudioSpec["top"]>["kind"], extra: object = {}) => ({ layout: "top1" as const, top: { kind, ...extra } });
const G = (kind: NonNullable<StudioSpec["tobi"]>["kind"], extra: object = {}) => ({ layout: "tobi" as const, tobi: { kind, ...extra } });
const WH = (kind: NonNullable<StudioSpec["white"]>["kind"], extra: object = {}) => ({ layout: "white" as const, white: { kind, ...extra } });

const V16: Record<string, V[]> = {
  // 1. Сцена: заголовок сверху, фигура без фона стоит внизу (Streetwear, Graphic Tee).
  stage: [
    mkV("cobalt-pop", { layout: "poster", poster: { kind: "stage", sticker: "Trend" }, big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(150, 80, 1.04, 800), cta: "pill" },
      [["#1F3FD6", "#FFFFFF", "#FFD91A", { accent2: "#FFD91A", onAccent: "#141414" }], ["#D92B2B", "#FFFFFF", "#FFE14A", { accent2: "#FFE14A", onAccent: "#141414" }], ["#0E7C66", "#FFFFFF", "#FFD9E6", { accent2: "#FFD9E6", onAccent: "#141414" }]], [["Bricolage Grotesque", 150, 800], ["Archivo Black", 132, 400]], "title"),
    mkV("cream-duo", { layout: "poster", poster: { kind: "stage", duo: true }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(300, 150, 1.0), cta: "text", ctaMode: "none" },
      [["#F4EBD0", "#1F3A8A", "#E2A900"], ["#F3E9E2", "#7A1F3D", "#E8552D"], ["#E8F0E4", "#16402E", "#C98A0A"]], [["Anton", 220], ["Bebas Neue", 280]], "title"),
    mkV("blush-orb", { layout: "poster", poster: { kind: "stage", orb: true }, big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: "Parisienne" }, title: tc(140, 76, 1.04, 700), cta: "outline", align: "center" },
      [["#FBE9E7", "#3A2A2A", "#D9574A", { accent2: "#F7C8BF" }], ["#EEF3EA", "#263326", "#4F7F53", { accent2: "#CFE0C8" }], ["#F1ECF9", "#2B2440", "#7A5AC8", { accent2: "#DCD0F5" }]], [["DM Serif Display", 140, 400, undefined, "Great Vibes"], ["Yeseva One", 120, 400, undefined, "Marck Script"]]),
    mkV("black-neon", { layout: "poster", poster: { kind: "stage", sticker: "New" }, big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Oswald", sans: SANS }, title: up(190, 100, 1.02, 700), cta: "pill" },
      [["#111111", "#FFFFFF", "#C6FF3D", { accent2: "#C6FF3D", onAccent: "#111111" }], ["#141414", "#FFFFFF", "#FF4FA3", { accent2: "#FF4FA3" }], ["#101820", "#FFFFFF", "#35E0FF", { accent2: "#35E0FF", onAccent: "#111111" }]], [["Barlow Condensed", 210, 800], ["Fjalla One", 180, 400]], "title"),
    mkV("sunny-flip", { layout: "poster", poster: { kind: "stage", orb: true, flip: true }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Bowlby One SC", sans: SANS }, title: up(120, 70, 1.06), cta: "pill" },
      [["#FFD84A", "#1B1B1B", "#E5342A", { accent2: "#FFF3B8" }], ["#FF9DBB", "#1B1B1B", "#8A1245", { accent2: "#FFD0DE" }], ["#9BD3F5", "#12263A", "#E0352B", { accent2: "#D8EEFB" }]], [["Alfa Slab One", 112, 400], ["Archivo Black", 108, 400]], "title"),
  ],
  // 2. Буквы за фигурой (Gala, Formal Hairstyles, Chinos) и журнальная шапка (Faux Hawk).
  behind: [
    mkV("gala-noir", { layout: "poster", poster: { kind: "behind" }, big: { mode: "full", numberHero: true, accent: "focus" }, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(330, 150, 1.0, 800), cta: "outline" },
      [["#0D0D0D", "#F5EFE6", "#C2185B"], ["#2A0A12", "#F7E7CE", "#D4A24C"], ["#0F1B33", "#F4EFE6", "#E0B354"]], [[PF, 320, 800], ["Abril Fatface", 290, 400]], "title"),
    mkV("teal-formal", { layout: "poster", poster: { kind: "behind" }, big: { mode: "full", numberHero: true, accent: "year" }, fonts: { title: LG, sans: SANS }, title: up(430, 200, 0.98), cta: "outline" },
      [["#0F4C5C", "#FFFFFF", "#F2C879"], ["#3A2E5C", "#FFFFFF", "#F5B8D0"], ["#5C1F2B", "#FFFFFF", "#F2C879"]], [["Anton", 320], ["Bebas Neue", 400]], "title"),
    mkV("sand-block", { layout: "poster", poster: { kind: "behind" }, big: { mode: "full", numberHero: true, accent: "number" }, fonts: { title: "Archivo Black", sans: SANS }, title: up(300, 140, 1.0), cta: "outline" },
      [["#EFE6D8", "#1E1A16", "#B5651D"], ["#E9EEF0", "#17212B", "#2F6FB0"], ["#F2E3E0", "#2B1A1A", "#C0392B"]], [["Unbounded", 210, 800], ["Archivo Black", 240, 400]], "title"),
    mkV("masthead", { layout: "poster", poster: { kind: "behind", masthead: true }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(100, 60, 1.04, 500), cta: "outline" },
      [["#111111", "#FFFFFF", "#FFFFFF"], ["#111111", "#FFFFFF", "#F2D7B6"], ["#111111", "#FFFFFF", "#F7C6D9"]], [[PF, 100, 500], ["Cormorant Garamond", 100, 600]], "title"),
    mkV("duo-poster", { layout: "poster", poster: { kind: "behind", duo: true }, big: { mode: "full", numberHero: true, accent: "year" }, fonts: { title: LG, sans: SANS }, title: up(430, 200, 0.98), cta: "text", ctaMode: "none" },
      [["#F7C600", "#151515", "#FFFFFF"], ["#19B5A5", "#0E1B1A", "#FFFFFF"], ["#FF7B6B", "#1A1010", "#FFFFFF"]], [["Anton", 320], ["Six Caps", 620]], "title"),
  ],
  // 3. Обводка и объём (Bodysuit).
  outline: [
    mkV("yellow-pop", { layout: "poster", poster: { kind: "outline" }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Anton", sans: SANS }, title: up(190, 100, 1.06), cta: "pill" },
      [["#101A3A", "#6E1810", "#FFD21F", { accent2: "#E3262B" }], ["#111111", "#0B2F7A", "#FFFFFF", { accent2: "#2F7BFF" }], ["#2A0A1E", "#3A0A2A", "#FF9BD0", { accent2: "#FFFFFF" }]], [["Bowlby One SC", 124], ["Archivo Black", 134]], "title"),
    mkV("lime-ink", { layout: "poster", poster: { kind: "outline" }, big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(270, 140, 1.02), cta: "pill" },
      [["#111111", "#111111", "#C6FF3D", { accent2: "#FFFFFF" }], ["#111111", "#111111", "#FFFFFF", { accent2: "#FF4D4D" }], ["#1B1030", "#1B1030", "#FFE14A", { accent2: "#FF8AD1" }]], [["Bebas Neue", 240], ["Oswald", 180, 700]], "title"),
  ],
  // 4. Мазок кисти и круглая печать (Striped Nails).
  brushline: [
    mkV("noir-pink", { layout: "poster", poster: { kind: "brushline" }, big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS, script: "Parisienne" }, title: up(230, 120, 1.0), cta: "text" },
      [["#0E0E0E", "#FFFFFF", "#FF2E7E"], ["#0E0E0E", "#FFFFFF", "#FF7A1A"], ["#0E0E0E", "#FFFFFF", "#E3C36B", { onAccent: "#111111" }]], [["Anton", 170, 400, undefined, "Great Vibes"], ["Bebas Neue", 210, 400, undefined, "Pacifico"]], "title"),
    mkV("forest-cream", { layout: "poster", poster: { kind: "brushline" }, big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: "Great Vibes" }, title: tc(130, 76, 1.04, 700), cta: "text" },
      [["#12241B", "#F6EFE2", "#E8D9B5", { onAccent: "#12241B" }], ["#2A0B14", "#FFF3EC", "#E94F6F"], ["#101B33", "#F4F1EA", "#9CC4F2", { onAccent: "#101B33" }]], [["DM Serif Display", 130, 400, undefined, "Parisienne"], ["Yeseva One", 112, 400, undefined, "Marck Script"]], "title"),
  ],
  // 5. Диагональ (White Beard).
  diagonal: [
    mkV("blue-bars", { layout: "poster", poster: { kind: "diagonal" }, big: { mode: "full" }, fonts: { title: "Montserrat", sans: SANS }, title: up(120, 64, 1.0, 800), cta: "pill" },
      [["#111111", "#FFFFFF", "#1F5BFF"], ["#111111", "#FFFFFF", "#E3262B"], ["#111111", "#FFFFFF", "#FF2E7E"]], [["Archivo Black", 110], ["Oswald", 130, 700]]),
    mkV("cream-bars", { layout: "poster", poster: { kind: "diagonal" }, big: { mode: "full" }, fonts: { title: "Anton", sans: SANS }, title: up(140, 70, 1.0), cta: "pill", gutter: 16 },
      [["#F4EDE2", "#1D1D1D", "#D9574A"], ["#F1ECF9", "#2B2440", "#7A5AC8"], ["#EEF3EA", "#263326", "#4F7F53"]], [["Barlow Condensed", 150, 800], ["Bebas Neue", 160]]),
  ],
  // 6. Ромб в центре (Highlighting).
  diamond: [
    mkV("powder", { layout: "poster", poster: { kind: "diamond" }, big: { mode: "full", accent: "number" }, fonts: { title: "Cormorant Garamond", sans: SANS }, title: tc(120, 60, 1.06, 600), cta: "pill" },
      [["#F7EDE8", "#3A2A2A", "#C98B7A"], ["#F3EFE6", "#2F2A22", "#A8874F"], ["#EEF3EA", "#263326", "#5E8C61"]], [["Prata", 96, 400], [PF, 104, 500]]),
    mkV("ink", { layout: "poster", poster: { kind: "diamond" }, big: { mode: "full", accent: "number" }, fonts: { title: "Poppins", sans: SANS }, title: tc(100, 56, 1.08, 700), cta: "pill" },
      [["#141414", "#FFFFFF", "#FFD21F", { onAccent: "#141414" }], ["#1A1030", "#FFFFFF", "#FF8AD1", { onAccent: "#141414" }], ["#0E2A2A", "#FFFFFF", "#7DF9C1", { onAccent: "#141414" }]], [["Manrope", 100, 800], ["Jost", 108, 700]]),
  ],
  // 7. Номера и подписи (Men Hair Mid).
  numbered: [
    mkV("yellow-head", { layout: "poster", poster: { kind: "numbered" }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(120, 64, 1.04, 800), cta: "pill" },
      [["#FFD21F", "#141414", "#D92B2B"], ["#FFFFFF", "#141414", "#D92B2B"], ["#F7C6D9", "#2A0A1E", "#B0124F"]], [["Montserrat", 112, 800], ["Bricolage Grotesque", 120, 800]], "title"),
    mkV("ink-head", { layout: "poster", poster: { kind: "numbered" }, big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(200, 110, 1.0), cta: "pill" },
      [["#F4EDE2", "#1D1D1D", "#D9574A"], ["#E6F0FA", "#12263A", "#2F6FB0"], ["#EEF3EA", "#1F2A1F", "#3F7A4A"]], [["Anton", 150], ["Bebas Neue", 190]], "title"),
  ],
  // 8. Большое фото и три с подписями (Wispy Bangs).
  herocaps: [
    mkV("blue-yellow", { layout: "poster", poster: { kind: "herocaps" }, big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(120, 64, 1.06, 700), cta: "outline" },
      [["#F6EFE6", "#2A2A2A", "#2F6BFF", { accent2: "#F2B705" }], ["#FBEFF2", "#3A1F2A", "#E0457B", { accent2: "#F2B705" }], ["#EEF3EA", "#1F2A1F", "#3F7A4A", { accent2: "#E08A2B" }]], [["Manrope", 116, 800], ["Jost", 124, 700]], "title"),
    mkV("serif-soft", { layout: "poster", poster: { kind: "herocaps" }, big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(124, 66, 1.06, 600), cta: "outline" },
      [["#F7EDE8", "#3A2A2A", "#C98B7A", { accent2: "#8C6A5D" }], ["#F3EFE6", "#2F2A22", "#A8874F", { accent2: "#6F5A36" }], ["#F1ECF9", "#2B2440", "#7A5AC8", { accent2: "#B0559A" }]], [["DM Serif Display", 124, 400], ["Lora", 112, 600]], "title"),
  ],
  // 9. Фигура и список (Lesbian Haircuts, Peekaboo, Shadow Root).
  sidelist: [
    mkV("grey-brush", { layout: "poster", poster: { kind: "sidelist" }, big: { mode: "full" }, fonts: { title: "Caveat Brush", sans: SANS }, title: up(150, 80, 1.0), cta: "pill" },
      [["#EDEDED", "#151515", "#FF3E8A", { accent2: "#18B5A7" }], ["#FFF6E5", "#1B1B1B", "#FF6B2C", { accent2: "#2F6BFF" }], ["#F3ECFB", "#1D1530", "#8B4DE0", { accent2: "#FF5C93" }]], [["Bowlby One SC", 96], ["Archivo Black", 92]], "title"),
    mkV("red-chic", { layout: "poster", poster: { kind: "sidelist" }, big: { mode: "full" }, fonts: { title: LG, sans: SANS }, title: up(190, 100, 1.0), cta: "pill" },
      [["#B3141E", "#FFFFFF", "#FFFFFF", { accent2: "#F2C879", onAccent: "#B3141E" }], ["#123B6D", "#FFFFFF", "#FFFFFF", { accent2: "#F2C879", onAccent: "#123B6D" }], ["#D9A514", "#1B1B1B", "#1B1B1B", { accent2: "#FFFFFF" }]], [["Anton", 140], ["Oswald", 132, 700]], "title"),
  ],
  // 10. Доска-скрапбук с ярлыками (Maxi Skirt).
  stickers: [
    mkV("paper-pink", { layout: "poster", poster: { kind: "stickers" }, deco: { kind: "scrap", pos: "top" }, big: { mode: "full", accent: "focus", mark: "underline" }, fonts: { title: "Caveat Brush", sans: SANS }, title: tc(150, 80, 1.0), cta: "text", ctaMode: "none" },
      [["#F3EADB", "#1E1E1E", "#FF3E8A", { accent2: "#B8E04A" }], ["#EFE7F7", "#1E1E1E", "#8B4DE0", { accent2: "#FFD21F" }], ["#E7F1EC", "#1E1E1E", "#1E9E77", { accent2: "#FF8A5C" }]], [["Gloria Hallelujah", 96], ["Shantell Sans", 110, 800]]),
    mkV("kraft", { layout: "poster", poster: { kind: "stickers" }, deco: { kind: "scrap", pos: "bottom", flip: true }, big: { mode: "full", accent: "focus", mark: "highlight" }, fonts: { title: "Alfa Slab One", sans: SANS }, title: up(104, 60, 1.06), cta: "text", ctaMode: "none" },
      [["#E9D9BE", "#2A1E12", "#D9574A", { accent2: "#2F6F6A" }], ["#F2E3E0", "#2B1A1A", "#C0392B", { accent2: "#2F4F8F" }], ["#E3E8D8", "#1F2A1F", "#3F7A4A", { accent2: "#C98A0A" }]], [["Bowlby One SC", 100], ["Archivo Black", 100]]),
  ],
  // 11. Цвет под ключ и под фото: выделение берёт цвет слова из ключа (red, pink, silver…), а нет такого слова — главный цвет фото; у «photo-bg» и поле пина в цвет фото.
  adapt: [
    mkV("key-center", { layout: "bigtype", adapt: "auto", big: { mode: "center", wide: true, accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(230, 120, 1.0), cta: "pill", ctaMode: "arrow" },
      [["#111111", "#FFFFFF", "#FFD21F"], ["#111111", "#FFFFFF", "#FF8A3D"], ["#111111", "#FFFFFF", "#7DF9C1"]], [["Anton", 180], ["Bebas Neue", 220]], "title"),
    mkV("key-outline", { layout: "poster", adapt: "auto", poster: { kind: "outline" }, big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Anton", sans: SANS }, title: up(190, 100, 1.06), cta: "pill" },
      [["#111111", "#111111", "#FFFFFF", { accent2: "#FFFFFF" }], ["#141414", "#141414", "#FFFFFF", { accent2: "#FFFFFF" }], ["#101010", "#101010", "#FFFFFF", { accent2: "#FFFFFF" }]], [["Bowlby One SC", 124], ["Archivo Black", 134]], "title"),
    mkV("key-brush", { layout: "poster", adapt: "auto", poster: { kind: "brushline" }, big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS, script: "Parisienne" }, title: up(230, 120, 1.0), cta: "text" },
      [["#0E0E0E", "#FFFFFF", "#FF2E7E"], ["#0E0E0E", "#FFFFFF", "#FF7A1A"], ["#0E0E0E", "#FFFFFF", "#E3C36B"]], [["Anton", 170, 400, undefined, "Great Vibes"], ["Bebas Neue", 210, 400, undefined, "Pacifico"]], "title"),
    mkV("key-herocaps", { layout: "poster", adapt: "auto", poster: { kind: "herocaps" }, big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(120, 64, 1.06, 700), cta: "outline" },
      [["#F6EFE6", "#2A2A2A", "#2F6BFF", { accent2: "#2A2A2A" }], ["#FBF7F2", "#2A2A2A", "#E0457B", { accent2: "#2A2A2A" }], ["#F3F1EC", "#1F2A1F", "#3F7A4A", { accent2: "#1F2A1F" }]], [["Manrope", 116, 800], ["Jost", 124, 700]], "title"),
    mkV("photo-stage", { layout: "poster", adapt: "photo-bg", poster: { kind: "stage", orb: true }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(150, 80, 1.04, 800), cta: "pill" },
      [["#F4EBD0", "#1E1E1E", "#D9574A"], ["#EEF3EA", "#1E1E1E", "#4F7F53"], ["#F1ECF9", "#1E1E1E", "#7A5AC8"]], [["Bricolage Grotesque", 150, 800], ["Archivo Black", 132, 400]], "title"),
    mkV("photo-behind", { layout: "poster", adapt: "photo-bg", poster: { kind: "behind" }, big: { mode: "full", numberHero: true, accent: "year" }, fonts: { title: LG, sans: SANS }, title: up(430, 200, 0.98), cta: "outline" },
      [["#0F4C5C", "#FFFFFF", "#F2C879"], ["#3A2E5C", "#FFFFFF", "#F5B8D0"], ["#5C1F2B", "#FFFFFF", "#F2C879"]], [["Anton", 320], ["Bebas Neue", 400]], "title"),
    mkV("photo-numbered", { layout: "poster", adapt: "photo-bg", poster: { kind: "numbered" }, big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(120, 64, 1.04, 800), cta: "pill" },
      [["#FFD21F", "#141414", "#D92B2B"], ["#FFFFFF", "#141414", "#D92B2B"], ["#F7C6D9", "#2A0A1E", "#B0124F"]], [["Montserrat", 112, 800], ["Bricolage Grotesque", 120, 800]], "title"),
    mkV("photo-side", { layout: "bigtype", adapt: "photo-bg", big: side({ numberHero: true, accent: "year" }), fonts: { title: "Anton", sans: SANS }, title: up(290, 120, 1.02), cta: "pill", ctaMode: "tab", number: "above" },
      [["#F4EBD0", "#1E1E1E", "#D9574A"], ["#EEF3EA", "#1E1E1E", "#4F7F53"], ["#F1ECF9", "#1E1E1E", "#7A5AC8"]], [["League Gothic", 360], ["Oswald", 250, 700]], "title"),
  ],
};
const V17: Record<string, V[]> = {
  // Группа A: сетка 2×2 с новым центральным элементом.
  qa: [
    mkV("pennant-cream", { ...Q("pennant"), big: { mode: "full", numberHero: true, accent: "number" }, fonts: { title: "Cormorant Garamond", sans: SANS }, title: up(120, 56, 1.06, 600, 2), cta: "pill", gutter: 8 },
      [["#F6EFE4", "#2A211B", "#A8553A"], ["#F3EEF6", "#2B2440", "#7A5AC8"], ["#EEF3EA", "#1F2A1F", "#3F7A4A"]], [["Prata", 96, 400], [PF, 104, 600]], "title"),
    mkV("pennant-ink", { ...Q("pennant"), big: { mode: "full", numberHero: true, accent: "year" }, fonts: { title: LG, sans: SANS }, title: up(190, 90, 1.0), cta: "pill", gutter: 6 },
      [["#141414", "#FFFFFF", "#FFD21F", { onAccent: "#141414" }], ["#2A0A14", "#FFFFFF", "#FF8AB3", { onAccent: "#141414" }], ["#0F2233", "#FFFFFF", "#7DD3FC", { onAccent: "#141414" }]], [["Anton", 140], ["Bebas Neue", 180]], "title"),
    mkV("paper-serif", { ...Q("paper"), big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(120, 60, 1.06, 600), cta: "pill", gutter: 14 },
      [["#FFFDF8", "#231F1C", "#C2553F"], ["#FFFDF8", "#1F2430", "#3F5FBF"], ["#FFFDF8", "#1F2A1F", "#3F7A4A"]], [["DM Serif Display", 116, 400], ["Lora", 108, 600]], "title"),
    mkV("paper-caps", { ...Q("paper"), big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Tenor Sans", sans: SANS }, title: up(96, 52, 1.12, 400, 6), cta: "pill", gutter: 18 },
      [["#FFFDF8", "#231F1C", "#B0124F"], ["#FFFDF8", "#231F1C", "#B5651D"], ["#FFFDF8", "#231F1C", "#0E7C66"]], [["Jost", 100, 500], ["Montserrat", 92, 600]], "title"),
    mkV("bubbles-serif", { ...Q("bubbles"), big: { mode: "full", italicAlt: true }, fonts: { title: PF, sans: SANS }, title: tc(92, 54, 1.0, 500), cta: "pill", gutter: 6 },
      [["#FFFFFF", "#231F1C", "#C2185B"], ["#FFF8EE", "#2A211B", "#B5651D"], ["#F3EEF6", "#2B2440", "#7A5AC8"]], [["Lora", 88, 500], ["Cormorant Garamond", 104, 600]], "title"),
    mkV("bubbles-bold", { ...Q("bubbles"), big: { mode: "full" }, fonts: { title: "Poppins", sans: SANS }, title: tc(84, 50, 1.0, 700), cta: "pill", gutter: 6 },
      [["#141414", "#FFFFFF", "#FFD21F", { onAccent: "#141414" }], ["#FFFFFF", "#141414", "#E3262B"], ["#1F3FD6", "#FFFFFF", "#FFD91A", { onAccent: "#141414" }]], [["Manrope", 84, 800], ["Bricolage Grotesque", 88, 800]], "title"),
    mkV("torn-script", { ...Q("tornband"), big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS, script: "Parisienne" }, title: up(210, 100, 1.0), cta: "pill", gutter: 6 },
      [["#FFFDF8", "#1E1E1E", "#D9274F"], ["#141414", "#FFFFFF", "#FFB347"], ["#F4EBD0", "#2A211B", "#A8553A"]], [["Anton", 150, 400, undefined, "Great Vibes"], ["Oswald", 150, 700, undefined, "Pacifico"]], "title"),
    mkV("torn-serif", { ...Q("tornband"), big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Abril Fatface", sans: SANS, script: "Great Vibes" }, title: tc(130, 70, 1.04), cta: "pill", gutter: 6 },
      [["#FBE9E7", "#3A1F1F", "#C2553F"], ["#EEF3EA", "#1F2A1F", "#3F7A4A"], ["#F1ECF9", "#2B2440", "#7A5AC8"]], [["DM Serif Display", 130, 400, undefined, "Parisienne"], ["Yeseva One", 116, 400, undefined, "Marck Script"]], "title"),
  ],
  // Группа B: фото в фигурных окнах на цветном поле.
  qb: [
    mkV("arches-sand", { ...Q("arches"), big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(120, 60, 1.04, 600), cta: "outline" },
      [["#EFE4D2", "#2A211B", "#A8553A"], ["#E6ECE3", "#1F2A1F", "#3F7A4A"], ["#F3E3E6", "#3A1F2A", "#B0124F"]], [["Cormorant Garamond", 132, 600], ["Prata", 100, 400]], "title"),
    mkV("arches-deep", { ...Q("arches"), big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(190, 96, 1.0), cta: "pill" },
      [["#1F3B2C", "#F6EFE4", "#E8C37A", { onAccent: "#1F3B2C" }], ["#3A1626", "#FBEFF2", "#F5B8D0", { onAccent: "#3A1626" }], ["#16233F", "#F4F1EA", "#9CC4F2", { onAccent: "#16233F" }]], [["Anton", 136], ["Oswald", 132, 700]], "title"),
    mkV("booth-pop", { ...Q("booth"), big: { mode: "full", numberHero: true, accent: "number" }, fonts: { title: "Anton", sans: SANS }, title: up(190, 80, 1.02), cta: "pill" },
      [["#1F3FD6", "#FFFFFF", "#FFD91A", { accent2: "#FFFFFF", onAccent: "#141414" }], ["#D62B22", "#FFFFFF", "#FFE14A", { accent2: "#FFFFFF", onAccent: "#141414" }], ["#141414", "#FFFFFF", "#C6FF3D", { accent2: "#FFFFFF", onAccent: "#141414" }]], [["League Gothic", 250], ["Bebas Neue", 220]], "title"),
    mkV("booth-soft", { ...Q("booth", { flip: true }), big: { mode: "full", numberHero: true, accent: "year" }, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(170, 70, 1.04, 800), cta: "outline" },
      [["#F4EBD0", "#2A211B", "#A8553A", { accent2: "#2A211B" }], ["#FBE9E7", "#3A1F1F", "#C2185B", { accent2: "#3A1F1F" }], ["#E6ECE3", "#1F2A1F", "#3F7A4A", { accent2: "#1F2A1F" }]], [[PF, 160, 800], ["Abril Fatface", 150, 400]], "title"),
    mkV("masonry-clean", { ...Q("masonry"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(124, 62, 1.04, 800), cta: "pill" },
      [["#FFFFFF", "#171717", "#E3262B"], ["#F6EFE4", "#2A211B", "#B5651D"], ["#EEF2F8", "#16233F", "#2F6BFF"]], [["Manrope", 120, 800], ["Bricolage Grotesque", 128, 800]], "title"),
    mkV("masonry-dark", { ...Q("masonry", { flip: true }), align: "center", big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(220, 100, 1.0), cta: "pill" },
      [["#141414", "#FFFFFF", "#FFD21F", { onAccent: "#141414" }], ["#2A0A14", "#FFFFFF", "#FF8AB3", { onAccent: "#141414" }], ["#10261B", "#FFFFFF", "#9BE7B4", { onAccent: "#141414" }]], [["Anton", 150], ["Oswald", 150, 700]], "title"),
  ],
  // Группа C: полоса с цифрой, «змейка» с подписями, крест-накрест, заголовок с обводкой.
  qc: [
    mkV("band3-ink", { ...Q("band3"), big: { mode: "full", accent: "year" }, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(110, 54, 1.06, 700), cta: "pill" },
      [["#3A0D18", "#FFFFFF", "#F2C6A0"], ["#10261B", "#FFFFFF", "#E8C37A"], ["#16233F", "#FFFFFF", "#F5B8D0"]], [[PF, 104, 700], ["Cormorant Garamond", 124, 700]], "title"),
    mkV("band3-light", { ...Q("band3"), big: { mode: "full", accent: "year" }, fonts: { title: "Poppins", sans: SANS }, title: tc(100, 52, 1.06, 800), cta: "pill" },
      [["#FFFFFF", "#171717", "#E3262B"], ["#FFE14A", "#1B1B1B", "#1F3FD6"], ["#F6EFE4", "#2A211B", "#A8553A"]], [["Montserrat", 96, 800], ["Bricolage Grotesque", 104, 800]], "title"),
    mkV("xsplit-light", { ...Q("xsplit"), big: { mode: "full", accent: "number" }, fonts: { title: "Cormorant Garamond", sans: SANS }, title: tc(110, 56, 1.06, 600), cta: "pill", gutter: 10 },
      [["#FBF6EE", "#2A211B", "#A8553A"], ["#FBEFF2", "#3A1F2A", "#C2185B"], ["#EEF3EA", "#1F2A1F", "#3F7A4A"]], [["Prata", 90, 400], [PF, 98, 600]], "title"),
    mkV("xsplit-dark", { ...Q("xsplit"), big: { mode: "full", accent: "number" }, fonts: { title: "Poppins", sans: SANS }, title: tc(92, 52, 1.06, 700), cta: "pill", gutter: 8 },
      [["#141414", "#FFFFFF", "#FFD21F", { onAccent: "#141414" }], ["#16233F", "#FFFFFF", "#7DD3FC", { onAccent: "#141414" }], ["#3A0D18", "#FFFFFF", "#FF8AB3", { onAccent: "#141414" }]], [["Manrope", 92, 800], ["Jost", 100, 700]], "title"),
    mkV("quadout-pop", { ...Q("quadout"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Anton", sans: SANS }, title: up(200, 100, 1.06), cta: "pill", gutter: 8 },
      [["#141414", "#141414", "#FFD21F", { onAccent: "#141414" }], ["#141414", "#3A0A2A", "#FF8AD1", { onAccent: "#141414" }], ["#141414", "#0B2F7A", "#7DD3FC", { onAccent: "#141414" }]], [["Bowlby One SC", 130], ["Archivo Black", 140]], "title"),
    mkV("quadout-soft", { ...Q("quadout"), adapt: "auto", big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(150, 80, 1.06, 800), cta: "pill", gutter: 8 },
      [["#1A1A1A", "#1A1A1A", "#FFFFFF"], ["#1A1A1A", "#1A1A1A", "#FFE9A8"], ["#1A1A1A", "#1A1A1A", "#FFD0DE"]], [["Montserrat", 140, 800], ["Bricolage Grotesque", 150, 800]], "title"),
  ],
};
const V18: Record<string, V[]> = {
  // Группа A: по нашим самым кликаемым пинам.
  ta: [
    mkV("swash-peach", { ...T("swash"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Cormorant Garamond", sans: SANS, script: "Caveat" }, title: tc(150, 70, 1.0, 600), cta: "pill" },
      [["#FBF3EA", "#2A211B", "#C2553F", { soft: "#F6CDB4" }], ["#F6F1FA", "#2B2440", "#7A5AC8", { soft: "#DDD0F3" }], ["#F1F5EE", "#1F2A1F", "#3F7A4A", { soft: "#CFE0C8" }]], [[PF, 124, 600, undefined, "Caveat"], ["Prata", 112, 400, undefined, "Parisienne"]], "title"),
    mkV("swash-bold", { ...T("swash"), big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS, script: "Caveat" }, title: tc(124, 64, 1.02, 800), cta: "pill" },
      [["#FFF7F2", "#1E1E1E", "#E0457B", { soft: "#FFD0DE" }], ["#FFFBEA", "#1B1B1B", "#E5342A", { soft: "#FFE48A" }], ["#F2F7FF", "#16233F", "#2F6BFF", { soft: "#C9DBFF" }]], [["Bricolage Grotesque", 128, 800, undefined, "Caveat"], ["Archivo Black", 108, 400, undefined, "Caveat"]], "title"),
    mkV("yearsplit-navy", { ...T("yearsplit"), big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(120, 50, 1.06, 500), cta: "pill" },
      [["#0F1B2E", "#F4EFE6", "#E8C37A", { onAccent: "#0F1B2E" }], ["#2A0F1A", "#FBEFF2", "#F5B8D0", { onAccent: "#2A0F1A" }], ["#12261C", "#F6EFE4", "#B9E2A0", { onAccent: "#12261C" }]], [[PF, 116, 500], ["Cormorant Garamond", 136, 600]], "title"),
    mkV("yearsplit-light", { ...T("yearsplit", { flip: true }), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Anton", sans: SANS }, title: up(170, 60, 1.04), cta: "pill" },
      [["#F6EFE4", "#1E1E1E", "#C2553F"], ["#FFFFFF", "#141414", "#E3262B"], ["#FFE14A", "#1B1B1B", "#1F3FD6"]], [["League Gothic", 220], ["Oswald", 150, 700]], "title"),
    mkV("sandwich-taupe", { ...T("sandwich"), big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS }, title: tc(150, 70, 1.08, 600), cta: "pill" },
      [["#7E6A5C", "#FFFFFF", "#FFE9C9", { onAccent: "#2A211B" }], ["#5F7260", "#FFFFFF", "#F4F1C8", { onAccent: "#1F2A1F" }], ["#8E5F69", "#FFFFFF", "#FFE3EA", { onAccent: "#3A1F2A" }]], [["Cormorant Garamond", 170, 600], ["Prata", 130, 400]], "title"),
    mkV("sandwich-ink", { ...T("sandwich"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(230, 110, 1.0), cta: "pill" },
      [["#141414", "#FFFFFF", "#FFD21F", { onAccent: "#141414" }], ["#FFFFFF", "#141414", "#E3262B"], ["#1F3FD6", "#FFFFFF", "#FFD91A", { onAccent: "#141414" }]], [["Anton", 170], ["Bebas Neue", 210]], "title"),
  ],
  // Группа B: приёмы из наших топовых и из выдачи, которых в библиотеке не было.
  tb: [
    mkV("kraft-tag", { ...T("kraft"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Caveat", sans: SANS }, title: up(150, 80, 0.98, 700), cta: "pill" },
      [["#D8B48A", "#2A1D12", "#8A2B1E"], ["#F3EAD8", "#2A211B", "#1F6B4A"], ["#EBD3C4", "#3A1F2A", "#B0124F"]], [["Caveat", 150, 700], ["Caveat", 140, 600]], "title"),
    mkV("kraft-top", { ...T("kraft", { flip: true }), big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Caveat", sans: SANS }, title: tc(150, 80, 0.98, 700), cta: "pill" },
      [["#FFFDF6", "#1E1E1E", "#E3262B"], ["#FFF3B8", "#1B1B1B", "#1F3FD6"], ["#FFE1EA", "#3A1F2A", "#C2185B"]], [["Caveat", 150, 700], ["Caveat", 140, 600]], "title"),
    mkV("tornstrip-white", { ...T("tornstrip"), big: { mode: "full", numberHero: true, accent: "year" }, fonts: { title: "Oswald", sans: SANS, script: PF }, title: up(110, 52, 1.08, 600), cta: "outline" },
      [["#FFFFFF", "#1E1E1E", "#B5651D"], ["#FBF6EE", "#2A211B", "#A8553A"], ["#FFFFFF", "#16233F", "#2F6BFF"]], [["Antonio", 110, 600], ["Fjalla One", 96, 400]], "title"),
    mkV("tornstrip-dark", { ...T("tornstrip", { flip: true }), big: { mode: "full", numberHero: true, accent: "number" }, fonts: { title: "Bodoni Moda", sans: SANS, script: PF }, title: up(84, 44, 1.1, 700), cta: "pill" },
      [["#17171A", "#FFFFFF", "#E8C37A", { onAccent: "#17171A" }], ["#2A0F1A", "#FFFFFF", "#F5B8D0", { onAccent: "#2A0F1A" }], ["#12261C", "#FFFFFF", "#B9E2A0", { onAccent: "#12261C" }]], [[PF, 80, 700], ["Cormorant Garamond", 96, 700]], "title"),
    mkV("swatches-serif", { ...T("swatches"), big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(120, 60, 1.04, 600), cta: "pill" },
      [["#FBF3EA", "#2A211B", "#A8553A"], ["#F6F1FA", "#2B2440", "#7A5AC8"], ["#FFFFFF", "#1E1E1E", "#C2185B"]], [["DM Serif Display", 116, 400], ["Cormorant Garamond", 132, 600]], "title"),
    mkV("swatches-bold", { ...T("swatches"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(112, 58, 1.04, 800), cta: "pill" },
      [["#141414", "#FFFFFF", "#FFD21F", { onAccent: "#141414" }], ["#FFFFFF", "#171717", "#E3262B"], ["#16233F", "#FFFFFF", "#7DD3FC", { onAccent: "#141414" }]], [["Manrope", 110, 800], ["Bricolage Grotesque", 116, 800]], "title"),
    mkV("didone-white", { ...T("didone"), big: { mode: "full" }, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(300, 100, 1.0, 500), cta: "pill" },
      [["#141414", "#FFFFFF", "#F2D9A0", { onAccent: "#141414" }], ["#141414", "#FFFFFF", "#F5B8D0", { onAccent: "#141414" }], ["#141414", "#FFFFFF", "#FFFFFF", { onAccent: "#141414" }]], [[PF, 300, 500], ["Abril Fatface", 300, 400]], "title"),
    mkV("didone-gothic", { ...T("didone"), big: { mode: "full" }, fonts: { title: LG, sans: SANS }, title: up(300, 100, 1.0), cta: "pill" },
      [["#141414", "#FFFFFF", "#FFD21F", { onAccent: "#141414" }], ["#141414", "#FFFFFF", "#FF8AB3", { onAccent: "#141414" }], ["#141414", "#FFFFFF", "#9BE7B4", { onAccent: "#141414" }]], [["Anton", 300], ["Bebas Neue", 300]], "title"),
    mkV("cornernum-dark", { ...T("cornernum"), big: { mode: "full", accent: "year" }, fonts: { title: "Cormorant Garamond", sans: SANS }, title: up(120, 56, 1.04, 500), cta: "pill" },
      [["#1C1712", "#F4E3CF", "#F2A36B", { onAccent: "#1C1712" }], ["#1A1022", "#F1E6FA", "#C9A6FF", { onAccent: "#1A1022" }], ["#101C16", "#E9F2E6", "#9BE7B4", { onAccent: "#101C16" }]], [["Prata", 96, 400], [PF, 100, 500]], "title"),
    mkV("cornernum-light", { ...T("cornernum", { flip: true }), big: { mode: "full", accent: "focus" }, fonts: { title: LG, sans: SANS }, title: up(190, 80, 1.0), cta: "pill" },
      [["#F6EFE4", "#1E1E1E", "#C2553F"], ["#FFFFFF", "#141414", "#E3262B"], ["#FBEFF2", "#3A1F2A", "#C2185B"]], [["Anton", 130], ["Oswald", 124, 700]], "title"),
  ],
};
const NEU: Pl[] = [["#1A1A1A", "#FFFFFF", "#F2D9A0"], ["#1A1A1A", "#FFFFFF", "#F5B8D0"], ["#1A1A1A", "#FFFFFF", "#BFE3FF"]];
const WR: Pl[] = [["#FFFFFF", "#111111", "#E3262B"], ["#FFFFFF", "#111111", "#1F3FD6"], ["#FFFFFF", "#111111", "#0E8A5F"]];
const WP: Pl[] = [["#FFFFFF", "#111111", "#E0257B"], ["#FFFFFF", "#111111", "#F26A1B", { onAccent: "#111111" }], ["#FFFFFF", "#111111", "#6A3DE8"]];
const V19: Record<string, V[]> = {
  // Стекло: место карточки и её цвет берутся из фото.
  ga: [
    mkV("glass-card-serif", { ...G("card"), big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(120, 60, 1.06, 600), cta: "pill" }, NEU, [["DM Serif Display", 116, 400], ["Cormorant Garamond", 136, 600]], "title"),
    mkV("glass-card-light", { ...G("card", { dark: false }), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(108, 56, 1.06, 800), cta: "pill" }, NEU, [["Manrope", 106, 800], ["Bricolage Grotesque", 112, 800]], "title"),
    mkV("glass-frame-caps", { ...G("frame"), big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: "Tenor Sans", sans: SANS }, title: up(92, 50, 1.12, 400, 5), cta: "pill" }, NEU, [["Jost", 96, 500], ["Montserrat", 88, 600]], "title"),
    mkV("glass-frame-light", { ...G("frame", { dark: false }), big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(112, 58, 1.06, 700), cta: "pill" }, NEU, [[PF, 108, 700], ["Prata", 96, 400]], "title"),
    mkV("glass-bar-gothic", { ...G("bar"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(220, 100, 1.0), cta: "pill" }, NEU, [["Anton", 150], ["Oswald", 150, 700]], "title"),
    mkV("glass-bar-light", { ...G("bar", { dark: false }), big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(124, 62, 1.04, 700), cta: "pill" }, NEU, [["Abril Fatface", 112, 400], ["Lora", 112, 600]], "title"),
  ],
  // Крупный текст по фото: встаёт у свободного края, цвет выделения и обводки из фото.
  gb: [
    mkV("glass-lines-bold", { ...G("lines"), big: { mode: "full" }, fonts: { title: "Poppins", sans: SANS }, title: tc(96, 54, 1.0, 800), cta: "pill" }, NEU, [["Manrope", 96, 800], ["Bricolage Grotesque", 100, 800]], "title"),
    mkV("glass-lines-light", { ...G("lines", { dark: false }), big: { mode: "full" }, fonts: { title: PF, sans: SANS }, title: tc(100, 56, 1.0, 600), radius: 10, cta: "pill" }, NEU, [["Lora", 96, 600], ["DM Serif Display", 100, 400]], "title"),
    mkV("big-shade-gothic", { ...G("shade"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(260, 120, 1.0), cta: "pill" }, NEU, [["Anton", 180], ["Bebas Neue", 230]], "title"),
    mkV("big-shade-serif", { ...G("shade"), big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(160, 80, 1.04, 700), cta: "pill" }, NEU, [["Bodoni Moda", 160, 700], ["Cormorant Garamond", 190, 700]], "title"),
    mkV("big-outline-pop", { ...G("outline"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(150, 80, 1.06, 800), cta: "pill" }, NEU, [["Montserrat", 140, 800], ["Bricolage Grotesque", 150, 800]], "title"),
    mkV("big-outline-caps", { ...G("outline"), big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Anton", sans: SANS }, title: up(190, 100, 1.06), cta: "pill" }, NEU, [["Archivo Black", 140], ["Oswald", 170, 700]], "title"),
  ],
  // Чисто белые коллажи с одним акцентным цветом.
  wa: [
    mkV("white-top-bold", { ...WH("wtop"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(124, 62, 1.04, 800), cta: "pill" }, WR, [["Manrope", 120, 800], ["Bricolage Grotesque", 128, 800]], "title"),
    mkV("white-top-serif", { ...WH("wtop"), align: "center", radius: 26, big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(124, 62, 1.04, 600), cta: "pill" }, WP, [["DM Serif Display", 120, 400], ["Cormorant Garamond", 140, 600]], "title"),
    mkV("white-mid-gothic", { ...WH("wmid"), big: { mode: "full", accent: "year", numberHero: true, inlineNumber: true }, fonts: { title: LG, sans: SANS }, title: up(210, 100, 1.0), cta: "pill" }, WR, [["Anton", 150], ["Oswald", 150, 700]], "title"),
    mkV("white-hero3-serif", { ...WH("whero3"), big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Bodoni Moda", sans: SANS }, title: tc(112, 58, 1.04, 700), cta: "pill" }, WP, [[PF, 108, 700], ["Abril Fatface", 100, 400]], "title"),
    mkV("white-stair-bold", { ...WH("wstair"), big: { mode: "full", accent: "focus" }, fonts: { title: "Poppins", sans: SANS }, title: tc(84, 46, 1.06, 800), cta: "pill" }, WR, [["Montserrat", 80, 800], ["Bricolage Grotesque", 86, 800]], "title"),
    mkV("white-stair-serif", { ...WH("wstair"), radius: 22, big: { mode: "full", accent: "focus", italicAccent: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(88, 48, 1.06, 600), cta: "outline" }, WP, [["DM Serif Display", 84, 400], ["Lora", 80, 600]], "title"),
  ],
  // Чисто белые пины с вырезанной фигурой и одним акцентным цветом.
  wc: [
    mkV("wc-stripe-gothic", { ...WH("cstripe"), big: { mode: "full", accent: "year" }, fonts: { title: "Anton", sans: SANS }, title: up(150, 70, 1.04), cta: "pill" }, WR, [["League Gothic", 200], ["Oswald", 140, 700]], "title"),
    mkV("wc-stripe-serif", { ...WH("cstripe", { flip: true }), big: { mode: "full", accent: "focus" }, fonts: { title: "Bodoni Moda", sans: SANS }, title: up(110, 54, 1.06, 700), cta: "pill" }, WP, [[PF, 104, 700], ["Abril Fatface", 96, 400]], "title"),
    mkV("wc-frame-serif", { ...WH("cframe"), big: { mode: "full", accent: "focus", italicAccent: true, numberHero: true, inlineNumber: true }, fonts: { title: PF, sans: SANS, script: PF }, title: tc(124, 62, 1.04, 600), cta: "pill" }, WR, [["DM Serif Display", 120, 400], ["Cormorant Garamond", 140, 600]], "title"),
    mkV("wc-frame-caps", { ...WH("cframe"), big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Tenor Sans", sans: SANS }, title: up(100, 52, 1.1, 400, 5), cta: "pill" }, WP, [["Jost", 104, 500], ["Montserrat", 92, 700]], "title"),
    mkV("wc-stage-red", { layout: "poster", poster: { kind: "stage" }, big: { mode: "full", accent: "focus", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(150, 80, 1.04, 800), cta: "pill" }, WR, [["Bricolage Grotesque", 150, 800], ["Archivo Black", 128, 400]], "title"),
    mkV("wc-sidelist-red", { layout: "poster", poster: { kind: "sidelist" }, big: { mode: "full", accent: "number", numberHero: true, inlineNumber: true }, fonts: { title: "Poppins", sans: SANS }, title: tc(110, 58, 1.04, 800), cta: "pill" }, WR, [["Manrope", 108, 800], ["Bricolage Grotesque", 112, 800]], "title"),
  ],
};

const VARIANTS: Record<string, V[]> = { ...V16, ...V17, ...V18, ...V19 };
const GROUP_NAME: Record<string, string> = {
  stage: "Фигура без фона и заголовок", behind: "Буквы за фигурой", outline: "Заголовок с обводкой", brushline: "Строка на мазке", diagonal: "Четыре фото наискось",
  diamond: "Шесть фото и ромб", numbered: "Четыре фото с номерами", herocaps: "Большое фото и три с подписями", sidelist: "Фигура и список", stickers: "Доска с ярлыками",
  adapt: "Цвет под ключ или фото", qa: "Коллаж 2×2 с центром", qb: "Коллаж в окнах", qc: "Коллаж с полосой и крестом",
  ta: "По топовым: мазок, год, бутерброд", tb: "По топовым: ярлык, лента, цвета, слово", ga: "Стекло по фото", gb: "Крупный текст по фото", wa: "Белый коллаж", wc: "Белый с фигурой",
};
/** Приставка id стилей этой пачки (после `zxw:`). */
export const TOP_PREFIX = "tp-";
export const TOP_STYLES: Array<{ id: string; name: string; studio: StudioSpec; palettes: CanvasPalette[] }> = Object.entries(VARIANTS).flatMap(([group, list]) =>
  list.map((v) => ({ id: `${TOP_PREFIX}${group}-${v.id}`, name: `${GROUP_NAME[group] ?? group}, ${v.id}`, studio: v.spec, palettes: v.pals.map((p) => ({ ...p, id: `tp-${group}-${p.id.slice(3)}`, name: `${group} ${p.name}` })) })));
