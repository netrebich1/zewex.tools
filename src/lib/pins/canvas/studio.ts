/**
 * Studio — второй рендер Canvas-пинов (2026-12): готовые композиции с точной типографикой
 * вместо конструктора из «китов». Стиль с полем `studio` (StyleSpec → CanvasRecipe.studio)
 * целиком рисуется здесь; engine.ts только передаёт управление.
 *
 * Принципы: фото — главное (без фильтров и случайных плашек), один спокойный цвет панели из
 * палитры стиля, крупный заголовок с ровными по длине строками, мелкие надписи капсом в разрядку,
 * тонкие линии вместо «громких» элементов. Шрифты — только те, что стоят на сервере.
 *
 * Раскладки на 1 фото: panel (панель сверху/снизу), overlay (текст на фото по градиенту),
 * card (карточка на фото), window (окно-арка на цветном поле), label (ярлык в рамке на фото).
 * band (лента на фото), matte (фото в паспарту и подпись).
 * На 4 фото: footer-grid (сетка и панель снизу), grid-label (сетка 2×2 и ярлык по центру), header-grid (шапка и сетка),
 * hero-row (большое фото и ряд из трёх), band-middle (лента между рядами),
 * hero-side (большое слева, три справа), windows (четыре окна и заголовок между рядами).
 */
import { PIN_H as H, PIN_W as W, drawSmartCover, toAccent, type SubjectRect } from "./crop";
import { fontSupports, familyWeights, loadFontFamilies } from "./fonts";
import { roundRect } from "./decor";
import { fontLacksLang, hasTallCaps, ideasWord, langPack, stickerWord } from "./lang";
import { getHost, type Ctx2D, type HostImage } from "./host";
import type { CanvasPalette } from "./recipe";
import { dominantColors, hexToRgb, rgbToHsl } from "./palette";

export type StudioLayout =
  | "panel" | "overlay" | "card" | "window" | "label" | "band" | "matte" | "highlight"
  | "grid-label" | "grid-highlight" | "strips" | "header-grid" | "footer-grid" | "hero-row" | "band-middle" | "hero-side" | "windows"
  // По образцу ИИ-шаблонов с лучшими переходами (2026-12-11): крупный набор, матовое стекло, печать на сетке 2×2.
  | "bigtype" | "glass" | "badge-quad"
  // Лёгкий коллаж на 2–4 фото с крупным набором (2026-12-11).
  | "collage"
  // Декоративные виды на 1 фото (deco) и на 2–4 фото (deco-multi): рамка, наклейка, полароид, арка, круг, волна, диагональ (2026-12-11).
  | "deco" | "deco-multi"
  // Плакаты по образцам владельца (2026-12-16): фигура на поле, буквы за фигурой, обводка, мазок, диагональ, ромб, подписи.
  | "poster"
  // Коллажи на 4 фото по разбору выдачи (2026-12-16).
  | "quad4"
  // Пины на 1-2 фото по нашим топовым (2026-12-16).
  | "top1"
  // Стекло и крупный текст по фото; белые коллажи и белые пины с фигурой (2026-12-16).
  | "tobi" | "white"
  // Пачка «2027»: наклейки, ленты, свечение, узорные рамки, бенто-коллажи, доски (2026-12-18).
  | "mod"
  // Весенний круг 2027: «под ИИ-пин», топики, текстовые пины, коллажи на 4 и 6 фото, новые форматы (2026-12-26).
  | "spr";

export interface StudioSpec {
  layout: StudioLayout;
  /** Запасные шрифтовые пары шаблона: в разных прогонах берётся разная (по seed), первая — основная из fonts/title. */
  fontPool?: Array<{ fonts: StudioSpec["fonts"]; title: StudioSpec["title"]; squeeze?: number }>;
  /** Палитры шаблона чередуются по seed (а не подбираются по тону фото). */
  rotate?: boolean;
  /** Без сердечек, звёздочек и прочих «милых» значков (мужские шаблоны, studioTopMen.ts). */
  plain?: boolean;
  /** Для panel: где панель с текстом. */
  pos?: "top" | "bottom";
  fonts: { title: string; sans: string; script?: string };
  title: {
    case: "upper" | "title";
    weight: number;
    /** Кегль заголовка, px на ширину 1000. */
    max: number; min: number;
    leading: number;
    tracking?: number;
    /** Последнее слово — рукописным шрифтом на отдельной строке. */
    scriptLast?: boolean;
  };
  align?: "left" | "center";
  /** Цифра «идей»: строкой над заголовком или круглым значком на фото. */
  number?: "above" | "badge";
  cta?: "pill" | "outline" | "text";
  /** Где стоит призыв: inline — в макете (по умолчанию); none — без призыва; tab — ярлык у нижнего края пина со стрелкой вниз
   *  (под пином в Pinterest стоит кнопка перехода); arrow — только круглая стрелка вниз у нижнего края. */
  ctaMode?: "inline" | "none" | "tab" | "arrow";
  /** Украшение блока: линия с ромбом, точки-конфетти, звёздочки, фестончатый край панели. */
  decor?: "diamond" | "dots" | "stars" | "scallop" | "frame" | "bar" | "corners";
  /** panel: фото с отступом от краёв и скруглёнными углами (вид «карточки»). */
  inset?: boolean;
  /** hero-side: большое фото справa, три слева. */
  flip?: boolean;
  /** Форма окна фото (window / windows). */
  shape?: "arch" | "round";
  radius?: number;
  gutter?: number;
  /** Панель залита акцентом (текст — цветом onAccent). */
  invert?: boolean;
  /**
   * bigtype: сверхкрупный заголовок по слову в строке. side — фото справа, слева поле цвета фото; full — фото на весь
   * пин, набор внизу; split — фото слева, цветная панель справа. numberHero — цифра идей первой, самой крупной строкой.
   * accent — какая строка красится акцентом; alt — цифра и год вторым шрифтом (fonts.script); tint — обработка фото;
   * solid — поле ровного цвета палитры (а не цвета края фото).
   */
  big?: { mode: "side" | "full" | "split" | "center" | "band-top" | "band-bottom" | "ribbon" | "brush"; /** Зеркальная раскладка для side/split: объект слева, набор справа (само фото не переворачивается). */ flip?: boolean; /** Служебное: рисуем в отражённых координатах. */ mirrored?: boolean; /** Набор в ширину: выделение акцентного слова маркером, подчёркиванием или плашкой. */ mark?: "highlight" | "underline" | "box"; /** Фигура без фона: цветной круг или арка за ней. */ orb?: "circle" | "arch" | "brush"; orbColor?: string; /** Наклейка-звезда с короткой подписью у фигуры без фона. */ sticker?: string; /** center: весь набор цветом акцента, выделенная строка — белым. */ colorText?: boolean; /** center: набор в ширину (2–3 строки) по затемнённому фото. */ wide?: boolean; numberHero?: boolean; /** Цифра идей первым словом заголовка («27 Edgy Outfits»). */ inlineNumber?: boolean; /** Курсив: у цифры и года (alt) и у акцентной строки. */ italicAlt?: boolean; italicAccent?: boolean; accent?: "first" | "last" | "focus" | "year" | "number"; alt?: boolean; tint?: "mono" | "sepia"; solid?: boolean; /** Сжатие букв по ширине (0.6–1): узкая антиква из обычной. */ squeeze?: number };
  /** glass: где матовая карточка и тёмное ли стекло. */
  glass?: { pos: "center" | "bottom" | "side"; dark?: boolean };
  /** badge-quad: форма печати по центру сетки. */
  badgeShape?: "plaque" | "scallop" | "ticket" | "diamond";
  /** collage: сетка фото (quad 2×2, hero2 — большое + 2, hero3 — большое + 3, cols3/cols2 — вертикальные полосы, side3 — большое слева + 3 справа)
   *  и место набора (top/bottom — поле, middle — полоса между рядами, card — карточка по центру). Набор берёт настройки big (акцент, курсив, цифра). */
  collage?: { grid: "quad" | "hero2" | "hero3" | "cols3" | "cols2" | "side3"
    /** 2 фото друг над другом; 4 полосы; 6 фото: 2×3, 3×2, два крупных + четыре; 8 фото: 4×2, два + три + три, кольцо 3×3 с набором в центре. */
    | "rows2" | "cols4" | "g23" | "g32" | "top2bot4" | "g42" | "mix8" | "ring8"
    /** hero4 — большое фото и лента из четырёх; mosaic6 — крупный кадр, два сбоку и три снизу. */
    | "hero4" | "mosaic6";
    /** overlay — фото встык, набор по затемнению в центре; hero — набор по нижней части большого фото, призыв отдельной полосой внизу. */
    text: "top" | "middle" | "bottom" | "card" | "overlay" | "hero"; /** Заголовок на большую часть высоты поля. */ tall?: boolean; /** Узкая строка-шапка вместо крупного набора. */ slim?: boolean; margin?: number; radius?: number; /** Кружок с номером в углу каждого фото. */ numbered?: boolean };
  /** deco: вид декоративной раскладки, место набора, зеркало, форма наклейки с цифрой и её подпись. */
  deco?: { kind: "frame" | "sticker" | "polaroid" | "duo" | "vertical" | "arch" | "circle" | "wave" | "diagonal"
    /** carousel — карточка по центру и края соседних кадров (3 фото); scrap — доска из наклонённых карточек со скотчем (4 фото). */
    | "carousel" | "scrap"; pos?: "top" | "bottom"; flip?: boolean; shape?: "burst" | "circle"; label?: string; two?: boolean; stagger?: boolean; radius?: number };
  /** poster: stage — заголовок сверху, фигура без фона внизу; behind — сверхкрупные буквы за фигурой (masthead — журнальная шапка за головой);
   *  outline — заголовок с обводкой и объёмом по фото; brushline — строка на мазке кисти и круглая печать; diagonal — 4 фото наискось;
   *  diamond — 6 фото и ромб; numbered — шапка и 4 фото с номерами; herocaps — большое фото и 3 с подписями; sidelist — фигура и список;
   *  stickers — доска-скрапбук с ярлыками. duo — фото или фигура в два цвета палитры. */
  /** Цвет под ключ или фото (adaptArgs): key | photo | photo-bg | auto. */
  adapt?: "key" | "photo" | "photo-bg" | "auto";
  /** tobi: стекло или крупный текст; место (pos) по умолчанию выбирается по фото, цвет стекла и выделения — из фото. */
  tobi?: { kind: "card" | "frame" | "bar" | "lines" | "shade" | "outline"; pos?: "auto" | "top" | "bottom"; dark?: boolean };
  /** white: белые коллажи (w*) и белые пины с вырезанной фигурой (c*). */
  /** mod: вид пина пачки «2027»; pat — узор фона, n — число фото (bento, board, gallery). Декор: gallery — фото в рамах, chip — карточка-выкраска, mood — мудборд. */
  mod?: { kind: "sticker" | "tape" | "aura" | "frame" | "ticker" | "corner" | "bento" | "duo" | "board" | "cutboard" | "cutsticker" | "gallery" | "chip" | "mood" | "triptych" | "pane" | "tag" | "stamp" | "film" | "numfill"; pos?: "auto" | "top" | "bottom" | "mid"; pat?: "solid" | "grid" | "dots" | "checker" | "plaid" | "stripes" | "aura" | "paper" | "terrazzo" | "scallop" | "linen"; n?: 2 | 3 | 4 | 6; flip?: boolean; inv?: boolean; align?: "left" | "center" };
  /** spr: вид пина весеннего круга 2027; n — число фото (pastel, thumbs), v — вариант сетки, num — вид значка с числом. */
  spr?: { kind: "cover" | "dream" | "glow" | "glasslines" | "topicbar" | "topictop" | "scribble" | "bars" | "veil" | "brut" | "knock" | "editorial" | "story" | "facts"
    | "pinwheel" | "tiles2" | "cross4" | "pastel" | "stamps4" | "thumbs" | "ring6" | "tiles6" | "searchbar" | "ask" | "zoom" | "boardui" | "note"
    | "glasscard" | "bigmin" | "echo" | "sticker" | "smallbig" | "badge" | "scrap" | "plaid";
    pos?: "auto" | "top" | "bottom" | "mid"; flip?: boolean; inv?: boolean; n?: 4 | 6; v?: 1 | 2; num?: "leaf" | "pill" | "inline" };
  white?: { kind: "wtop" | "wmid" | "whero3" | "wstair" | "cstripe" | "cframe"; flip?: boolean };
  /** top1: вид пина по нашим топовым. */
  top?: { kind: "swash" | "yearsplit" | "sandwich" | "sidecol" | "checklist" | "kraft" | "tornstrip" | "swatches" | "didone" | "cornernum" | "archline" | "ribbon" | "tiles"; flip?: boolean };
  /** quad4: вид коллажа на 4 фото. */
  quad?: { kind: "pennant" | "band3" | "paper" | "bubbles" | "quadout" | "arches" | "circles" | "booth" | "masonry" | "zigzag" | "xsplit" | "tornband" | "numhead"; flip?: boolean };
  poster?: { kind: "stage" | "behind" | "outline" | "brushline" | "diagonal" | "diamond" | "numbered" | "herocaps" | "sidelist" | "stickers"; duo?: boolean; flip?: boolean; orb?: boolean; sticker?: string; masthead?: boolean };
}

export interface StudioArgs {
  studio: StudioSpec;
  palette: CanvasPalette;
  /** Все палитры стиля: если заданы, берётся ближайшая по тону к фото (см. matchPalette). */
  palettes?: CanvasPalette[];
  photos: HostImage[];
  subjects?: Array<SubjectRect | null | undefined>;
  accent?: string;
  /** titleNum / focusNum — форма заголовка после числа 5+ (польский, украинский): ставится, когда число стоит рядом с заголовком. */
  text: { title: string; kicker?: string; cta?: string; focus?: string; titleNum?: string; focusNum?: string;
    /** spr: строка-обещание под заголовком (или вопрос для вида ask) и поисковый запрос для вида searchbar; нет — берутся универсальные подписи и заголовок. */
    sub?: string; query?: string };
  domain?: string;
  ideaCount?: number;
  seed?: number;
  /** Язык текста (рецепт сайта): для языков со словарём (canvas/lang.ts) — свой регистр, ярлыки и слово под числом. */
  lang?: string;
  /** Письменность текста: шрифт без неё заменяется запасным. */
  script?: string;
  /**
   * Вырезанный главный объект первого фото: PNG с прозрачным фоном того же размера, что фото (без обрезки).
   * bigtype рисует его поверх заголовка (текст уходит за объект), а на ровном поле (solid) ставит без фона,
   * если объект не обрезан краями кадра (cutoutFree). Рамка объекта — subjects[0].
   */
  cutout?: HostImage | null;
  cutoutFree?: boolean;
  /** Вырезка чистая, объект не касается верха и боков кадра, но срезан низом (портрет по плечи): годится «буквам за фигурой». */
  cutoutBust?: boolean;
  /** Универсальные подписи по нише (studioCaptions): ярлыки, строка на мазке, слоган. Нет — раскладка рисуется без них. */
  captions?: { tags: string[]; label?: string; line?: string };
}

interface Box { x: number; y: number; w: number; h: number }
interface Tone { bg: string; ink: string; accent: string; onAccent: string; soft: string }
interface Item { h: number; gap: number; draw(x: number, w: number, top: number, align: "left" | "center"): void }
interface Block { h: number; draw(x: number, w: number, top: number, align?: "left" | "center"): void }

const M = 60;
const FALLBACK = { title: "Playfair Display", sans: "Montserrat", script: "Marck Script" };

/* ---------- цвет ---------- */

function rgb(hex: string): [number, number, number] {
  let v = hex.replace("#", "");
  if (v.length === 3) v = v.split("").map((c) => c + c).join("");
  const n = parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgba = (hex: string, a: number) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; };
function mix(a: string, b: string, t: number): string {
  const x = rgb(a), y = rgb(b);
  return "#" + x.map((c, i) => Math.round(c + (y[i] - c) * t).toString(16).padStart(2, "0")).join("");
}
function lum(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Акцент, читаемый на фоне: если контраст мал — тянем к цвету текста. */
function readable(color: string, bg: string, ink: string, min = 3): string {
  let c = color;
  for (let i = 0; i < 6 && ratio(c, bg) < min; i++) c = mix(c, ink, 0.25);
  return c;
}

function toneOf(p: CanvasPalette, invert?: boolean): Tone {
  if (invert) return { bg: p.accent, ink: p.onAccent, accent: p.onAccent, onAccent: p.accent, soft: mix(p.accent, p.onAccent, 0.18) };
  return { bg: p.bg, ink: p.fg, accent: readable(p.accent, p.bg, p.fg), onAccent: p.onAccent, soft: p.soft };
}

/* ---------- палитра под фото ---------- */

const hueOf = (hex: string) => rgbToHsl(hexToRgb(hex));
const hueDist = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/**
 * Палитра, которая смотрится цельно с фото. Берём главный цветной тон фото (самый весомый из насыщенных
 * доминант всех кадров) и оцениваем палитры стиля: «характерный» цвет палитры (более насыщенный из фона и
 * акцента) должен быть близок по тону (соседние цвета) — либо палитра нейтральная. Из двух лучших выбирает
 * seed, чтобы пины одного шаблона не были одинаковыми. У бесцветных фото выбор остаётся за seed.
 */
export function matchPalette(photos: HostImage[], palettes: CanvasPalette[] | undefined, fallback: CanvasPalette, seed: number): CanvasPalette {
  if (!palettes || palettes.length < 2) return fallback;
  let hx = 0, hy = 0, weight = 0;
  for (const img of photos.slice(0, 4)) {
    dominantColors(img).forEach((c, i) => {
      const { h, s, l } = hueOf(c);
      if (s < 0.22 || l < 0.15 || l > 0.88) return;
      const w = s * (1 - i * 0.12);
      hx += Math.cos((h * Math.PI) / 180) * w; hy += Math.sin((h * Math.PI) / 180) * w; weight += w;
    });
  }
  if (weight < 0.25) return fallback;
  const photoHue = ((Math.atan2(hy, hx) * 180) / Math.PI + 360) % 360;
  const scored = palettes.map((p, i) => {
    const b = hueOf(p.bg), ac = hueOf(p.accent);
    const main = b.s * (1 - Math.abs(b.l - 0.5)) >= ac.s * (1 - Math.abs(ac.l - 0.5)) * 0.8 ? b : ac;
    // Нейтральная палитра подходит к любому фото, но хуже точного попадания в тон.
    const score = main.s < 0.18 ? 55 : hueDist(main.h, photoHue);
    return { p, score, i };
  }).sort((x, y) => x.score - y.score || x.i - y.i);
  const top = scored.filter((x) => x.score <= scored[0].score + 25).slice(0, 2);
  return top[(seed >>> 3) % top.length].p;
}

/* ---------- текст ---------- */

function weightOf(family: string, w: number): number {
  const ws = familyWeights(family);
  if (!ws.length || ws.includes(w)) return w;
  return ws.reduce((best, x) => (Math.abs(x - w) < Math.abs(best - w) ? x : best), ws[0]);
}
const setFont = (ctx: Ctx2D, family: string, weight: number, size: number, italic = false) => { ctx.font = `${italic && !RS.noItalic ? "italic " : ""}${weightOf(family, weight)} ${Math.round(size)}px "${family}"`; };

/** Ширина строки с разрядкой (кернинг в разрядке не нужен — меряем по буквам). */
function trackedWidth(ctx: Ctx2D, text: string, tracking: number): number {
  if (!tracking) return ctx.measureText(text).width;
  const chars = [...text];
  return chars.reduce((s, c) => s + ctx.measureText(c).width, 0) + tracking * Math.max(0, chars.length - 1);
}
function drawTracked(ctx: Ctx2D, text: string, x: number, baseline: number, tracking: number): void {
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  if (!tracking) { ctx.fillText(text, x, baseline); return; }
  let cx = x;
  for (const c of [...text]) { ctx.fillText(c, cx, baseline); cx += ctx.measureText(c).width + tracking; }
}
function drawLine(ctx: Ctx2D, text: string, x: number, w: number, baseline: number, tracking: number, align: "left" | "center"): number {
  const tw = trackedWidth(ctx, text, tracking);
  drawTracked(ctx, text, align === "left" ? x : x + (w - tw) / 2, baseline, tracking);
  return tw;
}

/** Разбивка слов на k строк с минимальной самой длинной строкой (ровный «флажок»); null — не влезает. */
function balance(ctx: Ctx2D, words: string[], k: number, maxW: number, tracking: number): string[] | null {
  const n = words.length;
  if (k > n) return null;
  const width = (a: number, b: number) => trackedWidth(ctx, words.slice(a, b).join(" "), tracking);
  let best: number[] | null = null, bestMax = Infinity;
  const walk = (start: number, left: number, cuts: number[], curMax: number) => {
    if (curMax >= bestMax) return;
    if (left === 1) {
      const wd = width(start, n);
      if (wd > maxW) return;
      const m = Math.max(curMax, wd);
      if (m < bestMax) { bestMax = m; best = [...cuts]; }
      return;
    }
    for (let end = start + 1; end <= n - (left - 1); end++) {
      const wd = width(start, end);
      if (wd > maxW) break;
      walk(end, left - 1, [...cuts, end], Math.max(curMax, wd));
    }
  };
  walk(0, k, [], 0);
  if (!best) return null;
  const cuts = [0, ...(best as number[]), n];
  return cuts.slice(0, -1).map((c, i) => words.slice(c, cuts[i + 1]).join(" "));
}

function fitTitle(ctx: Ctx2D, text: string, family: string, weight: number, t: StudioSpec["title"], maxW: number, maxH: number, maxLines = 3) {
  const words = text.split(/\s+/).filter(Boolean);
  const tr = (size: number) => (t.tracking ?? 0) * (size / 100);
  for (let pass = 0; pass < 2; pass++) {
    const lo = pass ? 34 : t.min, hi = pass ? t.min - 2 : t.max, lines = pass ? maxLines + 2 : maxLines;
    for (let size = hi; size >= lo; size -= 2) {
      setFont(ctx, family, weight, size);
      for (let k = 1; k <= Math.min(lines, Math.max(1, Math.ceil(words.length / 1.5))); k++) {
        if (k * size * t.leading > maxH) break;
        const got = balance(ctx, words, k, maxW, tr(size));
        if (got) return { size, lines: got, tracking: tr(size) };
      }
    }
  }
  setFont(ctx, family, weight, 34);
  return { size: 34, lines: [text], tracking: 0 };
}

/** Состояние текущего рендера. Отрисовка одного пина синхронная, другой пин в неё не вклинивается. */
/** noItalic — курсивные файлы шрифтов только латинские: на кириллице курсив не включаем, иначе вместо букв пустые рамки. */
const RS: { lang: string | null; numInline: boolean; numBadge: boolean; noItalic: boolean } = { lang: null, numInline: false, numBadge: false, noItalic: false };
/** Число идей текстом; отмечает, что число стоит рядом с заголовком (а не на значке). */
const numText = (a: StudioArgs) => { RS.numInline = true; return String(a.ideaCount); };
const titleText = (raw: string, mode: "upper" | "title") => {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (mode === "upper") return clean.toLocaleUpperCase();
  // Язык со словарём: регистр — как в тексте (по правилам языка), заглавной делаем только первую букву.
  if (RS.lang) return clean.replace(/^\S/, (m) => m.toLocaleUpperCase());
  return clean.replace(/(^|\s)\S/g, (m) => m.toLocaleUpperCase());
};

/* ---------- блок текста ---------- */

interface BlockOpts { maxW: number; maxH: number; tone: Tone; onPhoto?: boolean; noNumber?: boolean; noDomain?: boolean; scale?: number; /** Кегль цифры идей (иначе от кегля заголовка) и запрет медальона. */ numSize?: number; plainNumber?: boolean }

function buildBlock(ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>, o: BlockOpts): Block {
  const s = a.studio, tone = o.tone, k = o.scale ?? 1;
  const items: Item[] = [];
  const kicker = (a.text.kicker || "").trim().toLocaleUpperCase();
  const cta = (a.text.cta || "").trim();
  const domain = o.noDomain ? "" : (a.domain || "").trim().toLocaleLowerCase();
  const num = !o.noNumber && s.number === "above" && a.ideaCount ? numText(a) : "";

  if (s.decor === "bar") {
    // Короткая толстая черта акцентом над блоком.
    items.push({ h: 9 * k, gap: 0, draw: (x, w, top, al) => { ctx.fillStyle = tone.accent; ctx.fillRect(al === "left" ? x : x + w / 2 - 48 * k, top, 96 * k, 9 * k); } });
  }
  if (kicker) {
    const size = 30 * k, tr = 7.5 * k;
    items.push({ h: size, gap: items.length ? 30 * k : 0, draw: (x, w, top, al) => {
      setFont(ctx, f.sans, 700, size); ctx.fillStyle = o.onPhoto ? "rgba(255,255,255,.92)" : tone.accent;
      const tw = drawLine(ctx, kicker, x, w, top + size * 0.86, tr, al);
      if (s.decor === "diamond" && al === "center") {
        // Короткие линии по бокам надзаголовка.
        ctx.strokeStyle = rgba(tone.accent, 0.55); ctx.lineWidth = 2;
        const cy = top + size * 0.52, gap = 22, len = 56, cx = x + w / 2;
        ctx.beginPath(); ctx.moveTo(cx - tw / 2 - gap - len, cy); ctx.lineTo(cx - tw / 2 - gap, cy);
        ctx.moveTo(cx + tw / 2 + gap - tr, cy); ctx.lineTo(cx + tw / 2 + gap - tr + len, cy); ctx.stroke();
      }
    } });
  }
  if (num) {
    const size = o.numSize ?? Math.min(210, s.title.max * 1.7) * k;
    // Высоту цифры берём по самому шрифту: у узких гротесков цифры выше, чем у антиквы.
    setFont(ctx, f.title, s.title.weight, size);
    const asc = Math.max(size * 0.7, ctx.measureText(num).actualBoundingBoxAscent || 0);
    // На половине пинов цифра акцентнее: в залитом круге цветом акцента (медальон), а не просто крупным набором.
    const medal = !o.plainNumber && ((a.seed || 0) >>> 2) % 2 === 0 && ratio(tone.accent, tone.bg) >= 2.2;
    if (medal) {
      const R = Math.min(150, Math.max(104, asc * 0.92)) * (k < 1 ? Math.max(k, 0.8) : 1);
      items.push({ h: R * 2, gap: items.length ? 24 * k : 0, draw: (x, w, top, al) => {
        const cx = al === "left" ? x + R : x + w / 2, cy = top + R;
        ctx.fillStyle = tone.accent; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = rgba(tone.accent, 0.45); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, R + 11, 0, Math.PI * 2); ctx.stroke();
        let fs = R * 1.15; setFont(ctx, f.title, s.title.weight, fs);
        while (fs > 30 && ctx.measureText(num).width > R * 1.36) { fs -= 4; setFont(ctx, f.title, s.title.weight, fs); }
        const m = ctx.measureText(num);
        ctx.fillStyle = ratio(tone.onAccent, tone.accent) >= 3 ? tone.onAccent : tone.bg; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        ctx.fillText(num, cx - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2 - m.actualBoundingBoxLeft, cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      } });
    } else items.push({ h: asc, gap: items.length ? 26 * k : 0, draw: (x, w, top, al) => {
      setFont(ctx, f.title, s.title.weight, size); ctx.fillStyle = tone.accent;
      drawLine(ctx, num, x, w, top + asc, 0, al);
    } });
  }

  // Заголовок; последнее слово может уйти в рукописную строку.
  const words = a.text.title.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const last = words[words.length - 1] || "";
  const useScript = !!s.title.scriptLast && words.join(" ").length <= 28 && words.length >= 3 && words.length <= 7 && last.length >= 4 && last.length <= 12 && !/\d/.test(last);
  const mainRaw = useScript ? words.slice(0, -1).join(" ") : words.join(" ");
  const fixedH = items.reduce((sum, it) => sum + it.h + it.gap, 0) + (cta ? 112 * k : 0) + (domain ? 54 * k : 0);
  const scriptRoom = useScript ? s.title.max * 1.3 * k : 0;
  const fit = fitTitle(ctx, titleText(mainRaw, s.title.case), f.title, s.title.weight,
    { ...s.title, max: s.title.max * k, min: s.title.min * k }, o.maxW, Math.max(120, o.maxH - fixedH - scriptRoom - 40));
  const lh = fit.size * s.title.leading;
  // Акцент: 1–2 слова заголовка (focus из текста пина) цветом акцента. Только на плашке/панели, где акцент
  // читается (контраст к фону ≥ 3.4), не вместе с рукописным словом и не на каждом пине (на половине).
  const norm = (x: string) => x.toLocaleLowerCase().replace(/[^\p{L}\p{N}'-]/gu, "");
  const fw = (a.text.focus || "").split(/\s+/).map(norm).filter(Boolean);
  const flat = fit.lines.flatMap((line) => line.split(" "));
  let hot = new Set<number>();
  if (fw.length && fw.length < flat.length && !useScript && !o.onPhoto && ((a.seed || 0) >>> 1) % 2 === 0 && ratio(tone.accent, tone.bg) >= 3.4) {
    for (let i = 0; i + fw.length <= flat.length; i++) if (fw.every((wd, j) => norm(flat[i + j]) === wd)) { hot = new Set(fw.map((_, j) => i + j)); break; }
  }
  items.push({ h: fit.lines.length * lh - (lh - fit.size) * 0.5, gap: items.length ? (num ? 34 : 30) * k : 0, draw: (x, w, top, al) => {
    ctx.fillStyle = tone.ink;
    if (o.onPhoto) { ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = fit.size * 0.25; ctx.shadowOffsetY = 2; }
    let wi = 0;
    fit.lines.forEach((line, i) => {
      setFont(ctx, f.title, s.title.weight, fit.size);
      const base = top + fit.size * 0.84 + i * lh, parts = line.split(" ");
      if (!hot.size) { drawLine(ctx, line, x, w, base, fit.tracking, al); wi += parts.length; return; }
      // По словам: ширина строки та же, что у drawLine, слова акцента красим отдельно.
      let cx = al === "left" ? x : x + (w - trackedWidth(ctx, line, fit.tracking)) / 2;
      const space = ctx.measureText(" ").width + fit.tracking * 2;
      for (const part of parts) {
        ctx.fillStyle = hot.has(wi++) ? tone.accent : tone.ink;
        drawTracked(ctx, part, cx, base, fit.tracking);
        cx += trackedWidth(ctx, part, fit.tracking) + space;
      }
    });
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  } });
  if (useScript) {
    const word = last.toLocaleLowerCase();
    let size = fit.size * 1.7;
    setFont(ctx, f.script, 400, size);
    while (size > 40 && ctx.measureText(word).width > o.maxW) { size -= 4; setFont(ctx, f.script, 400, size); }
    items.push({ h: size * 0.94, gap: size * 0.2, draw: (x, w, top, al) => {
      setFont(ctx, f.script, 400, size); ctx.fillStyle = o.onPhoto ? tone.ink : tone.accent;
      drawLine(ctx, word, x, w, top + size * 0.74, 0, al);
    } });
  }
  if (cta && !edgeMode(a)) {
    const label = cta.toLocaleUpperCase(), size = 27 * k, tr = 5 * k;
    const kind = s.cta ?? "text";
    const bh = kind === "text" ? size * 1.7 : 74 * k;
    items.push({ h: bh, gap: (s.decor === "diamond" ? 62 : 36) * k, draw: (x, w, top, al) => {
      setFont(ctx, f.sans, 700, size);
      const tw = trackedWidth(ctx, label, tr) ;
      const bw = kind === "text" ? tw : tw + 92 * k;
      const bx = al === "left" ? x : x + (w - bw) / 2;
      if (s.decor === "diamond") {
        // Линия с ромбом между заголовком и кнопкой.
        const cy = top - 31 * k, cx = al === "left" ? x + 90 : x + w / 2;
        ctx.strokeStyle = rgba(tone.accent, 0.6); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx - 90, cy); ctx.lineTo(cx - 14, cy); ctx.moveTo(cx + 14, cy); ctx.lineTo(cx + 90, cy); ctx.stroke();
        ctx.fillStyle = tone.accent; ctx.beginPath(); ctx.moveTo(cx, cy - 7); ctx.lineTo(cx + 7, cy); ctx.lineTo(cx, cy + 7); ctx.lineTo(cx - 7, cy); ctx.closePath(); ctx.fill();
      }
      if (kind === "pill") { ctx.fillStyle = tone.accent; roundRect(ctx, bx, top, bw, bh, bh / 2); ctx.fill(); ctx.fillStyle = ratio(tone.onAccent, tone.accent) >= 3 ? tone.onAccent : tone.bg; }
      else if (kind === "outline") { ctx.strokeStyle = tone.ink; ctx.lineWidth = 2.5; roundRect(ctx, bx + 1, top + 1, bw - 2, bh - 2, bh / 2); ctx.stroke(); ctx.fillStyle = tone.ink; }
      else { ctx.fillStyle = tone.ink; }
      const tx = bx + (bw - tw) / 2 + (kind === "text" ? 0 : tr / 2);
      drawTracked(ctx, label, tx, top + bh / 2 + size * 0.36, tr);
      if (kind === "text") { ctx.fillStyle = tone.accent; ctx.fillRect(bx, top + bh - 5, tw - tr, 3); }
    } });
  }
  if (domain) {
    const size = 24 * k, tr = 3 * k;
    items.push({ h: size, gap: 28 * k, draw: (x, w, top, al) => {
      setFont(ctx, f.sans, 500, size); ctx.fillStyle = rgba(tone.ink, o.onPhoto ? 0.85 : 0.6);
      drawLine(ctx, domain, x, w, top + size * 0.82, tr, al);
    } });
  }
  const h = items.reduce((sum, it) => sum + it.h + it.gap, 0);
  return { h, draw: (x, w, top, align = s.align ?? "center") => {
    let y = top;
    for (const it of items) { y += it.gap; ctx.save(); it.draw(x, w, y, align); ctx.restore(); y += it.h; }
  } };
}

/**
 * Заголовок «маркером»: каждая строка на своей плашке (highlight / grid-highlight). Надзаголовок —
 * маленькая плашка акцентом, кнопка — пилюля. Читается на любом фото без затемнения.
 */
function highlightBlock(ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>, tone: Tone, maxW: number, maxH: number): Block {
  const s = a.studio, r = s.radius ?? 0;
  const kicker = (a.text.kicker || "").trim().toLocaleUpperCase(), cta = (a.text.cta || "").trim().toLocaleUpperCase();
  const padX = 30, kh = kicker ? 54 + 12 : 0, ch = cta ? 74 + 26 : 0;
  const fit = fitTitle(ctx, titleText(a.text.title, s.title.case), f.title, s.title.weight, s.title, maxW - padX * 2, (maxH - kh - ch) / 1.34);
  const bh = Math.round(fit.size * 1.26), step = bh + 10;
  const h = kh + fit.lines.length * step - 10 + ch;
  const accentInk = ratio(tone.onAccent, tone.accent) >= 3 ? tone.onAccent : tone.bg;
  return { h, draw: (x, w, top, align = s.align ?? "left") => {
    let y = top;
    ctx.save();
    if (kicker) {
      setFont(ctx, f.sans, 700, 26); const tw = trackedWidth(ctx, kicker, 6), bw = tw + 44, bx = align === "left" ? x : x + (w - bw) / 2;
      ctx.fillStyle = tone.accent; roundRect(ctx, bx, y, bw, 54, Math.min(r, 27)); ctx.fill();
      ctx.fillStyle = accentInk; drawTracked(ctx, kicker, bx + 22 + 3, y + 36, 6);
      y += kh;
    }
    for (const line of fit.lines) {
      setFont(ctx, f.title, s.title.weight, fit.size);
      const tw = trackedWidth(ctx, line, fit.tracking), bw = tw + padX * 2, bx = align === "left" ? x : x + (w - bw) / 2;
      ctx.fillStyle = tone.bg; roundRect(ctx, bx, y, bw, bh, Math.min(r, bh / 2)); ctx.fill();
      ctx.fillStyle = tone.ink; drawTracked(ctx, line, bx + padX, y + bh / 2 + fit.size * 0.35, fit.tracking);
      y += step;
    }
    if (cta && !edgeMode(a)) {
      y += 16; setFont(ctx, f.sans, 700, 27); const tw = trackedWidth(ctx, cta, 5), bw = tw + 92, bx = align === "left" ? x : x + (w - bw) / 2;
      ctx.fillStyle = tone.accent; roundRect(ctx, bx, y, bw, 74, 37); ctx.fill();
      ctx.fillStyle = accentInk; drawTracked(ctx, cta, bx + 46 + 2.5, y + 37 + 27 * 0.36, 5);
    }
    ctx.restore();
  } };
}

/* ---------- фото и украшения ---------- */

function shapePath(ctx: Ctx2D, b: Box, shape: "rect" | "arch" | "round", radius: number) {
  if (shape === "arch") {
    const r = Math.min(b.w / 2, b.h * 0.6);
    ctx.beginPath(); ctx.moveTo(b.x, b.y + b.h); ctx.lineTo(b.x, b.y + r);
    ctx.arc(b.x + r, b.y + r, r, Math.PI, 1.5 * Math.PI); ctx.lineTo(b.x + b.w - r, b.y);
    ctx.arc(b.x + b.w - r, b.y + r, r, 1.5 * Math.PI, 0); ctx.lineTo(b.x + b.w, b.y + b.h); ctx.closePath();
    return;
  }
  roundRect(ctx, b.x, b.y, b.w, b.h, shape === "round" ? Math.max(radius, 46) : radius);
}

function photo(ctx: Ctx2D, a: StudioArgs, i: number, b: Box, shape: "rect" | "arch" | "round" = "rect", radius = 0) {
  const idx = i % a.photos.length;
  ctx.save();
  shapePath(ctx, b, shape, radius); ctx.clip();
  drawSmartCover(ctx, a.photos[idx], b.x, b.y, b.w, b.h, { maxCrop: 1, fillBg: a.palette.soft, accent: toAccent(a.accent), subject: a.subjects?.[idx] ?? null });
  ctx.restore();
}

function rnd(seed: number) { let t = (seed >>> 0) || 1; return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }

/** Конфетти по краям зоны: точки или четырёхлучевые звёздочки, середина остаётся чистой под текст. */
function confetti(ctx: Ctx2D, b: Box, kind: "dots" | "stars", colors: string[], seed: number, keep?: Box) {
  const r = rnd(seed);
  const n = Math.round((b.w * b.h) / 26000);
  ctx.save();
  for (let i = 0; i < n * 3 && i < 90; i++) {
    const x = b.x + 24 + r() * (b.w - 48), y = b.y + 24 + r() * (b.h - 48), size = 7 + r() * 11;
    if (keep && x > keep.x - 30 && x < keep.x + keep.w + 30 && y > keep.y - 26 && y < keep.y + keep.h + 26) continue;
    ctx.fillStyle = rgba(colors[i % colors.length], 0.55 + r() * 0.35);
    ctx.beginPath();
    if (kind === "dots") ctx.arc(x, y, size * 0.62, 0, Math.PI * 2);
    else { const q = size * 0.28, s2 = size * 1.15; ctx.moveTo(x, y - s2); ctx.quadraticCurveTo(x + q, y - q, x + s2, y); ctx.quadraticCurveTo(x + q, y + q, x, y + s2); ctx.quadraticCurveTo(x - q, y + q, x - s2, y); ctx.quadraticCurveTo(x - q, y - q, x, y - s2); }
    ctx.fill();
  }
  ctx.restore();
}

/** Фестончатый край панели: полукруги цвета панели заходят на фото. */
function scallop(ctx: Ctx2D, y: number, color: string, up: boolean) {
  const n = 14, r = W / n / 2;
  ctx.save(); ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i < n; i++) { ctx.moveTo(i * 2 * r + 2 * r, y); ctx.arc(i * 2 * r + r, y, r, 0, Math.PI, up); }
  ctx.fill(); ctx.restore();
}

function badge(ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>, cx: number, cy: number, R0: number) {
  RS.numBadge = true;
  const p = a.palette, text = String(a.ideaCount);
  // На половине пинов значок крупнее и с белой обводкой — цифра читается первой.
  const big = ((a.seed || 0) >>> 2) % 2 === 0, R = big ? R0 * 1.22 : R0;
  ctx.save();
  if (big) { ctx.fillStyle = "#FFFFFF"; ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 6; ctx.beginPath(); ctx.arc(cx, cy, R + 9, 0, Math.PI * 2); ctx.fill(); }
  ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 22; ctx.shadowOffsetY = 6;
  ctx.fillStyle = p.accent; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = rgba(p.onAccent, 0.75); ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(cx, cy, R - 11, 0, Math.PI * 2); ctx.stroke();
  let size = R * 1.05; setFont(ctx, f.title, a.studio.title.weight, size);
  while (ctx.measureText(text).width > R * 1.3) { size -= 4; setFont(ctx, f.title, a.studio.title.weight, size); }
  const m = ctx.measureText(text);
  ctx.fillStyle = p.onAccent; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.fillText(text, cx - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  ctx.restore();
}

function decorPanel(ctx: Ctx2D, a: StudioArgs, panel: Box, tone: Tone, keep: Box) {
  const d = a.studio.decor;
  if (d === "dots" || d === "stars") confetti(ctx, panel, d, [tone.accent, a.palette.accent2 || tone.soft, mix(tone.accent, tone.bg, 0.5)], (a.seed || 1) + 17, keep);
  if (d === "corners") {
    const m = 26, len = 54; ctx.save(); ctx.strokeStyle = tone.accent; ctx.lineWidth = 4; ctx.beginPath();
    const x0 = panel.x + m, y0 = panel.y + m, x1 = panel.x + panel.w - m, y1 = panel.y + panel.h - m;
    ctx.moveTo(x0, y0 + len); ctx.lineTo(x0, y0); ctx.lineTo(x0 + len, y0); ctx.moveTo(x1 - len, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + len);
    ctx.moveTo(x1, y1 - len); ctx.lineTo(x1, y1); ctx.lineTo(x1 - len, y1); ctx.moveTo(x0 + len, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - len);
    ctx.stroke(); ctx.restore();
  }
  if (d === "frame") { ctx.save(); ctx.strokeStyle = rgba(tone.accent, 0.7); ctx.lineWidth = 2; ctx.strokeRect(panel.x + 22, panel.y + 22, panel.w - 44, panel.h - 44); ctx.restore(); }
}

/* ---------- раскладки ---------- */

type Draw = (ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>) => void;
/** Призыв вынесен к нижнему краю пина: в макете место под него остаётся, сам он не рисуется. */
const edgeMode = (a: StudioArgs) => a.studio.ctaMode === "tab" || a.studio.ctaMode === "arrow";
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const wantBadge = (a: StudioArgs) => a.studio.number === "badge" && !!a.ideaCount;

const LAYOUTS = {
  panel(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), top = s.pos === "top";
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 620, tone });
    const ph = clamp(block.h + 130, 360, 740);
    const panel: Box = top ? { x: 0, y: 0, w: W, h: ph } : { x: 0, y: H - ph, w: W, h: ph };
    if (s.inset) {
      const m = 36; ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
      photo(ctx, a, 0, top ? { x: m, y: ph, w: W - m * 2, h: H - ph - m } : { x: m, y: m, w: W - m * 2, h: H - ph - m }, "round", s.radius ?? 0);
    } else photo(ctx, a, 0, top ? { x: 0, y: ph, w: W, h: H - ph } : { x: 0, y: 0, w: W, h: H - ph });
    if (!s.inset) { ctx.fillStyle = tone.bg; ctx.fillRect(panel.x, panel.y, panel.w, panel.h); }
    if (s.decor === "scallop" && !s.inset) scallop(ctx, top ? ph : H - ph, tone.bg, !top);
    const by = panel.y + (ph - block.h) / 2;
    decorPanel(ctx, a, panel, tone, { x: M, y: by, w: W - M * 2, h: block.h });
    block.draw(M, W - M * 2, by);
    if (wantBadge(a)) badge(ctx, a, f, W - 150, top ? ph + 20 : H - ph - 20, 96);
  },
  overlay(ctx, a, f) {
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    const dark = mix(a.palette.fg, "#000000", lum(a.palette.fg) > 0.2 ? 0.75 : 0.3);
    // Кнопка на фото должна быть светлой: у тёмных палитр soft тёмный — берём белый.
    const light = mix(a.palette.soft, "#FFFFFF", 0.5);
    const tone: Tone = { bg: dark, ink: "#FFFFFF", accent: lum(light) > 0.6 ? light : "#FFFFFF", onAccent: dark, soft: a.palette.soft };
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 640, tone, onPhoto: true });
    const from = H - block.h - 330;
    const g = ctx.createLinearGradient(0, from, 0, H);
    g.addColorStop(0, rgba(dark, 0)); g.addColorStop(0.45, rgba(dark, 0.62)); g.addColorStop(1, rgba(dark, 0.9));
    ctx.fillStyle = g; ctx.fillRect(0, from, W, H - from);
    block.draw(M, W - M * 2, H - block.h - 76);
    if (wantBadge(a)) badge(ctx, a, f, W - 140, 140, 92);
  },
  card(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), inset = 44, pad = 58;
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    const block = buildBlock(ctx, a, f, { maxW: W - inset * 2 - pad * 2, maxH: 540, tone });
    const ch = block.h + pad * 2, card: Box = { x: inset, y: H - inset - ch, w: W - inset * 2, h: ch };
    const r = s.radius ?? 30;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12;
    ctx.fillStyle = tone.bg; roundRect(ctx, card.x, card.y, card.w, card.h, r); ctx.fill(); ctx.restore();
    if (s.decor === "frame") { ctx.save(); ctx.strokeStyle = rgba(tone.accent, 0.7); ctx.lineWidth = 2; roundRect(ctx, card.x + 16, card.y + 16, card.w - 32, card.h - 32, Math.max(0, r - 12)); ctx.stroke(); ctx.restore(); }
    else decorPanel(ctx, a, card, tone, { x: card.x + pad, y: card.y + pad, w: card.w - pad * 2, h: block.h });
    block.draw(card.x + pad, card.w - pad * 2, card.y + pad);
    if (wantBadge(a)) badge(ctx, a, f, card.x + card.w - 120, card.y - 6, 88);
  },
  window(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), shape = s.shape ?? "arch";
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 480, tone });
    const top = 84, wy = top + block.h + 64, win: Box = { x: 96, y: wy, w: W - 192, h: H - wy - 84 };
    decorPanel(ctx, a, { x: 0, y: 0, w: W, h: H }, tone, { x: win.x - 20, y: top - 10, w: win.w + 40, h: H });
    block.draw(M, W - M * 2, top);
    ctx.save(); ctx.strokeStyle = rgba(tone.accent, 0.75); ctx.lineWidth = 2.5;
    shapePath(ctx, { x: win.x - 18, y: win.y - 18, w: win.w + 36, h: win.h + 36 }, shape, (s.radius ?? 60) + 14); ctx.stroke(); ctx.restore();
    photo(ctx, a, 0, win, shape, s.radius ?? 60);
    if (wantBadge(a)) badge(ctx, a, f, win.x + win.w - 40, win.y + win.h - 70, 90);
  },
  label(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), pad = 52;
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    ctx.save(); ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 3; ctx.strokeRect(30, 30, W - 60, H - 60); ctx.restore();
    const lw = 820, block = buildBlock(ctx, a, f, { maxW: lw - pad * 2, maxH: 500, tone });
    const lh = block.h + pad * 2, box: Box = { x: (W - lw) / 2, y: Math.round(H * 0.72 - lh / 2), w: lw, h: lh };
    if (box.y + box.h > H - 70) box.y = H - 70 - box.h;
    const r = s.radius ?? 0;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.18)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 8;
    ctx.fillStyle = tone.bg; roundRect(ctx, box.x, box.y, box.w, box.h, r); ctx.fill(); ctx.restore();
    ctx.save(); ctx.strokeStyle = rgba(tone.accent, 0.75); ctx.lineWidth = 2; roundRect(ctx, box.x + 14, box.y + 14, box.w - 28, box.h - 28, Math.max(0, r - 10)); ctx.stroke(); ctx.restore();
    block.draw(box.x + pad, lw - pad * 2, box.y + pad);
    if (wantBadge(a)) badge(ctx, a, f, W - 150, 150, 92);
  },
  band(ctx, a, f) {
    // Фото на весь пин, сплошная лента с заголовком в нижней трети: фото видно и над, и под лентой.
    const s = a.studio, tone = toneOf(a.palette, s.invert);
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 470, tone, noDomain: true });
    const bh = block.h + 100, band: Box = { x: 0, y: Math.min(Math.round(H * 0.72 - bh / 2), H - 150 - bh), w: W, h: bh };
    ctx.fillStyle = tone.bg; ctx.fillRect(band.x, band.y, band.w, band.h);
    if (s.decor === "frame") { ctx.fillStyle = rgba(tone.accent, 0.8); ctx.fillRect(0, band.y + 12, W, 2); ctx.fillRect(0, band.y + bh - 14, W, 2); }
    else decorPanel(ctx, a, band, tone, { x: M, y: band.y + 50, w: W - M * 2, h: block.h });
    block.draw(M, W - M * 2, band.y + 50);
    if (wantBadge(a)) badge(ctx, a, f, W - 140, band.y - 4, 86);
  },
  matte(ctx, a, f) {
    // Фото в паспарту на цветном поле, подпись снизу — как карточка из журнала.
    const s = a.studio, tone = toneOf(a.palette, s.invert), m = 56;
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 470, tone });
    const ph = H - m - block.h - 64 - 62, box: Box = { x: m, y: m, w: W - m * 2, h: ph };
    photo(ctx, a, 0, box, s.radius ? "round" : "rect", s.radius ?? 0);
    const by = box.y + ph + 64;
    decorPanel(ctx, a, { x: 0, y: box.y + ph, w: W, h: H - box.y - ph }, tone, { x: M, y: by, w: W - M * 2, h: block.h });
    block.draw(M, W - M * 2, by);
    if (wantBadge(a)) badge(ctx, a, f, box.x + box.w - 110, box.y + ph - 6, 88);
  },
  highlight(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert);
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    const block = highlightBlock(ctx, a, f, tone, W - M * 2, 560);
    block.draw(M, W - M * 2, H - 120 - block.h);
    if (a.domain) { setFont(ctx, f.sans, 600, 24); ctx.fillStyle = "rgba(255,255,255,.92)"; ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 8; drawLine(ctx, a.domain.toLocaleLowerCase(), M, W - M * 2, H - 56, 3, s.align ?? "left"); ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; }
    if (wantBadge(a)) badge(ctx, a, f, W - 140, 140, 92);
  },

  "grid-highlight"(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), g = s.gutter ?? 8;
    ctx.fillStyle = a.palette.bg; ctx.fillRect(0, 0, W, H);
    const cw = (W - g) / 2, chh = (H - g) / 2;
    [[0, 0], [cw + g, 0], [0, chh + g], [cw + g, chh + g]].forEach(([x, y], i) => photo(ctx, a, i, { x, y, w: cw, h: chh }));
    const block = highlightBlock(ctx, a, f, tone, W - M * 2, 520);
    block.draw(M, W - M * 2, (H - block.h) / 2, "center");
    if (wantBadge(a)) badge(ctx, a, f, W - 130, 130, 86);
  },
  strips(ctx, a, f) {
    // Четыре вертикальные полосы-фото и панель с заголовком снизу: высокие кадры хорошо держат образ в рост.
    const s = a.studio, tone = toneOf(a.palette, s.invert), g = s.gutter ?? 8, r = s.radius ?? 0, side = r ? 36 : 0;
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 470, tone });
    const ph = clamp(block.h + 110, 320, 570), sw = (W - side * 2 - g * 3) / 4;
    for (let i = 0; i < 4; i++) photo(ctx, a, i, { x: side + i * (sw + g), y: side, w: sw, h: H - ph - side }, r ? "round" : "rect", r);
    const panel: Box = { x: 0, y: H - ph, w: W, h: ph }, by = panel.y + (ph - block.h) / 2;
    decorPanel(ctx, a, panel, tone, { x: M, y: by, w: W - M * 2, h: block.h });
    block.draw(M, W - M * 2, by);
    if (wantBadge(a)) badge(ctx, a, f, W - 130, panel.y - 6, 84);
  },
  "grid-label"(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), g = s.gutter ?? 10, r = s.radius ?? 0;
    ctx.fillStyle = a.palette.bg; ctx.fillRect(0, 0, W, H);
    const cw = (W - g) / 2, chh = (H - g) / 2;
    [[0, 0], [cw + g, 0], [0, chh + g], [cw + g, chh + g]].forEach(([x, y], i) => photo(ctx, a, i, { x, y, w: cw, h: chh }));
    const pad = 50, lw = 760, block = buildBlock(ctx, a, f, { maxW: lw - pad * 2, maxH: 500, tone });
    const lh = block.h + pad * 2, box: Box = { x: (W - lw) / 2, y: (H - lh) / 2, w: lw, h: lh };
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.2)"; ctx.shadowBlur = 34; ctx.shadowOffsetY = 8;
    ctx.fillStyle = tone.bg; roundRect(ctx, box.x, box.y, box.w, box.h, r); ctx.fill(); ctx.restore();
    if (s.decor === "frame" || s.decor === "diamond") { ctx.save(); ctx.strokeStyle = rgba(tone.accent, 0.75); ctx.lineWidth = 2; roundRect(ctx, box.x + 14, box.y + 14, box.w - 28, box.h - 28, Math.max(0, r - 10)); ctx.stroke(); ctx.restore(); }
    else decorPanel(ctx, a, box, tone, { x: box.x + pad, y: box.y + pad, w: lw - pad * 2, h: block.h });
    block.draw(box.x + pad, lw - pad * 2, box.y + pad);
    if (wantBadge(a)) badge(ctx, a, f, box.x + box.w - 30, box.y - 4, 84);
  },
  "header-grid"(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), g = s.gutter ?? 16, r = s.radius ?? 18;
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 460, tone, noDomain: true });
    const top = 78, gy = top + block.h + 62, side = g === 0 ? 0 : 44, bottom = g === 0 ? 0 : 44;
    decorPanel(ctx, a, { x: 0, y: 0, w: W, h: gy }, tone, { x: M + 40, y: top, w: W - M * 2 - 80, h: block.h });
    block.draw(M, W - M * 2, top);
    const cw = (W - side * 2 - g) / 2, chh = (H - gy - bottom - g) / 2;
    [[side, gy], [side + cw + g, gy], [side, gy + chh + g], [side + cw + g, gy + chh + g]].forEach(([x, y], i) => photo(ctx, a, i, { x, y, w: cw, h: chh }, r ? "round" : "rect", r));
    if (wantBadge(a)) badge(ctx, a, f, W / 2, gy + chh + g / 2, 84);
  },
  "footer-grid"(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), g = s.gutter ?? 12, r = s.radius ?? 0;
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 470, tone });
    const ph = clamp(block.h + 110, 320, 570), side = g === 0 ? 0 : 40, areaH = H - ph - side;
    const cw = (W - side * 2 - g) / 2, chh = (areaH - g) / 2;
    [[side, side], [side + cw + g, side], [side, side + chh + g], [side + cw + g, side + chh + g]].forEach(([x, y], i) => photo(ctx, a, i, { x, y, w: cw, h: chh }, r ? "round" : "rect", r));
    const panel: Box = { x: 0, y: H - ph, w: W, h: ph }, by = panel.y + (ph - block.h) / 2;
    decorPanel(ctx, a, panel, tone, { x: M, y: by, w: W - M * 2, h: block.h });
    block.draw(M, W - M * 2, by);
    if (wantBadge(a)) badge(ctx, a, f, W / 2, side + chh + g / 2, 84);
  },
  "hero-row"(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), g = s.gutter ?? 10;
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 460, tone });
    const ph = clamp(block.h + 110, 320, 560), rowH = 290, heroH = H - ph - rowH - g;
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: heroH });
    const cw = (W - g * 2) / 3;
    for (let i = 0; i < 3; i++) photo(ctx, a, i + 1, { x: i * (cw + g), y: heroH + g, w: cw, h: rowH });
    const panel: Box = { x: 0, y: H - ph, w: W, h: ph }, by = panel.y + g / 2 + (ph - block.h) / 2;
    decorPanel(ctx, a, panel, tone, { x: M, y: by, w: W - M * 2, h: block.h });
    block.draw(M, W - M * 2, by);
    if (wantBadge(a)) badge(ctx, a, f, W - 140, 140, 90);
  },
  "band-middle"(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), g = s.gutter ?? 10;
    ctx.fillStyle = a.palette.bg; ctx.fillRect(0, 0, W, H);
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 420, tone, noDomain: true });
    const bh = clamp(block.h + 96, 260, 520), rowH = (H - bh) / 2, cw = (W - g) / 2;
    photo(ctx, a, 0, { x: 0, y: 0, w: cw, h: rowH - g / 2 }); photo(ctx, a, 1, { x: cw + g, y: 0, w: cw, h: rowH - g / 2 });
    photo(ctx, a, 2, { x: 0, y: rowH + bh + g / 2, w: cw, h: rowH - g / 2 }); photo(ctx, a, 3, { x: cw + g, y: rowH + bh + g / 2, w: cw, h: rowH - g / 2 });
    const band: Box = { x: 0, y: rowH, w: W, h: bh };
    ctx.fillStyle = tone.bg; ctx.fillRect(band.x, band.y, band.w, band.h);
    if (s.decor === "scallop") { scallop(ctx, band.y, tone.bg, false); scallop(ctx, band.y + bh, tone.bg, true); }
    const by = band.y + (bh - block.h) / 2;
    decorPanel(ctx, a, band, tone, { x: M, y: by, w: W - M * 2, h: block.h });
    block.draw(M, W - M * 2, by);
    if (wantBadge(a)) badge(ctx, a, f, W - 130, band.y, 82);
  },
  "hero-side"(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), g = s.gutter ?? 10;
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2, maxH: 480, tone });
    const ph = clamp(block.h + 110, 330, 580), areaH = H - ph, heroW = 624, sw = W - heroW - g, shh = (areaH - g * 2) / 3;
    photo(ctx, a, 0, { x: s.flip ? sw + g : 0, y: 0, w: heroW, h: areaH });
    for (let i = 0; i < 3; i++) photo(ctx, a, i + 1, { x: s.flip ? 0 : heroW + g, y: i * (shh + g), w: sw, h: shh });
    const panel: Box = { x: 0, y: areaH, w: W, h: ph };
    ctx.fillStyle = tone.bg; ctx.fillRect(panel.x, panel.y, panel.w, panel.h);
    if (s.decor === "scallop") scallop(ctx, panel.y, tone.bg, false);
    const by = panel.y + (ph - block.h) / 2;
    decorPanel(ctx, a, panel, tone, { x: M, y: by, w: W - M * 2, h: block.h });
    block.draw(M, W - M * 2, by);
    if (wantBadge(a)) badge(ctx, a, f, s.flip ? sw + g / 2 : heroW + g / 2, panel.y - 10, 84);
  },
  windows(ctx, a, f) {
    const s = a.studio, tone = toneOf(a.palette, s.invert), shape = s.shape ?? "arch", r = s.radius ?? 60;
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const block = buildBlock(ctx, a, f, { maxW: W - M * 2 - 40, maxH: 380, tone, noDomain: true, scale: 0.92 });
    const bh = block.h + 76, side = 70, gap = 44, topPad = 70, cw = (W - side * 2 - gap) / 2, rowH = (H - topPad * 2 - bh) / 2;
    const ys = [topPad, topPad + rowH + bh];
    decorPanel(ctx, a, { x: 0, y: 0, w: W, h: H }, tone, { x: side - 20, y: 0, w: W - side * 2 + 40, h: H });
    ys.forEach((y, row) => [0, 1].forEach((col) => {
      const b: Box = { x: side + col * (cw + gap), y, w: cw, h: rowH };
      ctx.save(); ctx.strokeStyle = rgba(tone.accent, 0.7); ctx.lineWidth = 2;
      shapePath(ctx, { x: b.x - 12, y: b.y - 12, w: b.w + 24, h: b.h + 24 }, shape, r + 10); ctx.stroke(); ctx.restore();
      photo(ctx, a, row * 2 + col, b, shape, r);
    }));
    block.draw(M + 20, W - M * 2 - 40, topPad + rowH + (bh - block.h) / 2);
    if (wantBadge(a)) badge(ctx, a, f, W / 2, topPad + rowH - 30, 76);
  },
} as Record<StudioLayout, Draw>;


/* ---------- по образцу топовых ИИ-пинов ---------- */

const setFilter = (ctx: Ctx2D, v: string) => { try { (ctx as unknown as { filter: string }).filter = v; } catch { /* хост без фильтров */ } };
function avgColor(ctx: Ctx2D, x: number, y: number, w: number, h: number): string {
  try {
    const d = ctx.getImageData(Math.round(x), Math.round(y), Math.round(w), Math.round(h)).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 28) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    return "#" + [r, g, b].map((v) => Math.round(v / Math.max(1, n)).toString(16).padStart(2, "0")).join("");
  } catch { return "#808080"; }
}

interface BigLine { text: string; kind: "num" | "word" | "year" }
/** Строки сверхкрупного набора: слово в строке, короткие слова склеиваются с соседом, год из надзаголовка — отдельной строкой. */
function bigLines(a: StudioArgs, upper: boolean, maxWordLines: number): BigLine[] {
  const big = a.studio.big;
  const words = titleText(a.text.title, upper ? "upper" : "title").split(" ").filter(Boolean);
  const year = (a.text.kicker || "").match(/\b20\d\d\b/)?.[0];
  const hasYear = words.some((w) => /^20\d\d$/.test(w));
  const lines: string[] = [...words];
  if (big?.inlineNumber && a.ideaCount) lines.unshift(numText(a));
  while (lines.length > maxWordLines) {
    let bi = 0, best = Infinity;
    for (let i = 0; i < lines.length - 1; i++) { const l = lines[i].length + lines[i + 1].length; if (l < best) { best = l; bi = i; } }
    lines.splice(bi, 2, lines[bi] + " " + lines[bi + 1]);
  }
  const out: BigLine[] = [];
  if (big?.numberHero && !big.inlineNumber && a.ideaCount) out.push({ text: numText(a), kind: "num" });
  for (const l of lines) out.push({ text: l, kind: /^20\d\d$/.test(l) ? "year" : "word" });
  if (year && !hasYear) out.push({ text: year, kind: "year" });
  return out;
}

/** Набор «крупный заголовок»: подбирает кегль под ширину и высоту зоны и рисует строки; возвращает высоту. */
function bigStack(ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>, o: { maxW: number; maxH: number; ink: string; accent: string; shadow?: boolean; maxWordLines?: number }) {
  const s = a.studio, big = s.big!, upper = s.title.case === "upper";
  const lines = bigLines(a, upper, o.maxWordLines ?? 4);
  // Акцентная строка (по тексту, до замера: от неё зависит курсив).
  const norm = (x: string) => x.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const fw = (a.text.focus || "").split(/\s+/).map(norm).filter(Boolean);
  const wordIdx = lines.map((l, i) => ({ l, i })).filter((x) => x.l.kind === "word");
  const lastYear = lines.length && lines[lines.length - 1].kind === "year" ? lines.length - 1 : -1;
  let hot = -1;
  if (big.accent === "last") hot = lastYear >= 0 ? lastYear : lines.length - 1;
  else if (big.accent === "year") hot = lines.findIndex((l) => l.kind === "year");
  else if (big.accent === "number") hot = lines.findIndex((l) => l.kind === "num" || /^\d+\b/.test(l.text));
  else if (big.accent === "focus" && fw.length) hot = wordIdx.find((x) => x.l.text.split(" ").some((w) => fw.includes(norm(w))))?.i ?? -1;
  if (hot < 0) hot = big.numberHero && lines[0]?.kind === "num" ? (big.accent === "first" ? 0 : (wordIdx[0]?.i ?? 0)) : (wordIdx[0]?.i ?? 0);
  const isAlt = (l: BigLine) => !!big.alt && l.kind !== "word";
  const famOf = (l: BigLine, i: number) => (isAlt(l) || (big.italicAccent && i === hot && !!s.fonts.script) ? f.script : f.title);
  const wOf = (l: BigLine, i: number) => (famOf(l, i) === f.script && f.script !== f.title ? 400 : s.title.weight);
  const itOf = (l: BigLine, i: number) => (!!big.italicAlt && isAlt(l)) || (!!big.italicAccent && i === hot);
  const scaleOf = (l: BigLine) => (l.kind === "num" ? 1.55 : 1);
  const tr = (size: number) => (s.title.tracking ?? 0) * (size / 100);
  let sqAuto = 1;
  const measure = (size: number) => lines.map((l, i) => {
    let fs = size * scaleOf(l);
    const fam = famOf(l, i), wt = wOf(l, i), it = itOf(l, i);
    setFont(ctx, fam, wt, fs, it);
    const sq = fam === f.title ? (big.squeeze ?? sqAuto) : 1;
    let w = trackedWidth(ctx, l.text, tr(fs)) * sq;
    // Одна длинная строка не должна уменьшать весь набор: её кегль ужимаем отдельно (не больше чем на треть).
    if (w > o.maxW) { const k = Math.max(fam === f.title ? 0.66 : 0.34, o.maxW / w); fs *= k; setFont(ctx, fam, wt, fs, it); w = trackedWidth(ctx, l.text, tr(fs)) * sq; }
    const lower = !upper && l.kind === "word";
    const m = ctx.measureText(lower ? "Hd" : "H0");
    const asc = m.actualBoundingBoxAscent || fs * 0.72;
    const desc = lower && /[gjpqyуцщдр]/.test(l.text) ? fs * 0.2 : 0;
    return { l, fs, w, asc, desc, sq, fam, wt, it };
  });
  let size = s.title.max, rows = measure(size);
  // Капс с надстрочными знаками (Ä, É, Ó, Ї): строкам нужен запас, иначе знак упирается в строку выше.
  const tallGap = RS.lang && upper && hasTallCaps(a.text.title) ? 0.13 : 0;
  const gapOf = (r: { asc: number }) => r.asc * (s.title.leading - 1 + 0.16 + tallGap);
  const total = (rs: typeof rows) => rs.reduce((sum, r, i) => sum + r.asc + r.desc + (i ? gapOf(r) : 0), 0);
  const fit = () => { size = s.title.max; rows = measure(size); while (size > s.title.min && (total(rows) > o.maxH || rows.some((r) => r.w > o.maxW + 1))) { size -= 4; rows = measure(size); } };
  fit();
  // Набор вышел меньше 62% задуманного из-за ширины слов — пробуем сжать буквы на 20%.
  if (big.squeeze == null && size < s.title.max * 0.72 && total(rows) < o.maxH * 0.8) { sqAuto = 0.8; fit(); }
  // На минимальном кегле строка всё ещё шире колонки — ужимаем именно её, чтобы она не вылезала на объект.
  let minK = 1;
  rows = rows.map((r) => { if (r.w <= o.maxW + 1) return r; const k = o.maxW / r.w; minK = Math.min(minK, k); return { ...r, fs: r.fs * k, w: o.maxW, asc: r.asc * k, desc: r.desc * k }; });
  const h = total(rows);
  return { h, size: size * minK, width: Math.max(...rows.map((r) => r.w)), draw(x: number, w: number, top: number, align: "left" | "center" | "right") {
    let y = top;
    ctx.save();
    if (o.shadow) { ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 28; ctx.shadowOffsetY = 3; }
    rows.forEach((r, i) => {
      if (i) y += gapOf(r);
      setFont(ctx, r.fam, r.wt, r.fs, r.it);
      ctx.fillStyle = i === hot ? o.accent : o.ink;
      const lx = align === "left" ? x : align === "right" ? x + w - r.w : x + (w - r.w) / 2;
      if (r.sq === 1) drawTracked(ctx, r.l.text, lx, y + r.asc, tr(r.fs));
      else { ctx.save(); ctx.translate(lx, y + r.asc); ctx.scale(r.sq, 1); drawTracked(ctx, r.l.text, 0, 0, tr(r.fs)); ctx.restore(); }
      y += r.asc + r.desc;
    });
    ctx.restore();
  } };
}

function smallCta(ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>, x: number, w: number, baseline: number, color: string, accent: string, align: "left" | "center" | "right", onAccent = "#FFFFFF") {
  const label = (a.text.cta || "").trim(); if (!label || edgeMode(a)) return;
  const kind = a.studio.cta ?? "text", size = 27, tr = 4.5, text = label.toLocaleUpperCase();
  setFont(ctx, f.sans, 700, size);
  const tw = trackedWidth(ctx, text, tr), bw = kind === "text" ? tw : tw + 84, bh = 70;
  const bx = align === "left" ? x : align === "right" ? x + w - bw : x + (w - bw) / 2;
  ctx.save();
  if (kind === "pill") { ctx.fillStyle = accent; roundRect(ctx, bx, baseline - 46, bw, bh, bh / 2); ctx.fill(); ctx.fillStyle = ratio(onAccent, accent) >= 3 ? onAccent : (lum(accent) > 0.5 ? "#111111" : "#FFFFFF"); }
  else if (kind === "outline") { ctx.strokeStyle = color; ctx.lineWidth = 2.5; roundRect(ctx, bx + 1, baseline - 45, bw - 2, bh - 2, bh / 2); ctx.stroke(); ctx.fillStyle = color; }
  else ctx.fillStyle = color;
  drawTracked(ctx, text, bx + (bw - tw) / 2 + (kind === "text" ? 0 : tr / 2), baseline, tr);
  if (kind === "text") { ctx.fillStyle = accent; ctx.fillRect(bx, baseline + 14, tw - tr, 3); }
  ctx.restore();
}

/** Кадр «cover» по рамке объекта: объект целиком в окне, его центр — на доле ax ширины окна. Возвращает вырез источника и рамку объекта на холсте. */
function coverBy(img: HostImage, b: Box, subj: SubjectRect | null | undefined, ax = 0.5, fill = 0.86) {
  const iw = img.width, ih = img.height;
  let k = Math.max(b.w / iw, b.h / ih);
  // Мелкий объект приближаем: он должен занимать около fill высоты (или 92% ширины) окна, но не больше ×2,3 (резкость).
  if (subj && fill > 0) k = clamp(Math.min((b.h * fill) / ((subj.y1 - subj.y0) * ih), (b.w * 0.92) / ((subj.x1 - subj.x0) * iw)), k, k * 2.3);
  const sw = b.w / k, sh = b.h / k;
  let sx = (iw - sw) / 2, sy = (ih - sh) * 0.3;
  if (subj) {
    sx = ((subj.x0 + subj.x1) / 2) * iw - sw * ax;
    const top = subj.y0 * ih, bot = subj.y1 * ih;
    sy = bot - top <= sh * 0.94 ? (top + bot) / 2 - sh / 2 : top - sh * 0.05;
  }
  sx = clamp(sx, 0, iw - sw); sy = clamp(sy, 0, ih - sh);
  const on = subj ? { x: b.x + (subj.x0 * iw - sx) * k, y: b.y + (subj.y0 * ih - sy) * k, w: (subj.x1 - subj.x0) * iw * k, h: (subj.y1 - subj.y0) * ih * k } : null;
  return { sx, sy, sw, sh, on };
}
function drawCrop(ctx: Ctx2D, img: HostImage, c: { sx: number; sy: number; sw: number; sh: number }, b: Box) {
  ctx.save(); ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
  ctx.drawImage(img as unknown as CanvasImageSource, c.sx, c.sy, c.sw, c.sh, b.x, b.y, b.w, b.h); ctx.restore();
}

const drawBigtype: Draw = (ctx, a, f) => {
  const s = a.studio, p = a.palette, big = s.big ?? { mode: "side" as const };
  const tint = big.tint === "mono" ? "grayscale(1) contrast(1.08)" : big.tint === "sepia" ? "grayscale(1) sepia(0.55) contrast(1.05)" : "";
  if (big.flip && !big.mirrored && (big.mode === "side" || big.mode === "split")) {
    // Зеркальная раскладка: отражаем входные фото и рамку, рисуем в отражённых координатах — на пине фото остаётся
    // неперевёрнутым, но объект встаёт слева, а набор справа. Текст при этом рисуется с обратным отражением (см. T).
    const host = getHost();
    const mir = (im: HostImage): HostImage => { const c = host.createCanvas(im.width, im.height), x = c.getContext("2d"); x.translate(im.width, 0); x.scale(-1, 1); x.drawImage(im as unknown as CanvasImageSource, 0, 0); return (host.snapshot ? host.snapshot(c) : c) as unknown as HostImage; };
    const sj = a.subjects?.[0];
    const a2: StudioArgs = { ...a, photos: [mir(a.photos[0]), ...a.photos.slice(1)], cutout: a.cutout ? mir(a.cutout) : a.cutout,
      subjects: [sj ? { ...sj, x0: 1 - sj.x1, x1: 1 - sj.x0, fx: 1 - sj.fx } : sj, ...(a.subjects ?? []).slice(1)],
      studio: { ...s, big: { ...big, mirrored: true } } };
    ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); drawBigtype(ctx, a2, f); ctx.restore();
    return;
  }
  const mirror = !!big.mirrored;
  /** Текст в зеркальной раскладке: снимаем отражение, чтобы буквы шли как обычно. */
  const T = (fn: () => void) => { if (!mirror) { fn(); return; } ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); fn(); ctx.restore(); };
  /** Левый край блока шириной w, который в обычной раскладке начинался бы в x. */
  const mx = (x: number, w: number) => (mirror ? W - x - w : x);
  const subj = a.subjects?.[0] ?? null, img = a.photos[0];
  // С рамкой объекта кадрируем сами (и фото, и вырезанный объект — одним и тем же вырезом), без неё — общий умный кадр.
  const shot = (b: Box, ax = 0.5, fill = 0.86) => {
    if (tint) setFilter(ctx, tint);
    let crop: ReturnType<typeof coverBy> | null = null;
    if (subj) { crop = coverBy(img, b, subj, ax, fill); drawCrop(ctx, img, crop, b); } else photo(ctx, a, 0, b);
    if (tint) setFilter(ctx, "none");
    return crop;
  };
  const over = (b: Box, crop: ReturnType<typeof coverBy> | null) => {
    if (!a.cutout || !crop) return;
    if (tint) setFilter(ctx, tint);
    drawCrop(ctx, a.cutout, crop, b);
    if (tint) setFilter(ctx, "none");
  };
  if (big.mode === "split") {
    const tone = toneOf(p, s.invert), pw = Math.round(W * 0.44), panel: Box = { x: pw, y: 0, w: W - pw, h: H };
    shot({ x: 0, y: 0, w: pw, h: H });
    ctx.fillStyle = tone.bg; ctx.fillRect(panel.x, 0, panel.w, H);
    ctx.fillStyle = rgba(tone.ink, 0.5); ctx.fillRect(pw - 2, 0, 4, H);
    const pad = 54, stack = bigStack(ctx, a, f, { maxW: panel.w - pad * 2, maxH: H - 470, ink: tone.ink, accent: tone.accent });
    const top = Math.max(110, (H - 250 - stack.h) / 2);
    const sx = mx(panel.x + pad, panel.w - pad * 2);
    T(() => {
      stack.draw(sx, panel.w - pad * 2, top, "center");
      smallCta(ctx, a, f, sx, panel.w - pad * 2, H - 190, tone.ink, tone.accent, "center", tone.bg);
      const dom = (a.domain || "").toLocaleLowerCase();
      if (dom) { setFont(ctx, f.sans, 500, 23); ctx.fillStyle = rgba(tone.ink, 0.75); drawLine(ctx, dom, sx, panel.w - pad * 2, H - 84, 2.5, "center"); }
    });
    return;
  }
  const drawFull = () => {
    const fullBox: Box = { x: 0, y: 0, w: W, h: H };
    const wide = big.mode !== "full";
    const darkScrim = lum(p.bg) < 0.4, scr = darkScrim ? mix(p.bg, "#000000", 0.5) : mix(p.bg, "#FFFFFF", 0.3);
    const ink = darkScrim ? "#FFFFFF" : mix(p.fg, "#000000", 0.4), accent0f = big.italicAccent ? ink : readable(p.accent, scr, ink, 3.2), accent = ratio(accent0f, scr) >= 2.6 ? accent0f : ink;
    const mkF = (n: number) => bigStack(ctx, a, f, { maxW: W - M * 2, maxH: H * 0.5, ink, accent, shadow: darkScrim, maxWordLines: n });
    let stack: { h: number; size: number; width: number; draw(x: number, w: number, top: number, al?: "left" | "center" | "right"): void } = mkF(3);
    // Узкий шрифт даёт высокий тонкий столбик — собираем слова в две строки, набор выходит крупнее и шире.
    if (stack.width < (W - M * 2) * 0.62) { const s2 = mkF(2); if (s2.size > stack.size * 1.08) stack = s2; }
    // Запасной режим (объект не поместился рядом с набором): набор идёт в ширину в 2–3 строки и занимает меньше высоты,
    // а фото кадрируется в свободную от набора часть — предмет остаётся открыт.
    if (wide) stack = wideStack(ctx, a, f, { maxW: W - M * 2, maxH: 400, ink, accent, maxLines: 3, inlineNum: true });
    const al = big.mode === "full" ? (s.align ?? "center") : "left";
    const zone = stack.h + 250;
    const probe = subj ? coverBy(img, fullBox, subj, 0.5, 0.7).on : null;
    // Лицо (верхняя треть объекта) в нижней зоне — набор уходит наверх.
    const faceY = probe ? probe.y + probe.h * 0.22 : 0;
    const up = faceY > H - stack.h - 330;
    if (wide) { ctx.fillStyle = scr; ctx.fillRect(0, 0, W, H); shot(up ? { x: 0, y: zone - 190, w: W, h: H - zone + 190 } : { x: 0, y: 0, w: W, h: H - zone + 190 }, 0.5, 0.8); }
    else shot(fullBox, 0.5, 0.7);
    if (wide) {
      const g = up ? ctx.createLinearGradient(0, zone + 150, 0, zone - 190) : ctx.createLinearGradient(0, H - zone - 150, 0, H - zone + 190);
      g.addColorStop(0, rgba(scr, 0)); g.addColorStop(0.5, rgba(scr, 0.8)); g.addColorStop(1, rgba(scr, 1));
      ctx.fillStyle = g; if (up) ctx.fillRect(0, zone - 190, W, 340); else ctx.fillRect(0, H - zone - 150, W, 340);
      const ty = up ? 96 : H - stack.h - 170;
      T(() => { stack.draw(M, W - M * 2, ty, al); smallCta(ctx, a, f, M, W - M * 2, up ? 96 + stack.h + 84 : H - 78, ink, accent, al, scr); });
      return;
    }
    if (up) {
      const to = stack.h + 400;
      const g = ctx.createLinearGradient(0, 0, 0, to);
      g.addColorStop(0, rgba(scr, darkScrim ? 0.9 : 0.95)); g.addColorStop(0.58, rgba(scr, darkScrim ? 0.6 : 0.74)); g.addColorStop(1, rgba(scr, 0));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, to);
      T(() => { stack.draw(M, W - M * 2, 96, al); smallCta(ctx, a, f, M, W - M * 2, 96 + stack.h + 84, ink, accent, al, scr); });
      return;
    }
    const from = H - stack.h - 420;
    const g = ctx.createLinearGradient(0, from, 0, H);
    g.addColorStop(0, rgba(scr, 0)); g.addColorStop(0.42, rgba(scr, darkScrim ? 0.6 : 0.74)); g.addColorStop(1, rgba(scr, darkScrim ? 0.9 : 0.95));
    ctx.fillStyle = g; ctx.fillRect(0, from, W, H - from);
    T(() => { stack.draw(M, W - M * 2, H - stack.h - 170, al); smallCta(ctx, a, f, M, W - M * 2, H - 78, ink, accent, al, scr); });
  };
  if (big.mode === "full") { drawFull(); return; }
  if (big.mode === "center") {
    // Как у самых кликаемых пинов: одно фото, набор по центру прямо на фото, цифра и год в заголовке, кнопка-контур.
    const fullBox: Box = { x: 0, y: 0, w: W, h: H };
    const crop = shot(fullBox, 0.5, 0.62);
    const hi = lum(p.accent) > 0.35 ? p.accent : mix(p.accent, "#FFFFFF", 0.55);
    if (big.wide) { ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.fillRect(0, 0, W, H); }
    const stack: { h: number; draw(x: number, w: number, top: number, al?: "left" | "center" | "right"): void } = big.wide
      ? wideStack(ctx, a, f, { maxW: W - 170, maxH: 460, ink: big.colorText ? hi : "#FFFFFF", accent: big.colorText ? "#FFFFFF" : hi, maxLines: 3, inlineNum: true })
      : bigStack(ctx, a, f, { maxW: W - 150, maxH: H * 0.46, ink: big.colorText ? hi : "#FFFFFF", accent: big.colorText ? "#FFFFFF" : hi, shadow: true, maxWordLines: 4 });
    const faceEnd = crop?.on ? crop.on.y + crop.on.h * 0.3 : H * 0.3;
    const top = clamp(Math.max(H * 0.5 - stack.h / 2, faceEnd + 20), 120, H - stack.h - 250);
    const g = ctx.createLinearGradient(0, top - 220, 0, top + stack.h + 260);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.3, "rgba(0,0,0,.42)"); g.addColorStop(0.75, "rgba(0,0,0,.42)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(0, top - 220, W, stack.h + 480);
    ctx.save(); if (big.wide) { ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 18; } stack.draw(big.wide ? 85 : 75, big.wide ? W - 170 : W - 150, top, "center"); ctx.restore();
    smallCta(ctx, a, f, 75, W - 150, top + stack.h + 96, "#FFFFFF", lum(p.accent) > 0.35 ? p.accent : "#FFFFFF", "center", "#111111");
    return;
  }
  if (big.mode === "band-top" || big.mode === "band-bottom" || big.mode === "ribbon" || big.mode === "brush") {
    const tone = big.mode === "ribbon" ? toneOf(p, true) : toneOf(p, s.invert);
    const stack = wideStack(ctx, a, f, { maxW: W - (big.mode === "brush" ? 250 : 110), maxH: big.mode === "ribbon" ? 230 : big.mode === "brush" ? 300 : 340, ink: tone.ink, accent: tone.accent, maxLines: big.mode === "ribbon" ? 2 : 3, inlineNum: true });
    if (big.mode === "ribbon") {
      const fullBox: Box = { x: 0, y: 0, w: W, h: H };
      const crop = shot(fullBox, 0.5, 0.7);
      const bh = stack.h + 96, faceEnd = crop?.on ? crop.on.y + crop.on.h * 0.3 : 0;
      // Лента встаёт туда, где меньше всего закрывает «лицо» объекта (его верхние 40%): середина, ниже середины или низ кадра.
      const fz0 = crop?.on ? crop.on.y : 0, fz1 = crop?.on ? crop.on.y + crop.on.h * 0.4 : 0;
      const hit = (yy: number) => Math.max(0, Math.min(yy + bh, fz1) - Math.max(yy, fz0));
      const y = [H * 0.42, H * 0.6, H - bh - 130].map((yy) => ({ yy, h: hit(yy) })).reduce((b, c) => (c.h < b.h - 1 ? c : b)).yy;
      void faceEnd;
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10; ctx.fillStyle = tone.bg; ctx.fillRect(0, y, W, bh); ctx.restore();
      ctx.fillStyle = rgba(tone.ink, 0.55); ctx.fillRect(0, y + 12, W, 2); ctx.fillRect(0, y + bh - 14, W, 2);
      stack.draw(60, W - 120, y + 48, "center");
      const dom = (a.domain || "").toLocaleLowerCase();
      if (dom) { setFont(ctx, f.sans, 600, 25); ctx.fillStyle = "#FFFFFF"; ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 10; drawLine(ctx, dom, 0, W - 40, H - 40, 2, "left"); ctx.shadowBlur = 0; ctx.shadowColor = "transparent"; }
      return;
    }
    if (big.mode === "band-bottom") {
      // Плашка снизу: фото сверху, под ним набор и кнопка на ровном поле.
      const cta = (a.text.cta || "").trim(), bh2 = stack.h + (cta ? 250 : 150), y0 = H - bh2;
      ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
      shot({ x: 0, y: 0, w: W, h: y0 }, 0.5, 0.92);
      ctx.fillStyle = tone.bg; ctx.fillRect(0, y0, W, bh2);
      ctx.fillStyle = tone.accent; ctx.fillRect(0, y0, W, 8);
      stack.draw(60, W - 120, y0 + 78, "center");
      if (cta) smallCta(ctx, a, f, 60, W - 120, H - 70, tone.ink, tone.accent, "center", tone.bg);
      return;
    }
    const ph = stack.h + (big.mode === "brush" ? 250 : 150), panel: Box = { x: 0, y: 0, w: W, h: ph };
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    shot({ x: 0, y: ph, w: W, h: H - ph }, 0.5, 0.92);
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, ph);
    if (big.mode === "brush") {
      // Мазок кисти под набором: несколько широких неровных штрихов мягким цветом палитры.
      const r = rnd((a.seed || 1) + 5), col = p.accent2 || mix(tone.accent, tone.bg, 0.62);
      ctx.save(); ctx.strokeStyle = col; ctx.lineCap = "round";
      const strokes = 4, sh = (ph - 70) / strokes;
      for (let i = 0; i < strokes; i++) {
        const cy = 50 + sh * (i + 0.5) + (r() - 0.5) * 18, x0 = 36 + r() * 60, x1 = W - 36 - r() * 70, bend = (r() - 0.5) * 46, tilt = (r() - 0.5) * 30;
        const dir = i % 2 ? -1 : 1, hair = 30;
        for (let b = 0; b < hair; b++) {
          const off = (b / (hair - 1) - 0.5) * sh * 1.12, edge = Math.abs(b / (hair - 1) - 0.5) * 2;
          // у краёв штриха щетинки короче и бледнее, конец мазка «сухой»
          const sx = x0 + r() * 34 * (1 + edge * 2), ex = x1 - r() * (60 + edge * 170);
          ctx.lineWidth = 5 + r() * 9; ctx.globalAlpha = (0.55 + r() * 0.45) * (1 - edge * 0.35);
          const ax = dir > 0 ? sx : ex, bx = dir > 0 ? ex : sx;
          ctx.beginPath(); ctx.moveTo(ax, cy + off + tilt * -0.5); ctx.bezierCurveTo(W * 0.35, cy + off + bend, W * 0.65, cy + off - bend, bx, cy + off + tilt * 0.5); ctx.stroke();
        }
      }
      ctx.restore();
      // фото заходит под мазок мягким краем
      const g = ctx.createLinearGradient(0, ph - 4, 0, ph + 90); g.addColorStop(0, rgba(tone.bg, 1)); g.addColorStop(1, rgba(tone.bg, 0));
      ctx.fillStyle = g; ctx.fillRect(0, ph - 4, W, 96);
    } else { ctx.fillStyle = tone.accent; ctx.fillRect(0, ph - 8, W, 8); }
    stack.draw(big.mode === "brush" ? 115 : 60, W - (big.mode === "brush" ? 230 : 120), (ph - stack.h) / 2 - (big.mode === "brush" ? 6 : 4), "center");
    void panel;
    // Кнопка внизу фото.
    const cta = (a.text.cta || "").trim();
    if (cta) { ctx.save(); const g2 = ctx.createLinearGradient(0, H - 200, 0, H); g2.addColorStop(0, "rgba(0,0,0,0)"); g2.addColorStop(1, "rgba(0,0,0,.5)"); ctx.fillStyle = g2; ctx.fillRect(0, H - 200, W, 200); ctx.restore();
      smallCta(ctx, a, f, 60, W - 120, H - 70, "#FFFFFF", tone.accent, "center", "#FFFFFF"); }
    return;
  }
  // side: объект справа, слева поле. Поле берёт цвет левого края фото (или ровный цвет палитры при solid).
  let bg = p.bg;
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  let subjLeft = W * 0.62, finish = () => {}, free = false;
  let fig: { dx: number; dy: number; dw: number; dh: number } | null = null;
  const cutK = a.cutout && subj ? Math.min((H * 0.95) / ((subj.y1 - subj.y0) * a.cutout.height), (W * 0.76) / ((subj.x1 - subj.x0) * a.cutout.width)) : 0;
  // Без фона ставим только крупную и не слишком широкую фигуру: от 72% высоты пина и не шире 64% ширины.
  const freeOk = !!(a.cutout && a.cutoutFree && big.solid && subj) && cutK * (subj!.y1 - subj!.y0) * a.cutout!.height >= H * 0.72 && cutK * (subj!.x1 - subj!.x0) * a.cutout!.width <= W * 0.64;
  const sideBox: Box = { x: Math.round(W * (big.solid ? 0.36 : 0.3)), y: 0, w: W - Math.round(W * (big.solid ? 0.36 : 0.3)), h: H };
  // Крупный план (объект шире 60% пина: ногти, причёска, портрет) рядом с набором не помещается — текст ложится
  // внизу по затемнению, как в режиме full. Объект без фона в полный рост (cutoutFree) этого не требует.
  if (subj && !freeOk) {
    const on = coverBy(img, sideBox, subj, 0.56).on;
    if (on && on.x < W * 0.4) { drawFull(); return; }
  }
  // Объект без фона ставим, только если он выходит крупным (от 72% высоты пина); мелкий идёт обычным фото с приближением.
  if (freeOk && a.cutout && subj) {
    free = true;
    // Объект без фона на ровном поле: во всю высоту, стоит на нижнем крае, центр — на 68% ширины.
    const c = a.cutout, bw = (subj.x1 - subj.x0) * c.width, bh = (subj.y1 - subj.y0) * c.height;
    const k = cutK, dw = bw * k, dh = bh * k;
    const dx = Math.max(clamp(W * 0.68 - dw / 2, W * 0.24, W - dw - 6), Math.min(W * 0.46, W - dw * 0.88)), dy = H - dh;
    subjLeft = dx; fig = { dx, dy, dw, dh };
    finish = () => { const g = fig!; ctx.save(); ctx.shadowColor = "rgba(0,0,0,.2)"; ctx.shadowBlur = 34; ctx.shadowOffsetX = -8; ctx.shadowOffsetY = 6;
      ctx.drawImage(c as unknown as CanvasImageSource, subj.x0 * c.width, subj.y0 * c.height, bw, bh, g.dx, g.dy, g.dw, g.dh); ctx.restore(); };
  } else {
    const box = sideBox, px = box.x;
    const crop = shot(box, 0.56);
    // Поле берёт цвет края фото; палитра подмешивается, только если она близка по светлоте (иначе выходит серая «дымка»).
    if (!big.solid) { const edge = avgColor(ctx, mirror ? W - px - 42 : px + 6, 0, 36, H); bg = mix(edge, p.bg, Math.abs(lum(edge) - lum(p.bg)) < 0.22 ? 0.5 : 0.1); ctx.fillStyle = bg; ctx.fillRect(0, 0, px, H); }
    const fade = ctx.createLinearGradient(px - 1, 0, px + W * (big.solid ? 0.16 : 0.42), 0);
    fade.addColorStop(0, rgba(bg, 1)); fade.addColorStop(0.45, rgba(bg, big.solid ? 0.5 : 0.72)); fade.addColorStop(1, rgba(bg, 0));
    ctx.fillStyle = fade; ctx.fillRect(px - 1, 0, W * 0.44, H);
    if (crop?.on) subjLeft = crop.on.x;
    else if (big.solid) subjLeft = px + W * 0.08;
    finish = () => over(box, crop);
  }
  const light = lum(bg) > 0.36, ink = light ? (lum(p.fg) < 0.2 ? p.fg : "#151515") : "#FFFFFF";
  // Тонкий курсив требует большего контраста: бледный акцент заменяется цветом основного набора.
  const accent0 = big.solid ? p.accent : readable(p.accent, bg, ink, big.italicAccent ? 3.8 : 2.2);
  const accent = big.italicAccent && Math.abs(lum(accent0) - lum(bg)) < 0.42 ? ink : accent0;
  // Набор заходит на объект не больше чем на 12% ширины пина: с вырезанным объектом эта часть уходит за него.
  let tw = clamp(subjLeft - M + W * (mirror ? -0.02 : free ? 0 : -0.04), W * (free || mirror ? 0.4 : 0.34), W * 0.62);
  const mk = (w: number) => bigStack(ctx, a, f, { maxW: w, maxH: H * 0.74, ink, accent, shadow: !light && !big.solid, maxWordLines: 5 });
  let stack = mk(tw);
  // Фигура без фона: если набор вышел мелким, даём ему колонку в 54% ширины, а фигуру сдвигаем вправо
  // (до 22% её ширины уходит за край) и при нехватке места уменьшаем не больше чем на 15%.
  if (free && fig && stack.size < s.title.max * 0.8 && tw < W * 0.54) {
    const st2 = mk(W * 0.54), need = M - 4 + st2.width - W * (mirror ? -0.02 : 0.03);
    let { dw, dh } = fig, nx = Math.min(need, W - dw * 0.78);
    if (nx < need) { const k2 = clamp((W - need) / (dw * 0.78), 0.85, 1); dw *= k2; dh *= k2; nx = Math.min(need, W - dw * 0.78); }
    if (nx > fig.dx + 4) { fig = { dx: nx, dy: H - dh, dw, dh }; subjLeft = nx; tw = Math.min(W * 0.54, Math.max(W * 0.36, subjLeft - M + W * (mirror ? -0.01 : 0.03))); stack = mk(tw); }
  }
  if (free && fig && big.orb) {
    const oc = big.orbColor ?? mix(bg, p.accent, 0.32), cx = fig.dx + fig.dw / 2;
    ctx.save(); ctx.fillStyle = oc;
    if (big.orb === "circle") { ctx.beginPath(); ctx.arc(cx, H * 0.5, W * 0.37, 0, Math.PI * 2); ctx.fill(); }
    else if (big.orb === "brush") brushBlob(ctx, cx, H * 0.53, Math.max(fig.dw + 170, W * 0.6), H * 0.78, oc, a.seed || 1);
    else { const aw = Math.max(fig.dw + 60, W * 0.5); shapePath(ctx, { x: cx - aw / 2, y: H * 0.14, w: aw, h: H * 0.86 }, "arch", 0); ctx.fill(); }
    ctx.restore();
  }
  const top = Math.max(70, (H - 110 - stack.h) / 2);
  // За объект текст уходит, только если скрывается небольшая часть строки; иначе набор остаётся поверх.
  let overlap = M - 4 + stack.width - subjLeft;
  const tol = big.orb === "brush" ? 0.02 : 0.07;
  if (free && overlap > W * tol) { const st3 = mk(Math.max(W * 0.34, subjLeft - M + W * (tol - 0.01))); if (st3.width < stack.width) { stack = st3; overlap = M - 4 + stack.width - subjLeft; } }
  // Фигура шире, чем позволяет колонка: набор не наезжает на неё, а ложится внизу по затемнению.
  if (!free && (overlap > -W * 0.02 || stack.size < s.title.max * 0.56)) { drawFull(); return; }
  const behind = overlap <= W * (mirror ? 0.02 : free ? tol : 0.06);
  if (free && !behind) finish();
  // В зеркальной раскладке набор прижат к правому полю, строки по-прежнему выровнены по левому краю блока.
  const tx = mirror ? W - (M - 4) - stack.width : M - 4;
  T(() => (mirror ? stack.draw(tx, stack.width, top, "right") : stack.draw(tx, tw, top, "left")));
  if (behind) finish();
  if (free && fig && big.sticker) T(() => {
    // Наклейка-звезда с короткой подписью в нижнем углу у фигуры.
    const R = 104, sx = mirror ? 150 : W - 150, sy = H - 190, lines = stickerWord(RS.lang, big.sticker || "").toLocaleUpperCase().split(" ");
    const fillC = p.accent2 || p.accent, inkC = lum(fillC) > 0.5 ? "#111111" : "#FFFFFF";
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(-0.16);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8; ctx.fillStyle = fillC; starPath(ctx, 0, 0, R, 16, 0.14); ctx.fill(); ctx.restore();
    setFont(ctx, f.sans, 800, lines.length > 1 ? 34 : 42); ctx.fillStyle = inkC;
    lines.slice(0, 2).forEach((t, i) => { const w0 = ctx.measureText(t).width; ctx.fillText(t, -w0 / 2, (lines.length > 1 ? -8 + i * 40 : 14)); });
    ctx.restore();
  });
  T(() => smallCta(ctx, a, f, mirror ? W - (M - 2) - tw : tx + 2, tw, H - 74, ink, accent, mirror ? "right" : "left", bg));
  if (s.decor === "frame") { ctx.save(); ctx.strokeStyle = rgba(ink, 0.8); ctx.lineWidth = 3; ctx.strokeRect(26, 26, W - 52, H - 52); ctx.restore(); }
};

const drawGlass: Draw = (ctx, a, f) => {
  const s = a.studio, p = a.palette, gl = s.glass ?? { pos: "center" as const }, dark = !!gl.dark;
  const subj = a.subjects?.[0] ?? null, full: Box = { x: 0, y: 0, w: W, h: H };
  // Боковая карточка встаёт с той стороны, где объекта меньше; фото сдвигается, чтобы объект остался открыт.
  let left = false, on: Box | null = null;
  if (subj) {
    left = (subj.x0 + subj.x1) / 2 > 0.5;
    const crop = coverBy(a.photos[0], full, subj, gl.pos === "side" ? (left ? 0.7 : 0.3) : 0.5);
    drawCrop(ctx, a.photos[0], crop, full); on = crop.on;
    if (on && gl.pos === "side") left = on.x + on.w / 2 > W / 2;
  } else photo(ctx, a, 0, full);
  const tintC = dark ? mix(p.bg, "#0B0B0E", lum(p.bg) < 0.3 ? 0.55 : 0.9) : mix(p.bg, "#FFFFFF", lum(p.bg) > 0.6 ? 0.45 : 0.85);
  const ink = dark ? "#FFFFFF" : (lum(p.fg) < 0.2 ? p.fg : "#1E1A18");
  const tone: Tone = { bg: tintC, ink, accent: dark ? mix(p.accent, "#FFFFFF", lum(p.accent) > 0.5 ? 0 : 0.55) : readable(p.accent, tintC, ink, 3), onAccent: dark ? "#141414" : "#FFFFFF", soft: p.soft };
  // Боковая карточка, которая закрыла бы больше трети фигуры, заменяется нижней.
  let pos = gl.pos;
  if (pos === "side" && on) { const cx0 = left ? 44 : W - 544, ov = Math.max(0, Math.min(cx0 + 500, on.x + on.w) - Math.max(cx0, on.x)); if (ov > on.w * 0.34) pos = "bottom"; }
  const pad = pos === "side" ? 40 : 54;
  const cw = pos === "side" ? 500 : pos === "bottom" ? W - 96 : W - 140;
  const block = buildBlock(ctx, a, f, { maxW: cw - pad * 2, maxH: pos === "side" ? 760 : 560, tone, noDomain: true, scale: pos === "side" ? 1.12 : 1.5, numSize: pos === "side" ? 170 : 210 });
  const ch = block.h + pad * 2 + 8;
  // Карточка по центру не закрывает лицо: опускается ниже верхней трети объекта.
  const faceY = on ? on.y + on.h * 0.34 : 0;
  const card: Box = pos === "side" ? { x: left ? 44 : W - cw - 44, y: clamp((H - ch) / 2 + 120, 60, H - ch - 70), w: cw, h: ch }
    : pos === "bottom" ? { x: 48, y: H - ch - 64, w: cw, h: ch } : { x: (W - cw) / 2, y: clamp(Math.max(H * 0.56 - ch / 2 + 90, faceY), 80, H - ch - 90), w: cw, h: ch };
  const r = s.radius ?? 36;
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 50; ctx.shadowOffsetY = 16; ctx.fillStyle = rgba(tintC, 0.35); roundRect(ctx, card.x, card.y, card.w, card.h, r); ctx.fill(); ctx.restore();
  ctx.save(); roundRect(ctx, card.x, card.y, card.w, card.h, r); ctx.clip();
  const src = (ctx as unknown as { canvas?: CanvasImageSource }).canvas;
  if (src) { setFilter(ctx, "blur(26px)"); try { ctx.drawImage(src, 0, 0); } catch { /* без размытия */ } setFilter(ctx, "none"); }
  ctx.fillStyle = rgba(tintC, dark ? 0.56 : 0.5); ctx.fillRect(card.x, card.y, card.w, card.h);
  const hl = ctx.createLinearGradient(0, card.y, 0, card.y + card.h);
  hl.addColorStop(0, "rgba(255,255,255,.22)"); hl.addColorStop(0.35, "rgba(255,255,255,0)");
  ctx.fillStyle = hl; ctx.fillRect(card.x, card.y, card.w, card.h);
  ctx.restore();
  ctx.save(); ctx.strokeStyle = dark ? rgba(mix(p.accent, "#FFFFFF", 0.5), 0.7) : "rgba(255,255,255,.85)"; ctx.lineWidth = 2.5; roundRect(ctx, card.x + 1, card.y + 1, card.w - 2, card.h - 2, r); ctx.stroke(); ctx.restore();
  block.draw(card.x + pad, card.w - pad * 2, card.y + pad + 4);
};

function sealPath(ctx: Ctx2D, cx: number, cy: number, w: number, h: number, shape: "plaque" | "scallop" | "ticket" | "diamond") {
  const x = cx - w / 2, y = cy - h / 2;
  ctx.beginPath();
  if (shape === "diamond") { ctx.moveTo(cx, y); ctx.lineTo(x + w, cy); ctx.lineTo(cx, y + h); ctx.lineTo(x, cy); ctx.closePath(); return; }
  if (shape === "scallop") {
    const n = 18, R = Math.max(w, h) / 2, r = (Math.PI * R) / n * 0.62;
    for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; ctx.moveTo(cx + Math.cos(t) * (R - r * 0.5) + r, cy + Math.sin(t) * (R - r * 0.5)); ctx.arc(cx + Math.cos(t) * (R - r * 0.5), cy + Math.sin(t) * (R - r * 0.5), r, 0, Math.PI * 2); }
    ctx.moveTo(cx + R - r * 0.5, cy); ctx.arc(cx, cy, R - r * 0.5, 0, Math.PI * 2);
    return;
  }
  const n = shape === "ticket" ? 30 : 40, bump = shape === "ticket" ? 0 : 36, bw = w * 0.2;
  ctx.moveTo(x + n, y);
  if (bump) { ctx.lineTo(cx - bw, y); ctx.quadraticCurveTo(cx - bw * 0.5, y - bump, cx, y - bump); ctx.quadraticCurveTo(cx + bw * 0.5, y - bump, cx + bw, y); }
  ctx.lineTo(x + w - n, y); ctx.arc(x + w, y, n, Math.PI, Math.PI / 2, true);
  if (bump) { ctx.lineTo(x + w, cy - bw * 0.7); ctx.quadraticCurveTo(x + w + bump * 0.6, cy, x + w, cy + bw * 0.7); }
  ctx.lineTo(x + w, y + h - n); ctx.arc(x + w, y + h, n, -Math.PI / 2, Math.PI, true);
  if (bump) { ctx.lineTo(cx + bw, y + h); ctx.quadraticCurveTo(cx + bw * 0.5, y + h + bump, cx, y + h + bump); ctx.quadraticCurveTo(cx - bw * 0.5, y + h + bump, cx - bw, y + h); }
  ctx.lineTo(x + n, y + h); ctx.arc(x, y + h, n, 0, -Math.PI / 2, true);
  if (bump) { ctx.lineTo(x, cy + bw * 0.7); ctx.quadraticCurveTo(x - bump * 0.6, cy, x, cy - bw * 0.7); }
  ctx.lineTo(x, y + n); ctx.arc(x, y, n, Math.PI / 2, 0, true); ctx.closePath();
}

const drawBadgeQuad: Draw = (ctx, a, f) => {
  const s = a.studio, p = a.palette, g = s.gutter ?? 8, footer = 104, shape = s.badgeShape ?? "plaque";
  const tone = toneOf(p, s.invert), dom = (a.domain || "").toLocaleUpperCase();
  const dark = lum(p.fg) < 0.3 ? p.fg : p.bg, lightC = lum(p.fg) < 0.3 ? p.bg : p.fg;
  const barBg = s.invert ? lightC : dark, barInk = s.invert ? dark : lightC;
  ctx.fillStyle = lightC; ctx.fillRect(0, 0, W, H);
  const gh = H - footer, cw = (W - g) / 2, chh = (gh - g) / 2;
  [0, 1, 2, 3].forEach((i) => photo(ctx, a, i, { x: (i % 2) * (cw + g), y: Math.floor(i / 2) * (chh + g), w: cw, h: chh }));
  ctx.fillStyle = barBg; ctx.fillRect(0, gh, W, footer);
  const label = dom || (a.text.kicker || "").toLocaleUpperCase();
  if (label) {
    setFont(ctx, f.sans, 600, 27); ctx.fillStyle = barInk;
    const tw = drawLine(ctx, label, 0, W, gh + footer / 2 + 10, 9, "center");
    ctx.strokeStyle = rgba(barInk, 0.5); ctx.lineWidth = 2; ctx.beginPath();
    ctx.moveTo(W / 2 - tw / 2 - 110, gh + footer / 2); ctx.lineTo(W / 2 - tw / 2 - 30, gh + footer / 2); ctx.moveTo(W / 2 + tw / 2 + 22, gh + footer / 2); ctx.lineTo(W / 2 + tw / 2 + 102, gh + footer / 2); ctx.stroke();
  }
  const round = shape === "scallop" || shape === "diamond", bw = shape === "diamond" ? 860 : round ? 720 : 680, inner = shape === "diamond" ? 440 : round ? 490 : shape === "ticket" ? bw - 150 : bw - 104;
  const ab = shape === "diamond" || shape === "ticket" || shape === "scallop" ? { ...a, text: { ...a.text, kicker: "" } } : a;
  const block = buildBlock(ctx, ab, f, { maxW: inner, maxH: round ? 520 : 620, tone, noDomain: true, scale: 1.3, numSize: 190, plainNumber: true });
  const bh = round ? bw : Math.max(430, block.h + 124), cx = W / 2, cy = gh / 2;
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.34)"; ctx.shadowBlur = 44; ctx.shadowOffsetY = 14; ctx.fillStyle = tone.bg; sealPath(ctx, cx, cy, bw, bh, shape); ctx.fill(); ctx.restore();
  ctx.save(); ctx.strokeStyle = rgba(tone.accent, 0.65); ctx.lineWidth = 2.5;
  if (shape === "diamond") { sealPath(ctx, cx, cy, bw - 56, bw - 56, "diamond"); ctx.stroke(); } else if (round) { ctx.beginPath(); ctx.arc(cx, cy, bw / 2 - 62, 0, Math.PI * 2); ctx.stroke(); } else { sealPath(ctx, cx, cy, bw - 36, bh - 36, shape === "ticket" ? "ticket" : "plaque"); ctx.stroke(); }
  ctx.restore();
  block.draw(cx - inner / 2, inner, cy - block.h / 2);
};
const HANDWRITTEN = new Set(["Parisienne", "Great Vibes", "Marck Script", "Caveat", "Caveat Brush", "Pacifico", "Bad Script", "Comforter"]);
/** Набор «в ширину» для коллажей: слова раскладываются на 1–3 ровные строки так, чтобы кегль вышел наибольшим;
 *  цветом выделяется одно слово (год, цифра или ключевое), а не вся строка. */
function wideStack(ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>, o: { maxW: number; maxH: number; ink: string; accent: string; cap?: number; maxLines?: number; inlineNum?: boolean }) {
  const s = a.studio, big = s.big ?? { mode: "full" as const }, upper = s.title.case === "upper";
  type Wd = { t: string; kind: "num" | "year" | "word" };
  const words: Wd[] = titleText(a.text.title, upper ? "upper" : "title").split(" ").filter(Boolean).map((t) => ({ t, kind: /^20\d\d$/.test(t) ? "year" as const : "word" as const }));
  const year = (a.text.kicker || "").match(/\b20\d\d\b/)?.[0];
  if (year && !words.some((w) => w.kind === "year")) words.push({ t: year, kind: "year" });
  const inl = !!big.inlineNumber || (!!o.inlineNum && !!big.numberHero);
  const numTop = big.numberHero && !inl && a.ideaCount ? numText(a) : "";
  if (inl && a.ideaCount) words.unshift({ t: numText(a), kind: "num" });
  const norm = (x: string) => x.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const fw = (a.text.focus || "").split(/\s+/).map(norm).filter(Boolean);
  let hot = big.accent === "year" ? words.findIndex((w) => w.kind === "year") : big.accent === "number" ? words.findIndex((w) => w.kind === "num")
    : big.accent === "focus" ? words.findIndex((w) => w.kind === "word" && fw.includes(norm(w.t))) : -1;
  const numHot = !!numTop && big.accent === "number";
  if (hot < 0 && !numHot) hot = words.findIndex((w) => w.kind === "word");
  if (upper && big.italicAccent && s.fonts.script && HANDWRITTEN.has(f.script) && hot >= 0 && words[hot].kind === "word") words[hot].t = words[hot].t.charAt(0) + words[hot].t.slice(1).toLocaleLowerCase();
  const sq = big.squeeze ?? 1, trk = (size: number) => (s.title.tracking ?? 0) * (size / 100);
  const font = (i: number, size: number) => { const it = !!big.italicAccent && i === hot; const fam = it && s.fonts.script ? f.script : f.title; setFont(ctx, fam, fam === f.title ? s.title.weight : 400, size, it); return fam === f.title ? sq : 1; };
  const REF = 100, NUM = 1.7;
  const ww = words.map((w, i) => { const k = font(i, REF); return trackedWidth(ctx, w.t, trk(REF)) * k; });
  setFont(ctx, f.title, s.title.weight, REF);
  const sp = ctx.measureText(" ").width * sq, asc = (ctx.measureText(upper ? "H0" : "Hd").actualBoundingBoxAscent || 72) / REF, gap = asc * (s.title.leading - 1 + 0.2 + (RS.lang && upper && hasTallCaps(a.text.title) ? 0.13 : 0));
  const numW = numTop ? trackedWidth(ctx, numTop, trk(REF)) * sq * NUM / REF : 0;
  const n = words.length, cap = o.cap ?? s.title.max * 1.3;
  let best: { size: number; score: number; cuts: number[] } | null = null;
  const tryCuts = (cuts: number[]) => {
    const edges = [0, ...cuts, n]; let maxLW = 0, minLW = Infinity;
    for (let l = 0; l < edges.length - 1; l++) { let w = 0; for (let i = edges[l]; i < edges[l + 1]; i++) w += ww[i] + (i > edges[l] ? sp : 0); maxLW = Math.max(maxLW, w); minLW = Math.min(minLW, w); }
    const k = edges.length - 1, hU = k * asc + (k - 1) * gap + (numTop ? asc * NUM + gap + 0.28 : 0) + (upper ? 0 : 0.2);
    const size = Math.min(cap, (o.maxW / maxLW) * REF, o.maxH / hU, numTop ? o.maxW / numW : Infinity);
    // Сильно неровные строки и лишние строки штрафуются: при равном кегле побеждает более ровный и короткий набор.
    const score = size * (minLW / maxLW < 0.45 ? 0.86 : 1) * (1 - (k - 1) * 0.03);
    if (!best || score > best.score) best = { size, score, cuts };
  };
  const maxL = Math.min(o.maxLines ?? 3, n);
  tryCuts([]);
  if (maxL >= 2) for (let i = 1; i < n; i++) { tryCuts([i]); if (maxL >= 3) for (let j = i + 1; j < n; j++) tryCuts([i, j]); }
  const size = Math.max(20, best!.size), edges = [0, ...best!.cuts, n], k = edges.length - 1;
  const A = asc * size, G = gap * size, h = k * A + (k - 1) * G + (numTop ? A * NUM + G + size * 0.28 : 0) + (upper ? 0 : size * 0.2);
  const drawWord = (t: string, x: number, y: number, sz: number, kq: number) => { if (kq === 1) drawTracked(ctx, t, x, y, trk(sz)); else { ctx.save(); ctx.translate(x, y); ctx.scale(kq, 1); drawTracked(ctx, t, 0, 0, trk(sz)); ctx.restore(); } };
  let width = 0;
  for (let l = 0; l < k; l++) { let lw = 0; for (let i = edges[l]; i < edges[l + 1]; i++) lw += (ww[i] + (i > edges[l] ? sp : 0)) * size / REF; width = Math.max(width, lw); }
  return { h, size, width, draw(x: number, w: number, top: number, al: "left" | "center" | "right" = "center") {
    const ax = (lw: number) => (al === "left" ? x : al === "right" ? x + w - lw : x + (w - lw) / 2);
    let y = top;
    ctx.save();
    if (numTop) { setFont(ctx, f.title, s.title.weight, size * NUM); ctx.fillStyle = numHot ? o.accent : o.ink; const nw = trackedWidth(ctx, numTop, trk(size * NUM)) * sq; drawWord(numTop, ax(nw), y + A * NUM, size * NUM, sq); y += A * NUM + G + size * 0.28; }
    for (let l = 0; l < k; l++) {
      let lw = 0; for (let i = edges[l]; i < edges[l + 1]; i++) lw += (ww[i] + (i > edges[l] ? sp : 0)) * size / REF;
      let cx = ax(lw);
      for (let i = edges[l]; i < edges[l + 1]; i++) {
        const wpx = ww[i] * size / REF, mark0 = i === hot ? big.mark : undefined;
        // Маркер тёмного цвета под тёмным текстом читается как зачёркивание — такое слово ставим на сплошную плашку.
        const mark = mark0 === "highlight" && ratio(o.ink, o.accent) < 1.6 ? "box" as const : mark0;
        if (mark === "highlight") { ctx.fillStyle = rgba(o.accent, lum(o.ink) < 0.4 ? 0.36 : 0.55); ctx.fillRect(cx - size * 0.07, y + A * 0.46, wpx + size * 0.14, A * 0.68); }
        else if (mark === "underline") { ctx.fillStyle = o.accent; ctx.fillRect(cx, y + A + clamp(G * 0.32, size * 0.06, size * 0.15), wpx, Math.max(4, Math.min(size * 0.065, G * 0.36))); }
        else if (mark === "box") { ctx.fillStyle = o.accent; ctx.fillRect(cx - size * 0.1, y - size * 0.1, wpx + size * 0.2, A + size * 0.22); }
        const kq = font(i, size); ctx.fillStyle = mark === "box" ? (lum(o.accent) > 0.5 ? "#111111" : "#FFFFFF") : mark ? o.ink : i === hot ? o.accent : o.ink; drawWord(words[i].t, cx, y + A, size, kq); cx += (ww[i] + sp) * size / REF; }
      y += A + G;
    }
    ctx.restore();
  } };
}

const drawCollage: Draw = (ctx, a0, f) => {
  const co = a0.studio.collage ?? { grid: "quad" as const, text: "top" as const };
  const a: StudioArgs = a0.studio.big ? a0 : { ...a0, studio: { ...a0.studio, big: { mode: "full" } } };
  const s = a.studio, p = a.palette, tone = toneOf(p, s.invert), g = s.gutter ?? 10, m = co.margin ?? 0, rad = co.radius ?? 0;
  const cta = edgeMode(a) && co.text === "top" ? "" : (a.text.cta || "").trim(), card = co.text === "card";
  ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
  // Набор идёт в ширину поля: 1–3 ровные строки наибольшим кеглем, поля вокруг небольшие.
  const tw = card ? 560 : W - 110;
  const over = co.text === "overlay" || co.text === "hero", slim = !!co.slim;
  const oAcc = lum(p.accent) > 0.45 ? p.accent : mix(p.accent, "#FFFFFF", 0.62);
  const stack = wideStack(ctx, a, f, { maxW: over ? W - 150 : tw, maxH: slim ? 92 : co.tall ? 560 : card ? 400 : over ? 430 : 330, ink: over ? "#FFFFFF" : tone.ink, accent: over ? oAcc : tone.accent, maxLines: slim ? 1 : 3 });
  const blockH = stack.h + (cta && !slim ? 96 : 0), th = Math.round(blockH + (slim ? 64 : 88));
  const text = (y0: number, h: number, x = (W - tw) / 2) => {
    const ty = y0 + (h - blockH) / 2;
    stack.draw(x, tw, ty);
    if (cta && !slim) smallCta(ctx, a, f, x, tw, ty + stack.h + 72, tone.ink, tone.accent, "center", tone.bg);
  };
  // Ряды сетки: доли ширины ячеек и вес ряда по высоте.
  const rows: Array<{ n: number; wgt: number }> = co.grid === "quad" ? [{ n: 2, wgt: 1 }, { n: 2, wgt: 1 }] : co.grid === "hero2" ? [{ n: 1, wgt: 1.55 }, { n: 2, wgt: 1 }]
    : co.grid === "hero3" ? [{ n: 1, wgt: 1.7 }, { n: 3, wgt: 1 }] : co.grid === "cols3" ? [{ n: 3, wgt: 1 }]
    : co.grid === "rows2" ? [{ n: 1, wgt: 1 }, { n: 1, wgt: 1 }] : co.grid === "cols4" ? [{ n: 4, wgt: 1 }] : co.grid === "g23" ? [{ n: 2, wgt: 1 }, { n: 2, wgt: 1 }, { n: 2, wgt: 1 }]
    : co.grid === "g32" || co.grid === "ring8" ? [{ n: 3, wgt: 1 }, { n: 3, wgt: 1 }] : co.grid === "top2bot4" ? [{ n: 2, wgt: 1.6 }, { n: 4, wgt: 1 }]
    : co.grid === "hero4" ? [{ n: 1, wgt: 2.5 }, { n: 4, wgt: 1 }]
    : co.grid === "g42" ? [{ n: 4, wgt: 1 }, { n: 4, wgt: 1 }] : co.grid === "mix8" ? [{ n: 2, wgt: 1.45 }, { n: 3, wgt: 1 }, { n: 3, wgt: 1 }] : [{ n: 2, wgt: 1 }];
  let idx = 0;
  const row = (b: Box, n: number) => { const cw = (b.w - g * (n - 1)) / n; for (let i = 0; i < n; i++) { const bx = b.x + i * (cw + g); photo(ctx, a, idx++, { x: bx, y: b.y, w: cw, h: b.h }, "rect", rad);
      if (co.numbered) { ctx.save(); ctx.fillStyle = tone.bg; ctx.beginPath(); ctx.arc(bx + 62, b.y + 62, 38, 0, Math.PI * 2); ctx.fill(); setFont(ctx, f.sans, 700, 36); ctx.fillStyle = tone.ink; const t = String(idx), tw0 = ctx.measureText(t).width; ctx.fillText(t, bx + 62 - tw0 / 2, b.y + 75); ctx.restore(); } } };
  const fill = (b: Box, rs: typeof rows) => {
    if (co.grid === "side3") { const lw = Math.round((b.w - g) * 0.6), ch = (b.h - g * 2) / 3; photo(ctx, a, idx++, { x: b.x, y: b.y, w: lw, h: b.h }, "rect", rad);
      for (let i = 0; i < 3; i++) photo(ctx, a, idx++, { x: b.x + lw + g, y: b.y + i * (ch + g), w: b.w - lw - g, h: ch }, "rect", rad); return; }
    if (co.grid === "mosaic6") { const c3 = (b.w - g * 2) / 3, bigW = c3 * 2 + g, topH = Math.round((b.h - g) * 0.66), sh2 = (topH - g) / 2;
      photo(ctx, a, idx++, { x: b.x, y: b.y, w: bigW, h: topH }, "rect", rad);
      for (let i = 0; i < 2; i++) photo(ctx, a, idx++, { x: b.x + bigW + g, y: b.y + i * (sh2 + g), w: c3, h: sh2 }, "rect", rad);
      for (let i = 0; i < 3; i++) photo(ctx, a, idx++, { x: b.x + i * (c3 + g), y: b.y + topH + g, w: c3, h: b.h - topH - g }, "rect", rad); return; }
    const sum = rs.reduce((t, r) => t + r.wgt, 0), hh = b.h - g * (rs.length - 1); let y = b.y;
    for (const r of rs) { const h = (hh * r.wgt) / sum; row({ x: b.x, y, w: b.w, h }, r.n); y += h + g; }
  };
  if (co.grid === "ring8") {
    const fullW = W - m * 2 - g * 2, sw8 = fullW * 0.27, cw = fullW - sw8 * 2, xs = [m, m + sw8 + g, m + sw8 + g + cw + g], ws = [sw8, cw, sw8], midH = Math.max(th + 20, 430), rh = (H - m * 2 - g * 2 - midH) / 2;
    const ys = [m, m + rh + g, m + rh + g + midH + g], hs = [rh, midH, rh];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { if (r === 1 && c === 1) continue; photo(ctx, a, idx++, { x: xs[c], y: ys[r], w: ws[c], h: hs[r] }, "rect", rad); }
    const st8 = wideStack(ctx, a, f, { maxW: cw - 36, maxH: midH - 60 - (cta ? 96 : 0), ink: tone.ink, accent: tone.accent, maxLines: 3 });
    const bh = st8.h + (cta ? 96 : 0), ty = ys[1] + (midH - bh) / 2, x8 = xs[1] + 18;
    st8.draw(x8, cw - 36, ty); if (cta) smallCta(ctx, a, f, x8, cw - 36, ty + st8.h + 72, tone.ink, tone.accent, "center", tone.bg);
    return;
  }
  if (co.text === "overlay") {
    // Фото встык на весь пин, набор по мягкому затемнению в центре.
    fill({ x: m, y: m, w: W - m * 2, h: H - m * 2 }, rows);
    ctx.fillStyle = "rgba(0,0,0,.26)"; ctx.fillRect(0, 0, W, H);
    const y = Math.round((H - blockH) / 2), gr = ctx.createLinearGradient(0, y - 200, 0, y + blockH + 200);
    gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.3, "rgba(0,0,0,.5)"); gr.addColorStop(0.7, "rgba(0,0,0,.5)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gr; ctx.fillRect(0, y - 200, W, blockH + 400);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 18; stack.draw(75, W - 150, y); ctx.restore();
    if (cta) smallCta(ctx, a, f, 75, W - 150, y + stack.h + 76, "#FFFFFF", oAcc, "center", "#111111");
    return;
  }
  if (co.text === "hero") {
    // Набор по нижней части большого фото, под сеткой — полоса с призывом.
    const bar = cta ? 104 : 0, area = H - m * 2 - bar, sum = rows.reduce((t, r) => t + r.wgt, 0);
    const h0 = co.grid === "mosaic6" ? Math.round((area - g) * 0.66) : ((area - g * (rows.length - 1)) * rows[0].wgt) / sum;
    fill({ x: m, y: m, w: W - m * 2, h: area }, rows);
    const gw = co.grid === "mosaic6" ? ((W - m * 2 - g * 2) / 3) * 2 + g : W - m * 2;
    const st2 = co.grid === "mosaic6" ? wideStack(ctx, a, f, { maxW: gw - 90, maxH: 330, ink: "#FFFFFF", accent: oAcc, maxLines: 3 }) : stack;
    const gr = ctx.createLinearGradient(0, m + h0 - st2.h - 300, 0, m + h0);
    gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.55, "rgba(0,0,0,.5)"); gr.addColorStop(1, "rgba(0,0,0,.78)");
    ctx.fillStyle = gr; ctx.fillRect(m, m + h0 - st2.h - 300, gw, st2.h + 300);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 16; st2.draw(m + 45, gw - 90, m + h0 - st2.h - 54, co.grid === "mosaic6" ? "left" : "center"); ctx.restore();
    if (bar) { ctx.fillStyle = tone.bg; ctx.fillRect(0, H - bar, W, bar); smallCta(ctx, a, f, 60, W - 120, H - bar / 2 + 10, tone.ink, tone.accent, "center", tone.bg); }
    return;
  }
  if (co.text === "top") { fill({ x: m, y: th, w: W - m * 2, h: H - th - m }, rows); text(0, th); return; }
  if (co.text === "bottom") { fill({ x: m, y: m, w: W - m * 2, h: H - th - m }, rows); text(H - th, th); return; }
  if (co.text === "middle" && rows.length === 2 && co.grid !== "side3") {
    const free = H - th - m * 2, h0 = Math.round((free * rows[0].wgt) / (rows[0].wgt + rows[1].wgt));
    fill({ x: m, y: m, w: W - m * 2, h: h0 }, [rows[0]]); fill({ x: m, y: m + h0 + th, w: W - m * 2, h: free - h0 }, [rows[1]]);
    text(m + h0, th); return;
  }
  fill({ x: m, y: m, w: W - m * 2, h: H - m * 2 }, rows);
  if (co.text === "middle") {
    // Полоса поверх вертикальных полос фото.
    const y = Math.round(H * 0.56 - th / 2);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 8; ctx.fillStyle = tone.bg; ctx.fillRect(0, y, W, th); ctx.restore();
    text(y, th); return;
  }
  // Карточка по центру.
  const cw = tw + 100, ch = blockH + 104, cx = (W - cw) / 2, cy = rows.length === 1 ? Math.round(H * 0.66 - ch / 2) : (H - ch) / 2;
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12; ctx.fillStyle = tone.bg; roundRect(ctx, cx, cy, cw, ch, rad ? 28 : 0); ctx.fill(); ctx.restore();
  ctx.save(); ctx.strokeStyle = rgba(tone.accent, 0.55); ctx.lineWidth = 2; roundRect(ctx, cx + 16, cy + 16, cw - 32, ch - 32, rad ? 18 : 0); ctx.stroke(); ctx.restore();
  text(cy, ch);
};
/* ---------- deco: рамка, наклейка, полароид, арка, круг, волна, диагональ, вертикальный набор, пара фото ---------- */
function starPath(ctx: Ctx2D, cx: number, cy: number, R: number, n: number, depth: number) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) { const r = i % 2 ? R * (1 - depth) : R, t = (Math.PI * i) / n - Math.PI / 2; const x = cx + Math.cos(t) * r, y = cy + Math.sin(t) * r; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
  ctx.closePath();
}
/** Пятно из широких сухих мазков кисти (за фигурой без фона). */
function brushBlob(ctx: Ctx2D, cx: number, cy: number, w: number, h: number, color: string, seed: number) {
  const r = rnd(seed + 3), n = 6, sh = h / n;
  ctx.save(); ctx.strokeStyle = color; ctx.lineCap = "round";
  for (let i = 0; i < n; i++) {
    const y = cy - h / 2 + sh * (i + 0.5), x0 = cx - w / 2 + r() * w * 0.2, x1 = cx + w / 2 - r() * w * 0.2, tilt = sh * 0.42, dir = i % 2 ? -1 : 1;
    for (let b = 0; b < 28; b++) {
      const off = (b / 27 - 0.5) * sh * 1.3, e = Math.abs(b / 27 - 0.5) * 2;
      ctx.lineWidth = 6 + r() * 11; ctx.globalAlpha = (0.6 + r() * 0.4) * (1 - e * 0.3);
      const ax = x0 + r() * 40 * (1 + e * 2), bx = x1 - r() * (50 + e * 130);
      ctx.beginPath(); ctx.moveTo(dir > 0 ? ax : bx, y + off + tilt * dir); ctx.lineTo(dir > 0 ? bx : ax, y + off - tilt * dir); ctx.stroke();
    }
  }
  ctx.restore();
}
function sparkle(ctx: Ctx2D, cx: number, cy: number, r: number, color: string) { ctx.save(); ctx.fillStyle = color; starPath(ctx, cx, cy, r, 4, 0.72); ctx.fill(); ctx.restore(); }
function stickerMark(ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>, cx: number, cy: number, R: number, fill: string, ink: string, rot: number, shape: "burst" | "circle", label: string) {
  if (!a.ideaCount) return;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 8; ctx.fillStyle = fill;
  if (shape === "burst") starPath(ctx, 0, 0, R, 20, 0.1); else { ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); }
  ctx.fill(); ctx.restore();
  ctx.strokeStyle = rgba(ink, 0.7); ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, R * (shape === "burst" ? 0.78 : 0.88), 0, Math.PI * 2); ctx.stroke();
  RS.numBadge = true;
  const num = String(a.ideaCount);
  setFont(ctx, f.title, a.studio.title.weight, R * 0.82); ctx.fillStyle = ink;
  const nw = ctx.measureText(num).width; ctx.fillText(num, -nw / 2, R * 0.16);
  let ls = R * 0.2; setFont(ctx, f.sans, 700, ls);
  while (ls > R * 0.13 && trackedWidth(ctx, label, 5) > R * 1.3) { ls -= 1; setFont(ctx, f.sans, 700, ls); }
  const lw = trackedWidth(ctx, label, 5); drawTracked(ctx, label, -lw / 2, R * 0.5, 5);
  ctx.restore();
}

const drawDeco: Draw = (ctx, a0, f) => {
  const d = a0.studio.deco ?? { kind: "frame" as const };
  const a: StudioArgs = a0.studio.big ? a0 : { ...a0, studio: { ...a0.studio, big: { mode: "full" } } };
  const s = a.studio, p = a.palette, tone = toneOf(p, s.invert), top = d.pos === "top", cta = (a.text.cta || "").trim(), ctaH = cta ? 96 : 0;
  const onAcc = ratio(tone.onAccent, tone.accent) >= 3 ? tone.onAccent : lum(tone.accent) > 0.5 ? "#111111" : "#FFFFFF";
  const full: Box = { x: 0, y: 0, w: W, h: H };
  const mk = (maxW: number, maxH: number, ink = tone.ink, accent = tone.accent, lines = 3) => wideStack(ctx, a, f, { maxW, maxH, ink, accent, maxLines: lines, inlineNum: true });
  const put = (st: ReturnType<typeof mk>, x: number, w: number, y0: number, h: number, ink = tone.ink, accent = tone.accent, bg = tone.bg) => {
    const ty = y0 + (h - st.h - ctaH) / 2;
    st.draw(x, w, ty);
    if (cta) smallCta(ctx, a, f, x, w, ty + st.h + 72, ink, accent, "center", bg);
  };
  const label = (d.label ? stickerWord(RS.lang, d.label) : ideasWord(RS.lang, a.ideaCount ?? 0)).toLocaleUpperCase();
  const sgn = ((a.seed ?? 1) % 2 ? 1 : -1) * (d.flip ? -1 : 1);

  if (d.kind === "frame") {
    // Фото на весь пин, тонкая рамка внутри и плашка с набором, двойная линия по плашке.
    photo(ctx, a, 0, full);
    const st = mk(W - 250, 400), ph = st.h + ctaH + 96, pw = W - 130, px = (W - pw) / 2, py = top ? 104 : H - 104 - ph;
    ctx.save(); ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.lineWidth = 3; ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 10; ctx.strokeRect(38, 38, W - 76, H - 76); ctx.restore();
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10; ctx.fillStyle = tone.bg; ctx.fillRect(px, py, pw, ph); ctx.restore();
    ctx.save(); ctx.strokeStyle = rgba(tone.accent, 0.7); ctx.lineWidth = 2; ctx.strokeRect(px + 14, py + 14, pw - 28, ph - 28); ctx.restore();
    put(st, px + 60, pw - 120, py, ph);
    return;
  }
  if (d.kind === "sticker") {
    // Фото на весь пин, набор по затемнению, цифра — на круглой наклейке-звезде в углу.
    photo(ctx, a, 0, full);
    const dark = lum(p.bg) < 0.45, scr = dark ? p.bg : mix(p.bg, "#FFFFFF", 0.3), ink = dark ? "#FFFFFF" : tone.ink;
    const acc = ratio(tone.accent, scr) >= 2.4 ? tone.accent : ink;
    const st = mk(W - 120, 380, ink, acc), th = st.h + ctaH + 150;
    const g = top ? ctx.createLinearGradient(0, 0, 0, th + 260) : ctx.createLinearGradient(0, H, 0, H - th - 260);
    g.addColorStop(0, rgba(scr, 0.96)); g.addColorStop(0.55, rgba(scr, dark ? 0.66 : 0.8)); g.addColorStop(1, rgba(scr, 0));
    ctx.fillStyle = g; if (top) ctx.fillRect(0, 0, W, th + 260); else ctx.fillRect(0, H - th - 260, W, th + 260);
    put(st, 60, W - 120, top ? 30 : H - th + 40, th - 70, ink, acc, scr);
    stickerMark(ctx, a, f, d.flip ? 196 : W - 196, top ? H - 230 : 226, 150, tone.accent, onAcc, sgn * 0.17, d.shape ?? "burst", label);
    return;
  }
  ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
  if (d.kind === "carousel") {
    // Имитация карусели: главный кадр по центру, по краям видны соседние, под ним точки-индикатор.
    const st = mk(W - 150, 300), th = st.h + 124, bot = ctaH + 118;
    const cy = th, ch = H - th - bot, cw = 690, cx = (W - cw) / 2, rad = d.radius ?? 42, side = Math.round(ch * 0.9), sy = cy + (ch - side) / 2;
    photo(ctx, a, 1, { x: cx - 26 - cw, y: sy, w: cw, h: side }, "round", rad);
    photo(ctx, a, 2, { x: cx + cw + 26, y: sy, w: cw, h: side }, "round", rad);
    ctx.fillStyle = rgba(tone.bg, 0.3); ctx.fillRect(0, sy, cx - 13, side); ctx.fillRect(cx + cw + 13, sy, W, side);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 14; ctx.fillStyle = tone.bg; roundRect(ctx, cx, cy, cw, ch, Math.max(rad, 46)); ctx.fill(); ctx.restore();
    photo(ctx, a, 0, { x: cx, y: cy, w: cw, h: ch }, "round", rad);
    for (let i = 0; i < 5; i++) { ctx.fillStyle = i === 2 ? tone.accent : rgba(tone.ink, 0.3); ctx.beginPath(); ctx.arc(W / 2 + (i - 2) * 38, cy + ch + 52, i === 2 ? 11 : 7, 0, Math.PI * 2); ctx.fill(); }
    st.draw(75, W - 150, (th - st.h) / 2 + 4);
    if (cta) smallCta(ctx, a, f, 75, W - 150, H - 62, tone.ink, tone.accent, "center", tone.bg);
    return;
  }
  if (d.kind === "scrap") {
    // Доска-скрапбук: бумажное поле, четыре наклонённые карточки со скотчем, искры и наклейка с цифрой.
    const st = mk(W - 140, 330), th = st.h + ctaH + 96, y0 = top ? th : 30, ah = H - th - 30, r = rnd((a.seed || 1) + 9);
    const cw = 480, chh = Math.min(Math.round(ah * 0.58), 660);
    const pos: Array<[number, number, number]> = [[0.27, 0.27, -0.06], [0.73, 0.3, 0.05], [0.3, 0.73, 0.045], [0.72, 0.74, -0.055]];
    pos.forEach(([px, py, pr], i) => {
      ctx.save(); ctx.translate(W * px, y0 + ah * py); ctx.rotate(pr * sgn + (r() - 0.5) * 0.03);
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12; ctx.fillStyle = "#FFFFFF"; ctx.fillRect(-cw / 2, -chh / 2, cw, chh); ctx.restore();
      photo(ctx, a, i, { x: -cw / 2 + 18, y: -chh / 2 + 18, w: cw - 36, h: chh - 36 });
      ctx.fillStyle = rgba(i % 2 ? tone.accent : mix(tone.accent, tone.ink, 0.35), 0.55); ctx.save(); ctx.translate((i % 2 ? 1 : -1) * cw * 0.22, -chh / 2 + 2); ctx.rotate((i % 2 ? 1 : -1) * 0.12); ctx.fillRect(-80, -24, 160, 48); ctx.restore();
      ctx.restore();
    });
    sparkle(ctx, 70, y0 + ah * 0.5, 30, tone.accent); sparkle(ctx, W - 64, y0 + ah * 0.52, 22, tone.accent); sparkle(ctx, W / 2 + 30, y0 + ah - 26, 18, tone.accent);
    stickerMark(ctx, a, f, W / 2, y0 + ah * 0.5, 104, tone.accent, onAcc, sgn * 0.12, d.shape ?? "burst", label);
    put(st, 70, W - 140, top ? 0 : H - th, th);
    return;
  }
  if (d.kind === "polaroid") {
    // Бумажное поле, фото в белой рамке с наклоном и кусочком скотча; с двумя фото — две карточки внахлёст.
    const st = mk(W - 130, 400), th = st.h + ctaH + 96, y0 = top ? th : 56, ah = H - th - 56;
    const card = (i: number, cx: number, cy: number, cw: number, chh: number, rot: number) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 34; ctx.shadowOffsetY = 14; ctx.fillStyle = "#FFFFFF"; ctx.fillRect(-cw / 2, -chh / 2, cw, chh); ctx.restore();
      photo(ctx, a, i, { x: -cw / 2 + 26, y: -chh / 2 + 26, w: cw - 52, h: chh - 26 - 104 });
      ctx.fillStyle = rgba(tone.accent, 0.5); ctx.save(); ctx.translate(0, -chh / 2 + 4); ctx.rotate(-rot * 2.4); ctx.fillRect(-96, -28, 192, 56); ctx.restore();
      ctx.restore();
    };
    if (d.two && a.photos.length >= 2) {
      const cw = 560, chh = Math.min(ah - 120, 860);
      card(1, W / 2 - 150, y0 + ah / 2 - 50, cw, chh, -0.075 * sgn);
      card(0, W / 2 + 150, y0 + ah / 2 + 50, cw, chh, 0.055 * sgn);
    } else card(0, W / 2, y0 + ah / 2, 760, ah - 90, 0.035 * sgn);
    put(st, 75, W - 150, top ? 0 : H - th, th);
    return;
  }
  if (d.kind === "duo") {
    // Два высоких кадра рядом на цветном поле, по центру — круглая печать с цифрой.
    const st = mk(W - 140, 280), th = st.h + ctaH + 84, m = 44, g = s.gutter ?? 16, rad = d.radius ?? 0;
    const y0 = top ? th : m, ah = H - th - m, cw = (W - m * 2 - g) / 2, sh = d.stagger ? 56 : 0;
    photo(ctx, a, 0, { x: m, y: y0, w: cw, h: ah - sh }, rad ? "round" : "rect", rad);
    photo(ctx, a, 1, { x: m + cw + g, y: y0 + sh, w: cw, h: ah - sh }, rad ? "round" : "rect", rad);
    stickerMark(ctx, a, f, W / 2, y0 + ah / 2, 112, tone.accent, onAcc, 0, d.shape ?? "circle", label);
    put(st, 70, W - 140, top ? 0 : H - th, th);
    return;
  }
  if (d.kind === "vertical") {
    // Цветная полоса сбоку, набор повёрнут и идёт снизу вверх; цифра — наверху полосы.
    const bw = 350, bx = d.flip ? W - bw : 0;
    photo(ctx, a, 0, { x: d.flip ? 0 : bw, y: 0, w: W - bw, h: H });
    ctx.fillStyle = tone.bg; ctx.fillRect(bx, 0, bw, H);
    const numH = a.ideaCount ? 230 : 60, len = H - numH - 90;
    const b1: StudioArgs = { ...a, studio: { ...s, big: { ...s.big!, numberHero: false, inlineNumber: false } } };
    const st1 = wideStack(ctx, b1, f, { maxW: len, maxH: bw - 110, ink: tone.ink, accent: tone.accent, maxLines: 1 });
    const st2 = wideStack(ctx, b1, f, { maxW: len, maxH: bw - 70, ink: tone.ink, accent: tone.accent, maxLines: 2 });
    const st = st1.size >= st2.size * 1.15 ? st1 : st2;
    ctx.save(); ctx.translate(bx + bw / 2, H - 70); ctx.rotate(-Math.PI / 2); st.draw(0, len, -st.h / 2); ctx.restore();
    if (a.ideaCount) {
      const num = numText(a); setFont(ctx, f.title, s.title.weight, 150); ctx.fillStyle = tone.accent;
      const nw = ctx.measureText(num).width, k = Math.min(1, (bw - 60) / nw);
      ctx.save(); ctx.translate(bx + bw / 2, 190); ctx.scale(k, k); ctx.fillText(num, -nw / 2, 0); ctx.restore();
      ctx.fillStyle = rgba(tone.accent, 0.8); ctx.fillRect(bx + bw / 2 - 40, 222, 80, 4);
    }
    return;
  }
  if (d.kind === "arch" || d.kind === "circle") {
    // Фото в арке или круге на ровном поле, тонкий контур со сдвигом и искры.
    const circle = d.kind === "circle", R = 425;
    const st = mk(W - 130, circle ? 360 : 400), th = circle ? H - R * 2 - 150 : st.h + ctaH + 84;
    const box: Box = circle ? { x: W / 2 - R, y: top ? th + 60 : 90, w: R * 2, h: R * 2 } : { x: 150, y: top ? th + 30 : 84, w: W - 300, h: H - th - 124 };
    ctx.save(); ctx.strokeStyle = tone.accent; ctx.lineWidth = 3;
    if (circle) { ctx.beginPath(); ctx.arc(W / 2 + 18 * sgn, box.y + R + 18, R + 8, 0, Math.PI * 2); ctx.stroke(); }
    else { shapePath(ctx, { x: box.x - 24, y: box.y - 24, w: box.w + 48, h: box.h + 24 }, "arch", 0); ctx.stroke(); }
    ctx.restore();
    photo(ctx, a, 0, box, circle ? "round" : "arch", circle ? R : 0);
    sparkle(ctx, box.x - 56, box.y + (circle ? 80 : 200), 34, tone.accent); sparkle(ctx, box.x + box.w + 60, box.y + box.h - (circle ? 110 : 260), 26, tone.accent); sparkle(ctx, box.x + box.w + 40, box.y + (circle ? 150 : 120), 16, tone.accent);
    put(st, 75, W - 150, top ? 0 : H - th, th);
    return;
  }
  // wave / diagonal: фото и панель с волнистым или косым краем.
  const st = mk(W - 110, 400), th = st.h + ctaH + 110, wave = d.kind === "wave";
  const edge = top ? th : H - th, amp = wave ? 26 : 80;
  photo(ctx, a, 0, top ? { x: 0, y: edge - amp - 10, w: W, h: H - edge + amp + 10 } : { x: 0, y: 0, w: W, h: edge + amp + 10 });
  const path = (off: number) => {
    ctx.beginPath();
    if (wave) { ctx.moveTo(0, edge + off); for (let x = 0; x < W; x += 250) { ctx.quadraticCurveTo(x + 62.5, edge + off - amp, x + 125, edge + off); ctx.quadraticCurveTo(x + 187.5, edge + off + amp, x + 250, edge + off); } }
    else { ctx.moveTo(0, edge + off + (d.flip ? amp : -amp) * (top ? -1 : 1)); ctx.lineTo(W, edge + off + (d.flip ? -amp : amp) * (top ? -1 : 1)); }
  };
  ctx.fillStyle = tone.bg; path(0); ctx.lineTo(W, top ? 0 : H); ctx.lineTo(0, top ? 0 : H); ctx.closePath(); ctx.fill();
  ctx.save(); ctx.strokeStyle = tone.accent; ctx.lineWidth = wave ? 4 : 5; path(top ? 20 : -20); ctx.stroke(); ctx.restore();
  const pad = wave ? 20 : amp * 0.55;
  put(st, 65, W - 130, top ? 0 : edge + pad, th - pad);
};
/* ---------- adapt: цвет пина под ключ статьи и под фото (2026-12-16) ---------- */

/** Слова-цвета в ключе (английский): слово выделяется своим цветом. */
const COLOR_WORDS: Record<string, string> = {
  red: "#D7263D", cherry: "#C2183A", ruby: "#C2183A", burgundy: "#8E1F3F", maroon: "#8E1F3F", wine: "#8A2F3F", pink: "#F0559A", blush: "#F3A6B4", rose: "#E88BA6", coral: "#FF6F61", peach: "#FFA877",
  orange: "#F57C1F", copper: "#C56A33", auburn: "#A5512E", yellow: "#F2C200", gold: "#D4A017", golden: "#D4A017", blonde: "#E6C879", champagne: "#E2C992", strawberry: "#E8735A",
  green: "#2E9E5B", emerald: "#129B6A", olive: "#7A8B3A", sage: "#8FA77B", mint: "#5FCFA4", khaki: "#A89A5E", teal: "#159A9C", turquoise: "#1FBFC0",
  blue: "#2F6BFF", navy: "#24418F", denim: "#4A74B5", purple: "#8B4DE0", lavender: "#A98BE8", lilac: "#B79CED", plum: "#8A3F78",
  brown: "#8B5E3C", chocolate: "#6B4226", mocha: "#8A6A52", camel: "#C19A6B", tan: "#C9A27C", beige: "#D8C3A5", nude: "#DDB89A", cream: "#EFE0C2", ivory: "#F1E8D2", milky: "#F1E4DC",
  silver: "#B9C0CA", chrome: "#B9C0CA", grey: "#8E949C", gray: "#8E949C", black: "#141414", white: "#FFFFFF",
};
/** Цвет слова в заголовке: [слово как в заголовке, цвет]; нет цветного слова — null. */
function keyColor(title: string): { word: string; color: string } | null {
  for (const w of title.split(/\s+/)) { const c = COLOR_WORDS[w.toLowerCase().replace(/[^a-z]/g, "")]; if (c) return { word: w, color: c }; }
  return null;
}
const toHex = (c: number[]) => "#" + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
/** Подгоняет цвет к фону: пока контраст меньше нужного, темнит или светлит. */
function fitContrast(color: string, bg: string, min = 3): string {
  let c = color; const to = lum(bg) > 0.5 ? "#000000" : "#FFFFFF";
  for (let i = 0; i < 12 && ratio(c, bg) < min; i++) c = mix(c, to, 0.12);
  return c;
}
/** Главный насыщенный цвет объекта на фото (одежда, лак, волосы): тона кожи и серое почти не учитываются. null — фото бесцветное. */
function photoColor(img: HostImage, s: SubjectRect | null | undefined): string | null {
  try {
    const N = 56, c = getHost().createCanvas(N, N), x = c.getContext("2d");
    const b = s ? { x: s.x0 + (s.x1 - s.x0) * 0.12, y: s.y0 + (s.y1 - s.y0) * 0.1, w: (s.x1 - s.x0) * 0.76, h: (s.y1 - s.y0) * 0.8 } : { x: 0.2, y: 0.15, w: 0.6, h: 0.7 };
    x.drawImage(img as unknown as CanvasImageSource, b.x * img.width, b.y * img.height, b.w * img.width, b.h * img.height, 0, 0, N, N);
    const d = x.getImageData(0, 0, N, N).data, bins = Array.from({ length: 18 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
    let total = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], bl = d[i + 2], mx = Math.max(r, g, bl), mn = Math.min(r, g, bl), v = mx / 255, sat = mx ? (mx - mn) / mx : 0;
      total++;
      if (sat < 0.22 || v < 0.2) continue;
      let h = mx === mn ? 0 : mx === r ? ((g - bl) / (mx - mn)) % 6 : mx === g ? (bl - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4; h = (h * 60 + 360) % 360;
      const skin = h >= 8 && h <= 42 && sat < 0.62;
      const wgt = sat * sat * (0.4 + v * 0.6) * (skin ? 0.12 : 1), k = bins[Math.floor(h / 20) % 18];
      k.w += wgt; k.r += r * wgt; k.g += g * wgt; k.b += bl * wgt;
    }
    const best = bins.reduce((p, q) => (q.w > p.w ? q : p));
    if (best.w / total < 0.012) return null;
    return toHex([best.r / best.w, best.g / best.w, best.b / best.w]);
  } catch { return null; }
}
/** Палитра и выделяемое слово под ключ или под фото. key — цвет слова из ключа; photo — выделение цветом фото;
 *  photo-bg — и поле пина в цвет фото (светлая или глубокая подложка по seed); auto — ключ, а нет цветного слова — фото. */
function adaptArgs(a: StudioArgs): StudioArgs {
  const mode = a.studio.adapt; if (!mode) return a;
  // Слово-цвет, которое сливается с полем пина (white на светлом, black на тёмном), не выделяем: работает цвет фото.
  const p = a.palette, kc0 = mode === "key" || mode === "auto" || mode === "photo-bg" ? keyColor(a.text.title) : null, kc = kc0 && (mode === "photo-bg" ? lum(kc0.color) > 0.08 && lum(kc0.color) < 0.8 : ratio(kc0.color, p.bg) >= 1.8) ? kc0 : null;
  const pc = mode !== "key" ? photoColor(a.photos[0], a.subjects?.[0]) : null;
  let pal = p, text = a.text, studio = a.studio;
  if (mode === "photo-bg" && (pc || kc)) {
    const base = pc ?? kc!.color, deep = ((a.seed || 0) >>> 3) % 2 === 1;
    const bg = deep ? mix(base, "#0B0B0B", 0.66) : mix(base, "#FFFFFF", 0.8), fg = deep ? "#FFFFFF" : mix(base, "#0B0B0B", 0.82);
    const acc = fitContrast(kc?.color ?? mix(base, deep ? "#FFFFFF" : "#000000", deep ? 0.35 : 0.1), bg, 3);
    pal = { ...p, bg, fg, soft: bg, accent: acc, accent2: deep ? mix(base, "#FFFFFF", 0.25) : mix(base, "#FFFFFF", 0.5), onAccent: lum(acc) > 0.5 ? "#141414" : "#FFFFFF" };
  } else {
    const col = kc?.color ?? pc; if (!col) return a;
    const acc = fitContrast(col, p.bg, 3);
    pal = { ...p, accent: acc, onAccent: lum(acc) > 0.5 ? "#141414" : "#FFFFFF" };
  }
  if (kc) { text = { ...text, focus: kc.word }; if (studio.big) studio = { ...studio, big: { ...studio.big, accent: "focus" } }; }
  return { ...a, palette: pal, text, studio };
}

/* ---------- poster: плакаты по образцам владельца (2026-12-16) ---------- */

/** Универсальные подписи по нише (только английский): ярлыки для мелких фото и списков, строка на мазке, тонкая строка-слоган.
 *  Формулировки нарочно общие — они не описывают конкретное фото. Наборы чередуются по seed. */
const CAPTION_SETS: Record<string, string[][]> = {
  outfit: [["Effortless Style", "Easy To Wear", "Day To Night", "Trending Now"], ["Chic & Simple", "Mix & Match", "Everyday Looks", "Style Inspo"], ["Must-Try Looks", "Easy To Style", "Fresh Ideas", "Outfit Inspo"], ["Casual Chic", "Timeless Picks", "Weekend Ready", "Wear On Repeat"], ["Polished", "Relaxed", "Statement", "Classic"]],
  nails: [["Soft & Glossy", "Clean Lines", "Easy To Recreate", "Trending Now"], ["Chic & Simple", "Salon Worthy", "Fresh Ideas", "Nail Inspo"], ["Minimal", "Glossy", "Bold", "Classic"], ["Must-Try Sets", "Everyday Elegance", "Modern Mood", "Next Mani Inspo"], ["Short Or Long", "Easy Upkeep", "Any Season", "Save This Set"]],
  hair: [["Soft & Easy", "Fresh Look", "Easy To Style", "Trending Now"], ["Texture & Volume", "Modern Styles", "Easy To Maintain", "Hair Inspo"], ["Effortless", "Polished", "Playful", "Classic"], ["Must-Try Styles", "Everyday Chic", "Salon Ready", "Low Effort"], ["Face Framing", "Quick Styling", "Any Occasion", "Fresh Ideas"]],
  auto: [["Fresh Ideas", "Trending Now", "Easy To Try", "Save For Later"], ["Chic & Simple", "Must-Try Picks", "Everyday Style", "Get Inspired"], ["Modern", "Timeless", "Bold", "Classic"], ["Top Picks", "Easy Wins", "New Favorites", "Worth Saving"], ["Simple", "Stylish", "Effortless", "Fresh"]],
};
/** Мужские подписи: те же роли, другой словарь (стрижки, борода, одежда). */
const CAPTION_SETS_MEN: Record<string, string[][]> = {
  outfit: [["Sharp & Simple", "Easy To Wear", "Smart Casual", "Trending Now"], ["Clean Fits", "Mix & Match", "Everyday Wear", "Style Guide"], ["Must-Try Fits", "Easy To Style", "Fresh Ideas", "Outfit Guide"], ["Casual", "Timeless", "Weekend Ready", "Wear On Repeat"], ["Sharp", "Relaxed", "Rugged", "Classic"]],
  hair: [["Clean Cut", "Low Upkeep", "Easy To Style", "Trending Now"], ["Sharp Fade", "Modern Cuts", "Barber Approved", "Fresh Look"], ["Classic", "Textured", "Short", "Bold"], ["Must-Try Cuts", "Everyday Sharp", "Barbershop Ready", "Low Effort"], ["Face Shape Fit", "Quick Styling", "Any Occasion", "Fresh Ideas"]],
  auto: [["Fresh Ideas", "Trending Now", "Easy To Try", "Save For Later"], ["Clean & Simple", "Must-Try Picks", "Everyday Style", "Top Picks"], ["Modern", "Timeless", "Bold", "Classic"], ["Top Picks", "Easy Wins", "New Favorites", "Worth Saving"], ["Simple", "Sharp", "Rugged", "Fresh"]],
};
/** Тату: подписи про рисунок и линию, без названий мест на теле (подпись не должна описывать конкретное фото). */
const CAPTION_SETS_TATTOO: string[][] = [["Fine Line", "Bold Ink", "Timeless Designs", "Trending Now"], ["Small & Simple", "Meaningful", "Clean Lines", "Tattoo Inspo"], ["Minimal", "Bold", "Detailed", "Classic"], ["Must-See Designs", "Artist Approved", "Ink Ideas", "Save For Later"], ["First Tattoo Ideas", "Easy To Love", "Any Placement", "Fresh Ink"]];
const CAPTION_LINES_TATTOO = ["Bold ink. Clean lines.", "Meaningful. Timeless.", "Ink ideas to save.", "Designs worth the ink", "Your next tattoo"];
/** Интерьер и декор: подписи про комнату и настроение, без названий предметов (подпись не должна описывать конкретное фото). */
const CAPTION_SETS_INTERIOR: string[][] = [["Cozy & Warm", "Easy To Copy", "Budget Friendly", "Trending Now"], ["Simple Updates", "Small Space Ideas", "Timeless Style", "Home Inspo"], ["Modern", "Cozy", "Rustic", "Classic"], ["Must-See Ideas", "Designer Approved", "Easy Weekend DIY", "Save For Later"], ["Warm Neutrals", "Natural Textures", "Soft Lighting", "Fresh Ideas"]];
const CAPTION_LINES_INTERIOR = ["Cozy ideas. Timeless style.", "Simple. Warm. Inviting.", "Home ideas to save.", "Small changes, big impact", "Your next home project"];
const CAPTION_LINES_MEN = ["Bold looks. Modern edge.", "Clean. Sharp. Timeless.", "Fresh ideas to save.", "Sharp & effortless", "Your next go-to look"];
const CAPTION_LABELS = ["The {Y} Edit", "Fresh For {Y}", "{Y} Favorites", "The {Y} List", "Trending In {Y}"];
const CAPTION_LINES = ["Bold looks. Modern mood.", "Simple. Chic. Timeless.", "Fresh ideas to save.", "Effortless & chic", "Your next favorite"];
export function studioCaptions(accent: string | undefined, seed: number, language = "en", year = "", audience?: string | null): { tags: string[]; label?: string; line?: string } | undefined {
  const pk = langPack(language);
  if (pk) {
    const grp = audience === "interior" ? "interior" : audience === "tattoo" ? "tattoo" : audience === "men" ? "men" : accent === "nails" ? "nails" : accent === "hair" ? "hair" : accent === "outfit" ? "outfit" : "auto";
    const sets = pk.tags[grp], set = sets[(seed >>> 2) % sets.length], rot = (seed >>> 5) % 4;
    const lines = pk.lines[grp === "interior" || grp === "tattoo" || grp === "men" ? grp : "women"];
    return { tags: set.map((_, i, arr) => arr[(i + rot) % arr.length]), label: year ? pk.labels[(seed >>> 4) % pk.labels.length].replace("{Y}", year) : undefined, line: lines[(seed >>> 6) % lines.length] };
  }
  if (!/^en/i.test(language)) return undefined;
  const key = accent === "nails" ? "nails" : accent === "hair" ? "hair" : accent === "outfit" ? "outfit" : "auto";
  const men = audience === "men";
  const tattoo = audience === "tattoo", interior = audience === "interior";
  const sets = interior ? CAPTION_SETS_INTERIOR : tattoo ? CAPTION_SETS_TATTOO : men ? CAPTION_SETS_MEN[key] ?? CAPTION_SETS_MEN.auto : CAPTION_SETS[key], k = (seed >>> 2) % sets.length, rot = (seed >>> 5) % 4;
  const tags = sets[k].map((_, i, arr) => arr[(i + rot) % arr.length]);
  return { tags, label: year ? CAPTION_LABELS[(seed >>> 4) % CAPTION_LABELS.length].replace("{Y}", year) : undefined, line: (interior ? CAPTION_LINES_INTERIOR : tattoo ? CAPTION_LINES_TATTOO : men ? CAPTION_LINES_MEN : CAPTION_LINES)[(seed >>> 6) % CAPTION_LINES.length] };
}

/** Фото (или вырезка) в двух цветах: тени — dark, света — light; прозрачность сохраняется. */
function duoImage(src: HostImage, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number, dark: string, light: string): HostImage {
  const host = getHost(), cw = Math.max(1, Math.round(dw)), chh = Math.max(1, Math.round(dh)), c = host.createCanvas(cw, chh), x = c.getContext("2d");
  x.drawImage(src as unknown as CanvasImageSource, sx, sy, sw, sh, 0, 0, cw, chh);
  const im = x.getImageData(0, 0, cw, chh), d = im.data, A = rgb(dark), B = rgb(light);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255, t = clamp((l - 0.1) / 0.72, 0, 1);
    d[i] = A[0] + (B[0] - A[0]) * t; d[i + 1] = A[1] + (B[1] - A[1]) * t; d[i + 2] = A[2] + (B[2] - A[2]) * t;
  }
  (x as unknown as { putImageData(im: unknown, x: number, y: number): void }).putImageData(im, 0, 0);
  return (host.snapshot ? host.snapshot(c) : c) as unknown as HostImage;
}

/** Куда встаёт вырезанная фигура: вписана в окно, стоит на его нижнем крае. any — годится и фигура, срезанная низом кадра (портрет). */
function cutRect(a: StudioArgs, b: Box, ax = 0.5, any = false, minW = 0) {
  const c = a.cutout, s = a.subjects?.[0];
  if (!c || !s || !(a.cutoutFree || (any && a.cutoutBust))) return null;
  const sw = (s.x1 - s.x0) * c.width, sh = (s.y1 - s.y0) * c.height, k0 = Math.min(b.w / sw, b.h / sh), k = minW && sw * k0 < minW ? Math.min(minW / sw, k0 * 1.3, b.w / sw) : k0;
  return { c, sx: s.x0 * c.width, sy: s.y0 * c.height, sw, sh, dx: b.x + (b.w - sw * k) * ax, dy: k > k0 ? b.y : b.y + b.h - sh * k, dw: sw * k, dh: sh * k };
}
function drawCut(ctx: Ctx2D, g: NonNullable<ReturnType<typeof cutRect>>, duo?: [string, string]) {
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.24)"; ctx.shadowBlur = 30; ctx.shadowOffsetX = -6; ctx.shadowOffsetY = 8;
  if (duo) ctx.drawImage(duoImage(g.c, g.sx, g.sy, g.sw, g.sh, g.dw, g.dh, duo[0], duo[1]) as unknown as CanvasImageSource, g.dx, g.dy, g.dw, g.dh);
  else ctx.drawImage(g.c as unknown as CanvasImageSource, g.sx, g.sy, g.sw, g.sh, g.dx, g.dy, g.dw, g.dh);
  ctx.restore();
}
const inkOn = (fill: string, pref = "#FFFFFF") => (ratio(pref, fill) >= 3 ? pref : lum(fill) > 0.5 ? "#141414" : "#FFFFFF");

/** Ярлык-плашка с подписью капсом; возвращает ширину. */
function tag(ctx: Ctx2D, font: string, text: string, x: number, y: number, size: number, fill: string, o: { rot?: number; center?: boolean; right?: boolean; w?: number; radius?: number; weight?: number } = {}) {
  const t = text.toLocaleUpperCase(), tr = size * 0.08;
  setFont(ctx, font, o.weight ?? 800, size);
  const tw = trackedWidth(ctx, t, tr), bw = o.w ?? tw + size * 1.3, bh = size * 2;
  ctx.save(); ctx.translate(x, y); if (o.rot) ctx.rotate(o.rot);
  const bx = o.center ? -bw / 2 : o.right ? -bw : 0;
  ctx.fillStyle = fill; roundRect(ctx, bx, 0, bw, bh, o.radius ?? 6); ctx.fill();
  ctx.fillStyle = inkOn(fill); drawTracked(ctx, t, bx + (bw - tw) / 2, bh / 2 + size * 0.36, tr);
  ctx.restore();
  return bw;
}
/** Широкий мазок кисти: плашка с рваными концами. */
function brushBar(ctx: Ctx2D, x: number, y: number, w: number, h: number, color: string, seed: number) {
  const r = rnd(seed + 17), n = 7;
  ctx.save(); ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(x + r() * 14, y + r() * 6);
  ctx.lineTo(x + w * 0.5, y - 4 + r() * 6); ctx.lineTo(x + w - r() * 10, y + r() * 8);
  for (let i = 0; i <= n; i++) ctx.lineTo(x + w + (i % 2 ? 6 + r() * 26 : -r() * 16), y + (h * i) / n);
  ctx.lineTo(x + w * 0.5, y + h + 3 - r() * 6); ctx.lineTo(x + r() * 12, y + h - r() * 6);
  for (let i = n; i >= 0; i--) ctx.lineTo(x - (i % 2 ? 6 + r() * 26 : -r() * 16), y + (h * i) / n);
  ctx.closePath(); ctx.fill(); ctx.restore();
}
function heartPath(ctx: Ctx2D, cx: number, cy: number, r: number) {
  ctx.beginPath(); ctx.moveTo(cx, cy + r * 0.9);
  ctx.bezierCurveTo(cx - r * 1.5, cy - r * 0.1, cx - r * 0.7, cy - r * 1.1, cx, cy - r * 0.35);
  ctx.bezierCurveTo(cx + r * 0.7, cy - r * 1.1, cx + r * 1.5, cy - r * 0.1, cx, cy + r * 0.9); ctx.closePath();
}
/** Рисованные мелочи по полям: контурные звёзды и сердечки, блики. */
function doodles(ctx: Ctx2D, spots: Array<[number, number]>, colors: string[], seed: number) {
  const r = rnd(seed + 5);
  spots.forEach(([x, y], i) => {
    const c = colors[i % colors.length], k = Math.floor(r() * 3), sz = 18 + r() * 14;
    ctx.save(); ctx.translate(x, y); ctx.rotate((r() - 0.5) * 0.7); ctx.lineWidth = 5; ctx.lineJoin = "round"; ctx.strokeStyle = c; ctx.fillStyle = c;
    if (k === 0) { starPath(ctx, 0, 0, sz, 5, 0.52); ctx.stroke(); } else if (k === 1) { heartPath(ctx, 0, 0, sz * 0.8); ctx.stroke(); } else { starPath(ctx, 0, 0, sz * 1.1, 4, 0.72); ctx.fill(); }
    ctx.restore();
  });
}
/** Наклейка-звезда с короткой подписью (без цифры). */
function burstTag(ctx: Ctx2D, font: string, text: string, cx: number, cy: number, R: number, fill: string, rot: number) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6; ctx.fillStyle = fill; starPath(ctx, 0, 0, R, 14, 0.14); ctx.fill(); ctx.restore();
  const t = text.toLocaleUpperCase(); let size = R * 0.44; setFont(ctx, font, 800, size);
  let tw = trackedWidth(ctx, t, 2); if (tw > R * 1.45) { size *= (R * 1.45) / tw; setFont(ctx, font, 800, size); tw = trackedWidth(ctx, t, 2); }
  ctx.fillStyle = inkOn(fill); drawTracked(ctx, t, -tw / 2, size * 0.36, 2);
  ctx.restore();
}

const drawPoster: Draw = (ctx, a0, f) => {
  const a: StudioArgs = a0.studio.big ? a0 : { ...a0, studio: { ...a0.studio, big: { mode: "full" } } };
  const s = a.studio, p = a.palette, po = s.poster ?? { kind: "stage" as const }, tone = toneOf(p, s.invert), seed = a.seed || 0;
  const cap = a.captions?.tags ?? [], acc2 = p.accent2 ?? mix(p.accent, p.fg, 0.4);
  const full: Box = { x: 0, y: 0, w: W, h: H }, subj = a.subjects?.[0] ?? null, img = a.photos[0];
  const year = (a.text.kicker || "").match(/\b20\d\d\b/)?.[0] ?? "";
  const domain = (x: number, w: number, baseline: number, color: string, align: "left" | "center" | "right") => {
    if (!a.domain) return; setFont(ctx, f.sans, 600, 24); const t = a.domain.toLowerCase(), tw = trackedWidth(ctx, t, 1.5);
    ctx.fillStyle = color; drawTracked(ctx, t, align === "left" ? x : align === "right" ? x + w - tw : x + (w - tw) / 2, baseline, 1.5);
  };

  if (po.kind === "stage") {
    // Заголовок сверху во всю ширину, фигура без фона стоит на нижнем крае по центру (без вырезки — фото в окне со скруглением).
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const st = wideStack(ctx, a, f, { maxW: W - 130, maxH: H * 0.29, ink: tone.ink, accent: tone.accent, maxLines: 3, inlineNum: true });
    const top = 76, fy = top + st.h + 24, fb: Box = { x: 60, y: fy, w: W - 120, h: H - fy };
    const g = cutRect(a, fb, po.flip ? 0.34 : 0.5, false, W * 0.5);
    if (g) {
      if (po.orb) { ctx.fillStyle = acc2; ctx.beginPath(); ctx.arc(g.dx + g.dw / 2, fy + fb.h * 0.56, Math.min(fb.w * 0.44, fb.h * 0.42), 0, Math.PI * 2); ctx.fill(); }
      if (!a.studio.plain) doodles(ctx, [[90, fy + 90], [W - 100, fy + 60], [80, H - 330], [W - 90, H - 420], [W - 130, fy + fb.h * 0.5]], [tone.accent, acc2, tone.ink], seed);
      drawCut(ctx, g, po.duo ? [mix(tone.ink, "#000000", 0.15), lum(tone.bg) > 0.7 ? "#FFFFFF" : mix(tone.bg, "#FFFFFF", 0.72)] : undefined);
    } else {
      const b: Box = { x: 60, y: fy + 10, w: W - 120, h: H - fy + 60 };
      if (po.duo) { ctx.save(); roundRect(ctx, b.x, b.y, b.w, b.h, 56); ctx.clip(); const cr = coverBy(img, b, subj, 0.5, 0.8); ctx.drawImage(duoImage(img, cr.sx, cr.sy, cr.sw, cr.sh, b.w, b.h, mix(tone.ink, "#000000", 0.15), mix(tone.bg, "#FFFFFF", 0.25)) as unknown as CanvasImageSource, b.x, b.y, b.w, b.h); ctx.restore(); }
      else photo(ctx, a, 0, b, "round", 56);
    }
    st.draw(65, W - 130, top, s.align ?? "left");
    if (po.sticker) burstTag(ctx, f.sans, stickerWord(RS.lang, po.sticker), W - 150, fy + 70, 84, acc2, 0.2);
    smallCta(ctx, a, f, 60, W - 120, H - 64, tone.ink, tone.accent, po.flip ? "right" : "left", p.onAccent);
    domain(60, W - 120, H - 40, g ? tone.ink : "#FFFFFF", po.flip ? "left" : "right");
    return;
  }

  if (po.kind === "behind") {
    const can = !!a.cutout && !!subj && (!!a.cutoutFree || !!a.cutoutBust);
    if (po.masthead) {
      // Журнальная обложка: слово-шапка во всю ширину, голова перекрывает буквы; заголовок внизу.
      const crop = coverBy(img, full, subj, 0.5, 0.76); drawCrop(ctx, img, crop, full);
      // Слово-шапка — первое содержательное слово ключа, а не «Best», «Trendy» и подобные.
      const word = titleText(a.text.title, "upper").split(" ").find((w) => w.length >= 4 && !/\d/.test(w) && !(langPack(RS.lang)?.generic ?? /^(BEST|TRENDY|CHIC|CUTE|EASY|STUNNING|ELEGANT|IDEAS|INSPO|LOVE|YOU'LL|WITH|FROM|THAT|THIS)$/).test(w)) ?? (langPack(RS.lang)?.masthead ?? "STYLE");
      setFont(ctx, f.title, s.title.weight, 100); const w100 = ctx.measureText(word).width, size = Math.min(430, ((W - 50) / w100) * 100);
      setFont(ctx, f.title, s.title.weight, size); const asc = ctx.measureText("H").actualBoundingBoxAscent || size * 0.72;
      const top = ctx.createLinearGradient(0, 0, 0, asc + 140); top.addColorStop(0, "rgba(0,0,0,.3)"); top.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = top; ctx.fillRect(0, 0, W, asc + 140);
      ctx.fillStyle = rgba(lum(tone.bg) > 0.5 ? tone.bg : "#FFFFFF", can ? 0.95 : 0.82); ctx.fillText(word, (W - ctx.measureText(word).width) / 2, 46 + asc);
      if (can) drawCrop(ctx, a.cutout!, crop, full);
      const gr = ctx.createLinearGradient(0, H * 0.5, 0, H); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,.78)"); ctx.fillStyle = gr; ctx.fillRect(0, H * 0.5, W, H * 0.5);
      const a2: StudioArgs = { ...a, studio: { ...s, fonts: { ...s.fonts, title: f.sans }, title: { ...s.title, case: "title", weight: 800, tracking: 0 }, big: { ...s.big!, squeeze: undefined, italicAccent: false } } };
      const st = wideStack(ctx, a2, { ...f, title: f.sans }, { maxW: W - 130, maxH: H * 0.2, ink: "#FFFFFF", accent: lum(p.accent) > 0.35 ? p.accent : "#FFFFFF", cap: 100, maxLines: 3, inlineNum: true });
      const hasCta = !!(a.text.cta || "").trim() && !edgeMode(a), ty = H - 70 - (hasCta ? 96 : 0) - st.h;
      st.draw(65, W - 130, ty, "left");
      smallCta(ctx, a, f, 65, W - 130, H - 76, "#FFFFFF", p.accent, "left", p.onAccent);
      domain(60, W - 125, H - 62, "#FFFFFF", "right");
      return;
    }
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    if (!can) {
      // Без вырезки: набор сверху, фото под ним во всю ширину.
      const st = wideStack(ctx, a, f, { maxW: W - 120, maxH: H * 0.3, ink: tone.ink, accent: tone.accent, maxLines: 3, inlineNum: true });
      st.draw(60, W - 120, 74, s.align ?? "center");
      photo(ctx, a, 0, { x: 0, y: 74 + st.h + 54, w: W, h: H - (74 + st.h + 54) });
      smallCta(ctx, a, f, 60, W - 120, H - 70, "#FFFFFF", tone.accent, "center", p.onAccent);
      return;
    }
    // Крупный набор в верхней половине, фигура встаёт перед буквами и закрывает только низ последней строки — слова читаются.
    const tall = !!a.cutoutFree;
    const st = wideStack(ctx, a, f, { maxW: W - 90, maxH: H * (tall ? 0.4 : 0.36), ink: tone.ink, accent: tone.accent, maxLines: 3, inlineNum: true });
    const top = 62; st.draw(45, W - 90, top, s.align === "left" ? "left" : "center");
    const fy = top + st.h - st.size * 0.42, fb: Box = tall ? { x: 120, y: fy, w: W - 240, h: H - fy } : { x: 40, y: fy, w: W - 80, h: H - fy };
    const g = cutRect(a, fb, 0.5, true, W * 0.5)!;
    drawCut(ctx, g, po.duo ? [mix(tone.ink, "#000000", 0.1), mix(tone.bg, "#FFFFFF", 0.72)] : undefined);
    smallCta(ctx, a, f, 50, W - 100, H - 62, tone.ink, tone.accent, "right", p.onAccent);
    domain(50, W - 100, H - 44, tone.ink, "left");
    return;
  }

  if (po.kind === "outline") {
    // Фото во весь пин; заголовок с обводкой и объёмной тенью в нижней трети, полоса с адресом по низу.
    photo(ctx, a, 0, full);
    const foot = a.domain ? 76 : 0, hasCta = !!(a.text.cta || "").trim() && !edgeMode(a);
    const mk = (ink: string, accent: string) => wideStack(ctx, a, f, { maxW: W - 120, maxH: H * 0.31, ink, accent, maxLines: 3, inlineNum: true });
    // Цвет под ключ или фото: набор белый, цветом только выделенное слово.
    const st = s.adapt ? mk("#FFFFFF", p.accent) : mk(p.accent, acc2), sh = mk(p.fg, p.fg), top = H - foot - (hasCta ? 150 : 60) - st.h;
    for (let d = 14; d >= 1; d--) sh.draw(60 + d * 0.8, W - 120, top + d, "center");
    for (let k = 0; k < 12; k++) sh.draw(60 + Math.cos((k * Math.PI) / 6) * 5, W - 120, top + Math.sin((k * Math.PI) / 6) * 5, "center");
    st.draw(60, W - 120, top, "center");
    smallCta(ctx, a, f, 60, W - 120, H - foot - 56, "#FFFFFF", acc2, "center", inkOn(acc2));
    if (foot) { ctx.fillStyle = p.bg; ctx.fillRect(0, H - foot, W, foot); domain(0, W, H - foot / 2 + 9, inkOn(p.bg), "center"); }
    return;
  }

  if (po.kind === "brushline") {
    // Тёмное фото, заголовок сверху, строка рукописным на мазке кисти, тонкий слоган, круглая печать-призыв внизу.
    photo(ctx, a, 0, full);
    const gt = ctx.createLinearGradient(0, 0, 0, H * 0.52); gt.addColorStop(0, rgba(p.bg, 0.92)); gt.addColorStop(0.55, rgba(p.bg, 0.6)); gt.addColorStop(1, rgba(p.bg, 0)); ctx.fillStyle = gt; ctx.fillRect(0, 0, W, H * 0.52);
    const st = wideStack(ctx, a, f, { maxW: W - 120, maxH: H * 0.19, ink: p.fg, accent: p.fg, maxLines: 2, inlineNum: true });
    st.draw(60, W - 120, 70, "center");
    let y = 70 + st.h + 30;
    const label = a.captions?.label || year;
    if (label) {
      setFont(ctx, f.script, 400, 84); const lw = ctx.measureText(label).width, bw = Math.min(W - 120, lw + 130), bh = 118;
      ctx.save(); ctx.translate(W / 2, y + bh / 2); ctx.rotate(-0.025); brushBar(ctx, -bw / 2, -bh / 2, bw, bh, p.accent, seed);
      ctx.fillStyle = inkOn(p.accent, p.onAccent); const k = Math.min(1, (bw - 70) / lw); setFont(ctx, f.script, 400, 84 * k); ctx.fillText(label, -(lw * k) / 2, 84 * k * 0.3); ctx.restore();
      y += bh + 34;
    }
    if (a.captions?.line) {
      const t = a.captions.line.toLocaleUpperCase(); setFont(ctx, f.sans, 600, 23); const tw = trackedWidth(ctx, t, 5);
      ctx.fillStyle = p.fg; drawTracked(ctx, t, (W - tw) / 2, y + 22, 5);
      ctx.fillStyle = rgba(p.fg, 0.6); const lx = (W - tw) / 2 - 24; ctx.fillRect(60, y + 13, Math.max(0, lx - 60), 2); ctx.fillRect(W - lx, y + 13, Math.max(0, lx - 60), 2);
    }
    const ctaT = (a.text.cta || "").trim();
    if (ctaT && !edgeMode(a)) {
      const gb = ctx.createLinearGradient(0, H * 0.74, 0, H); gb.addColorStop(0, "rgba(0,0,0,0)"); gb.addColorStop(1, "rgba(0,0,0,.5)"); ctx.fillStyle = gb; ctx.fillRect(0, H * 0.74, W, H * 0.26);
      const R = 124, cx = W / 2, cy = H - 176, words = ctaT.split(" "), cut = Math.ceil(words.length / 2), l1 = words.slice(0, cut).join(" "), l2 = words.slice(cut).join(" ");
      ctx.fillStyle = rgba(p.bg, 0.72); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = rgba(p.fg, 0.9); ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(cx, cy, R - 9, 0, Math.PI * 2); ctx.stroke();
      setFont(ctx, f.title, 400, 44, true); ctx.fillStyle = p.fg;
      let fs = 44; const mw = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width); if (mw > R * 1.5) { fs *= (R * 1.5) / mw; setFont(ctx, f.title, 400, fs, true); }
      ctx.fillText(l1, cx - ctx.measureText(l1).width / 2, cy - (l2 ? 8 : -10)); if (l2) ctx.fillText(l2, cx - ctx.measureText(l2).width / 2, cy + fs * 0.95 - 8);
      if (!a.studio.plain) { ctx.fillStyle = p.accent; heartPath(ctx, cx, cy + R * 0.58, 11); ctx.fill(); }
    }
    return;
  }

  if (po.kind === "diagonal") {
    // Четыре фото, разрезанные двумя наклонными линиями; строки заголовка на наклонных плашках в перекрестии.
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const xt = 600, xb = 400, yl = 880, yr = 660;
    const t = (yl + ((yr - yl) / W) * xt) / (H - ((yr - yl) / W) * (xb - xt)), P = { x: xt + (xb - xt) * t, y: t * H };
    const polys: Array<Array<[number, number]>> = [[[0, 0], [xt, 0], [P.x, P.y], [0, yl]], [[xt, 0], [W, 0], [W, yr], [P.x, P.y]], [[0, yl], [P.x, P.y], [xb, H], [0, H]], [[P.x, P.y], [W, yr], [W, H], [xb, H]]];
    polys.forEach((pl, i) => {
      const xs = pl.map((q) => q[0]), ys = pl.map((q) => q[1]), b: Box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      ctx.save(); ctx.beginPath(); pl.forEach((q, k) => (k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.clip(); photo(ctx, a, i, b); ctx.restore();
    });
    ctx.strokeStyle = tone.bg; ctx.lineWidth = s.gutter ?? 12; ctx.beginPath(); ctx.moveTo(xt, 0); ctx.lineTo(xb, H); ctx.moveTo(0, yl); ctx.lineTo(W, yr); ctx.stroke();
    const lines = bigLines(a, true, 3), ang = Math.atan2(yr - yl, W);
    let size = s.title.max; const tr = (z: number) => (s.title.tracking ?? 0) * (z / 100);
    const wOf = (z: number) => { setFont(ctx, f.title, s.title.weight, z, true); return Math.max(...lines.map((l) => trackedWidth(ctx, l.text, tr(z)))); };
    while (size > s.title.min && wOf(size) > W * 0.62) size -= 4;
    const bh = size * 1.22, n = lines.length;
    ctx.save(); ctx.translate(P.x, P.y); ctx.rotate(ang); ctx.transform(1, 0, -0.22, 1, 0, 0);
    lines.forEach((l, i) => {
      setFont(ctx, f.title, s.title.weight, size, true);
      const tw = trackedWidth(ctx, l.text, tr(size)), bw = tw + size * 0.8, hot = l.kind === "year" || l.kind === "num", fill = hot ? p.accent : tone.ink;
      const x = -bw / 2 + (i - (n - 1) / 2) * size * 0.5, y = (i - n / 2) * (bh + 8);
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5; ctx.fillStyle = fill; ctx.fillRect(x, y, bw, bh); ctx.restore();
      ctx.fillStyle = inkOn(fill, hot ? p.onAccent : tone.bg); drawTracked(ctx, l.text, x + (bw - tw) / 2, y + bh / 2 + size * 0.35, tr(size));
    });
    ctx.restore();
    smallCta(ctx, a, f, 60, W - 120, H - 60, "#FFFFFF", tone.accent, "center", p.onAccent);
    return;
  }

  if (po.kind === "diamond") {
    // Шесть фото в две колонки и ромб с цифрой и заголовком в центре; полоса с призывом по низу.
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const g = s.gutter ?? 10, foot = 112, cw = (W - g) / 2, chh = (H - foot - 2 * g) / 3;
    for (let i = 0; i < 6; i++) photo(ctx, a, i, { x: (i % 2) * (cw + g), y: Math.floor(i / 2) * (chh + g), w: cw, h: chh });
    const cx = W / 2, cy = (H - foot) / 2, R = 372;
    const dia = (r: number) => { ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath(); };
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 30; ctx.fillStyle = tone.bg; dia(R); ctx.fill(); ctx.restore();
    ctx.strokeStyle = tone.accent; ctx.lineWidth = 3; dia(R - 20); ctx.stroke();
    const a2: StudioArgs = { ...a, studio: { ...s, big: { ...s.big!, numberHero: true, inlineNumber: false } } };
    const st = wideStack(ctx, a2, f, { maxW: R * 1.14, maxH: R * 1.04, ink: tone.ink, accent: tone.accent, maxLines: 3 });
    st.draw(cx - R * 0.57, R * 1.14, cy - st.h / 2 - 6, "center");
    if (cap.length) [[0, 0], [1, 1], [4, 2], [5, 3]].forEach(([cell, k]) => { const right = cell % 2 === 1, row = Math.floor(cell / 2); tag(ctx, f.sans, cap[k % cap.length], right ? W - 24 : 24, row * (chh + g) + (row === 0 ? 24 : chh - 24 - 44), 22, tone.bg, { right, radius: 4, weight: 700 }); });
    ctx.fillStyle = tone.bg; ctx.fillRect(0, H - foot, W, foot);
    smallCta(ctx, a, f, 60, W - 120, H - foot / 2 + 12, tone.ink, tone.accent, a.domain ? "right" : "center", p.onAccent);
    domain(60, W - 120, H - foot / 2 + 8, tone.ink, "left");
    return;
  }

  if (po.kind === "numbered") {
    // Цветная шапка с заголовком и сетка 2×2: у каждого фото номер и короткая подпись.
    const st = wideStack(ctx, a, f, { maxW: W - 100, maxH: 210, ink: tone.ink, accent: tone.accent, maxLines: 2, inlineNum: true });
    const band = st.h + 76, g = s.gutter ?? 8, cw = (W - g) / 2, chh = (H - band - g) / 2;
    ctx.fillStyle = p.fg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, band);
    st.draw(50, W - 100, 38, s.align ?? "left");
    for (let i = 0; i < 4; i++) {
      const b: Box = { x: (i % 2) * (cw + g), y: band + Math.floor(i / 2) * (chh + g), w: cw, h: chh };
      photo(ctx, a, i, b);
      const nb = 70, nx = b.x + 20, ny = b.y + b.h - (cap.length ? 150 : 92) - (i >= 2 && !edgeMode(a) && (a.text.cta || "").trim() ? 104 : 0);
      ctx.fillStyle = p.fg; ctx.fillRect(nx, ny, nb, nb);
      setFont(ctx, f.title, s.title.weight, 50); ctx.fillStyle = inkOn(p.fg, tone.bg); const nw = ctx.measureText(String(i + 1)).width; ctx.fillText(String(i + 1), nx + (nb - nw) / 2, ny + nb / 2 + 18);
      if (cap.length) tag(ctx, f.sans, cap[i % cap.length], nx, ny + nb + 8, 24, p.fg, { radius: 0 });
    }
    smallCta(ctx, a, f, 60, W - 120, H - 52, "#FFFFFF", tone.bg, "center", tone.ink);
    return;
  }

  if (po.kind === "herocaps") {
    // Большое фото с заголовком по верху и ряд из трёх фото с подписями на цветных плашках.
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const heroH = Math.round(H * 0.6); photo(ctx, a, 0, { x: 0, y: 0, w: W, h: heroH });
    const gt = ctx.createLinearGradient(0, 0, 0, heroH * 0.5); gt.addColorStop(0, "rgba(0,0,0,.62)"); gt.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = gt; ctx.fillRect(0, 0, W, heroH * 0.5);
    const st = wideStack(ctx, a, f, { maxW: W - 120, maxH: heroH * 0.26, ink: "#FFFFFF", accent: lum(p.accent) > 0.3 ? p.accent : "#FFFFFF", maxLines: 2, inlineNum: true });
    st.draw(60, W - 120, 60, s.align ?? "center");
    const m = 40, g = 22, tw = (W - 2 * m - 2 * g) / 3, y0 = heroH + 34, hasCta = !!(a.text.cta || "").trim() && !edgeMode(a), th = H - y0 - (hasCta ? 120 : 44) - (cap.length ? 58 : 0);
    const cols = [p.accent, acc2, p.accent];
    for (let i = 0; i < 3; i++) {
      const x = m + i * (tw + g);
      photo(ctx, a, i + 1, { x, y: y0, w: tw, h: th }, "round", 16);
      if (cap.length) tag(ctx, f.sans, cap[i % cap.length], x, y0 + th + 8, 21, cols[i], { w: tw, radius: 6 });
    }
    smallCta(ctx, a, f, 60, W - 120, H - 50, tone.ink, tone.accent, "center", p.onAccent);
    return;
  }

  if (po.kind === "sidelist") {
    // Фигура без фона справа во всю высоту, слева — цифра, строки заголовка на мазках кисти и подписи со значками; колонка заполняет высоту пина.
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const fb: Box = { x: W * 0.4, y: 70, w: W * 0.6, h: H - 70 }, g = cutRect(a, fb, 0.7, false, W * 0.52);
    if (!a.studio.plain) doodles(ctx, [[W - 70, 70], [W * 0.56, 60], [W - 60, H * 0.5]], [p.accent, acc2, tone.ink], seed);
    if (g) { if (!a.studio.plain) { ctx.fillStyle = rgba(acc2, 0.5); ctx.beginPath(); ctx.arc(g.dx + g.dw / 2, H * 0.6, W * 0.33, 0, Math.PI * 2); ctx.fill(); } drawCut(ctx, g); }
    else photo(ctx, a, 0, { x: W * 0.5, y: 0, w: W * 0.5, h: H });
    const colW = g ? W * 0.54 : W * 0.5 - 70, lines = bigLines({ ...a, studio: { ...s, big: { ...s.big!, numberHero: false, inlineNumber: false } } }, true, 3);
    const hasCta = !!(a.text.cta || "").trim() && !edgeMode(a), bottom = H - (hasCta ? 150 : 60);
    let y = 60;
    if (a.ideaCount) { setFont(ctx, f.title, s.title.weight, 250); const asc = ctx.measureText("0").actualBoundingBoxAscent || 180; ctx.fillStyle = p.accent; ctx.fillText(numText(a), 48, y + asc); y += asc + 36; }
    let size = s.title.max; const wOf = (z: number) => { setFont(ctx, f.title, s.title.weight, z); return Math.max(...lines.map((l) => ctx.measureText(l.text).width)) + z * 0.6 + 22; };
    while (size > s.title.min && wOf(size) > colW) size -= 4;
    const bars = [p.fg, acc2, p.accent];
    ctx.save(); ctx.translate(44, y); ctx.rotate(-0.03);
    let ly = 0;
    lines.forEach((l, i) => {
      setFont(ctx, f.title, s.title.weight, size); const tw = ctx.measureText(l.text).width, bh = size * 1.14, fill = l.kind === "year" ? p.accent : bars[i % bars.length];
      brushBar(ctx, (i % 2) * 22, ly, tw + size * 0.6, bh, fill, seed + i * 7);
      ctx.fillStyle = inkOn(fill); ctx.fillText(l.text, (i % 2) * 22 + size * 0.3, ly + bh / 2 + size * 0.34);
      ly += bh + 14;
    });
    ctx.restore();
    y += ly + 40;
    // Подписи делят оставшуюся высоту поровну: чем больше места, тем крупнее значки и текст.
    const items = cap.slice(0, bottom - y > 560 ? 4 : 3), stepY = items.length ? Math.min(190, (bottom - y) / items.length) : 0, R = clamp(stepY * 0.36, 40, 62), fs = clamp(stepY * 0.24, 28, 42);
    items.forEach((c, i) => {
      const cy = y + stepY * (i + 0.5), cx = 48 + R, fill = [p.accent, acc2, p.fg, p.accent][i];
      ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = inkOn(fill); ctx.strokeStyle = inkOn(fill); ctx.lineWidth = R * 0.15; ctx.lineCap = "round"; ctx.lineJoin = "round";
      if (i % 3 === 0) { ctx.beginPath(); ctx.moveTo(cx - R * 0.42, cy + R * 0.04); ctx.lineTo(cx - R * 0.12, cy + R * 0.34); ctx.lineTo(cx + R * 0.46, cy - R * 0.3); ctx.stroke(); } else if (i % 3 === 1) { starPath(ctx, cx, cy, R * 0.52, 5, 0.52); ctx.fill(); } else { heartPath(ctx, cx, cy + 2, R * 0.42); ctx.fill(); }
      const ws = c.toLocaleUpperCase().split(" "), cut = ws.length > 2 ? Math.ceil(ws.length / 2) : 1, l1 = ws.slice(0, cut).join(" "), l2 = ws.slice(cut).join(" ");
      setFont(ctx, f.sans, 800, fs); const tx = cx + R + 22;
      // Подпись на подложке цвета поля, чтобы читалась и поверх фигуры.
      const tw = Math.max(trackedWidth(ctx, l1, 1), l2 ? trackedWidth(ctx, l2, 1) : 0);
      ctx.fillStyle = rgba(tone.bg, 0.82); roundRect(ctx, tx - 10, cy - fs * (l2 ? 1.25 : 0.75), tw + 20, fs * (l2 ? 2.5 : 1.5), 8); ctx.fill();
      ctx.fillStyle = tone.ink;
      if (l2) { drawTracked(ctx, l1, tx, cy - fs * 0.2, 1); drawTracked(ctx, l2, tx, cy + fs * 0.95, 1); } else drawTracked(ctx, l1, tx, cy + fs * 0.36, 1);
    });
    smallCta(ctx, a, f, 48, colW, H - 72, tone.ink, p.accent, "left", p.onAccent);
    return;
  }

  // stickers: доска-скрапбук с четырьмя фото и ярлыками-подписями на наклонных плашках.
  drawDeco(ctx, { ...a, studio: { ...s, layout: "deco-multi", deco: s.deco ?? { kind: "scrap" } } }, f);
  if (cap.length) {
    const top = (s.deco?.pos ?? "top") === "top", cols = [p.accent, p.fg, acc2, p.accent];
    const spots: Array<[number, number, number]> = top ? [[60, 610, -0.09], [W - 360, 700, 0.07], [70, H - 250, 0.06], [W - 370, H - 190, -0.07]] : [[60, 70, -0.08], [W - 360, 150, 0.07], [70, 700, 0.06], [W - 370, 790, -0.07]];
    spots.forEach(([x, y, r], i) => tag(ctx, f.sans, cap[i % cap.length], x, y, 27, cols[i], { rot: r, radius: 8 }));
  }
};
LAYOUTS.poster = drawPoster;
/* ---------- quad4: коллажи на 4 фото по разбору выдачи и наших топ-пинов (2026-12-16) ---------- */

const drawQuad4: Draw = (ctx, a0, f) => {
  const a: StudioArgs = a0.studio.big ? a0 : { ...a0, studio: { ...a0.studio, big: { mode: "full" } } };
  const s = a.studio, p = a.palette, q = s.quad ?? { kind: "paper" as const }, tone = toneOf(p, s.invert), seed = a.seed || 0;
  const cap = a.captions?.tags ?? [], acc2 = p.accent2 ?? mix(p.accent, p.fg, 0.4), g = s.gutter ?? 10;
  const hasCta = !!(a.text.cta || "").trim() && !edgeMode(a);
  const grid = (x: number, y: number, w: number, h: number, gap: number, radius = 0) => {
    const cw = (w - gap) / 2, chh = (h - gap) / 2;
    for (let i = 0; i < 4; i++) photo(ctx, a, i, { x: x + (i % 2) * (cw + gap), y: y + Math.floor(i / 2) * (chh + gap), w: cw, h: chh }, "rect", radius);
  };
  const shade = (y: number, h: number, alpha: number) => { const gr = ctx.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, `rgba(0,0,0,${alpha})`); ctx.fillStyle = gr; ctx.fillRect(0, y, W, h); };
  const ctaOnPhoto = (baseline = H - 54) => { if (!hasCta) return; shade(baseline - 150, 204, 0.45); smallCta(ctx, a, f, 60, W - 120, baseline, "#FFFFFF", p.accent, "center", p.onAccent); };

  if (q.kind === "pennant") {
    // Сетка 2×2 и вымпел, свисающий сверху по центру: слова заголовка столбиком.
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H); grid(0, 0, W, H, g);
    const pw = 520, st = bigStack(ctx, a, f, { maxW: pw - 100, maxH: 800, ink: tone.ink, accent: tone.accent, maxWordLines: 4 });
    const ph = 86 + st.h + 130, x0 = (W - pw) / 2;
    const path = (inset: number) => { ctx.beginPath(); ctx.moveTo(x0 + inset, -4); ctx.lineTo(x0 + pw - inset, -4); ctx.lineTo(x0 + pw - inset, ph - inset * 1.4); ctx.lineTo(W / 2, ph - 78 - inset * 0.4); ctx.lineTo(x0 + inset, ph - inset * 1.4); ctx.closePath(); };
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 34; ctx.shadowOffsetY = 10; ctx.fillStyle = tone.bg; path(0); ctx.fill(); ctx.restore();
    ctx.strokeStyle = rgba(tone.accent, 0.85); ctx.lineWidth = 3; path(16); ctx.stroke();
    st.draw(x0 + 50, pw - 100, 70, "center");
    ctaOnPhoto();
    return;
  }

  if (q.kind === "band3") {
    // Большое фото, полоса с крупной цифрой и заголовком, ряд из трёх фото (приём из выдачи).
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const heroH = 800, bandH = 270, y2 = heroH + bandH;
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: heroH });
    let tx = 56;
    if (a.ideaCount) { setFont(ctx, f.title, s.title.weight, 210); const t = numText(a), asc = ctx.measureText(t).actualBoundingBoxAscent || 150, nw = ctx.measureText(t).width; ctx.fillStyle = tone.accent; ctx.fillText(t, 50, heroH + (bandH + asc) / 2); tx = 50 + nw + 34; }
    const a2: StudioArgs = { ...a, studio: { ...s, big: { ...s.big!, numberHero: false, inlineNumber: false } } };
    const st = wideStack(ctx, a2, f, { maxW: W - tx - 50, maxH: bandH - 70, ink: tone.ink, accent: tone.accent, maxLines: 3 });
    st.draw(tx, W - tx - 50, heroH + (bandH - st.h) / 2, "left");
    const tw = (W - 2 * g) / 3;
    for (let i = 0; i < 3; i++) photo(ctx, a, i + 1, { x: i * (tw + g), y: y2, w: tw, h: H - y2 });
    ctaOnPhoto();
    return;
  }

  if (q.kind === "paper") {
    // Сетка 2×2 с белыми полями и бумажная записка на скотче по центру.
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, W, H); grid(g, g, W - 2 * g, H - 2 * g, g);
    const paper = lum(tone.bg) > 0.6 ? tone.bg : "#FFFDF8", ink = lum(tone.ink) < 0.4 ? tone.ink : "#1F1F1F", acc = fitContrast(p.accent, paper, 3);
    const pw = 700, st = wideStack(ctx, a, f, { maxW: pw - 110, maxH: 330, ink, accent: acc, maxLines: 3, inlineNum: true });
    const line = (a.captions?.line || "").toLocaleUpperCase(), ph = 70 + st.h + (line ? 78 : 30) + 50;
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.025);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10; ctx.fillStyle = paper; ctx.fillRect(-pw / 2, -ph / 2, pw, ph); ctx.restore();
    ctx.strokeStyle = rgba(ink, 0.25); ctx.lineWidth = 2; ctx.strokeRect(-pw / 2 + 18, -ph / 2 + 18, pw - 36, ph - 36);
    st.draw(-pw / 2 + 55, pw - 110, -ph / 2 + 64, "center");
    if (line) { setFont(ctx, f.sans, 600, 24); const tw = trackedWidth(ctx, line, 5); ctx.fillStyle = rgba(ink, 0.8); drawTracked(ctx, line, -tw / 2, ph / 2 - 58, 5); }
    ctx.save(); ctx.translate(0, -ph / 2); ctx.rotate(0.05); ctx.fillStyle = rgba(p.accent, 0.72); ctx.fillRect(-95, -26, 190, 52); ctx.restore();
    ctx.restore();
    ctaOnPhoto();
    return;
  }

  if (q.kind === "bubbles") {
    // Сетка 2×2 и строки заголовка в белых «облачках» по центру (приём из выдачи).
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H); grid(0, 0, W, H, g);
    const lines = bigLines({ ...a, studio: { ...s, big: { ...s.big!, numberHero: false, inlineNumber: true } } }, s.title.case === "upper", 3);
    let size = s.title.max; const wOf = (z: number) => { setFont(ctx, f.title, s.title.weight, z, !!s.big?.italicAlt); return Math.max(...lines.map((l) => ctx.measureText(l.text).width)); };
    while (size > s.title.min && wOf(size) > W - 260) size -= 4;
    const bh = size * 1.5, gap = -8, total = lines.length * bh + (lines.length - 1) * gap; let y = (H - total) / 2;
    lines.forEach((l, i) => {
      setFont(ctx, f.title, s.title.weight, size, !!s.big?.italicAlt);
      const tw = ctx.measureText(l.text).width, bw = tw + size * 1.1, hot = l.kind === "year" || l.kind === "num", fill = hot ? p.accent : tone.bg, x = (W - bw) / 2 + (i % 2 ? 26 : -26);
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 20; ctx.shadowOffsetY = 6; ctx.fillStyle = fill; roundRect(ctx, x, y, bw, bh, bh * 0.42); ctx.fill(); ctx.restore();
      ctx.fillStyle = hot ? inkOn(p.accent, p.onAccent) : tone.ink; ctx.fillText(l.text, x + (bw - tw) / 2, y + bh / 2 + size * 0.34);
      y += bh + gap;
    });
    ctaOnPhoto();
    return;
  }

  if (q.kind === "quadout") {
    // Сетка 2×2, по центру крупный заголовок с обводкой и объёмом (наш самый кликаемый приём с двух фото — на четырёх).
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    const foot = a.domain ? 70 : 0; grid(0, 0, W, H - foot, g);
    const mk = (ink: string, accent: string) => wideStack(ctx, a, f, { maxW: W - 110, maxH: 470, ink, accent, maxLines: 3, inlineNum: true });
    const st = mk("#FFFFFF", p.accent), sh = mk(p.fg, p.fg), top = (H - foot - st.h) / 2;
    const gr = ctx.createLinearGradient(0, top - 120, 0, top + st.h + 120); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.5, "rgba(0,0,0,.42)"); gr.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = gr; ctx.fillRect(0, top - 120, W, st.h + 240);
    for (let d = 14; d >= 1; d--) sh.draw(55 + d * 0.8, W - 110, top + d, "center");
    for (let k = 0; k < 12; k++) sh.draw(55 + Math.cos((k * Math.PI) / 6) * 5, W - 110, top + Math.sin((k * Math.PI) / 6) * 5, "center");
    st.draw(55, W - 110, top, "center");
    if (hasCta) smallCta(ctx, a, f, 60, W - 120, H - foot - 50, "#FFFFFF", p.accent, "center", p.onAccent);
    if (foot) { ctx.fillStyle = p.bg; ctx.fillRect(0, H - foot, W, foot); setFont(ctx, f.sans, 600, 24); const t = a.domain!.toLowerCase(), tw = trackedWidth(ctx, t, 1.5); ctx.fillStyle = inkOn(p.bg); drawTracked(ctx, t, (W - tw) / 2, H - foot / 2 + 9, 1.5); }
    return;
  }

  if (q.kind === "arches") {
    // Четыре окна-арки на цветном поле, заголовок в поясе между рядами.
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const st = wideStack(ctx, a, f, { maxW: W - 130, maxH: 210, ink: tone.ink, accent: tone.accent, maxLines: 2, inlineNum: true });
    const mid = st.h + 76, m = 50, gap = 30, aw = (W - 2 * m - gap) / 2, bottom = hasCta ? 100 : 50, ah = (H - m - bottom - mid) / 2;
    for (let i = 0; i < 4; i++) {
      const b: Box = { x: m + (i % 2) * (aw + gap), y: i < 2 ? m : m + ah + mid, w: aw, h: ah };
      photo(ctx, a, i, b, "arch", 0);
      ctx.save(); shapePath(ctx, { x: b.x - 9, y: b.y - 9, w: b.w + 18, h: b.h + 18 }, "arch", 0); ctx.strokeStyle = rgba(tone.accent, 0.8); ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
    }
    st.draw(65, W - 130, m + ah + (mid - st.h) / 2, "center");
    if (hasCta) smallCta(ctx, a, f, 60, W - 120, H - 38, tone.ink, tone.accent, "center", p.onAccent);
    return;
  }

  if (q.kind === "booth") {
    // Лента фотобудки из четырёх кадров слева, справа — цифра и заголовок столбиком.
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const sw = 420, pad = 22, gp = 16, sh = H - 90, phh = (sh - 2 * pad - 3 * gp - 40) / 4, left = !q.flip, sx = left ? 60 : W - 60 - sw;
    ctx.save(); ctx.translate(sx + sw / 2, H / 2); ctx.rotate(left ? -0.035 : 0.035); ctx.translate(-sw / 2, -sh / 2);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 34; ctx.shadowOffsetY = 12; ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, sw, sh); ctx.restore();
    for (let i = 0; i < 4; i++) photo(ctx, a, i, { x: pad, y: pad + i * (phh + gp), w: sw - 2 * pad, h: phh });
    ctx.restore();
    const tx = left ? sx + sw + 50 : 50, tw = W - sw - 60 - 100;
    const st = bigStack(ctx, a, f, { maxW: tw, maxH: H - 330, ink: tone.ink, accent: tone.accent, maxWordLines: 4 });
    st.draw(tx, tw, Math.max(90, (H - st.h) / 2 - 40), left ? "left" : "right");
    if (!a.studio.plain) doodles(ctx, [[tx + tw - 40, 70], [tx + 30, H - 170]], [tone.accent, acc2], seed);
    if (hasCta) smallCta(ctx, a, f, tx, tw, H - 70, tone.ink, tone.accent, left ? "left" : "right", p.onAccent);
    return;
  }

  if (q.kind === "masonry") {
    // Заголовок сверху, под ним две колонки фото разной высоты со скруглением («кирпичная» кладка).
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const m = 46, gap = 26, st = wideStack(ctx, a, f, { maxW: W - 2 * m - 20, maxH: 250, ink: tone.ink, accent: tone.accent, maxLines: 3, inlineNum: true });
    st.draw(m + 10, W - 2 * m - 20, m + 14, s.align ?? "left");
    const y0 = m + 14 + st.h + (hasCta ? 104 : 40), cw = (W - 2 * m - gap) / 2, hh = H - m - y0 - gap, k = q.flip ? 0.44 : 0.56;
    if (hasCta) smallCta(ctx, a, f, m + 10, W - 2 * m - 20, y0 - 34, tone.ink, tone.accent, s.align ?? "left", p.onAccent);
    photo(ctx, a, 0, { x: m, y: y0, w: cw, h: hh * k }, "rect", 30);
    photo(ctx, a, 2, { x: m, y: y0 + hh * k + gap, w: cw, h: hh * (1 - k) }, "rect", 30);
    photo(ctx, a, 1, { x: m + cw + gap, y: y0, w: cw, h: hh * (1 - k) }, "rect", 30);
    photo(ctx, a, 3, { x: m + cw + gap, y: y0 + hh * (1 - k) + gap, w: cw, h: hh * k }, "rect", 30);
    return;
  }

  if (q.kind === "xsplit") {
    // Пин разрезан крест-накрест на четыре треугольника, в центре круг с цифрой и заголовком.
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2, tris: Array<[Array<[number, number]>, Box]> = [
      [[[0, 0], [W, 0], [cx, cy]], { x: 0, y: 0, w: W, h: cy * 0.82 }], [[[W, 0], [W, H], [cx, cy]], { x: cx, y: 0, w: cx, h: H }],
      [[[W, H], [0, H], [cx, cy]], { x: 0, y: H - cy * 0.82, w: W, h: cy * 0.82 }], [[[0, H], [0, 0], [cx, cy]], { x: 0, y: 0, w: cx, h: H }]];
    tris.forEach(([pl, b], i) => { ctx.save(); ctx.beginPath(); pl.forEach((pt, k) => (k ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1]))); ctx.closePath(); ctx.clip(); ctx.fillStyle = p.soft; ctx.fillRect(0, 0, W, H); photo(ctx, a, i, i % 2 ? b : { x: 0, y: i ? cy : 0, w: W, h: cy }); ctx.restore(); });
    ctx.strokeStyle = tone.bg; ctx.lineWidth = g + 4; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, H); ctx.moveTo(W, 0); ctx.lineTo(0, H); ctx.stroke();
    const R = 300;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 30; ctx.fillStyle = tone.bg; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.strokeStyle = tone.accent; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, R - 18, 0, Math.PI * 2); ctx.stroke();
    const a2: StudioArgs = { ...a, studio: { ...s, big: { ...s.big!, numberHero: true, inlineNumber: false } } };
    const st = wideStack(ctx, a2, f, { maxW: R * 1.36, maxH: R * 1.28, ink: tone.ink, accent: tone.accent, maxLines: 3 });
    st.draw(cx - R * 0.68, R * 1.36, cy - st.h / 2 - 4, "center");
    ctaOnPhoto();
    return;
  }

  if (q.kind === "numhead") {
    // Шапка: огромная цифра слева и столбик слов капсом справа, ниже сетка 2×2 (приём из топа декор-пинов, 17.12.2026).
    const hh = 500, num = a.ideaCount ? numText(a) : "";
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    grid(0, hh, W, H - hh, g);
    if (num) {
      let z = 400; setFont(ctx, f.title, s.title.weight, z);
      const w0 = ctx.measureText(num).width; if (w0 > 380) z = Math.floor((z * 380) / w0);
      setFont(ctx, f.title, s.title.weight, z);
      const m = ctx.measureText(num), asc = m.actualBoundingBoxAscent || z * 0.72, nw = m.width, tx = 60 + nw + 76, tw = W - tx - 56;
      const st = bigStack(ctx, { ...a, studio: { ...s, big: { ...s.big!, numberHero: false, inlineNumber: false } } }, f, { maxW: tw, maxH: hh - 110, ink: tone.ink, accent: tone.accent, maxWordLines: 4 });
      setFont(ctx, f.title, s.title.weight, z); ctx.fillStyle = tone.accent; ctx.fillText(num, 60, (hh + asc) / 2);
      ctx.fillStyle = rgba(tone.ink, 0.35); ctx.fillRect(60 + nw + 36, 80, 3, hh - 160);
      st.draw(tx, tw, (hh - st.h) / 2, "left");
    } else {
      const st = wideStack(ctx, a, f, { maxW: W - 140, maxH: hh - 120, ink: tone.ink, accent: tone.accent, maxLines: 3 });
      st.draw(70, W - 140, (hh - st.h) / 2, "center");
    }
    ctaOnPhoto();
    return;
  }

  // tornband: сетка 2×2 и широкий мазок кисти через центр с заголовком.
  ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H); grid(0, 0, W, H, g);
  const st = wideStack(ctx, a, f, { maxW: W - 200, maxH: 330, ink: tone.ink, accent: tone.accent, maxLines: 3, inlineNum: true });
  const line = (a.captions?.label || "").trim(), bh = st.h + (line ? 150 : 96);
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.03);
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 8; brushBar(ctx, -W / 2 - 10, -bh / 2, W + 20, bh, tone.bg, seed); ctx.restore();
  let ty = -bh / 2 + 46;
  if (line) { setFont(ctx, f.script, 400, 58); const lw = ctx.measureText(line).width; ctx.fillStyle = tone.accent; ctx.fillText(line, -lw / 2, ty + 44); ty += 62; }
  st.draw(-W / 2 + 100, W - 200, ty, "center");
  ctx.restore();
  ctaOnPhoto();
};
LAYOUTS.quad4 = drawQuad4;
/* ---------- top1: пины на 1–2 фото по нашим самым кликаемым пинам и приёмам из выдачи (2026-12-16) ---------- */

/** Пять характерных цветов фото (для ряда образцов-кружков): частые цвета, не похожие друг на друга, от светлого к тёмному. */
function swatchColors(img: HostImage, s: SubjectRect | null | undefined, n: number): string[] {
  try {
    const N = 48, c = getHost().createCanvas(N, N), x = c.getContext("2d");
    const b = s ? { x: s.x0, y: s.y0, w: s.x1 - s.x0, h: s.y1 - s.y0 } : { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
    x.drawImage(img as unknown as CanvasImageSource, b.x * img.width, b.y * img.height, b.w * img.width, b.h * img.height, 0, 0, N, N);
    const d = x.getImageData(0, 0, N, N).data, bins = new Map<number, { w: number; r: number; g: number; b: number }>();
    for (let i = 0; i < d.length; i += 4) {
      const k = ((d[i] >> 5) << 6) | ((d[i + 1] >> 5) << 3) | (d[i + 2] >> 5), e = bins.get(k) ?? { w: 0, r: 0, g: 0, b: 0 };
      e.w++; e.r += d[i]; e.g += d[i + 1]; e.b += d[i + 2]; bins.set(k, e);
    }
    const list = [...bins.values()].sort((p, q) => q.w - p.w).map((e) => [e.r / e.w, e.g / e.w, e.b / e.w]), out: number[][] = [];
    for (const min of [70, 45, 25]) for (const c3 of list) { if (out.length >= n) break; if (out.every((o) => Math.hypot(o[0] - c3[0], o[1] - c3[1], o[2] - c3[2]) >= min)) out.push(c3); }
    const hex = (v: number[]) => "#" + v.map((q) => Math.round(q).toString(16).padStart(2, "0")).join("");
    return out.map(hex).sort((p, q) => lum(q) - lum(p));
  } catch { return []; }
}

const drawTop1: Draw = (ctx, a0, f) => {
  const a: StudioArgs = a0.studio.big ? a0 : { ...a0, studio: { ...a0.studio, big: { mode: "full" } } };
  const s = a.studio, p = a.palette, t = s.top ?? { kind: "swash" as const }, tone = toneOf(p, s.invert), seed = a.seed || 0;
  const cap = a.captions?.tags ?? [], acc2 = p.accent2 ?? mix(p.accent, p.fg, 0.4), flip = !!t.flip;
  const hasCta = !!(a.text.cta || "").trim() && !edgeMode(a);
  const fitSize = (text: string, font: string, weight: number, maxW: number, cap0: number, track = 0) => { let z = cap0; setFont(ctx, font, weight, z); const w0 = track ? trackedWidth(ctx, text, track) : ctx.measureText(text).width; if (w0 > maxW) z = Math.floor((z * maxW) / w0); setFont(ctx, font, weight, z); return z; };
  const vshade = (y: number, h: number, alpha: number, up = false) => { const gr = ctx.createLinearGradient(0, y, 0, y + h); gr.addColorStop(up ? 1 : 0, "rgba(0,0,0,0)"); gr.addColorStop(up ? 0 : 1, `rgba(0,0,0,${alpha})`); ctx.fillStyle = gr; ctx.fillRect(0, y, W, h); };
  const noNum = (x: StudioArgs): StudioArgs => ({ ...x, studio: { ...x.studio, big: { ...x.studio.big!, numberHero: false, inlineNumber: false } } });
  const yearOf = (a.text.title.match(/\b20\d\d\b/) ?? (a.text.kicker || "").match(/\b20\d\d\b/))?.[0] ?? "";
  const plainWords = a.text.title.replace(/\b20\d\d\b/g, "").trim().split(/\s+/).filter(Boolean);

  if (t.kind === "swash") {
    // Мазок кисти сверху с заголовком и рукописной строкой, фото в окне снизу (наши №10, 26, 74).
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    brushBlob(ctx, W / 2, 300, 930, 520, p.soft, seed); brushBlob(ctx, W / 2 + 40, 330, 820, 400, rgba(p.accent, 0.22), seed + 5);
    const label = "";
    const st = wideStack(ctx, a, f, { maxW: 760, maxH: label ? 330 : 400, ink: tone.ink, accent: tone.accent, maxLines: 3, inlineNum: true });
    const top = 70 + ((label ? 370 : 440) - st.h) / 2;
    st.draw(120, 760, top, "center");
    if (label) { setFont(ctx, f.script, 400, 60); const lw = ctx.measureText(label).width; ctx.fillStyle = tone.accent; ctx.fillText(label, (W - lw) / 2, top + st.h + 74); }
    const y0 = 590;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 8; ctx.fillStyle = "#FFFFFF"; roundRect(ctx, 64, y0 - 14, W - 128, H - y0 + 60, 54); ctx.fill(); ctx.restore();
    photo(ctx, a, 0, { x: 78, y: y0, w: W - 156, h: H - y0 + 40 }, "rect", 44);
    if (!a.studio.plain) doodles(ctx, [[110, 120], [W - 110, 470]], [tone.accent, acc2], seed);
    if (hasCta) { vshade(H - 190, 190, 0.4); smallCta(ctx, a, f, 60, W - 120, H - 54, "#FFFFFF", p.accent, "center", p.onAccent); }
    return;
  }

  if (t.kind === "yearsplit") {
    // Тёмная панель со сверхкрупным годом в две строки и заголовком, фото рядом (наш №22).
    const pw = 440, px = flip ? W - pw : 0, fx = flip ? 0 : pw;
    photo(ctx, a, 0, { x: fx, y: 0, w: W - pw, h: H });
    ctx.fillStyle = tone.bg; ctx.fillRect(px, 0, pw, H);
    ctx.strokeStyle = rgba(tone.accent, 0.7); ctx.lineWidth = 2; ctx.strokeRect(px + 26, 26, pw - 52, H - 52);
    const yr = yearOf || "2027", parts = [yr.slice(0, 2), yr.slice(2)];
    let y = 96;
    for (const part of parts) { const z = fitSize(part, f.title, s.title.weight, pw - 130, 330); const m = ctx.measureText(part), asc = m.actualBoundingBoxAscent || z * 0.72; ctx.fillStyle = tone.ink; ctx.fillText(part, px + (pw - m.width) / 2, y + asc); y += asc + 34; }
    ctx.fillStyle = tone.accent; ctx.fillRect(px + pw / 2 - 50, y + 20, 100, 4); y += 70;
    const a2: StudioArgs = { ...a, text: { ...a.text, title: plainWords.join(" "), kicker: "" } };
    const st = bigStack(ctx, { ...a2, studio: { ...s, big: { ...s.big!, numberHero: true, inlineNumber: false } } }, f, { maxW: pw - 120, maxH: H - y - (hasCta ? 190 : 90), ink: tone.ink, accent: tone.accent, maxWordLines: 5 });
    st.draw(px + 60, pw - 120, y + Math.max(0, (H - y - (hasCta ? 190 : 90) - st.h) / 2), "center");
    if (hasCta) smallCta(ctx, a, f, px + 50, pw - 100, H - 80, tone.ink, tone.accent, "center", p.onAccent);
    return;
  }

  if (t.kind === "sandwich") {
    // Начало заголовка на цветном поле сверху, фото в середине, конец заголовка и год крупно по низу фото (наши №41, 62).
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const cutAt = Math.max(1, Math.ceil(plainWords.length / 2) - (plainWords.length > 3 ? 0 : 0)), first = plainWords.slice(0, cutAt).join(" "), rest = plainWords.slice(cutAt).join(" ");
    const a1: StudioArgs = { ...a, text: { ...a.text, title: first, kicker: "" } };
    const st1 = wideStack(ctx, a1, f, { maxW: W - 120, maxH: 250, ink: tone.ink, accent: tone.accent, maxLines: 2, inlineNum: true });
    const bandH = st1.h + 96;
    photo(ctx, a, 0, { x: 0, y: bandH, w: W, h: H - bandH });
    st1.draw(60, W - 120, 50, "center");
    const a2: StudioArgs = noNum({ ...a, text: { ...a.text, title: `${rest} ${yearOf}`.trim(), kicker: "" }, studio: { ...s, big: { ...s.big!, accent: "year" } } });
    const st2 = wideStack(ctx, a2, f, { maxW: W - 100, maxH: 400, ink: "#FFFFFF", accent: "#FFFFFF", maxLines: 2 });
    const top2 = H - st2.h - (hasCta ? 130 : 60);
    vshade(top2 - 220, H - top2 + 220, 0.82);
    st2.draw(50, W - 100, top2, "center");
    if (hasCta) smallCta(ctx, a, f, 60, W - 120, H - 50, "#FFFFFF", p.accent, "center", p.onAccent);
    return;
  }

  if (t.kind === "kraft") {
    // Фото во весь пин и бумажный ярлык с рукописным заголовком и галочкой (наш №113).
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    const paper = tone.bg, ink = tone.ink, pw = 720;
    const st = wideStack(ctx, a, f, { maxW: pw - 150, maxH: 300, ink, accent: tone.accent, maxLines: 3, inlineNum: true });
    const ph = st.h + 110, cy = flip ? 70 + ph / 2 + 60 : H - ph / 2 - (hasCta ? 170 : 110);
    vshade(flip ? 0 : cy - ph, ph * 2, 0.35, flip);
    ctx.save(); ctx.translate(W / 2, cy); ctx.rotate(flip ? 0.03 : -0.035);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.4)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12; ctx.fillStyle = paper;
    ctx.beginPath(); ctx.moveTo(-pw / 2 + 60, -ph / 2); ctx.lineTo(pw / 2, -ph / 2); ctx.lineTo(pw / 2, ph / 2); ctx.lineTo(-pw / 2 + 60, ph / 2); ctx.lineTo(-pw / 2, 0); ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.beginPath(); ctx.arc(-pw / 2 + 62, 0, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = rgba(ink, 0.3); ctx.lineWidth = 2; ctx.setLineDash([10, 9]); ctx.strokeRect(-pw / 2 + 96, -ph / 2 + 18, pw - 116, ph - 36); ctx.setLineDash([]);
    st.draw(-pw / 2 + 110, pw - 150, -st.h / 2, "center");
    ctx.strokeStyle = tone.accent; ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath(); ctx.moveTo(pw / 2 - 86, ph / 2 - 50); ctx.lineTo(pw / 2 - 66, ph / 2 - 30); ctx.lineTo(pw / 2 - 28, ph / 2 - 80); ctx.stroke();
    ctx.restore();
    if (hasCta) { if (!flip) vshade(H - 180, 180, 0.35); else vshade(H - 200, 200, 0.45); smallCta(ctx, a, f, 60, W - 120, H - 54, "#FFFFFF", p.accent, "center", p.onAccent); }
    return;
  }

  if (t.kind === "tornstrip") {
    // Фото во весь пин и вертикальная рваная бумажная лента с журнальным набором (наш №138).
    const sw = 350, sx = flip ? 60 : W - sw - 60;
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    photo(ctx, a, 0, flip ? { x: sx + sw / 2, y: 0, w: W - sx - sw / 2, h: H } : { x: 0, y: 0, w: sx + sw / 2, h: H });
    const r = rnd(seed + 77), edge = (x: number, down: boolean) => { const pts: Array<[number, number]> = []; for (let y = -10; y <= H + 10; y += 26) pts.push([x + (r() - 0.5) * 16, y]); return down ? pts : pts.reverse(); };
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.32)"; ctx.shadowBlur = 26; ctx.fillStyle = tone.bg; ctx.beginPath();
    [...edge(sx, true), ...edge(sx + sw, false)].forEach((pt, i) => (i ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1]))); ctx.closePath(); ctx.fill(); ctx.restore();
    const m = 44, label = (a.captions?.label || "").toLocaleUpperCase(), line = (a.captions?.line || "").trim();
    const st = bigStack(ctx, a, f, { maxW: sw - 2 * m, maxH: 900, ink: tone.ink, accent: tone.accent, maxWordLines: 5 });
    let y = Math.max(150, (H - st.h) / 2 - 30);
    if (label) { fitSize(label, f.sans, 600, sw - 2 * m, 20, 4); ctx.fillStyle = rgba(tone.ink, 0.6); drawTracked(ctx, label, sx + m, y - 44, 4); ctx.fillStyle = tone.accent; ctx.fillRect(sx + m, y - 28, 60, 3); }
    st.draw(sx + m, sw - 2 * m, y, "left"); y += st.h + 40;
    ctx.fillStyle = rgba(tone.ink, 0.3); ctx.fillRect(sx + m, y, sw - 2 * m, 2); y += 50;
    if (line) { const ws = line.split(" "); const half = Math.ceil(ws.length / 2); [ws.slice(0, half).join(" "), ws.slice(half).join(" ")].filter(Boolean).forEach((l, i) => { setFont(ctx, f.script, 400, 30, true); const z = fitSize(l, f.script, 400, sw - 2 * m, 30); ctx.fillStyle = rgba(tone.ink, 0.8); ctx.fillText(l, sx + m, y + i * z * 1.3); }); }
    if (hasCta) { const bx = flip ? sx + sw : 0, bw = W - sw - 60; vshade(H - 190, 190, 0.4); smallCta(ctx, a, f, bx + 40, bw - 80, H - 54, "#FFFFFF", p.accent, "center", p.onAccent); }
    return;
  }

  if (t.kind === "swatches") {
    // Заголовок, ряд кружков с цветами из самого фото и фото в окне (наш №36 и приём из выдачи).
    ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
    const st = wideStack(ctx, a, f, { maxW: W - 150, maxH: 290, ink: tone.ink, accent: tone.accent, maxLines: 2, inlineNum: true });
    st.draw(75, W - 150, 64, "center");
    const cols = swatchColors(a.photos[0], a.subjects?.[0], 5); let y = 64 + st.h + 44;
    if (cols.length >= 3) {
      const R = 40, gap = 26, total = cols.length * 2 * R + (cols.length - 1) * gap; let x = (W - total) / 2 + R;
      for (const c of cols) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y + R, R, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = rgba(tone.ink, 0.22); ctx.lineWidth = 2; ctx.stroke(); x += 2 * R + gap; }
      y += 2 * R + 44;
    }
    const m = 50;
    photo(ctx, a, 0, { x: m, y, w: W - 2 * m, h: H - y - m }, "rect", 36);
    if (hasCta) smallCta(ctx, a, f, 60, W - 120, H - m - 44, "#FFFFFF", p.accent, "center", p.onAccent);
    return;
  }

  if (t.kind === "didone") {
    // Фото во весь пин; внизу главное слово сверхкрупно, остальное мелкой разрядкой, год сверхкрупно (наш №125).
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    const up = (x: string) => x.toLocaleUpperCase(), fw = (a.text.focus || "").split(/\s+/)[0] || "";
    const hi = Math.max(0, plainWords.findIndex((w) => w.toLocaleLowerCase() === fw.toLocaleLowerCase())), hero = up(plainWords[hi] ?? ""), restW = plainWords.filter((_, i) => i !== hi);
    const rest = up(`${a.ideaCount ? numText(a) + " " : ""}${restW.join(" ")}`.trim()), m = 56, mw = W - 2 * m;
    const zy = yearOf ? fitSize(yearOf, f.title, s.title.weight, mw, 330) : 0, hy = yearOf ? (ctx.measureText(yearOf).actualBoundingBoxAscent || zy * 0.72) : 0;
    const zh = fitSize(hero, f.title, s.title.weight, mw, 300), hh = ctx.measureText(hero).actualBoundingBoxAscent || zh * 0.72;
    const restLines = rest.length > 24 ? (() => { const ws = rest.split(" "), half = Math.ceil(ws.length / 2); return [ws.slice(0, half).join(" "), ws.slice(half).join(" ")]; })() : rest ? [rest] : [];
    const zr = restLines.length ? Math.min(...restLines.map((l) => fitSize(l, f.sans, 600, mw, 50, 9))) : 0;
    const total = hh + (restLines.length ? 34 + restLines.length * zr * 1.35 : 0) + (yearOf ? 26 + hy : 0), bottom = H - (hasCta ? 130 : 60); let y = bottom - total;
    vshade(y - 260, H - y + 260, 0.88);
    setFont(ctx, f.title, s.title.weight, zh); ctx.fillStyle = "#FFFFFF"; ctx.fillText(hero, (W - ctx.measureText(hero).width) / 2, y + hh); y += hh + 34;
    restLines.forEach((l) => { setFont(ctx, f.sans, 600, zr); const lw = trackedWidth(ctx, l, 9); ctx.fillStyle = p.accent; drawTracked(ctx, l, (W - lw) / 2, y + zr * 0.9, 9); y += zr * 1.35; });
    if (yearOf) { y += 26; setFont(ctx, f.title, s.title.weight, zy); ctx.fillStyle = "#FFFFFF"; ctx.fillText(yearOf, (W - ctx.measureText(yearOf).width) / 2, y + hy); }
    if (hasCta) smallCta(ctx, a, f, 60, W - 120, H - 48, "#FFFFFF", p.accent, "center", p.onAccent);
    return;
  }

  if (t.kind === "archline") {
    // Арка-контур с заголовком внутри поверх фото комнаты (приём из топа декор-пинов, 17.12.2026).
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    ctx.fillStyle = "rgba(0,0,0,.16)"; ctx.fillRect(0, 0, W, H);
    const dark = lum(tone.bg) < 0.4, ab: Box = { x: 140, y: flip ? 110 : 200, w: 720, h: 1020 };
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 10; ctx.fillStyle = rgba(tone.bg, dark ? 0.74 : 0.9); shapePath(ctx, ab, "arch", 0); ctx.fill(); ctx.restore();
    ctx.strokeStyle = rgba(tone.accent, 0.95); ctx.lineWidth = 3; shapePath(ctx, { x: ab.x + 20, y: ab.y + 20, w: ab.w - 40, h: ab.h - 40 }, "arch", 0); ctx.stroke();
    const kick = (cap[0] || "").toLocaleUpperCase(), kh = kick ? 74 : 0;
    const st = wideStack(ctx, { ...a, studio: { ...s, big: { ...s.big!, numberHero: true, inlineNumber: false } } }, f, { maxW: ab.w - 150, maxH: 620, ink: tone.ink, accent: tone.accent, maxLines: 3 });
    const bodyTop = ab.y + 190, bodyH = ab.h - 190 - 80;
    let y = bodyTop + Math.max(0, (bodyH - kh - st.h - 50) / 2);
    if (kick) { setFont(ctx, f.sans, 600, 27); const kw = trackedWidth(ctx, kick, 5); ctx.fillStyle = tone.accent; drawTracked(ctx, kick, (W - kw) / 2, y + 27, 5); y += kh; }
    st.draw(ab.x + 75, ab.w - 150, y, "center");
    ctx.fillStyle = tone.accent; ctx.fillRect(W / 2 - 45, y + st.h + 44, 90, 3);
    if (hasCta) { vshade(H - 220, 220, 0.55); smallCta(ctx, a, f, 60, W - 120, H - 62, "#FFFFFF", p.accent, "center", p.onAccent); }
    return;
  }

  if (t.kind === "ribbon" || t.kind === "tiles") {
    const all = [...(a.ideaCount ? [numText(a)] : []), ...plainWords, ...(yearOf ? [yearOf] : [])].map((w) => w.toLocaleUpperCase());
    const onAcc = p.onAccent ?? "#FFFFFF";
    photo(ctx, a, 0, { x: 0, y: 0, w: W, h: H });
    if (t.kind === "ribbon") {
      // Косая лента через фото: жирный капс, вторая строка — на ленте второго цвета (приём из топа декор-пинов, 17.12.2026).
      const cutN = all.length <= 3 ? all.length : Math.ceil(all.length / 2), rows = [all.slice(0, cutN).join(" "), all.slice(cutN).join(" ")].filter(Boolean);
      const tr = s.title.tracking ?? 1;
      const meas = rows.map((r) => { const z = fitSize(r, f.title, s.title.weight, 830, Math.min(s.title.max, 160), tr); return { r, z, w: trackedWidth(ctx, r, tr), h: Math.round(z + 66) }; });
      const total = meas.reduce((n, m) => n + m.h, 0) + (meas.length - 1) * 14;
      ctx.save(); ctx.translate(W / 2, flip ? 330 : H * 0.61); ctx.rotate(-0.1);
      let y = -total / 2;
      meas.forEach((m, i) => {
        const fill = i === 0 ? tone.bg : p.accent, ink = i === 0 ? tone.ink : onAcc;
        ctx.save(); ctx.shadowColor = "rgba(0,0,0,.38)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 8; ctx.fillStyle = fill; ctx.fillRect(-W, y, W * 2, m.h); ctx.restore();
        ctx.fillStyle = rgba(ink, 0.4); ctx.fillRect(-W, y + 9, W * 2, 2); ctx.fillRect(-W, y + m.h - 11, W * 2, 2);
        setFont(ctx, f.title, s.title.weight, m.z); ctx.fillStyle = ink;
        const asc = ctx.measureText("H").actualBoundingBoxAscent || m.z * 0.72;
        drawTracked(ctx, m.r, -m.w / 2, y + (m.h + asc) / 2, tr);
        y += m.h + 14;
      });
      ctx.restore();
    } else {
      // Заголовок плитками-буквами (как «tipo» у PinOra): слово с цифрой или годом — плитки акцентного цвета.
      ctx.fillStyle = "rgba(0,0,0,.34)"; ctx.fillRect(0, 0, W, H);
      const pack = (maxC: number) => { const rows: string[] = []; for (const w of all) { const k = rows.length - 1; if (k >= 0 && (rows[k] + " " + w).length <= maxC) rows[k] += " " + w; else rows.push(w); } return rows; };
      let rows = pack(9); if (rows.length > 6) rows = pack(12); rows = rows.slice(0, 7);
      const SP = 0.42, units = (r: string) => { const sp = r.split(" ").length - 1; return r.length - sp + sp * SP; };
      const n = Math.max(...rows.map(units)), gap = 8, size = Math.min(132, Math.floor((900 - (n - 1) * gap) / n)), rg = Math.round(size * 0.22);
      const bh = rows.length * size + (rows.length - 1) * rg;
      let y = flip ? 110 : Math.round((H - bh) / 2 - 30);
      setFont(ctx, f.title, s.title.weight, size * 0.8);
      const asc = ctx.measureText("H").actualBoundingBoxAscent || size * 0.52;
      for (const r of rows) {
        const ws = r.split(" "), rw = units(r) * size + (r.length - 1) * gap;
        let x = (W - rw) / 2, wi = 0;
        for (const ch of r) {
          if (ch === " ") { x += size * SP + gap; wi++; continue; }
          const num = /^\d+$/.test(ws[wi] ?? "");
          ctx.save(); ctx.shadowColor = "rgba(0,0,0,.4)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6; ctx.fillStyle = num ? p.accent : tone.bg; roundRect(ctx, x, y, size, size, size * 0.1); ctx.fill(); ctx.restore();
          ctx.fillStyle = num ? onAcc : tone.ink; const cw = ctx.measureText(ch).width; ctx.fillText(ch, x + (size - cw) / 2, y + (size + asc) / 2);
          x += size + gap;
        }
        y += size + rg;
      }
    }
    if (hasCta) { vshade(H - 220, 220, 0.55); smallCta(ctx, a, f, 60, W - 120, H - 62, "#FFFFFF", p.accent, "center", p.onAccent); }
    return;
  }

  // cornernum: тёмное поле слева с огромной цифрой и заголовком столбиком, фото уходит вправо (наш №40).
  ctx.fillStyle = tone.bg; ctx.fillRect(0, 0, W, H);
  const fx0 = flip ? 0 : 250;
  photo(ctx, a, 0, { x: fx0, y: 0, w: W - 250, h: H });
  const gr = flip ? ctx.createLinearGradient(W - 250, 0, W - 620, 0) : ctx.createLinearGradient(250, 0, 620, 0); gr.addColorStop(0, tone.bg); gr.addColorStop(1, rgba(tone.bg, 0)); ctx.fillStyle = gr; ctx.fillRect(flip ? W - 620 : 250, 0, 370, H);
  const tx = flip ? W - 480 : 50, tw = 430; let y = 50;
  if (a.ideaCount) { const n = numText(a), z = fitSize(n, f.title, s.title.weight, tw, 330), asc = Math.max(ctx.measureText(n).actualBoundingBoxAscent || 0, z * 0.74), nw = ctx.measureText(n).width; ctx.fillStyle = tone.accent; ctx.fillText(n, flip ? tx + tw - nw : tx, y + asc); y += asc + 56; }
  const st = bigStack(ctx, noNum(a), f, { maxW: tw, maxH: H - y - (hasCta ? 170 : 70), ink: tone.ink, accent: tone.accent, maxWordLines: 5 });
  st.draw(tx, tw, y, flip ? "right" : "left");
  if (hasCta) smallCta(ctx, a, f, tx, tw, H - 70, tone.ink, tone.accent, flip ? "right" : "left", p.onAccent);
};
LAYOUTS.top1 = drawTop1;
/* ---------- tobi: стекло и крупный текст по фото; место набора и цвет берутся из самого фото (2026-12-16) ---------- */

const drawTobi: Draw = (ctx, a0, f) => {
  const a: StudioArgs = a0.studio.big ? a0 : { ...a0, studio: { ...a0.studio, big: { mode: "full" } } };
  const s = a.studio, p = a.palette, t = s.tobi ?? { kind: "card" as const }, img = a.photos[0], subj = a.subjects?.[0] ?? null, full: Box = { x: 0, y: 0, w: W, h: H };
  const hasCta = !!(a.text.cta || "").trim() && !edgeMode(a);
  const crop = coverBy(img, full, subj, 0.5, 0.8); drawCrop(ctx, img, crop, full);
  const on = crop.on;
  // Где главный акцент фото: точка внимания (лицо, ногти) и свободные поля над и под объектом.
  const fyN = subj ? ((subj as unknown as { fy?: number }).fy ?? subj.y0 + (subj.y1 - subj.y0) * 0.2) : 0.3;
  const focusY = clamp(((fyN * img.height - crop.sy) / crop.sh) * H, 0, H);
  const topFree = on ? Math.max(0, on.y) : H * 0.15, botFree = on ? Math.max(0, H - on.y - on.h) : H * 0.15;
  const pos: "top" | "bottom" = t.pos && t.pos !== "auto" ? t.pos : topFree >= 300 && topFree >= botFree ? "top" : botFree >= 300 ? "bottom" : focusY < H * 0.5 ? "bottom" : "top";
  // Цвет стекла, рамки и выделенного слова — из фото (главный насыщенный цвет объекта), иначе из палитры.
  const pc = photoColor(img, subj) ?? p.accent, dark = t.dark !== false;
  const tintDark = mix(pc, "#0B0B0E", 0.74), tintLight = mix(pc, "#FFFFFF", 0.84);
  const hot = dark ? (lum(pc) > 0.55 ? pc : mix(pc, "#FFFFFF", 0.58)) : fitContrast(mix(pc, "#000000", 0.15), tintLight, 3.2);
  const tint = dark ? tintDark : tintLight, ink = dark ? "#FFFFFF" : mix(pc, "#111111", 0.86), line = dark ? rgba(hot, 0.85) : "rgba(255,255,255,.9)";
  const glass = (b: Box, r: number, alpha = dark ? 0.5 : 0.52, stroke = true) => {
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 44; ctx.shadowOffsetY = 14; ctx.fillStyle = rgba(tint, 0.3); roundRect(ctx, b.x, b.y, b.w, b.h, r); ctx.fill(); ctx.restore();
    ctx.save(); roundRect(ctx, b.x, b.y, b.w, b.h, r); ctx.clip();
    const src = (ctx as unknown as { canvas?: CanvasImageSource }).canvas;
    if (src) { setFilter(ctx, "blur(24px)"); try { ctx.drawImage(src, 0, 0); } catch { /* без размытия */ } setFilter(ctx, "none"); }
    ctx.fillStyle = rgba(tint, alpha); ctx.fillRect(b.x, b.y, b.w, b.h);
    const hl = ctx.createLinearGradient(0, b.y, 0, b.y + b.h); hl.addColorStop(0, "rgba(255,255,255,.2)"); hl.addColorStop(0.4, "rgba(255,255,255,0)"); ctx.fillStyle = hl; ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.restore();
    if (stroke) { ctx.save(); ctx.strokeStyle = line; ctx.lineWidth = 2.5; roundRect(ctx, b.x + 1, b.y + 1, b.w - 2, b.h - 2, r); ctx.stroke(); ctx.restore(); }
  };
  const shade = (y0: number, y1: number, alpha: number) => { const gr = ctx.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, rgba(tintDark, 0)); gr.addColorStop(1, rgba(mix(tintDark, "#000000", 0.4), alpha)); ctx.fillStyle = gr; ctx.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); };
  const ctaLine = (baseline: number, onPhoto: boolean) => { if (!hasCta) return; if (onPhoto) shade(baseline - 150, baseline + 60, 0.42); smallCta(ctx, a, f, 60, W - 120, baseline, "#FFFFFF", dark ? hot : fitContrast(pc, "#FFFFFF", 3), "center", dark ? "#141414" : "#FFFFFF"); };
  const bottomPad = hasCta ? 132 : 64;

  if (t.kind === "card" || t.kind === "frame") {
    const fr = t.kind === "frame", inset = fr ? 34 : 0, cw = fr ? W - 190 : W - 110, pad = 48, r = fr ? 0 : s.radius ?? 40;
    const st = wideStack(ctx, a, f, { maxW: cw - pad * 2, maxH: 370, ink, accent: hot, maxLines: 3, inlineNum: true });
    const ch = st.h + pad * 2, cy = pos === "top" ? 64 + inset : H - ch - bottomPad - inset;
    const b: Box = { x: (W - cw) / 2, y: cy, w: cw, h: ch };
    glass(b, r);
    if (fr) { ctx.save(); ctx.strokeStyle = line; ctx.lineWidth = 3; ctx.strokeRect(inset, inset, W - 2 * inset, H - 2 * inset); ctx.lineWidth = 1.5; ctx.strokeRect(b.x + 12, b.y + 12, b.w - 24, b.h - 24); ctx.restore(); }
    st.draw(b.x + pad, cw - pad * 2, b.y + pad, "center");
    ctaLine(H - 54 - inset, true);
    return;
  }

  if (t.kind === "bar") {
    // Стеклянная полоса от края до края у свободного края фото.
    const st = wideStack(ctx, a, f, { maxW: W - 130, maxH: 400, ink, accent: hot, maxLines: 3, inlineNum: true });
    const bh = st.h + 110 + (pos === "bottom" && hasCta ? 84 : 0), by = pos === "top" ? 0 : H - bh;
    glass({ x: -4, y: by, w: W + 8, h: bh }, 0, dark ? 0.56 : 0.6, false);
    ctx.fillStyle = line; ctx.fillRect(0, pos === "top" ? bh - 4 : by, W, 4);
    st.draw(65, W - 130, by + 58, "center");
    if (pos === "bottom") { if (hasCta) smallCta(ctx, a, f, 60, W - 120, H - 50, ink, hot, "center", dark ? "#141414" : "#FFFFFF"); } else ctaLine(H - 54, true);
    return;
  }

  if (t.kind === "lines") {
    // Каждая строка заголовка на своей стеклянной плашке.
    const lines = bigLines({ ...a, studio: { ...s, big: { ...s.big!, numberHero: false, inlineNumber: true } } }, s.title.case === "upper", 3);
    let size = s.title.max; const wOf = (z: number) => { setFont(ctx, f.title, s.title.weight, z); return Math.max(...lines.map((l) => ctx.measureText(l.text).width)); };
    while (size > s.title.min && wOf(size) > W - 230) size -= 4;
    const bh = size * 1.46, gap = 12, total = lines.length * bh + (lines.length - 1) * gap; let y = pos === "top" ? 70 : H - total - bottomPad;
    lines.forEach((l) => {
      setFont(ctx, f.title, s.title.weight, size); const tw = ctx.measureText(l.text).width, bw = tw + size * 0.9, x = (W - bw) / 2, isHot = l.kind === "year" || l.kind === "num";
      glass({ x, y, w: bw, h: bh }, s.radius ?? bh * 0.3, dark ? 0.55 : 0.6);
      setFont(ctx, f.title, s.title.weight, size); ctx.fillStyle = isHot ? hot : ink; ctx.fillText(l.text, x + (bw - tw) / 2, y + bh / 2 + size * 0.35);
      y += bh + gap;
    });
    ctaLine(H - 54, true);
    return;
  }

  // shade / outline: крупный текст прямо по фото у свободного края; outline — с обводкой в тёмный тон фото.
  const maxH = t.kind === "outline" ? 470 : 520;
  const mk = (c1: string, c2: string) => wideStack(ctx, a, f, { maxW: W - 110, maxH, ink: c1, accent: c2, maxLines: 3, inlineNum: true });
  const st = mk("#FFFFFF", hot), top = pos === "top" ? 70 : H - st.h - bottomPad;
  if (pos === "top") shade(st.h + 330, 0, t.kind === "outline" ? 0.5 : 0.86); else shade(top - 260, H, t.kind === "outline" ? 0.55 : 0.9);
  if (t.kind === "outline") { const sh = mk(mix(tintDark, "#000000", 0.35), mix(tintDark, "#000000", 0.35)); for (let d = 10; d >= 1; d--) sh.draw(55 + d * 0.7, W - 110, top + d, "center"); for (let k = 0; k < 12; k++) sh.draw(55 + Math.cos((k * Math.PI) / 6) * 5, W - 110, top + Math.sin((k * Math.PI) / 6) * 5, "center"); }
  else { ctx.fillStyle = hot; ctx.fillRect(W / 2 - 60, pos === "top" ? top + st.h + 34 : top - 40, 120, 5); }
  st.draw(55, W - 110, top, "center");
  if (hasCta) { if (pos === "top") shade(H - 210, H, 0.5); smallCta(ctx, a, f, 60, W - 120, H - 52, "#FFFFFF", hot, "center", "#141414"); }
};
LAYOUTS.tobi = drawTobi;

/** Доля светлых пикселей вырезанной фигуры (0–1): светлая фигура на белом поле сливается с ним. */
function cutLightShare(img: HostImage, s: SubjectRect | null | undefined): number {
  try {
    const N = 48, c = getHost().createCanvas(N, N), x = c.getContext("2d");
    const b = s ? { x: s.x0, y: s.y0, w: s.x1 - s.x0, h: s.y1 - s.y0 } : { x: 0, y: 0, w: 1, h: 1 };
    x.drawImage(img as unknown as CanvasImageSource, b.x * img.width, b.y * img.height, b.w * img.width, b.h * img.height, 0, 0, N, N);
    const d = x.getImageData(0, 0, N, N).data; let light = 0, k = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; k++; if ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255 > 0.82) light++; }
    return k ? light / k : 0;
  } catch { return 0; }
}

/* ---------- white: чисто белые коллажи и белые пины с вырезанной фигурой и одним акцентным цветом (2026-12-16) ---------- */

const drawWhite: Draw = (ctx, a0, f) => {
  const a: StudioArgs = a0.studio.big ? a0 : { ...a0, studio: { ...a0.studio, big: { mode: "full" } } };
  const s = a.studio, p = a.palette, w = s.white ?? { kind: "wtop" as const }, ink = p.fg, acc = p.accent, seed = a.seed || 0, r = s.radius ?? 0, g = s.gutter ?? 20, m = 50;
  const hasCta = !!(a.text.cta || "").trim() && !edgeMode(a);
  const noNum = (x: StudioArgs): StudioArgs => ({ ...x, studio: { ...x.studio, big: { ...x.studio.big!, numberHero: false, inlineNumber: false } } });
  ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, W, H);
  const pillOn = (baseline: number) => { if (hasCta) smallCta(ctx, a, f, 60, W - 120, baseline, "#FFFFFF", acc, "center", p.onAccent); };

  if (w.kind === "wtop") {
    const st = wideStack(ctx, a, f, { maxW: W - 2 * m - 20, maxH: 300, ink, accent: acc, maxLines: 3, inlineNum: true });
    st.draw(m + 10, W - 2 * m - 20, m + 14, s.align ?? "left");
    let y = m + 14 + st.h + 30; ctx.fillStyle = acc; ctx.fillRect(s.align === "center" ? W / 2 - 70 : m + 10, y, 140, 8); y += 42;
    const cw = (W - 2 * m - g) / 2, ch = (H - m - y - g) / 2;
    for (let i = 0; i < 4; i++) photo(ctx, a, i, { x: m + (i % 2) * (cw + g), y: y + Math.floor(i / 2) * (ch + g), w: cw, h: ch }, "rect", r);
    pillOn(H - m - 40);
    return;
  }
  if (w.kind === "wmid") {
    const st = wideStack(ctx, a, f, { maxW: W - 2 * m - 40, maxH: 250, ink, accent: acc, maxLines: 2, inlineNum: true });
    const mid = st.h + 90 + (hasCta ? 64 : 0), cw = (W - 2 * m - g) / 2, ch = (H - 2 * m - mid) / 2;
    for (let i = 0; i < 4; i++) photo(ctx, a, i, { x: m + (i % 2) * (cw + g), y: i < 2 ? m : m + ch + mid, w: cw, h: ch }, "rect", r);
    st.draw(m + 20, W - 2 * m - 40, m + ch + 42, "center");
    if (hasCta) smallCta(ctx, a, f, 60, W - 120, m + ch + mid - 34, ink, acc, "center", p.onAccent);
    return;
  }
  if (w.kind === "whero3") {
    const st = wideStack(ctx, a, f, { maxW: W - 2 * m - 20, maxH: 240, ink, accent: acc, maxLines: 2, inlineNum: true });
    const mid = st.h + 76, th = 330, hh = H - 2 * m - mid - th, tw = (W - 2 * m - 2 * g) / 3;
    photo(ctx, a, 0, { x: m, y: m, w: W - 2 * m, h: hh }, "rect", r);
    st.draw(m + 10, W - 2 * m - 20, m + hh + 38, "center");
    for (let i = 0; i < 3; i++) photo(ctx, a, i + 1, { x: m + i * (tw + g), y: H - m - th, w: tw, h: th }, "rect", r);
    pillOn(m + hh - 40);
    return;
  }
  if (w.kind === "wstair") {
    // Две колонки со сдвигом: заголовок в левом верхнем окне, цифра и призыв в правом нижнем.
    const cw = (W - 2 * m - g) / 2, gapH = 330, ph = (H - 2 * m - gapH - g) / 2, x2 = m + cw + g;
    photo(ctx, a, 0, { x: m, y: m + gapH, w: cw, h: ph }, "rect", r); photo(ctx, a, 2, { x: m, y: m + gapH + ph + g, w: cw, h: ph }, "rect", r);
    photo(ctx, a, 1, { x: x2, y: m, w: cw, h: ph }, "rect", r); photo(ctx, a, 3, { x: x2, y: m + ph + g, w: cw, h: ph }, "rect", r);
    const st = wideStack(ctx, noNum(a), f, { maxW: cw - 16, maxH: gapH - 60, ink, accent: acc, maxLines: 4 });
    st.draw(m + 4, cw - 16, m + (gapH - 30 - st.h) / 2, "left");
    const by = H - m - gapH + g + 20;
    if (a.ideaCount) { const n = numText(a); setFont(ctx, f.title, s.title.weight, 210); const asc = ctx.measureText(n).actualBoundingBoxAscent || 150, nw = ctx.measureText(n).width; ctx.fillStyle = acc; ctx.fillText(n, x2 + 4, by + asc); setFont(ctx, f.sans, 700, 30); ctx.fillStyle = ink; drawTracked(ctx, "IDEAS", x2 + nw + 26, by + asc - 6, 5); ctx.fillStyle = acc; ctx.fillRect(x2 + nw + 26, by + asc - 60, 70, 7); }
    if (hasCta) smallCta(ctx, a, f, x2 + 4, cw - 8, H - m - 22, ink, acc, "left", p.onAccent);
    return;
  }

  // Пины с вырезанной фигурой. Без вырезки — фото в окне.
  const img = a.photos[0];
  if (w.kind === "cstripe") {
    // Слева огромная цифра и заголовок столбиком, справа фигура на акцентной полосе.
    const flip = !!w.flip, tw = 400, tx = flip ? W - tw - 54 : 54, fx = flip ? 30 : 440, fw = W - 470;
    const gcut = cutRect(a, { x: fx, y: 70, w: fw, h: H - 100 }, 0.5, false, fw * 0.8);
    // Без вырезки — фото в окне на всю высоту с акцентной кромкой (полоса за фото торчала бы снизу).
    if (gcut) { ctx.fillStyle = acc; ctx.fillRect(fx + fw * 0.2, 190, fw * 0.6, H - 190); drawCut(ctx, gcut); }
    else { ctx.fillStyle = acc; ctx.fillRect(flip ? fx + fw - 34 : fx + 20, 50, 14, H - 100); photo(ctx, a, 0, { x: flip ? fx + 20 : fx + 46, y: 50, w: fw - 66, h: H - 100 }, "rect", 0); }
    let y = 60;
    if (a.ideaCount) { const n = numText(a); setFont(ctx, f.title, s.title.weight, 300); const mt = ctx.measureText(n), asc = Math.max(mt.actualBoundingBoxAscent || 0, 210); ctx.fillStyle = acc; ctx.fillText(n, flip ? tx + tw - mt.width : tx, y + asc); y += asc + 50; }
    const st = bigStack(ctx, noNum(a), f, { maxW: tw, maxH: H - y - (hasCta ? 180 : 80), ink, accent: acc, maxWordLines: 5 });
    st.draw(tx, tw, y, flip ? "right" : "left");
    if (hasCta) smallCta(ctx, a, f, tx, tw, H - 76, ink, acc, flip ? "right" : "left", p.onAccent);
    return;
  }
  // cframe: тонкая акцентная рамка, заголовок сверху, фигура по центру, акцентная черта «пола».
  ctx.strokeStyle = acc; ctx.lineWidth = 6; ctx.strokeRect(30, 30, W - 60, H - 60);
  const st = wideStack(ctx, a, f, { maxW: W - 190, maxH: 330, ink, accent: acc, maxLines: 3, inlineNum: true });
  const top = 86, fy = top + st.h + 36, floor = H - (hasCta ? 150 : 90);
  const gcut = cutRect(a, { x: 120, y: fy, w: W - 240, h: floor - fy }, 0.5, false, W * 0.44);
  if (gcut) drawCut(ctx, gcut); else photo(ctx, a, 0, { x: 150, y: fy, w: W - 300, h: floor - fy }, "rect", 0);
  ctx.fillStyle = acc; ctx.fillRect(120, floor, W - 240, 8);
  st.draw(95, W - 190, top, "center");
  void seed; void img;
  if (hasCta) smallCta(ctx, a, f, 110, W - 220, H - 76, ink, acc, "center", p.onAccent);
};
LAYOUTS.white = drawWhite;
/* ---------- mod: пачка «2027» — наклейки, ленты, градиент, узорные рамки, бенто-коллажи, доски (2026-12-18) ---------- */

type ModPat = "solid" | "grid" | "dots" | "checker" | "plaid" | "stripes" | "aura" | "paper" | "terrazzo" | "scallop" | "linen";

/** Фон-узор: клетка-миллиметровка, горох, шахматка, шотландка (Plaidstruck 2027), полосы, цветные пятна, бумага. */
function modPattern(ctx: Ctx2D, pat: ModPat, b: Box, c1: string, c2: string, c3: string, seed: number) {
  const r = rnd(seed + 5);
  ctx.save(); ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
  ctx.fillStyle = c1; ctx.fillRect(b.x, b.y, b.w, b.h);
  if (pat === "grid") {
    ctx.strokeStyle = rgba(c2, 0.3); ctx.lineWidth = 2;
    for (let x = b.x + 25; x < b.x + b.w; x += 50) { ctx.beginPath(); ctx.moveTo(x, b.y); ctx.lineTo(x, b.y + b.h); ctx.stroke(); }
    for (let y = b.y + 25; y < b.y + b.h; y += 50) { ctx.beginPath(); ctx.moveTo(b.x, y); ctx.lineTo(b.x + b.w, y); ctx.stroke(); }
  } else if (pat === "dots") {
    ctx.fillStyle = rgba(c2, 0.55);
    for (let j = 0, y = b.y + 30; y < b.y + b.h; y += 58, j++) for (let x = b.x + 30 + (j % 2) * 29; x < b.x + b.w; x += 58) { ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); }
  } else if (pat === "checker") {
    const q = 125; ctx.fillStyle = c2;
    for (let j = 0; j * q < b.h; j++) for (let i = 0; i * q < b.w; i++) if ((i + j) % 2) ctx.fillRect(b.x + i * q, b.y + j * q, q, q);
  } else if (pat === "plaid") {
    const step = 250;
    for (let x = b.x - 60; x < b.x + b.w; x += step) { ctx.fillStyle = rgba(c2, 0.45); ctx.fillRect(x, b.y, 100, b.h); ctx.fillStyle = rgba(c3, 0.9); ctx.fillRect(x + 150, b.y, 10, b.h); ctx.fillStyle = "rgba(255,255,255,.5)"; ctx.fillRect(x + 198, b.y, 5, b.h); }
    for (let y = b.y - 60; y < b.y + b.h; y += step) { ctx.fillStyle = rgba(c2, 0.45); ctx.fillRect(b.x, y, b.w, 100); ctx.fillStyle = rgba(c3, 0.9); ctx.fillRect(b.x, y + 150, b.w, 10); ctx.fillStyle = "rgba(255,255,255,.5)"; ctx.fillRect(b.x, y + 198, b.w, 5); }
  } else if (pat === "stripes") {
    ctx.fillStyle = c2; for (let x = b.x; x < b.x + b.w; x += 100) ctx.fillRect(x, b.y, 50, b.h);
  } else if (pat === "aura") {
    const blob = (cx: number, cy: number, rad: number, col: string) => { const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad); g.addColorStop(0, rgba(col, 0.95)); g.addColorStop(1, rgba(col, 0)); ctx.fillStyle = g; ctx.fillRect(b.x, b.y, b.w, b.h); };
    blob(b.x + b.w * (0.1 + r() * 0.2), b.y + b.h * (0.1 + r() * 0.15), b.w * 0.75, c2);
    blob(b.x + b.w * (0.75 + r() * 0.2), b.y + b.h * (0.45 + r() * 0.15), b.w * 0.8, c3);
    blob(b.x + b.w * (0.15 + r() * 0.2), b.y + b.h * (0.85 + r() * 0.1), b.w * 0.7, mix(c2, c3, 0.5));
  } else if (pat === "terrazzo") {
    // Терраццо: россыпь неровных камешков трёх тонов.
    const cols = [c2, c3, mix(c2, c3, 0.5), mix(c1, "#000000", 0.16)];
    for (let i = 0; i < 230; i++) {
      const cx = b.x + r() * b.w, cy = b.y + r() * b.h, rad = 9 + r() * 20, k = 4 + Math.floor(r() * 3), a0 = r() * Math.PI;
      ctx.fillStyle = rgba(cols[i % cols.length], 0.78); ctx.beginPath();
      for (let j = 0; j < k; j++) { const an = a0 + (j / k) * Math.PI * 2, rr = rad * (0.55 + r() * 0.45); if (j) ctx.lineTo(cx + Math.cos(an) * rr, cy + Math.sin(an) * rr * 0.8); else ctx.moveTo(cx + Math.cos(an) * rr, cy + Math.sin(an) * rr * 0.8); }
      ctx.closePath(); ctx.fill();
    }
  } else if (pat === "scallop") {
    // Плитка «рыбья чешуя»: ряды полукругов со сдвигом.
    const q = 100; ctx.lineWidth = 5; ctx.strokeStyle = rgba(c2, 0.85);
    for (let j = 0, y = b.y - q / 2; y < b.y + b.h + q; y += q / 2, j++) for (let x = b.x - q + (j % 2) * (q / 2); x < b.x + b.w + q; x += q) {
      ctx.beginPath(); ctx.arc(x + q / 2, y, q / 2, 0, Math.PI); ctx.fillStyle = j % 4 === 1 ? rgba(c2, 0.18) : rgba(c1, 0); ctx.fill(); ctx.stroke();
    }
  } else if (pat === "linen") {
    // Льняное полотно: тонкие нити вдоль и поперёк.
    for (let y = b.y; y < b.y + b.h; y += 5) { ctx.fillStyle = `rgba(0,0,0,${0.015 + r() * 0.05})`; ctx.fillRect(b.x, y, b.w, 2); }
    for (let x = b.x; x < b.x + b.w; x += 5) { ctx.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.1})`; ctx.fillRect(x, b.y, 2, b.h); }
  } else if (pat === "paper") {
    for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`; ctx.fillRect(b.x + r() * b.w, b.y + r() * b.h, 2 + r() * 2, 2 + r() * 2); }
  }
  ctx.restore();
}

/** Фото-карточка с белым полем, тенью и кусочком скотча; центр (cx, cy), поворот rot. */
function modCard(ctx: Ctx2D, a: StudioArgs, i: number, cx: number, cy: number, w: number, h: number, rot: number, o: { border?: number; radius?: number; tape?: string; paper?: string } = {}) {
  const bd = o.border ?? 14, rad = o.radius ?? 0;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 10; ctx.fillStyle = o.paper ?? "#FFFFFF"; roundRect(ctx, -w / 2, -h / 2, w, h, rad); ctx.fill(); ctx.restore();
  photo(ctx, a, i, { x: -w / 2 + bd, y: -h / 2 + bd, w: w - 2 * bd, h: h - 2 * bd }, "rect", Math.max(0, rad - bd / 2));
  if (o.tape) { ctx.save(); ctx.translate(0, -h / 2 + 4); ctx.rotate(-0.05); ctx.fillStyle = rgba(o.tape, 0.8); ctx.fillRect(-72, -22, 144, 44); ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fillRect(-72, -22, 144, 10); ctx.restore(); }
  ctx.restore();
}

/** Вырезанная фигура как наклейка: белая кайма по контуру и мягкая тень. */
function drawCutSticker(ctx: Ctx2D, g: NonNullable<ReturnType<typeof cutRect>>, color = "#FFFFFF", t = 12) {
  const put = () => ctx.drawImage(g.c as unknown as CanvasImageSource, g.sx, g.sy, g.sw, g.sh, g.dx, g.dy, g.dw, g.dh);
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.34)"; ctx.shadowBlur = 36; ctx.shadowOffsetX = -8; ctx.shadowOffsetY = 16; put(); ctx.restore();
  ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = 0;
  for (let k = 0; k < 24; k++) { ctx.shadowOffsetX = Math.cos((k * Math.PI) / 12) * t; ctx.shadowOffsetY = Math.sin((k * Math.PI) / 12) * t; put(); }
  ctx.restore();
  put();
}

/** Наклейка-звезда с числом идей. */
function modBurst(ctx: Ctx2D, f: Required<StudioSpec["fonts"]>, weight: number, cx: number, cy: number, rad: number, fill: string, num: string, rot = -0.14) {
  const ink = inkOn(fill), n = 14;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 22; ctx.shadowOffsetY = 8; ctx.fillStyle = fill; ctx.beginPath();
  for (let i = 0; i < n * 2; i++) { const rr = i % 2 ? rad * 0.86 : rad, an = (i * Math.PI) / n; if (i) ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); else ctx.moveTo(rr, 0); }
  ctx.closePath(); ctx.fill(); ctx.restore();
  let size = rad * 0.92; setFont(ctx, f.title, weight, size);
  while (size > 30 && ctx.measureText(num).width > rad * 1.25) { size -= 4; setFont(ctx, f.title, weight, size); }
  const m = ctx.measureText(num), asc = m.actualBoundingBoxAscent || size * 0.72;
  ctx.fillStyle = ink; ctx.fillText(num, -m.width / 2, -rad * 0.2 + asc / 2 + rad * 0.04);
  RS.numBadge = true;
  const iw = ideasWord(RS.lang, Number(num) || 0), tr = rad * 0.03; let is = rad * 0.2; setFont(ctx, f.sans, 800, is);
  while (is > rad * 0.13 && trackedWidth(ctx, iw, tr) > rad * 1.3) { is -= 1; setFont(ctx, f.sans, 800, is); }
  const tw = trackedWidth(ctx, iw, tr); drawTracked(ctx, iw, -tw / 2 + tr / 2, rad * 0.52, tr);
  ctx.restore();
}

const drawMod: Draw = (ctx, a0, f) => {
  const a: StudioArgs = a0.studio.big ? a0 : { ...a0, studio: { ...a0.studio, big: { mode: "full" } } };
  const s = a.studio, p = a.palette, m = s.mod ?? { kind: "sticker" as const }, seed = a.seed || 0, R = rnd(seed + 91);
  const acc = p.accent, acc2 = p.accent2 ?? mix(p.accent, p.fg, 0.4), upper = s.title.case === "upper", full: Box = { x: 0, y: 0, w: W, h: H };
  const hasCta = !!(a.text.cta || "").trim() && !edgeMode(a);
  const noNum = (x: StudioArgs): StudioArgs => ({ ...x, studio: { ...x.studio, big: { ...x.studio.big!, numberHero: false, inlineNumber: false } } });
  const cap = a.captions?.tags ?? [];
  const lines = (max = 3) => bigLines({ ...a, studio: { ...s, big: { ...s.big!, numberHero: false, inlineNumber: true } } }, upper, max);
  const fit = (ls: BigLine[], maxW: number, maxH: number, lead: number) => {
    let size = s.title.max; const wOf = (z: number) => { setFont(ctx, f.title, s.title.weight, z); return Math.max(...ls.map((l) => ctx.measureText(l.text).width)); };
    while (size > 44 && (wOf(size) > maxW || ls.length * size * lead > maxH)) size -= 4;
    return size;
  };
  /** Фото на весь пин; место под текст — по свободному полю и точке внимания фото. */
  const bleed = () => {
    const img = a.photos[0], subj = a.subjects?.[0] ?? null;
    const crop = coverBy(img, full, subj, 0.5, 0.8); drawCrop(ctx, img, crop, full);
    const on = crop.on, fyN = subj ? ((subj as unknown as { fy?: number }).fy ?? subj.y0 + (subj.y1 - subj.y0) * 0.2) : 0.3;
    const focusY = clamp(((fyN * img.height - crop.sy) / crop.sh) * H, 0, H);
    const topFree = on ? Math.max(0, on.y) : H * 0.15, botFree = on ? Math.max(0, H - on.y - on.h) : H * 0.15;
    const pos: "top" | "bottom" = m.pos === "top" || m.pos === "bottom" ? m.pos : topFree >= 300 && topFree >= botFree ? "top" : botFree >= 300 ? "bottom" : focusY < H * 0.5 ? "bottom" : "top";
    return { pos, pc: photoColor(img, subj) ?? acc };
  };
  const shadeAt = (pos: "top" | "bottom", h: number, alpha: number, col = "#000000") => {
    const y0 = pos === "top" ? h : H - h, y1 = pos === "top" ? 0 : H, gr = ctx.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, rgba(col, 0)); gr.addColorStop(1, rgba(col, alpha)); ctx.fillStyle = gr; ctx.fillRect(0, Math.min(y0, y1), W, h);
  };
  const ctaOnPhoto = (baseline = H - 54) => { if (!hasCta) return; shadeAt("bottom", 210, 0.45); smallCta(ctx, a, f, 60, W - 120, baseline, "#FFFFFF", acc, "center", p.onAccent); };
  const plate = (b: Box, fill: string, rot = 0, rad = 22) => {
    ctx.save(); ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(rot); ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8; ctx.fillStyle = fill; roundRect(ctx, -b.w / 2, -b.h / 2, b.w, b.h, rad); ctx.fill(); ctx.restore();
  };
  const isHot = (l: BigLine) => l.kind === "year" || l.kind === "num";

  if (m.kind === "sticker") {
    // Крупные буквы-наклейки с толстой каймой у свободного края фото.
    const { pos } = bleed();
    const ls = lines(3), lead = s.title.leading ?? 1.04, size = fit(ls, W - 170, 560, lead), lh = size * lead, total = ls.length * lh;
    const top = pos === "top" ? 80 : H - total - (hasCta ? 176 : 96);
    shadeAt(pos, total + 360, 0.34);
    if (pos === "top") ctaOnPhoto(); else if (hasCta) { smallCta(ctx, a, f, 60, W - 120, H - 54, "#FFFFFF", acc, "center", p.onAccent); }
    ctx.save(); ctx.translate(W / 2, top + total / 2); ctx.rotate(m.flip ? 0.04 : -0.04);
    const base = (i: number) => -total / 2 + i * lh + size * 0.86, xOf = (l: BigLine) => { setFont(ctx, f.title, s.title.weight, size); return -ctx.measureText(l.text).width / 2; };
    ctx.lineJoin = "round";
    const edge = m.inv ? p.fg : "#FFFFFF", ink = m.inv ? "#FFFFFF" : p.fg, hot = m.inv ? fitContrast(mix(acc, "#FFFFFF", 0.25), p.fg, 3) : acc;
    ls.forEach((l, i) => { const x = xOf(l); ctx.save(); ctx.shadowColor = "rgba(0,0,0,.32)"; ctx.shadowBlur = 20; ctx.shadowOffsetY = 10; ctx.strokeStyle = edge; ctx.lineWidth = size * 0.3; ctx.strokeText(l.text, x, base(i)); ctx.restore(); });
    ls.forEach((l, i) => { const x = xOf(l); ctx.strokeStyle = edge; ctx.lineWidth = size * 0.3; ctx.strokeText(l.text, x, base(i)); });
    ls.forEach((l, i) => { ctx.fillStyle = isHot(l) ? hot : ink; ctx.fillText(l.text, xOf(l), base(i)); });
    ctx.restore();
    return;
  }

  if (m.kind === "tape") {
    // Строки заголовка на бумажных лентах с зубчатым краем, чуть вразнобой.
    const { pos } = bleed(), left = m.align === "left";
    const ls = lines(3), size = fit(ls, W - 230, 470, 1.42), bh = size * 1.42, gap = -6, total = ls.length * bh + (ls.length - 1) * gap;
    let y = pos === "top" ? 74 : H - total - (hasCta ? 170 : 90);
    ctaOnPhoto();
    ls.forEach((l, i) => {
      setFont(ctx, f.title, s.title.weight, size);
      const tw = ctx.measureText(l.text).width, bw = tw + size * 0.95, hot = isHot(l) || (m.inv ? i % 2 === 0 : false);
      const fill = hot ? acc : p.bg, ink = hot ? p.onAccent : p.fg, x = left ? 46 + (i % 2) * 30 : (W - bw) / 2 + (i % 2 ? 16 : -16), rot = (i % 2 ? 1 : -1) * (0.016 + R() * 0.014);
      ctx.save(); ctx.translate(x + bw / 2, y + bh / 2); ctx.rotate(rot);
      ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8; ctx.fillStyle = fill; ctx.beginPath();
      const n = Math.max(4, Math.round(bh / 16)), st = bh / n; ctx.moveTo(-bw / 2, -bh / 2); ctx.lineTo(bw / 2, -bh / 2);
      for (let k = 1; k <= n; k++) { ctx.lineTo(bw / 2 - (k % 2 ? 11 : 0), -bh / 2 + (k - 0.5) * st); ctx.lineTo(bw / 2, -bh / 2 + k * st); }
      ctx.lineTo(-bw / 2, bh / 2);
      for (let k = 1; k <= n; k++) { ctx.lineTo(-bw / 2 + (k % 2 ? 11 : 0), bh / 2 - (k - 0.5) * st); ctx.lineTo(-bw / 2, bh / 2 - k * st); }
      ctx.closePath(); ctx.fill(); ctx.shadowColor = "rgba(0,0,0,0)";
      setFont(ctx, f.title, s.title.weight, size); ctx.fillStyle = ink; ctx.fillText(l.text, -tw / 2, size * 0.35);
      ctx.restore();
      y += bh + gap;
    });
    return;
  }

  if (m.kind === "aura") {
    // Яркое цветное свечение у края фото, заголовок по нему.
    const { pos } = bleed(), ink = inkOn(p.bg), hi = fitContrast(mix(acc2, "#FFFFFF", 0.5), p.bg, 3);
    const st = wideStack(ctx, a, f, { maxW: W - 120, maxH: 430, ink, accent: hi, maxLines: 3, inlineNum: true });
    const zone = st.h + (hasCta ? 230 : 150), bottom = pos === "bottom";
    const edge = bottom ? H - zone : zone, far = bottom ? edge - 300 : edge + 300, gr = ctx.createLinearGradient(0, far, 0, edge);
    gr.addColorStop(0, rgba(p.bg, 0)); gr.addColorStop(0.3, rgba(p.bg, 0.1)); gr.addColorStop(0.65, rgba(p.bg, 0.55)); gr.addColorStop(1, rgba(p.bg, 0.97)); ctx.fillStyle = gr; ctx.fillRect(0, Math.min(far, edge), W, 300);
    ctx.fillStyle = rgba(p.bg, 0.97); ctx.fillRect(0, bottom ? edge : 0, W, zone);
    const blob = (cx: number, cy: number, rad: number, col: string) => { const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad); g.addColorStop(0, rgba(col, 0.92)); g.addColorStop(1, rgba(col, 0)); ctx.fillStyle = g; ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2); };
    const yb = (t: number) => (bottom ? H - zone * t : zone * t);
    blob(W * (m.flip ? 0.88 : 0.12), yb(0.1), zone * 0.95, acc); blob(W * (m.flip ? 0.1 : 0.92), yb(0.62), zone * 0.8, acc2);
    st.draw(60, W - 120, bottom ? H - (hasCta ? 150 : 76) - st.h : 70, "center");
    if (hasCta) { if (bottom) smallCta(ctx, a, f, 60, W - 120, H - 54, ink, p.fg, "center", inkOn(p.fg)); else ctaOnPhoto(); }
    return;
  }

  if (m.kind === "frame") {
    // Узорная рамка (шотландка, шахматка, клетка, горох, полосы), фото в окне и карточка с заголовком.
    modPattern(ctx, m.pat ?? "plaid", full, p.bg, acc2, acc, seed);
    const ins = 46; photo(ctx, a, 0, { x: ins, y: ins, w: W - 2 * ins, h: H - 2 * ins }, "rect", s.radius ?? 26);
    const st = wideStack(ctx, a, f, { maxW: W - 250, maxH: 330, ink: p.fg, accent: fitContrast(acc, p.soft, 3), maxLines: 3, inlineNum: true });
    const lh = st.h + 74 + (hasCta ? 66 : 0), top = m.pos === "top", b: Box = { x: 80, y: top ? 80 : H - 80 - lh, w: W - 160, h: lh };
    plate(b, p.soft, 0, s.radius ?? 26);
    ctx.strokeStyle = p.fg; ctx.lineWidth = 3; roundRect(ctx, b.x + 10, b.y + 10, b.w - 20, b.h - 20, Math.max(0, (s.radius ?? 26) - 8)); ctx.stroke();
    st.draw(b.x + 45, b.w - 90, b.y + 38, "center");
    if (hasCta) smallCta(ctx, a, f, b.x + 40, b.w - 80, b.y + lh - 34, p.fg, acc, "center", p.onAccent);
    return;
  }

  if (m.kind === "ticker") {
    // Цветной блок с заголовком и косая «бегущая строка» по его кромке.
    bleed();
    const top = m.pos === "top", st = wideStack(ctx, a, f, { maxW: W - 110, maxH: 360, ink: p.fg, accent: fitContrast(acc, p.bg, 3), maxLines: 3, inlineNum: true });
    const bh = st.h + 96 + (hasCta && !top ? 76 : 0), by = top ? 0 : H - bh;
    ctx.fillStyle = p.bg; ctx.fillRect(0, by, W, bh);
    st.draw(55, W - 110, top ? 44 : by + 70, "center");
    if (hasCta) { if (top) ctaOnPhoto(); else smallCta(ctx, a, f, 60, W - 120, H - 48, p.fg, acc, "center", p.onAccent); }
    const year = (a.text.kicker || a.text.title).match(/\b20\d\d\b/)?.[0] ?? "", words = (cap.length ? cap : ["New Ideas", "Inspo", "Top Picks"]).map((x) => x.toLocaleUpperCase());
    const parts: string[] = []; words.forEach((w) => { parts.push(w); if (year) parts.push(year); });
    const sh = 66, cy = top ? bh : by;
    ctx.save(); ctx.translate(W / 2, cy); ctx.rotate(m.flip ? 0.03 : -0.03); ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6; ctx.fillStyle = acc; ctx.fillRect(-W, -sh / 2, W * 2, sh); ctx.shadowColor = "rgba(0,0,0,0)";
    setFont(ctx, f.sans, 800, 30); ctx.fillStyle = p.onAccent;
    let x = -W / 2 - 60 - (seed % 7) * 20, k = 0;
    while (x < W / 2 + 60) { const t = parts[k % parts.length], tw = trackedWidth(ctx, t, 4); drawTracked(ctx, t, x, 11, 4); x += tw + 26; ctx.beginPath(); ctx.arc(x, 0, 6, 0, Math.PI * 2); ctx.fill(); x += 30; k++; }
    ctx.restore();
    return;
  }

  if (m.kind === "corner") {
    // Цветная карточка от нижнего угла и наклейка-звезда с числом идей.
    bleed();
    const flip = !!m.flip, cw = 760, num = a.ideaCount ? numText(a) : "";
    const st = wideStack(ctx, num ? noNum(a) : a, f, { maxW: cw - 110, maxH: 400, ink: p.fg, accent: fitContrast(acc, p.bg, 3), maxLines: 4, inlineNum: true });
    const ch = st.h + 104 + (hasCta ? 70 : 0), x0 = flip ? W - cw : 0, y0 = H - ch, rr = 70;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = -4; ctx.fillStyle = p.bg; ctx.beginPath();
    if (flip) { ctx.moveTo(x0 + rr, y0); ctx.lineTo(W, y0); ctx.lineTo(W, H); ctx.lineTo(x0, H); ctx.lineTo(x0, y0 + rr); ctx.quadraticCurveTo(x0, y0, x0 + rr, y0); }
    else { ctx.moveTo(0, y0); ctx.lineTo(cw - rr, y0); ctx.quadraticCurveTo(cw, y0, cw, y0 + rr); ctx.lineTo(cw, H); ctx.lineTo(0, H); }
    ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.fillStyle = acc; ctx.fillRect(flip ? W - 16 : 0, y0, 16, ch);
    st.draw(x0 + (flip ? 50 : 60), cw - 110, y0 + 50, flip ? "right" : "left");
    if (hasCta) smallCta(ctx, a, f, x0 + (flip ? 50 : 60), cw - 110, H - 50, p.fg, acc, flip ? "right" : "left", p.onAccent);
    if (num) modBurst(ctx, f, s.title.weight, flip ? x0 + 10 : cw - 10, y0 - 88, 118, acc, num, flip ? 0.14 : -0.14);
    return;
  }

  if (m.kind === "bento") {
    // Бенто-сетка: скруглённые плитки с фото и цветная плитка с заголовком.
    const n = m.n ?? 4, mg = 34, g = s.gutter ?? 16, r = s.radius ?? 34, pos = m.pos === "mid" || m.pos === "bottom" ? m.pos : "top";
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    const hi = ratio(acc2, acc) >= 2.6 ? acc2 : p.onAccent;
    const st = wideStack(ctx, a, f, { maxW: W - 2 * mg - 90, maxH: n === 6 ? 250 : 300, ink: p.onAccent, accent: hi, maxLines: 3, inlineNum: true });
    const th = st.h + 76 + (hasCta ? 62 : 0), iw = W - 2 * mg, rem = H - 2 * mg - th - g;
    const ty = pos === "top" ? mg : pos === "bottom" ? H - mg - th : mg + (rem - g) / 2 + g;
    const tile = (i: number, x: number, y: number, w: number, h: number) => photo(ctx, a, i, { x, y, w, h }, "rect", r);
    if (pos === "mid") {
      const cols = n === 6 ? 3 : n === 3 ? 2 : n / 2, rh = (rem - g) / 2, cw = (iw - (cols - 1) * g) / cols;
      if (n === 3) { tile(0, mg, mg, iw, rh); tile(1, mg, ty + th + g, cw, rh); tile(2, mg + cw + g, ty + th + g, cw, rh); }
      else for (let i = 0; i < n; i++) tile(i, mg + (i % cols) * (cw + g), i < cols ? mg : ty + th + g, cw, rh);
    } else {
      const y0 = pos === "top" ? mg + th + g : mg;
      if (n === 2) { const cw = (iw - g) / 2; tile(0, mg, y0, cw, rem); tile(1, mg + cw + g, y0, cw, rem); }
      else if (n === 3) { const lw = Math.round(iw * 0.57), rw = iw - lw - g, hh = (rem - g) / 2; tile(0, m.flip ? mg + rw + g : mg, y0, lw, rem); tile(1, m.flip ? mg : mg + lw + g, y0, rw, hh); tile(2, m.flip ? mg : mg + lw + g, y0 + hh + g, rw, hh); }
      else if (n === 6) { const cw = (iw - 2 * g) / 3, h1 = Math.round((rem - g) * 0.56), h2 = rem - g - h1; for (let i = 0; i < 3; i++) { const up = i % 2 === 0 ? h1 : h2; tile(i, mg + i * (cw + g), y0, cw, up); tile(i + 3, mg + i * (cw + g), y0 + up + g, cw, rem - g - up); } }
      else { const cw = (iw - g) / 2, h1 = Math.round((rem - g) * 0.58), h2 = rem - g - h1; tile(0, mg, y0, cw, h1); tile(2, mg, y0 + h1 + g, cw, h2); tile(1, mg + cw + g, y0, cw, h2); tile(3, mg + cw + g, y0 + h2 + g, cw, h1); }
    }
    ctx.fillStyle = acc; roundRect(ctx, mg, ty, iw, th, r); ctx.fill();
    st.draw(mg + 45, iw - 90, ty + 40, "center");
    if (hasCta) smallCta(ctx, a, f, mg + 40, iw - 80, ty + th - 32, p.onAccent, p.fg, "center", inkOn(p.fg));
    return;
  }

  if (m.kind === "gallery") {
    // Галерейная стена: фото в тонких рамах с паспарту на цвете стены, заголовок — «постер» в такой же раме.
    modPattern(ctx, m.pat ?? "solid", full, p.bg, acc2, acc, seed);
    const n = m.n === 3 ? 3 : 4, mg = 50, g = 28, iw = W - 2 * mg, frameCol = m.inv ? "#FFFFFF" : p.fg;
    const st = wideStack(ctx, a, f, { maxW: iw - 150, maxH: 300, ink: p.fg, accent: fitContrast(acc, p.soft, 3), maxLines: 3, inlineNum: true });
    const th = st.h + 96 + (hasCta ? 62 : 0);
    const hang = (b: Box, fill: string) => {
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 22; ctx.shadowOffsetY = 10; ctx.fillStyle = frameCol; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.restore();
      ctx.fillStyle = fill; ctx.fillRect(b.x + 10, b.y + 10, b.w - 20, b.h - 20);
    };
    const frame = (i: number, b: Box) => { hang(b, "#FFFFFF"); photo(ctx, a, i, { x: b.x + 34, y: b.y + 34, w: b.w - 68, h: b.h - 68 }, "rect", 0); };
    let ty = mg;
    if (n === 3) {
      const top = m.pos !== "bottom"; ty = top ? mg : H - mg - th;
      const zy = top ? mg + th + g : mg, zh = H - 2 * mg - th - g, lw = Math.round(iw * 0.58), rw = iw - lw - g, hh = (zh - g) / 2, lx = m.flip ? mg + rw + g : mg, rx = m.flip ? mg : mg + lw + g;
      frame(0, { x: lx, y: zy, w: lw, h: zh }); frame(1, { x: rx, y: zy, w: rw, h: hh }); frame(2, { x: rx, y: zy + hh + g, w: rw, h: hh });
    } else {
      const rem = H - 2 * mg - th - 2 * g, h1 = Math.round(rem * 0.5), h2 = rem - h1, wa = Math.round((iw - g) * 0.56), wb = iw - g - wa, inset = 64; ty = mg + h1 + g;
      const xa = m.flip ? mg + wb + g : mg, xb = m.flip ? mg : mg + wa + g;
      frame(0, { x: xa, y: mg, w: wa, h: h1 }); frame(1, { x: xb, y: mg + inset, w: wb, h: h1 - inset });
      frame(2, { x: xb === mg ? mg + wa + g : mg, y: ty + th + g, w: wb, h: h2 - inset }); frame(3, { x: xb === mg ? mg : mg + wb + g, y: ty + th + g, w: wa, h: h2 });
    }
    hang({ x: mg, y: ty, w: iw, h: th }, p.soft);
    st.draw(mg + 75, iw - 150, ty + 48, "center");
    if (hasCta) smallCta(ctx, a, f, mg + 60, iw - 120, ty + th - 38, p.fg, acc, "center", p.onAccent);
    return;
  }

  if (m.kind === "chip" || m.kind === "mood") {
    // Образцы краски: цвета берём с первого фото; если фото почти без цвета — добираем цветами палитры.
    const got = swatchColors(a.photos[0], a.subjects?.[0], 5), cols = [...got, ...[acc, acc2, mix(acc, p.bg, 0.5), mix(acc2, p.fg, 0.3), p.bg].filter((c) => !got.includes(c))];
    if (m.kind === "chip") {
      // Карточка-выкраска по фото: сверху полоса цветов комнаты, ниже заголовок.
      const { pos } = bleed(), cw = W - 130, sh = 124, k = 5;
      const st = wideStack(ctx, a, f, { maxW: cw - 110, maxH: 330, ink: p.fg, accent: fitContrast(acc, p.soft, 3), maxLines: 3, inlineNum: true });
      const chh = sh + st.h + 88 + (hasCta ? 64 : 0), x0 = (W - cw) / 2, y0 = pos === "top" ? 64 : H - 64 - chh;
      ctx.save(); ctx.translate(W / 2, y0 + chh / 2); ctx.rotate(m.flip ? 0.014 : -0.014); ctx.translate(-W / 2, -(y0 + chh / 2));
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.32)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12; ctx.fillStyle = p.soft; roundRect(ctx, x0, y0, cw, chh, 18); ctx.fill(); ctx.restore();
      ctx.save(); roundRect(ctx, x0, y0, cw, chh, 18); ctx.clip();
      for (let i = 0; i < k; i++) { ctx.fillStyle = cols[i % cols.length]; ctx.fillRect(x0 + (cw / k) * i, y0, cw / k + 1, sh); }
      ctx.restore();
      st.draw(x0 + 55, cw - 110, y0 + sh + 42, "center");
      if (hasCta) smallCta(ctx, a, f, x0 + 50, cw - 100, y0 + chh - 34, p.fg, acc, "center", p.onAccent);
      ctx.restore();
      return;
    }
    // Мудборд: большая карточка, две поменьше, ряд выкрасок и заголовок на бумажной бирке.
    modPattern(ctx, m.pat ?? "linen", full, p.bg, acc2, acc, seed);
    const st = wideStack(ctx, a, f, { maxW: W - 250, maxH: 290, ink: p.fg, accent: fitContrast(acc, p.soft, 3), maxLines: 3, inlineNum: true });
    const lh = st.h + 70 + (hasCta ? 62 : 0), lw = W - 130, top = m.pos !== "bottom", ly = top ? 50 : H - 50 - lh, zy = top ? ly + lh + 34 : 50, zh = H - lh - 134, flip = !!m.flip;
    const bx = flip ? W * 0.64 : W * 0.36, sx = flip ? W * 0.22 : W * 0.78;
    modCard(ctx, a, 1, sx, zy + zh * 0.25, W * 0.4, zh * 0.47, flip ? -0.04 : 0.04, { tape: acc2 });
    modCard(ctx, a, 2, sx, zy + zh * 0.75, W * 0.4, zh * 0.45, flip ? 0.03 : -0.03, { tape: acc });
    modCard(ctx, a, 0, bx, zy + zh * 0.45, W * 0.6, zh * 0.84, flip ? 0.022 : -0.022, { tape: acc, border: 16 });
    const cwid = 132, chh = 150, cx0 = flip ? W * 0.36 : 54, cy = zy + zh - chh * 0.5 + 6;
    for (let i = 0; i < 4; i++) {
      ctx.save(); ctx.translate(cx0 + cwid / 2 + i * (cwid + 8), cy + (i % 2 ? 8 : 0)); ctx.rotate((i % 2 ? 1 : -1) * (0.03 + R() * 0.04));
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6; ctx.fillStyle = "#FFFFFF"; ctx.fillRect(-cwid / 2, -chh / 2, cwid, chh); ctx.restore();
      ctx.fillStyle = cols[i % cols.length]; ctx.fillRect(-cwid / 2 + 8, -chh / 2 + 8, cwid - 16, chh - 50);
      ctx.restore();
    }
    const b: Box = { x: (W - lw) / 2, y: ly, w: lw, h: lh };
    plate(b, p.soft, flip ? 0.012 : -0.012, 10);
    ctx.fillStyle = rgba(acc, 0.82); ctx.save(); ctx.translate(b.x + 60, b.y + 2); ctx.rotate(-0.5); ctx.fillRect(-60, -20, 120, 40); ctx.restore(); ctx.save(); ctx.translate(b.x + b.w - 60, b.y + 2); ctx.rotate(0.5); ctx.fillRect(-60, -20, 120, 40); ctx.restore();
    st.draw(b.x + 60, b.w - 120, b.y + 38, "center");
    if (hasCta) smallCta(ctx, a, f, b.x + 40, b.w - 80, b.y + lh - 30, p.fg, acc, "center", p.onAccent);
    return;
  }

  if (m.kind === "triptych" || m.kind === "pane") {
    // Одно фото за «ширмой» из трёх створок (triptych) или за оконным переплётом (pane); заголовок на поле пина.
    modPattern(ctx, m.pat ?? "solid", full, p.bg, acc2, acc, seed);
    const st = wideStack(ctx, a, f, { maxW: W - 190, maxH: 320, ink: p.fg, accent: fitContrast(acc, p.bg, 3), maxLines: 3, inlineNum: true });
    const th = st.h + 56 + (hasCta ? 66 : 0), top = m.pos === "top", mg = 50, ty = top ? 54 : H - 50 - th, zy = top ? ty + th + 34 : 50, zh = H - th - 140;
    const box: Box = { x: mg, y: zy, w: W - 2 * mg, h: zh };
    if (m.kind === "triptych") {
      const g = 22, pw = (box.w - 2 * g) / 3, drop = 46;
      for (let i = 0; i < 3; i++) {
        const b: Box = { x: box.x + i * (pw + g), y: box.y + (i === 1 ? 0 : drop), w: pw, h: box.h - (i === 1 ? 0 : drop) - (i === 1 ? drop : 0) };
        ctx.save(); ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 22; ctx.shadowOffsetY = 10; ctx.fillStyle = p.fg; roundRect(ctx, b.x, b.y, b.w, b.h, 36); ctx.fill(); ctx.restore();
        ctx.save(); roundRect(ctx, b.x, b.y, b.w, b.h, 36); ctx.clip(); photo(ctx, a, 0, box, "rect", 0); ctx.restore();
      }
    } else {
      const frameCol = m.inv ? "#FFFFFF" : p.fg, fr = 20, bar = 14, sill = 28;
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 10; ctx.fillStyle = frameCol; ctx.fillRect(box.x, box.y, box.w, box.h - sill); ctx.restore();
      const inner: Box = { x: box.x + fr, y: box.y + fr, w: box.w - 2 * fr, h: box.h - sill - 2 * fr };
      photo(ctx, a, 0, inner, "rect", 0);
      ctx.fillStyle = frameCol; ctx.fillRect(inner.x + inner.w / 2 - bar / 2, inner.y, bar, inner.h);
      for (let k = 1; k < 3; k++) ctx.fillRect(inner.x, inner.y + (inner.h / 3) * k - bar / 2, inner.w, bar);
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 14; ctx.shadowOffsetY = 6; ctx.fillRect(box.x - 22, box.y + box.h - sill, box.w + 44, sill); ctx.restore();
    }
    st.draw(95, W - 190, ty + 26, "center");
    if (hasCta) smallCta(ctx, a, f, 90, W - 180, ty + th - 22, p.fg, acc, "center", p.onAccent);
    return;
  }

  if (m.kind === "tag") {
    // Бирка на шнурке поверх фото (Room Service 2027): заголовок на бумажном ярлыке со срезанными углами.
    const { pos } = bleed(), tw = 660, label = (a.captions?.label ?? "").trim();
    const st = wideStack(ctx, a, f, { maxW: tw - 130, maxH: 360, ink: p.fg, accent: fitContrast(acc, p.bg, 3), maxLines: 4, inlineNum: true });
    const hgt = 150 + (label ? 44 : 0) + st.h + 60 + (hasCta ? 66 : 0), y0 = pos === "top" ? 120 : H - 80 - hgt, x0 = (W - tw) / 2, cut = 74;
    shadeAt(pos, hgt + 260, 0.22);
    ctx.save(); ctx.translate(W / 2, y0 + hgt / 2); ctx.rotate(m.flip ? 0.03 : -0.03); ctx.translate(-W / 2, -(y0 + hgt / 2));
    const shape = () => { ctx.beginPath(); ctx.moveTo(x0 + cut, y0); ctx.lineTo(x0 + tw - cut, y0); ctx.lineTo(x0 + tw, y0 + cut); ctx.lineTo(x0 + tw, y0 + hgt); ctx.lineTo(x0, y0 + hgt); ctx.lineTo(x0, y0 + cut); ctx.closePath(); };
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.36)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 14; ctx.fillStyle = p.bg; shape(); ctx.fill(); ctx.restore();
    ctx.strokeStyle = rgba(p.fg, 0.55); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x0 + cut + 6, y0 + 18); ctx.lineTo(x0 + tw - cut - 6, y0 + 18); ctx.lineTo(x0 + tw - 18, y0 + cut + 6); ctx.lineTo(x0 + tw - 18, y0 + hgt - 18); ctx.lineTo(x0 + 18, y0 + hgt - 18); ctx.lineTo(x0 + 18, y0 + cut + 6); ctx.closePath(); ctx.stroke();
    // люверс и шнурок
    const hx = W / 2, hy = y0 + 74;
    ctx.strokeStyle = acc; ctx.lineWidth = 7; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(hx - 6, hy); ctx.quadraticCurveTo(hx - 70, y0 - 60, hx - 20, y0 - 150); ctx.stroke(); ctx.beginPath(); ctx.moveTo(hx + 6, hy); ctx.quadraticCurveTo(hx + 80, y0 - 40, hx + 30, y0 - 150); ctx.stroke();
    ctx.fillStyle = acc; ctx.beginPath(); ctx.arc(hx, hy, 30, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = mix(p.fg, "#000000", 0.4); ctx.beginPath(); ctx.arc(hx, hy, 14, 0, Math.PI * 2); ctx.fill();
    let ty = y0 + 138;
    if (label) { const t = label.toLocaleUpperCase(); setFont(ctx, f.sans, 700, 25); const tr = 5, w = trackedWidth(ctx, t, tr); ctx.fillStyle = rgba(p.fg, 0.8); drawTracked(ctx, t, W / 2 - w / 2, ty + 20, tr); ty += 44; }
    st.draw(x0 + 65, tw - 130, ty + 10, "center");
    if (hasCta) smallCta(ctx, a, f, x0 + 60, tw - 120, y0 + hgt - 42, p.fg, acc, "center", p.onAccent);
    ctx.restore();
    return;
  }

  if (m.kind === "stamp") {
    // Конверт авиапочты: косая полосатая кайма, фото — почтовая марка с зубцами, заголовок под ней (Hard Copy 2027).
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(30, 30, W - 60, H - 60); ctx.clip("evenodd");
    ctx.translate(W / 2, H / 2); ctx.rotate(-Math.PI / 4);
    for (let x = -1400, i = 0; x < 1400; x += 44, i++) { ctx.fillStyle = i % 3 === 0 ? acc : i % 3 === 1 ? p.bg : acc2; ctx.fillRect(x, -1400, 44, 2800); }
    ctx.restore();
    const num = a.ideaCount ? numText(a) : "";
    const st = wideStack(ctx, num ? noNum(a) : a, f, { maxW: W - 220, maxH: 320, ink: p.fg, accent: fitContrast(acc, p.bg, 3), maxLines: 3, inlineNum: true });
    const th = st.h + 50 + (hasCta ? 66 : 0), top = m.pos === "top", ty = top ? 84 : H - 80 - th, sy = top ? ty + th + 40 : 84, shh = H - th - 210, sx = 96, sw = W - 2 * sx, paper = "#FFFFFF";
    ctx.save(); ctx.translate(W / 2, sy + shh / 2); ctx.rotate(m.flip ? 0.018 : -0.018); ctx.translate(-W / 2, -(sy + shh / 2));
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10; ctx.fillStyle = paper; ctx.fillRect(sx, sy, sw, shh); ctx.restore();
    ctx.fillStyle = p.bg; const pr = 11, step = 36;
    for (let x = sx + step / 2; x < sx + sw; x += step) { ctx.beginPath(); ctx.arc(x, sy, pr, 0, Math.PI * 2); ctx.arc(x, sy + shh, pr, 0, Math.PI * 2); ctx.fill(); }
    for (let y = sy + step / 2; y < sy + shh; y += step) { ctx.beginPath(); ctx.arc(sx, y, pr, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(sx + sw, y, pr, 0, Math.PI * 2); ctx.fill(); }
    photo(ctx, a, 0, { x: sx + 34, y: sy + 34, w: sw - 68, h: shh - 68 }, "rect", 0);
    ctx.restore();
    if (num) modBurst(ctx, f, s.title.weight, m.flip ? sx + 40 : sx + sw - 40, top ? sy + shh - 30 : sy + 30, 104, acc, num, m.flip ? 0.12 : -0.12);
    st.draw(110, W - 220, ty + 20, "center");
    if (hasCta) smallCta(ctx, a, f, 100, W - 200, ty + th - 20, p.fg, acc, "center", p.onAccent);
    return;
  }

  if (m.kind === "film") {
    // Плёнка: три кадра на тёмной ленте с перфорацией, заголовок на бумажной бирке (Hard Copy 2027).
    modPattern(ctx, m.pat ?? "paper", full, p.bg, acc2, acc, seed);
    const st = wideStack(ctx, a, f, { maxW: W - 250, maxH: 290, ink: p.fg, accent: fitContrast(acc, p.soft, 3), maxLines: 3, inlineNum: true });
    const lh = st.h + 70 + (hasCta ? 62 : 0), lw = W - 130, top = m.pos === "top", ly = top ? 50 : H - 50 - lh;
    const sw = 690, sx = (W - sw) / 2, side = 70, zy = top ? ly + lh + 10 : 30, zh = H - lh - 90, g = 22, fh = (zh - 2 * g) / 3, film = "#17171A";
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(m.flip ? 0.03 : -0.03); ctx.translate(-W / 2, -H / 2);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12; ctx.fillStyle = film; ctx.fillRect(sx, -80, sw, H + 160); ctx.restore();
    ctx.fillStyle = p.bg; for (let y = -60; y < H + 80; y += 58) { roundRect(ctx, sx + 20, y, 30, 36, 7); ctx.fill(); roundRect(ctx, sx + sw - 50, y, 30, 36, 7); ctx.fill(); }
    for (let i = 0; i < 3; i++) photo(ctx, a, i, { x: sx + side, y: zy + i * (fh + g), w: sw - 2 * side, h: fh }, "rect", 10);
    ctx.restore();
    const b: Box = { x: (W - lw) / 2, y: ly, w: lw, h: lh };
    plate(b, p.soft, m.flip ? -0.012 : 0.012, 10);
    ctx.fillStyle = rgba(acc, 0.82); ctx.save(); ctx.translate(b.x + 60, b.y + 2); ctx.rotate(-0.5); ctx.fillRect(-60, -20, 120, 40); ctx.restore(); ctx.save(); ctx.translate(b.x + b.w - 60, b.y + 2); ctx.rotate(0.5); ctx.fillRect(-60, -20, 120, 40); ctx.restore();
    st.draw(b.x + 60, b.w - 120, b.y + 38, "center");
    if (hasCta) smallCta(ctx, a, f, b.x + 40, b.w - 80, b.y + lh - 30, p.fg, acc, "center", p.onAccent);
    return;
  }

  if (m.kind === "numfill") {
    // Огромная цифра, залитая фото, заголовок и второе фото широкой карточкой.
    modPattern(ctx, m.pat ?? "solid", full, p.bg, acc2, acc, seed);
    const num = a.ideaCount ? numText(a) : "", nh = num ? 480 : 0, mg = 50;
    const st = wideStack(ctx, num ? noNum(a) : a, f, { maxW: W - 170, maxH: 300, ink: p.fg, accent: fitContrast(acc, p.bg, 3), maxLines: 3, inlineNum: true });
    if (num) {
      const host = getHost(), c = host.createCanvas(W, nh), x = c.getContext("2d") as unknown as Ctx2D, img = a.photos[0], nb: Box = { x: 0, y: 0, w: W, h: nh };
      let size = 640; setFont(ctx, f.title, 900, size);
      while (size > 200 && (ctx.measureText(num).width > W - 150 || (ctx.measureText(num).actualBoundingBoxAscent || size * 0.72) > nh - 60)) { size -= 10; setFont(ctx, f.title, 900, size); }
      const mt = ctx.measureText(num), asc = mt.actualBoundingBoxAscent || size * 0.72, tx = (W - mt.width) / 2, base = (nh + asc) / 2;
      ctx.fillStyle = acc; ctx.fillText(num, tx + 12, 40 + base + 12); ctx.strokeStyle = acc; ctx.lineWidth = 12; ctx.lineJoin = "round"; ctx.strokeText(num, tx, 40 + base);
      drawCrop(x, img, coverBy(img, nb, a.subjects?.[0] ?? null, 0.5, 0.5), nb);
      x.globalCompositeOperation = "destination-in"; setFont(x, f.title, 900, size); x.fillStyle = "#000000"; x.fillText(num, tx, base);
      ctx.drawImage((host.snapshot ? host.snapshot(c) : c) as unknown as CanvasImageSource, 0, 40);
    }
    const ty = 40 + nh + (num ? 6 : 30), th = st.h + (hasCta ? 100 : 10), py = ty + th + 24;
    st.draw(85, W - 170, ty, "center");
    if (hasCta) smallCta(ctx, a, f, 90, W - 180, ty + st.h + 74, p.fg, acc, "center", p.onAccent);
    const pb: Box = { x: mg, y: py, w: W - 2 * mg, h: H - py - mg };
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10; ctx.fillStyle = p.fg; roundRect(ctx, pb.x, pb.y, pb.w, pb.h, 34); ctx.fill(); ctx.restore();
    photo(ctx, a, num ? 1 : 0, pb, "rect", 34);
    return;
  }

  if (m.kind === "duo") {
    // Два высоких фото «лесенкой» и заголовок во всю ширину; между фото — наклейка с числом.
    const pat = m.pat ?? "solid"; modPattern(ctx, pat, full, p.bg, acc2, acc, seed);
    const num = a.ideaCount ? numText(a) : "";
    const st = wideStack(ctx, num ? noNum(a) : a, f, { maxW: W - 150, maxH: 330, ink: p.fg, accent: fitContrast(acc, pat === "solid" ? p.bg : p.soft, 3), maxLines: 3, inlineNum: true });
    const th = st.h + 70 + (hasCta ? 66 : 0), top = m.pos === "top", ty = top ? 40 : H - 40 - th;
    const zy = top ? ty + th + 26 : 40, zh = H - th - 106, off = 80, pw = (W - 80 - 24) / 2, phh = zh - off, r = s.radius ?? 30;
    photo(ctx, a, 0, { x: 40, y: m.flip ? zy + off : zy, w: pw, h: phh }, "rect", r); photo(ctx, a, 1, { x: 40 + pw + 24, y: m.flip ? zy : zy + off, w: pw, h: phh }, "rect", r);
    if (pat !== "solid") plate({ x: 40, y: ty, w: W - 80, h: th }, p.soft, 0, r);
    st.draw(75, W - 150, ty + 36, "center");
    if (hasCta) smallCta(ctx, a, f, 80, W - 160, ty + th - 32, p.fg, acc, "center", p.onAccent);
    if (num) modBurst(ctx, f, s.title.weight, W / 2, zy + zh * (m.flip ? 0.2 : 0.8) + (m.flip ? 60 : -60), 104, acc, num);
    return;
  }

  if (m.kind === "board") {
    // Доска: фото-карточки вразнобой на узорном фоне, скотч, заголовок на бумажной бирке.
    modPattern(ctx, m.pat ?? "grid", full, p.bg, acc2, acc, seed);
    const n = m.n ?? 4, pos = m.pos === "top" || m.pos === "bottom" ? m.pos : "mid";
    const st = wideStack(ctx, a, f, { maxW: W - 250, maxH: n === 6 ? 240 : 290, ink: p.fg, accent: fitContrast(acc, p.soft, 3), maxLines: 3, inlineNum: true });
    const lh = st.h + 70 + (hasCta ? 62 : 0), lw = W - 130, rem = H - lh - 110;
    const ly = pos === "top" ? 50 : pos === "bottom" ? H - 50 - lh : 55 + rem / 2;
    const rot = (i: number) => (i % 2 ? 1 : -1) * (0.03 + R() * 0.05), jit = () => (R() - 0.5) * 22, tapeCol = (i: number) => (i % 2 ? acc : acc2);
    const zones: Box[] = pos === "mid" ? [{ x: 30, y: 40, w: W - 60, h: rem / 2 }, { x: 30, y: ly + lh + 16, w: W - 60, h: rem / 2 }] : [{ x: 30, y: pos === "top" ? ly + lh + 20 : 40, w: W - 60, h: rem + 10 }];
    if (n === 3) {
      const z = zones.length === 2 ? { x: 30, y: 40, w: W - 60, h: rem / 2 } : zones[0];
      if (zones.length === 2) { modCard(ctx, a, 0, W / 2, z.y + z.h / 2, z.w * 0.8, z.h * 0.98, rot(0), { tape: tapeCol(0) }); const z2 = zones[1]; modCard(ctx, a, 1, z2.x + z2.w * 0.27, z2.y + z2.h / 2, z2.w * 0.47, z2.h * 0.96, rot(1), { tape: tapeCol(1) }); modCard(ctx, a, 2, z2.x + z2.w * 0.74, z2.y + z2.h / 2, z2.w * 0.47, z2.h * 0.96, rot(2), { tape: tapeCol(2) }); }
      else { modCard(ctx, a, 1, z.x + z.w * 0.76, z.y + z.h * 0.27, z.w * 0.44, z.h * 0.5, rot(1), { tape: tapeCol(1) }); modCard(ctx, a, 2, z.x + z.w * 0.76, z.y + z.h * 0.75, z.w * 0.44, z.h * 0.47, rot(2), { tape: tapeCol(2) }); modCard(ctx, a, 0, z.x + z.w * 0.3, z.y + z.h / 2, z.w * 0.56, z.h * 0.9, rot(0), { tape: tapeCol(0) }); }
    } else {
      const cols = n === 6 ? 3 : 2, perZone = n / zones.length; let i = 0;
      zones.forEach((z) => { const rows = Math.ceil(perZone / cols), cw = z.w / cols, chh = z.h / rows; for (let k = 0; k < perZone; k++, i++) modCard(ctx, a, i, z.x + cw * ((k % cols) + 0.5) + jit(), z.y + chh * (Math.floor(k / cols) + 0.5) + jit() * 0.6, cw * 1.02, chh * 1.0, rot(i), { tape: tapeCol(i), border: n === 6 ? 10 : 14 }); });
    }
    const b: Box = { x: (W - lw) / 2, y: ly, w: lw, h: lh };
    plate(b, p.soft, m.flip ? 0.012 : -0.012, 10);
    ctx.fillStyle = rgba(acc, 0.82); ctx.save(); ctx.translate(b.x + 60, b.y + 2); ctx.rotate(-0.5); ctx.fillRect(-60, -20, 120, 40); ctx.restore(); ctx.save(); ctx.translate(b.x + b.w - 60, b.y + 2); ctx.rotate(0.5); ctx.fillRect(-60, -20, 120, 40); ctx.restore();
    st.draw(b.x + 60, b.w - 120, b.y + 38, "center");
    if (hasCta) smallCta(ctx, a, f, b.x + 40, b.w - 80, b.y + lh - 30, p.fg, acc, "center", p.onAccent);
    return;
  }

  if (m.kind === "cutboard") {
    // Доска с вырезанной фигурой-наклейкой и двумя фото-карточками. Без вырезки — большая карточка.
    modPattern(ctx, m.pat ?? "dots", full, p.bg, acc2, acc, seed);
    const flip = !!m.flip, st = wideStack(ctx, a, f, { maxW: W - 220, maxH: 300, ink: p.fg, accent: fitContrast(acc, p.soft, 3), maxLines: 3, inlineNum: true });
    const lh = st.h + 68, ly = 48, zy = ly + lh + 24, zh = H - zy - 30, colW = W * 0.4, cx = flip ? W - 30 - colW / 2 : 30 + colW / 2;
    modCard(ctx, a, 1, cx + 8, zy + zh * 0.26, colW, zh * 0.47, flip ? 0.05 : -0.05, { tape: acc });
    modCard(ctx, a, 2, cx - 6, zy + zh * 0.74 - (hasCta ? 30 : 0), colW, zh * 0.45, flip ? -0.04 : 0.04, { tape: acc2 });
    const fb: Box = { x: flip ? 10 : W * 0.4, y: zy + 10, w: W * 0.6 - 10, h: H - zy + 20 }, gcut = cutRect(a, fb, 0.5, false, W * 0.46);
    if (gcut) drawCutSticker(ctx, gcut); else modCard(ctx, a, 0, fb.x + fb.w / 2 + (flip ? 14 : -4), zy + zh / 2, fb.w - 60, zh - 40, flip ? 0.025 : -0.025, { tape: acc, border: 16 });
    const b: Box = { x: 60, y: ly, w: W - 120, h: lh }; plate(b, p.soft, flip ? 0.01 : -0.01, 10);
    st.draw(b.x + 50, b.w - 100, b.y + 36, "center");
    if (cap.length) tag(ctx, f.sans, cap[seed % cap.length], flip ? 70 : W - 340, zy + zh * 0.5, 26, acc, { rot: flip ? -0.07 : 0.07, radius: 8 });
    if (hasCta) smallCta(ctx, a, f, cx - colW / 2, colW, H - 48, p.fg, acc, "center", p.onAccent);
    return;
  }

  // cutsticker: фигура-наклейка на узорном фоне под крупным заголовком. Без вырезки — карточка с фото.
  const pat = m.pat ?? "checker"; modPattern(ctx, pat, full, p.bg, acc2, acc, seed);
  const num = a.ideaCount ? numText(a) : "", flip = !!m.flip, quiet = pat === "solid" || pat === "paper" || pat === "aura";
  const st = wideStack(ctx, num ? noNum(a) : a, f, { maxW: W - (quiet ? 110 : 200), maxH: 380, ink: p.fg, accent: fitContrast(acc, quiet ? p.bg : p.soft, 3), maxLines: 3, inlineNum: true });
  const top = quiet ? 64 : 84, fy = top + st.h + (quiet ? 34 : 70), fb: Box = { x: 80, y: fy, w: W - 160, h: H - fy + 24 }, gcut = cutRect(a, fb, flip ? 0.38 : 0.62, false, W * 0.5);
  if (gcut) drawCutSticker(ctx, gcut, "#FFFFFF", 14); else modCard(ctx, a, 0, W / 2, fy + (H - fy - 40) / 2, W - 190, H - fy - 110, flip ? 0.022 : -0.022, { tape: acc, border: 18 });
  if (!quiet) plate({ x: 50, y: top - 36, w: W - 100, h: st.h + 72 }, p.soft, flip ? 0.01 : -0.01, 12);
  st.draw(quiet ? 55 : 100, W - (quiet ? 110 : 200), top, "center");
  if (num) modBurst(ctx, f, s.title.weight, flip ? W - 170 : 170, fy + 210, 112, acc, num, flip ? 0.14 : -0.14);
  if (cap.length >= 2 && gcut) { tag(ctx, f.sans, cap[seed % cap.length], flip ? W - 350 : 60, H - 330, 26, p.fg, { rot: flip ? 0.06 : -0.06, radius: 8 }); }
  if (hasCta) smallCta(ctx, a, f, 110, W - 220, H - 60, p.fg, acc, "center", p.onAccent);
};
LAYOUTS.mod = drawMod;

/* ---------- spr: весенний круг 2027 — «под ИИ-пин», топики, текстовые пины, фото + много текста, коллажи на 4 и 6 фото, новые форматы (2026-12-26) ---------- */

interface SprBox { x: number; y: number; w: number; h: number; size: number; l: number; k: number; gapBefore: number; gapAfter: number; hot: boolean }

/** Набор заголовка строками. just — каждая строка растянута кеглем на всю ширину поля («плакатный» набор);
 *  иначе один кегль на все строки. Цветом выделяется слово (год, число или ключевое). Отдаёт рамку выделенного слова. */
function sprStack(ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>, o: { maxW: number; maxH: number; ink: string; accent: string; just?: boolean; kmin?: number; kmax?: number; cap?: number; num?: boolean; lead?: number }) {
  const s = a.studio, big = s.big ?? { mode: "full" as const }, upper = s.title.case === "upper";
  type Wd = { t: string; kind: "num" | "year" | "word"; w: number };
  const words: Wd[] = titleText(a.text.title, upper ? "upper" : "title").split(" ").filter(Boolean).map((t) => ({ t, kind: /^20\d\d$/.test(t) ? "year" as const : "word" as const, w: 0 }));
  const year = (a.text.kicker || "").match(/\b20\d\d\b/)?.[0];
  if (year && !words.some((w) => w.kind === "year")) words.push({ t: year, kind: "year", w: 0 });
  if (o.num && a.ideaCount) words.unshift({ t: numText(a), kind: "num", w: 0 });
  const norm = (x: string) => x.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const fw = (a.text.focus || "").split(/\s+/).map(norm).filter(Boolean);
  let hot = big.accent === "year" ? words.findIndex((w) => w.kind === "year") : big.accent === "number" ? words.findIndex((w) => w.kind === "num")
    : big.accent === "focus" ? words.findIndex((w) => w.kind === "word" && fw.includes(norm(w.t))) : -1;
  if (hot < 0) hot = words.findIndex((w) => w.kind === "word");
  const isHot = (i: number) => i === hot || (big.accent === "focus" && words[i].kind === "word" && fw.includes(norm(words[i].t)));
  const sq = big.squeeze ?? 1, REF = 100, trk = (z: number) => (s.title.tracking ?? 0) * (z / 100);
  setFont(ctx, f.title, s.title.weight, REF);
  for (const w of words) w.w = trackedWidth(ctx, w.t, trk(REF)) * sq;
  const sp = ctx.measureText(" ").width * sq + trk(REF);
  const asc = (ctx.measureText(upper ? "H0" : "Hd").actualBoundingBoxAscent || 72) / REF;
  const lead = o.lead ?? s.title.leading - 1 + 0.22, n = words.length, cap = o.cap ?? s.title.max * (o.just ? 2.4 : 1.3);
  // Длинный заголовок (9+ слов с числом и годом, обычно не английский): разрешаем на строку больше, иначе средняя строка выходит мелкой.
  const kmax = Math.max(1, Math.min(n, (o.kmax ?? 4) + (n >= 9 ? 1 : 0))), kmin = Math.min(kmax, o.kmin ?? 1);
  const nat = (i0: number, i1: number) => { let w = 0; for (let i = i0; i < i1; i++) w += words[i].w + (i > i0 ? sp : 0); return w; };
  const desc = (i0: number, i1: number) => (!upper && words.slice(i0, i1).some((w) => /[gjpqy]/.test(w.t)) ? 0.2 : 0);
  type Ln = { i0: number; i1: number; size: number; nat: number };
  let best: { score: number; lines: Ln[]; h: number } | null = null;
  // Зазор между строками: не меньше выносных элементов верхней строки (g, p, y), иначе строки слипаются.
  const gapOf = (pv: Ln, l: Ln) => Math.max(Math.min(l.size, pv.size) * asc * lead, pv.size * desc(pv.i0, pv.i1) * 1.3 + Math.min(l.size, pv.size) * 0.04);
  const hOf = (ls: Ln[]) => ls.reduce((t, l, i) => t + l.size * asc + (i === ls.length - 1 ? l.size * desc(l.i0, l.i1) : 0) + (i ? gapOf(ls[i - 1], l) : 0), 0);
  const tryCuts = (cuts: number[]) => {
    const e = [0, ...cuts, n], k = e.length - 1;
    let ls: Ln[] = [];
    for (let l = 0; l < k; l++) ls.push({ i0: e[l], i1: e[l + 1], size: 0, nat: nat(e[l], e[l + 1]) });
    const mxNat = Math.max(...ls.map((l) => l.nat)), even = Math.min(cap, (o.maxW / mxNat) * REF);
    ls = ls.map((l) => ({ ...l, size: o.just ? Math.min(cap, (o.maxW / l.nat) * REF) : even }));
    let h = hOf(ls), fillK = 1;
    if (h > o.maxH) { const q = o.maxH / h; fillK = q; ls = ls.map((l) => ({ ...l, size: l.size * q })); h = o.maxH; }
    const zs = ls.map((l) => l.size), mn = Math.min(...zs), mx = Math.max(...zs);
    // Плакатный набор: больше «краски» — лучше, но строки не должны различаться кеглем слишком сильно.
    const score = o.just ? ls.reduce((t, l) => t + l.size * l.size * l.nat, 0) * (mx / mn > 2.2 ? 0.45 : mx / mn > 1.7 ? 0.75 : 1)
      : mn * (Math.min(...ls.map((l) => l.nat)) / mxNat < 0.45 ? 0.86 : 1) * (1 - (k - 1) * 0.03);
    if (!best || score > best.score) best = { score, lines: ls, h };
  };
  const walk = (start: number, left: number, cuts: number[]) => { if (left === 0) { tryCuts(cuts); return; } for (let i = start; i <= n - left; i++) walk(i + 1, left - 1, [...cuts, i]); };
  for (let k = kmin; k <= kmax; k++) walk(1, k - 1, []);
  const B = best as unknown as { lines: Ln[]; h: number };
  const out = {
    h: B.h, k: B.lines.length, size: Math.max(...B.lines.map((l) => l.size)), width: Math.max(...B.lines.map((l) => (l.nat * l.size) / REF)), hotBox: null as Box | null,
    draw(x: number, w: number, top: number, al: "left" | "center" | "right" = "center", opt: { before?: (b: SprBox) => void; inkOf?: (b: SprBox) => string | undefined; accOf?: (b: SprBox) => string | undefined } = {}) {
      let y = top;
      ctx.save();
      B.lines.forEach((l, li) => {
        const z = l.size, lwp = (l.nat * z) / REF, lx = al === "left" ? x : al === "right" ? x + w - lwp : x + (w - lwp) / 2, A = z * asc;
        const gapB = li ? gapOf(B.lines[li - 1], l) : 0, gapA = li < B.lines.length - 1 ? gapOf(l, B.lines[li + 1]) : 0;
        y += gapB;
        let lineHot = false;
        for (let i = l.i0; i < l.i1; i++) if (isHot(i)) lineHot = true;
        const bx: SprBox = { x: lx, y, w: lwp, h: A, size: z, l: li, k: B.lines.length, gapBefore: gapB, gapAfter: gapA, hot: lineHot };
        opt.before?.(bx);
        setFont(ctx, f.title, s.title.weight, z);
        let cx = lx;
        for (let i = l.i0; i < l.i1; i++) {
          const wp = (words[i].w * z) / REF;
          if (i === hot) out.hotBox = { x: cx, y, w: wp, h: A };
          ctx.fillStyle = isHot(i) ? (opt.accOf?.(bx) ?? o.accent) : (opt.inkOf?.(bx) ?? o.ink);
          if (sq === 1) drawTracked(ctx, words[i].t, cx, y + A, trk(z));
          else { ctx.save(); ctx.translate(cx, y + A); ctx.scale(sq, 1); drawTracked(ctx, words[i].t, 0, 0, trk(z)); ctx.restore(); }
          cx += ((words[i].w + sp) * z) / REF;
        }
        y += A;
      });
      ctx.restore();
    },
  };
  return out;
}

/** Копия холста как источник для drawImage (размытие, стекло, свечение). */
function sprSnap(ctx: Ctx2D): CanvasImageSource {
  const h = getHost(), c = h.createCanvas(W, H), x = c.getContext("2d");
  x.drawImage((ctx as unknown as { canvas: CanvasImageSource }).canvas, 0, 0);
  return (h.snapshot ? h.snapshot(c) : c) as unknown as CanvasImageSource;
}
/** Мягкое свечение фото («глянец» ИИ-картинки): размытая копия поверх в режиме screen. */
function sprBloom(ctx: Ctx2D, k = 0.26) {
  const im = sprSnap(ctx), x = ctx as unknown as { globalAlpha: number; globalCompositeOperation: string };
  ctx.save(); setFilter(ctx, "blur(26px) saturate(1.3)"); x.globalAlpha = k; x.globalCompositeOperation = "screen"; ctx.drawImage(im, 0, 0, W, H); ctx.restore();
  setFilter(ctx, "none");
}
/** Матовое стекло: размытый кусок фото под плашкой, светлая или тёмная плёнка, блик и тонкая светлая кромка. */
function sprGlass(ctx: Ctx2D, snap: CanvasImageSource, b: Box, rad: number, dark: boolean, tint?: string) {
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.26)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10; ctx.fillStyle = "rgba(0,0,0,.3)"; roundRect(ctx, b.x, b.y, b.w, b.h, rad); ctx.fill(); ctx.restore();
  ctx.save(); roundRect(ctx, b.x, b.y, b.w, b.h, rad); ctx.clip();
  setFilter(ctx, "blur(24px)"); ctx.drawImage(snap, 0, 0, W, H); setFilter(ctx, "none");
  ctx.fillStyle = tint ? rgba(tint, dark ? 0.55 : 0.5) : dark ? "rgba(14,14,20,.5)" : "rgba(255,255,255,.52)"; ctx.fillRect(b.x, b.y, b.w, b.h);
  const g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h); g.addColorStop(0, "rgba(255,255,255,.26)"); g.addColorStop(0.55, "rgba(255,255,255,0)"); ctx.fillStyle = g; ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.restore();
  ctx.save(); ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = 2.5; roundRect(ctx, b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3, Math.max(0, rad - 1.5)); ctx.stroke(); ctx.restore();
}
/** Строка, ужатая кеглем под ширину; возвращает итоговый кегль. */
function sprLine(ctx: Ctx2D, text: string, family: string, weight: number, size: number, x: number, w: number, baseline: number, color: string, al: "left" | "center" | "right" = "center", tr = 0): number {
  let z = size; setFont(ctx, family, weight, z);
  let tw = trackedWidth(ctx, text, tr * (z / size));
  if (tw > w) { z *= w / tw; setFont(ctx, family, weight, z); tw = trackedWidth(ctx, text, tr * (z / size)); }
  ctx.fillStyle = color; drawTracked(ctx, text, al === "left" ? x : al === "right" ? x + w - tw : x + (w - tw) / 2, baseline, tr * (z / size));
  return z;
}
function sprWrap(ctx: Ctx2D, text: string, maxW: number, maxLines: number): string[] {
  const ws = text.split(/\s+/).filter(Boolean), out: string[] = []; let cur = "";
  for (const w of ws) { const t = cur ? cur + " " + w : w; if (!cur || ctx.measureText(t).width <= maxW) cur = t; else { out.push(cur); cur = w; } }
  if (cur) out.push(cur);
  return out.slice(0, maxLines);
}
/** Ряд ярлыков-капсул с переносом; dry — только высота. */
function sprChips(ctx: Ctx2D, font: string, tags: string[], x: number, y: number, maxW: number, size: number, fill: string, ink: string, al: "left" | "center", stroke?: string, dry = false): number {
  const tr = size * 0.08, h = size * 2.1, gap = size * 0.5;
  setFont(ctx, font, 700, size);
  const items = tags.map((t) => { const u = t.toLocaleUpperCase(); return { u, w: trackedWidth(ctx, u, tr) + size * 1.5 }; });
  const rows: Array<typeof items> = [[]]; let rw = 0;
  for (const it of items) { if (rw && rw + gap + it.w > maxW) { rows.push([]); rw = 0; } rows[rows.length - 1].push(it); rw += (rw ? gap : 0) + it.w; }
  const total = rows.length * h + (rows.length - 1) * gap * 0.8;
  if (dry) return total;
  rows.forEach((row, ri) => {
    const tw = row.reduce((t, it) => t + it.w, 0) + gap * (row.length - 1), yy = y + ri * (h + gap * 0.8); let cx = al === "left" ? x : x + (maxW - tw) / 2;
    for (const it of row) {
      ctx.fillStyle = fill; roundRect(ctx, cx, yy, it.w, h, h / 2); ctx.fill();
      if (stroke) { ctx.save(); ctx.strokeStyle = stroke; ctx.lineWidth = 2.5; roundRect(ctx, cx, yy, it.w, h, h / 2); ctx.stroke(); ctx.restore(); }
      ctx.fillStyle = ink; setFont(ctx, font, 700, size); drawTracked(ctx, it.u, cx + size * 0.75 + tr / 2, yy + h / 2 + size * 0.36, tr); cx += it.w + gap;
    }
  });
  return total;
}
/** Значок с числом идей: pill — капсула «27 IDEAS», leaf — листок календаря, tile — скруглённая плитка. */
function sprNum(ctx: Ctx2D, f: Required<StudioSpec["fonts"]>, weight: number, kind: "leaf" | "pill" | "tile", cx: number, cy: number, sz: number, fill: string, num: string, top: string, rot = 0) {
  RS.numBadge = true;
  const ink = inkOn(fill), iw = ideasWord(RS.lang, Number(num) || 0).toLocaleUpperCase();
  const fitNum = (size: number, maxW: number) => { let z = size; setFont(ctx, f.title, weight, z); while (z > 24 && ctx.measureText(num).width > maxW) { z -= 3; setFont(ctx, f.title, weight, z); } return z; };
  const fitWord = (size: number, maxW: number, tr: number) => { let z = size; setFont(ctx, f.sans, 800, z); while (z > 12 && trackedWidth(ctx, iw, tr) > maxW) { z -= 1; setFont(ctx, f.sans, 800, z); } return z; };
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
  const shadow = () => { ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 22; ctx.shadowOffsetY = 8; };
  if (kind === "pill") {
    setFont(ctx, f.title, weight, sz); const nw = ctx.measureText(num).width, m0 = ctx.measureText(num), asc = m0.actualBoundingBoxAscent || sz * 0.72;
    const ws = sz * 0.4, tr = ws * 0.1; setFont(ctx, f.sans, 800, ws); const ww = trackedWidth(ctx, iw, tr), bw = nw + ww + sz * 1.25, bh = sz * 1.5;
    ctx.save(); shadow(); ctx.fillStyle = fill; roundRect(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2); ctx.fill(); ctx.restore();
    ctx.fillStyle = ink; setFont(ctx, f.title, weight, sz); ctx.fillText(num, -bw / 2 + sz * 0.5, asc / 2);
    setFont(ctx, f.sans, 800, ws); drawTracked(ctx, iw, -bw / 2 + sz * 0.5 + nw + sz * 0.26, ws * 0.36, tr);
  } else if (kind === "leaf") {
    const w = sz * 1.6, h = sz * 1.86, hd = h * 0.25, rad = sz * 0.16;
    ctx.save(); shadow(); ctx.fillStyle = "#FFFFFF"; roundRect(ctx, -w / 2, -h / 2, w, h, rad); ctx.fill(); ctx.restore();
    ctx.save(); roundRect(ctx, -w / 2, -h / 2, w, h, rad); ctx.clip(); ctx.fillStyle = fill; ctx.fillRect(-w / 2, -h / 2, w, hd); ctx.restore();
    if (top) { const tz = hd * 0.5; setFont(ctx, f.sans, 800, tz); const tw = trackedWidth(ctx, top, tz * 0.12); ctx.fillStyle = ink; drawTracked(ctx, top, -tw / 2 + tz * 0.06, -h / 2 + hd * 0.68, tz * 0.12); }
    const z = fitNum(sz * 1.02, w * 0.8), mm = ctx.measureText(num), asc = mm.actualBoundingBoxAscent || z * 0.72;
    ctx.fillStyle = "#161616"; ctx.fillText(num, -mm.width / 2, -h / 2 + hd + (h - hd) * 0.36 + asc / 2);
    const wz = fitWord(sz * 0.2, w * 0.8, sz * 0.03), tw2 = trackedWidth(ctx, iw, sz * 0.03); void wz; drawTracked(ctx, iw, -tw2 / 2 + sz * 0.015, h / 2 - sz * 0.17, sz * 0.03);
  } else {
    const w = sz * 1.7, rad = sz * 0.3;
    ctx.save(); shadow(); ctx.fillStyle = fill; roundRect(ctx, -w / 2, -w / 2, w, w, rad); ctx.fill(); ctx.restore();
    const z = fitNum(sz * 0.98, w * 0.76), mm = ctx.measureText(num), asc = mm.actualBoundingBoxAscent || z * 0.72;
    ctx.fillStyle = ink; ctx.fillText(num, -mm.width / 2, -w * 0.1 + asc / 2);
    fitWord(sz * 0.22, w * 0.8, sz * 0.03); const tw2 = trackedWidth(ctx, iw, sz * 0.03); drawTracked(ctx, iw, -tw2 / 2 + sz * 0.015, w * 0.36, sz * 0.03);
  }
  ctx.restore();
}

const drawSpr: Draw = (ctx, a0, f) => {
  const a: StudioArgs = a0.studio.big ? a0 : { ...a0, studio: { ...a0.studio, big: { mode: "full" } } };
  const s = a.studio, p = a.palette, m = s.spr ?? { kind: "cover" as const }, seed = a.seed || 0, R = rnd(seed + 131);
  const acc = p.accent, acc2 = p.accent2 ?? mix(p.accent, p.bg, 0.5), wgt = s.title.weight, full: Box = { x: 0, y: 0, w: W, h: H };
  const hasCta = !!(a.text.cta || "").trim() && !edgeMode(a);
  const cap = a.captions?.tags ?? [], year = (a.text.kicker || a.text.title).match(/\b20\d\d\b/)?.[0] ?? "";
  const num = a.ideaCount ? String(a.ideaCount) : "";
  const sub = ((a.text as { sub?: string }).sub || a.captions?.line || "").trim();
  const label = (a.captions?.label || "").trim();
  const lightAcc = lum(acc) > 0.42 ? acc : mix(acc, "#FFFFFF", 0.62);
  const hiBg = fitContrast(acc, p.bg, 3);
  /** Фото на весь пин (или в окно); место под текст — по свободному полю и точке внимания фото. */
  const bleed = (pref: "auto" | "top" | "bottom" = (m.pos === "top" || m.pos === "bottom" ? m.pos : "auto"), box: Box = full) => {
    const img = a.photos[0], subj = a.subjects?.[0] ?? null;
    const crop = coverBy(img, box, subj, 0.5, 0.8); drawCrop(ctx, img, crop, box);
    const on = crop.on, fyN = subj ? ((subj as unknown as { fy?: number }).fy ?? subj.y0 + (subj.y1 - subj.y0) * 0.2) : 0.3;
    const focusY = clamp(((fyN * img.height - crop.sy) / crop.sh) * box.h, 0, box.h);
    const topFree = on ? Math.max(0, on.y - box.y) : box.h * 0.15, botFree = on ? Math.max(0, box.y + box.h - on.y - on.h) : box.h * 0.15;
    const pos: "top" | "bottom" = pref !== "auto" ? pref : topFree >= 300 && topFree >= botFree ? "top" : botFree >= 300 ? "bottom" : focusY < box.h * 0.5 ? "bottom" : "top";
    return { pos, pc: photoColor(img, subj) ?? acc, topFree, crop, img, subj };
  };
  const shade = (pos: "top" | "bottom", h: number, alpha: number, col = "#000000") => {
    const y0 = pos === "top" ? h : H - h, y1 = pos === "top" ? 0 : H, gr = ctx.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, rgba(col, 0)); gr.addColorStop(0.55, rgba(col, alpha * 0.8)); gr.addColorStop(1, rgba(col, alpha)); ctx.fillStyle = gr; ctx.fillRect(0, Math.min(y0, y1), W, h);
  };
  const ctaOnPhoto = (baseline = H - 56) => { if (!hasCta) return; shade("bottom", 220, 0.5); smallCta(ctx, a, f, 60, W - 120, baseline, "#FFFFFF", acc, "center", p.onAccent); };
  const tile = (i: number, b: Box, r = s.radius ?? 0) => photo(ctx, a, i, b, "rect", r);
  /** Плашка-кнопка с тенью (призыв поверх фото). */
  const ctaTag = (cx: number, y: number, fill: string, size = 26) => { if (!hasCta) return; ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6; tag(ctx, f.sans, a.text.cta || "", cx, y, size, fill, { center: true, radius: size * 1.1 }); ctx.restore(); };

  /* ===== А. «Под ИИ-пин» на реальном фото ===== */

  if (m.kind === "cover") {
    // Обложка журнала: шапка сверху, крупный заголовок и строка-анонс внизу по цвету фото, фото с мягким свечением.
    const { pc, topFree } = bleed("bottom"); sprBloom(ctx, 0.24);
    const deep = mix(pc, "#0A0A10", 0.74), hi = lightAcc, mast = (label || year).toLocaleUpperCase();
    if (mast) {
      shade("top", 340, 0.55, deep);
      let z = topFree >= 190 ? 108 : 64; setFont(ctx, f.title, wgt, z);
      let tw = trackedWidth(ctx, mast, z * 0.08);
      if (tw > W - 136) { z *= (W - 136) / tw; setFont(ctx, f.title, wgt, z); tw = trackedWidth(ctx, mast, z * 0.08); }
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.4)"; ctx.shadowBlur = 16; ctx.fillStyle = m.inv ? hi : "#FFFFFF"; drawTracked(ctx, mast, (W - tw) / 2 + z * 0.04, 58 + z * 0.74, z * 0.08); ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fillRect(64, 58 + z * 0.74 + 24, W - 128, 3);
    }
    const st = sprStack(ctx, a, f, { maxW: W - 128, maxH: 440, ink: "#FFFFFF", accent: hi, just: true, kmin: 2, kmax: 3, num: true });
    const subH = sub ? 62 : 0, zone = st.h + subH + (hasCta ? 96 : 0) + 76;
    shade("bottom", zone + 300, 0.92, deep);
    let y = H - zone + 8;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 14; st.draw(64, W - 128, y, "left"); ctx.restore(); y += st.h;
    if (sub) sprLine(ctx, sub.toLocaleUpperCase(), f.sans, 600, 30, 66, W - 132, y + 50, "rgba(255,255,255,.94)", "left", 3.5);
    if (hasCta) smallCta(ctx, a, f, 64, W - 128, H - 58, "#FFFFFF", hi, "left", inkOn(hi));
    return;
  }

  if (m.kind === "dream") {
    // Размытый фон из того же фото, резкий кадр-карточка со свечением и заголовок по размытию.
    const light = !!m.inv, top = m.pos !== "bottom";
    ctx.save(); setFilter(ctx, "blur(30px) saturate(1.25)"); photo(ctx, a, 0, { x: -100, y: -150, w: W + 200, h: H + 300 }); ctx.restore(); setFilter(ctx, "none");
    const pc = photoColor(a.photos[0], a.subjects?.[0]) ?? acc, deep = mix(pc, "#0A0A10", 0.7);
    ctx.fillStyle = light ? "rgba(255,255,255,.66)" : rgba(deep, 0.52); ctx.fillRect(0, 0, W, H);
    const ink = light ? p.fg : "#FFFFFF", hi = light ? fitContrast(acc, "#FFFFFF", 3) : lightAcc;
    const st = sprStack(ctx, a, f, { maxW: W - 140, maxH: 340, ink, accent: hi, just: true, kmin: 1, kmax: 3, num: true });
    const ctaH = hasCta ? 84 : 0, cx0 = 84, cw = W - 168, ch = H - (62 + st.h + 50) - 60 - ctaH, cy0 = top ? 62 + st.h + 50 : 60;
    ctx.save(); ctx.shadowColor = light ? rgba(acc, 0.55) : "rgba(255,255,255,.6)"; ctx.shadowBlur = 70; ctx.fillStyle = "#FFFFFF"; roundRect(ctx, cx0, cy0, cw, ch, 44); ctx.fill(); ctx.restore();
    photo(ctx, a, 0, { x: cx0 + 9, y: cy0 + 9, w: cw - 18, h: ch - 18 }, "rect", 36);
    st.draw(70, W - 140, top ? 62 : cy0 + ch + 50, "center");
    if (hasCta) smallCta(ctx, a, f, 70, W - 140, H - 56, ink, hi, "center", inkOn(hi));
    return;
  }

  if (m.kind === "glow") {
    // Фото на весь пин со свечением, тонкая светлая рамка, заголовок со цветным ореолом и блёстки.
    const { pos, pc } = bleed(); sprBloom(ctx, 0.28);
    const deep = mix(pc, "#0A0A10", 0.72);
    const st = sprStack(ctx, a, f, { maxW: W - 190, maxH: 460, ink: "#FFFFFF", accent: mix(lightAcc, "#FFFFFF", 0.4), just: true, kmin: 2, kmax: 4, num: true });
    const zone = st.h + (hasCta && pos === "bottom" ? 196 : 112);
    shade(pos, zone + 330, 0.88, deep);
    if (hasCta && pos === "top") shade("bottom", 240, 0.55, deep);
    ctx.save(); ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 3; roundRect(ctx, 32, 32, W - 64, H - 64, 40); ctx.stroke(); ctx.restore();
    const ty = pos === "top" ? 96 : H - zone + 18;
    ctx.save(); ctx.shadowColor = rgba(acc, 0.95); ctx.shadowBlur = 54; st.draw(95, W - 190, ty); ctx.shadowBlur = 20; st.draw(95, W - 190, ty); ctx.restore();
    st.draw(95, W - 190, ty);
    if (!s.plain) { sparkle(ctx, W - 104, ty - 6, 30, "#FFFFFF"); sparkle(ctx, W - 66, ty + 40, 14, lightAcc); sparkle(ctx, 92, ty + st.h + 30, 20, "#FFFFFF"); }
    if (hasCta) smallCta(ctx, a, f, 95, W - 190, H - 86, "#FFFFFF", lightAcc, "center", inkOn(lightAcc));
    return;
  }

  if (m.kind === "glasslines") {
    // Каждая строка заголовка — на своей стеклянной капсуле.
    const { pos } = bleed(); sprBloom(ctx, 0.18);
    const dark = !m.inv, ink = dark ? "#FFFFFF" : p.fg, hi = dark ? lightAcc : fitContrast(acc, "#FFFFFF", 3.5), left = !!m.flip;
    const st = sprStack(ctx, a, f, { maxW: W - 190, maxH: 480, ink, accent: hi, kmax: 3, cap: s.title.max * 1.7, num: true, lead: 0.95 });
    const padY = st.size * 0.24, ty = pos === "top" ? 84 + padY : H - st.h - padY - (hasCta ? 176 : 92);
    ctaOnPhoto(H - 58);
    const snap = sprSnap(ctx);
    st.draw(left ? 84 : 95, W - 190, ty, left ? "left" : "center", { before: (b) => { const px = b.size * 0.46, py = b.size * 0.24, h = b.h + py * 2; sprGlass(ctx, snap, { x: b.x - px, y: b.y - py, w: b.w + px * 2, h }, Math.min(h / 2, 48), dark, m.v === 2 ? acc : undefined); } });
    return;
  }

  /* ===== Б. Топики: крупный заголовок-тема ===== */

  if (m.kind === "topicbar") {
    // Фото и плотный цветной блок с плакатным заголовком во всю ширину; на стыке — ярлык и листок календаря с числом.
    const leaf = m.num === "leaf" && !!num, top = m.pos === "top";
    const st = sprStack(ctx, a, f, { maxW: W - 110, maxH: 520, ink: p.fg, accent: hiBg, just: true, kmin: 2, kmax: 4, num: !leaf });
    const bh = Math.round(st.h + 116 + (hasCta ? 74 : 0)), by = top ? 0 : H - bh, edge = top ? bh : by;
    tile(0, top ? { x: 0, y: bh, w: W, h: H - bh } : { x: 0, y: 0, w: W, h: H - bh }, 0);
    ctx.fillStyle = p.bg; ctx.fillRect(0, by, W, bh); ctx.fillStyle = acc; ctx.fillRect(0, top ? bh - 12 : by, W, 12);
    st.draw(55, W - 110, by + (top ? 52 : 68), "center");
    if (hasCta) smallCta(ctx, a, f, 55, W - 110, by + bh - (top ? 48 : 40), p.fg, hiBg, "center", inkOn(hiBg));
    if (label) tag(ctx, f.sans, label, 55, edge - 27, 26, p.fg, { radius: 27 });
    if (leaf) sprNum(ctx, f, wgt, "leaf", W - 150, edge + (top ? 84 : -84), 116, acc, num, year, 0.05);
    return;
  }

  if (m.kind === "topictop") {
    // Светлый пин: плакатный заголовок на белом и фото в скруглённом окне.
    const top = m.pos !== "bottom", pill = m.num === "pill" && !!num;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    const st = sprStack(ctx, a, f, { maxW: W - 130, maxH: 430, ink: p.fg, accent: hiBg, just: true, kmin: 2, kmax: 3, num: !pill });
    const th = st.h + 60 + 46, pb: Box = { x: 40, y: top ? th : 40, w: W - 80, h: H - th - 40 };
    tile(0, pb, 54);
    st.draw(65, W - 130, top ? 60 : pb.y + pb.h + 46, "center");
    if (pill) sprNum(ctx, f, wgt, "pill", pb.x + 170, top ? pb.y + 62 : pb.y + pb.h - 62, 62, acc, num, year, -0.05);
    ctaTag(W / 2, top ? pb.y + pb.h - 96 : pb.y + 40, "#FFFFFF");
    return;
  }

  if (m.kind === "scribble") {
    // Фото и белое поле с жирным заголовком; ключевое слово обведено «от руки».
    const flip = !!m.flip;
    const st = sprStack(ctx, a, f, { maxW: W - 140, maxH: 470, ink: p.fg, accent: p.fg, kmax: 3, cap: s.title.max * 1.7, num: true, lead: 0.62 });
    const ph0 = Math.round(st.h + 150 + (hasCta ? 76 : 0)), phH = H - ph0;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    tile(0, flip ? { x: 0, y: ph0, w: W, h: phH } : { x: 0, y: 0, w: W, h: phH }, 0);
    st.draw(70, W - 140, (flip ? 0 : phH) + 76, "center");
    const hb = st.hotBox;
    if (hb) {
      const cx = hb.x + hb.w / 2, cy = hb.y + hb.h / 2, rx = hb.w / 2 + hb.h * 0.13, ry = hb.h / 2 + hb.h * 0.3, ph = -2.5 + R() * 0.5, se = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.55);
      ctx.save(); ctx.strokeStyle = acc; ctx.lineWidth = Math.max(5, hb.h * 0.07); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath();
      for (let i = 0; i <= 90; i++) { const t = (i / 90) * (Math.PI * 2 + 0.95), g = i / 90, x = cx + se(Math.cos(t + ph)) * rx * (1 + 0.035 * g), y = cy + se(Math.sin(t + ph)) * ry * (1 + 0.1 * g); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke(); ctx.restore();
    }
    if (hasCta) smallCta(ctx, a, f, 95, W - 190, (flip ? ph0 : H) - 48, p.fg, hiBg, "center", inkOn(hiBg));
    return;
  }

  if (m.kind === "bars") {
    // Строки заголовка — цветные полосы во всю ширину, строка с ключевым словом залита акцентом.
    const { pos } = bleed();
    const st = sprStack(ctx, a, f, { maxW: W - 130, maxH: 480, ink: p.fg, accent: p.onAccent, just: true, kmin: 2, kmax: 4, num: true, lead: 0.58 });
    const pad = st.size * 0.2, ty = pos === "top" ? 70 + pad : H - st.h - pad - (hasCta ? 170 : 80), ins = m.flip ? 34 : 0;
    ctaOnPhoto();
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 8; ctx.fillStyle = p.bg; ctx.fillRect(ins, ty - pad, W - ins * 2, st.h + pad * 2); ctx.restore();
    st.draw(65, W - 130, ty, "center", {
      before: (b) => { const y0 = b.l ? b.y - b.gapBefore / 2 : b.y - pad, y1 = b.l < b.k - 1 ? b.y + b.h + b.gapAfter / 2 : b.y + b.h + pad; ctx.fillStyle = b.hot ? acc : p.bg; ctx.fillRect(ins, y0, W - ins * 2, y1 - y0 + 0.6); },
      inkOf: (b) => (b.hot ? p.onAccent : p.fg), accOf: () => p.onAccent,
    });
    return;
  }

  /* ===== В. Текстовые пины: текст по фото-фону ===== */

  if (m.kind === "veil") {
    // Фото под цветной плёнкой, плакатный заголовок на большую часть пина и окно с резким кадром.
    ctx.save(); setFilter(ctx, "blur(7px)"); photo(ctx, a, 0, { x: -20, y: -30, w: W + 40, h: H + 60 }); ctx.restore(); setFilter(ctx, "none");
    ctx.fillStyle = rgba(p.bg, 0.82); ctx.fillRect(0, 0, W, H);
    const ink = p.fg, hi = hiBg; let y = 62;
    if (label) { sprLine(ctx, label.toLocaleUpperCase(), f.sans, 800, 30, 65, W - 130, y + 30, hi, "center", 6); y += 66; }
    const st = sprStack(ctx, a, f, { maxW: W - 130, maxH: 640, ink, accent: hi, just: true, kmin: 3, kmax: 5, num: true });
    st.draw(65, W - 130, y); y += st.h + 46;
    const bot = H - 60 - (hasCta ? 86 : 0), wh = bot - y;
    if (wh >= 230) { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10; ctx.fillStyle = "#FFFFFF"; roundRect(ctx, 57, y - 8, W - 114, wh + 16, 36); ctx.fill(); ctx.restore(); tile(0, { x: 65, y, w: W - 130, h: wh }, 30); }
    else if (sub) sprLine(ctx, sub.toLocaleUpperCase(), f.sans, 700, 32, 65, W - 130, y + 40, ink, "center", 4);
    if (hasCta) smallCta(ctx, a, f, 65, W - 130, H - 58, ink, hi, "center", inkOn(hi));
    return;
  }

  if (m.kind === "brut") {
    // Карточка с жёсткой тенью и толстой рамкой (необрутализм) поверх фото, плакатный заголовок.
    const { pos } = bleed();
    const st = sprStack(ctx, a, f, { maxW: 700, maxH: 440, ink: p.fg, accent: hiBg, just: true, kmin: 2, kmax: 4, num: true });
    const cw = 840, chh = st.h + 122 + (sub ? 56 : 0), cx0 = (W - cw) / 2, cy0 = pos === "top" ? 84 : H - chh - (hasCta ? 186 : 84), hard = m.inv ? acc : p.fg;
    ctx.save(); ctx.translate(W / 2, cy0 + chh / 2); ctx.rotate(m.flip ? 0.018 : -0.018); ctx.translate(-W / 2, -(cy0 + chh / 2));
    ctx.fillStyle = hard; ctx.fillRect(cx0 + 18, cy0 + 18, cw, chh); ctx.fillStyle = p.bg; ctx.fillRect(cx0, cy0, cw, chh); ctx.strokeStyle = p.fg; ctx.lineWidth = 7; ctx.strokeRect(cx0, cy0, cw, chh);
    st.draw(cx0 + 70, 700, cy0 + 62, "center");
    if (sub) sprLine(ctx, sub.toLocaleUpperCase(), f.sans, 800, 28, cx0 + 70, 700, cy0 + 62 + st.h + 58, p.fg, "center", 3);
    ctx.restore();
    if (hasCta) {
      const t = (a.text.cta || "").toLocaleUpperCase(); setFont(ctx, f.sans, 800, 30); const tw = trackedWidth(ctx, t, 3), bw = tw + 96, bh = 78, bx = (W - bw) / 2, by = pos === "top" ? H - 160 : cy0 + chh + 50;
      ctx.fillStyle = p.fg; ctx.fillRect(bx + 10, by + 10, bw, bh); ctx.fillStyle = acc; ctx.fillRect(bx, by, bw, bh); ctx.strokeStyle = p.fg; ctx.lineWidth = 6; ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = inkOn(acc, p.onAccent); setFont(ctx, f.sans, 800, 30); drawTracked(ctx, t, bx + 48, by + bh / 2 + 11, 3);
    }
    return;
  }

  if (m.kind === "knock") {
    // Буквы-окна: заголовок прорезан в светлом поле, сквозь буквы видно фото; ниже — то же фото обычным кадром.
    const top = m.pos !== "bottom", so = { maxW: W - 110, maxH: 600, ink: "#000000", accent: "#000000", just: true, kmin: 2, kmax: 4, num: true, lead: 0.3 };
    const st = sprStack(ctx, a, f, so), th = Math.round(st.h + 128), ty = top ? 0 : H - th;
    ctx.save(); ctx.beginPath(); ctx.rect(0, ty, W, th); ctx.clip(); setFilter(ctx, "saturate(1.7) contrast(1.15) brightness(0.62)"); photo(ctx, a, 0, { x: 0, y: ty, w: W, h: th }); ctx.restore(); setFilter(ctx, "none");
    ctx.fillStyle = rgba(mix(acc, p.fg, 0.55), 0.42); ctx.fillRect(0, ty, W, th);
    const host = getHost(), lc = host.createCanvas(W, th), lx = lc.getContext("2d");
    lx.fillStyle = p.bg; lx.fillRect(0, 0, W, th);
    (lx as unknown as { globalCompositeOperation: string }).globalCompositeOperation = "destination-out";
    sprStack(lx, a, f, so).draw(55, W - 110, 64, "center");
    ctx.drawImage((host.snapshot ? host.snapshot(lc) : lc) as unknown as CanvasImageSource, 0, ty);
    tile(0, top ? { x: 0, y: th, w: W, h: H - th } : { x: 0, y: 0, w: W, h: H - th }, 0);
    ctx.fillStyle = acc; ctx.fillRect(0, top ? th - 6 : ty - 6, W, 12);
    if (label) tag(ctx, f.sans, label, W / 2, (top ? th : ty) - 27, 26, acc, { center: true, radius: 27 });
    ctaTag(W / 2, top ? H - 110 : 44, "#FFFFFF");
    return;
  }

  /* ===== Г. Одно фото и много текста ===== */

  if (m.kind === "editorial") {
    // Журнальная карточка: фото и светлая панель с ярлыком, заголовком, строкой-обещанием и рядом ярлыков.
    const flip = !!m.flip, x0 = 66, cw = W - 132;
    const st = sprStack(ctx, a, f, { maxW: cw, maxH: 380, ink: p.fg, accent: hiBg, kmax: 3, cap: s.title.max * 1.6, num: true });
    setFont(ctx, f.sans, 500, 36); const subL = sub ? sprWrap(ctx, sub, cw, 2) : [];
    const tags = cap.slice(0, 3), chH = tags.length ? sprChips(ctx, f.sans, tags, x0, 0, cw, 24, p.bg, p.fg, "left", undefined, true) : 0;
    const ph = Math.round(52 + (label ? 52 + 32 : 0) + st.h + (subL.length ? 30 + subL.length * 48 : 0) + (chH ? 34 + chH : 0) + (hasCta ? 96 : 0) + 52), py = flip ? 0 : H - ph;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    tile(0, flip ? { x: 0, y: ph, w: W, h: H - ph } : { x: 0, y: 0, w: W, h: H - ph }, 0);
    ctx.fillStyle = acc; ctx.fillRect(0, flip ? ph - 10 : py, W, 10);
    let y = py + 52;
    if (label) { tag(ctx, f.sans, label, x0, y, 26, acc, { radius: 8 }); y += 52 + 32; }
    st.draw(x0, cw, y, "left"); y += st.h;
    if (subL.length) { y += 30; setFont(ctx, f.sans, 500, 36); ctx.fillStyle = mix(p.fg, p.bg, 0.22); subL.forEach((l, i) => drawTracked(ctx, l, x0, y + 36 + i * 48, 0)); y += subL.length * 48; }
    if (chH) { y += 34; sprChips(ctx, f.sans, tags, x0, y, cw, 24, mix(acc, p.bg, 0.84), p.fg, "left", rgba(p.fg, 0.2)); y += chH; }
    if (hasCta) smallCta(ctx, a, f, x0, cw, py + ph - 56, p.fg, hiBg, "left", inkOn(hiBg));
    return;
  }

  if (m.kind === "story") {
    // Фото на весь пин; внизу по глубокому цвету фото — ярлык, заголовок, строка-обещание, ярлыки и призыв.
    const { pc } = bleed("bottom"); sprBloom(ctx, 0.16);
    const deep = mix(pc, "#0A0A10", 0.78), x0 = 64, cw = W - 128, al = m.flip ? "center" as const : "left" as const;
    const st = sprStack(ctx, a, f, { maxW: cw, maxH: 330, ink: "#FFFFFF", accent: lightAcc, kmax: 3, num: true });
    setFont(ctx, f.sans, 500, 36); const subL = sub ? sprWrap(ctx, sub, cw, 2) : [];
    const tags = cap.slice(0, 3), chH = tags.length ? sprChips(ctx, f.sans, tags, x0, 0, cw, 24, "#000", "#fff", "left", undefined, true) : 0;
    const zone = (label ? 84 : 0) + st.h + (subL.length ? 28 + subL.length * 48 : 0) + (chH ? 32 + chH : 0) + (hasCta ? 100 : 0) + 64;
    shade("bottom", zone + 320, 0.95, deep);
    let y = H - zone;
    if (label) { tag(ctx, f.sans, label, al === "center" ? W / 2 : x0, y, 26, lightAcc, { radius: 27, center: al === "center" }); y += 84; }
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 14; st.draw(x0, cw, y, al); ctx.restore(); y += st.h;
    if (subL.length) { y += 28; setFont(ctx, f.sans, 500, 36); ctx.fillStyle = "rgba(255,255,255,.93)"; subL.forEach((l, i) => { const tw = ctx.measureText(l).width; drawTracked(ctx, l, al === "center" ? (W - tw) / 2 : x0, y + 36 + i * 48, 0); }); y += subL.length * 48; }
    if (chH) { y += 32; sprChips(ctx, f.sans, tags, x0, y, cw, 24, "rgba(255,255,255,.16)", "#FFFFFF", al, "rgba(255,255,255,.75)"); y += chH; }
    if (hasCta) smallCta(ctx, a, f, x0, cw, H - 58, "#FFFFFF", lightAcc, al, inkOn(lightAcc));
    return;
  }

  if (m.kind === "facts") {
    // Фото, заголовок и три цветные плитки с короткими подписями.
    const flip = !!m.flip, tags = cap.slice(0, 3), tH = tags.length ? 196 : 0;
    const st = sprStack(ctx, a, f, { maxW: W - 130, maxH: 400, ink: p.fg, accent: hiBg, just: true, kmin: 2, kmax: 3, num: true });
    const ph = Math.round(60 + st.h + (tH ? 44 + tH : 0) + (hasCta ? 92 : 30) + 26), py = flip ? 0 : H - ph;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    tile(0, flip ? { x: 0, y: ph, w: W, h: H - ph } : { x: 0, y: 0, w: W, h: H - ph }, 0);
    let y = py + 60; st.draw(65, W - 130, y, "center"); y += st.h + 44;
    if (tH) {
      const tw = (W - 120 - 36) / 3, fills = [mix(acc, p.bg, 0.8), mix(acc2, p.bg, 0.35), mix(acc, p.bg, 0.62)];
      tags.forEach((t, i) => {
        const x = 60 + i * (tw + 18), fill = fills[i % 3], ink = inkOn(fill, p.fg), ws = t.toLocaleUpperCase().split(" ");
        ctx.fillStyle = fill; roundRect(ctx, x, y, tw, tH, 22); ctx.fill(); ctx.fillStyle = acc; roundRect(ctx, x + tw / 2 - 30, y + 26, 60, 8, 4); ctx.fill();
        const cut = ws.length > 1 ? Math.ceil(ws.length / 2) : 1, ls = ws.length > 1 ? [ws.slice(0, cut).join(" "), ws.slice(cut).join(" ")] : [ws[0]];
        ls.forEach((l, k) => sprLine(ctx, l, f.sans, 800, 34, x + 16, tw - 32, y + (ls.length === 1 ? 126 : 100 + k * 46), ink, "center", 1.5));
      });
      y += tH;
    }
    if (hasCta) smallCta(ctx, a, f, 65, W - 130, py + ph - 50, p.fg, hiBg, "center", inkOn(hiBg));
    return;
  }

  /* ===== Д. Коллажи на 4 фото ===== */

  if (m.kind === "pinwheel") {
    // «Вертушка»: четыре фото вокруг цветной плитки с числом идей, заголовок сверху или снизу.
    const top = m.pos !== "bottom", mg = 24, g = s.gutter ?? 14, r = s.radius ?? 20;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    const st = sprStack(ctx, a, f, { maxW: W - 120, maxH: 380, ink: p.fg, accent: hiBg, just: true, kmin: 2, kmax: 3, num: !num });
    const th = Math.round(st.h + 88 + (hasCta ? 62 : 0)), ax = mg, ay = top ? th : mg, aw = W - mg * 2, ah = H - th - mg;
    const A = Math.round((aw - g) * 0.61), Bw = aw - g - A, C = Math.round((ah - g) * 0.61), D = ah - g - C;
    const fx = (x: number, w: number) => (m.flip ? ax + aw - (x - ax) - w : x);
    tile(0, { x: fx(ax, A), y: ay, w: A, h: D }, r); tile(1, { x: fx(ax + A + g, Bw), y: ay, w: Bw, h: C }, r);
    tile(2, { x: fx(ax + Bw + g, A), y: ay + C + g, w: A, h: D }, r); tile(3, { x: fx(ax, Bw), y: ay + D + g, w: Bw, h: C }, r);
    const cb: Box = { x: fx(ax + Bw + g, A - Bw - g), y: ay + D + g, w: A - Bw - g, h: C - D - g };
    ctx.fillStyle = acc; roundRect(ctx, cb.x, cb.y, cb.w, cb.h, r); ctx.fill();
    const ink = inkOn(acc, p.onAccent);
    if (num) { RS.numBadge = true; sprLine(ctx, num, f.title, wgt, cb.h * 0.52, cb.x + 16, cb.w - 32, cb.y + cb.h * 0.56, ink, "center"); sprLine(ctx, ideasWord(RS.lang, Number(num)).toLocaleUpperCase(), f.sans, 800, 30, cb.x + 16, cb.w - 32, cb.y + cb.h * 0.82, ink, "center", 3); }
    else if (year) sprLine(ctx, year, f.title, wgt, cb.h * 0.4, cb.x + 14, cb.w - 28, cb.y + cb.h * 0.62, ink, "center");
    st.draw(60, W - 120, (top ? 0 : H - th) + (top ? 50 : 40), "center");
    if (hasCta) smallCta(ctx, a, f, 60, W - 120, (top ? th : H) - (top ? 38 : 34), p.fg, hiBg, "center", inkOn(hiBg));
    return;
  }

  if (m.kind === "tiles2") {
    // Сетка плиток: четыре фото и две цветные плитки — с заголовком и с числом идей.
    const mg = 24, g = s.gutter ?? 14, r = s.radius ?? 24, cw = (W - mg * 2 - g) / 2, flip = !!m.flip;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    const colX = (c: number) => mg + (flip ? 1 - c : c) * (cw + g), ink1 = inkOn(acc, p.onAccent), hi2 = ratio(acc2, acc) >= 2.6 ? acc2 : ink1;
    const fill2 = ratio(acc2, p.bg) >= 1.25 ? acc2 : mix(acc, p.bg, 0.72), ink2 = inkOn(fill2, p.fg);
    let t1: Box, t2: Box;
    if (m.v === 2) {
      const h1 = 620, rh = (H - mg * 2 - g * 2) / 3;
      t1 = { x: colX(0), y: mg, w: cw, h: h1 }; tile(3, { x: colX(0), y: mg + h1 + g, w: cw, h: H - mg * 2 - g - h1 }, r);
      tile(0, { x: colX(1), y: mg, w: cw, h: rh }, r); tile(1, { x: colX(1), y: mg + rh + g, w: cw, h: rh }, r); tile(2, { x: colX(1), y: mg + (rh + g) * 2, w: cw, h: rh }, r);
      t2 = { x: 0, y: 0, w: 0, h: 0 };
    } else {
      const rh = (H - mg * 2 - g * 2) / 3, rowY = (k: number) => mg + k * (rh + g);
      tile(0, { x: colX(0), y: rowY(0), w: cw, h: rh }, r); t1 = { x: colX(1), y: rowY(0), w: cw, h: rh };
      tile(1, { x: colX(0), y: rowY(1), w: cw, h: rh }, r); tile(2, { x: colX(1), y: rowY(1), w: cw, h: rh }, r);
      t2 = { x: colX(0), y: rowY(2), w: cw, h: rh }; tile(3, { x: colX(1), y: rowY(2), w: cw, h: rh }, r);
    }
    ctx.fillStyle = acc; roundRect(ctx, t1.x, t1.y, t1.w, t1.h, r); ctx.fill();
    const one = m.v === 2, tso = { maxW: cw - 76, maxH: t1.h - (one ? 250 : 96) - (hasCta && one ? 70 : 0), ink: ink1, accent: hi2, just: true, kmin: 2, kmax: 5, num: false };
    // Высокая плитка: если заголовок занял меньше ~2/3 места, набираем его в большее число строк — буквы крупнее, пустоты под текстом нет.
    let st = sprStack(ctx, a, f, tso);
    if (one) for (const km of [3, 4]) { if (st.h >= tso.maxH * 0.66) break; const alt = sprStack(ctx, a, f, { ...tso, kmin: km }); if (alt.h > st.h) st = alt; }
    if (one) {
      if (num) { RS.numBadge = true; const z = sprLine(ctx, num, f.title, wgt, 170, t1.x + 38, cw - 76, t1.y + 170, hi2, "left"); setFont(ctx, f.title, wgt, z); const nw = ctx.measureText(num).width; sprLine(ctx, ideasWord(RS.lang, Number(num)).toLocaleUpperCase(), f.sans, 800, 30, t1.x + 38 + nw + 18, cw - 96 - nw, t1.y + 166, ink1, "left", 3); }
      st.draw(t1.x + 38, cw - 76, t1.y + (num ? 214 : 60), "left");
      if (hasCta) smallCta(ctx, a, f, t1.x + 38, cw - 76, t1.y + t1.h - 46, ink1, hi2, "left", acc);
    } else {
      st.draw(t1.x + 38, cw - 76, t1.y + (t1.h - st.h) / 2, "center");
      ctx.fillStyle = fill2; roundRect(ctx, t2.x, t2.y, t2.w, t2.h, r); ctx.fill();
      const cxm = t2.x + 30, wm = t2.w - 60;
      if (num) { RS.numBadge = true; sprLine(ctx, num, f.title, wgt, 230, cxm, wm, t2.y + t2.h * 0.5, ink2, "center"); sprLine(ctx, ideasWord(RS.lang, Number(num)).toLocaleUpperCase() + (year ? " · " + year : ""), f.sans, 800, 34, cxm, wm, t2.y + t2.h * 0.5 + 62, ink2, "center", 4); }
      else if (year) sprLine(ctx, year, f.title, wgt, 180, cxm, wm, t2.y + t2.h * 0.56, ink2, "center");
      if (hasCta) smallCta(ctx, a, f, cxm, wm, t2.y + t2.h - 52, ink2, fitContrast(acc, fill2, 3), "center", "#FFFFFF");
    }
    return;
  }

  if (m.kind === "cross4") {
    // Четыре фото и «лента крест-накрест»: широкая полоса с заголовком и узкая вертикальная лента, на узле — число.
    const rib = 56, hi2 = ratio(acc2, acc) >= 2.6 ? acc2 : inkOn(acc, p.onAccent), ink1 = inkOn(acc, p.onAccent);
    const st = sprStack(ctx, a, f, { maxW: W - 130, maxH: 360, ink: ink1, accent: hi2, just: true, kmin: 2, kmax: 3, num: !num });
    const th = Math.round(st.h + 84 + (num ? 46 : 0)), ty = Math.round((H - th) * (m.pos === "top" ? 0.36 : m.pos === "bottom" ? 0.64 : 0.5)), cwid = (W - rib) / 2;
    tile(0, { x: 0, y: 0, w: cwid, h: ty }); tile(1, { x: cwid + rib, y: 0, w: cwid, h: ty });
    tile(2, { x: 0, y: ty + th, w: cwid, h: H - ty - th }); tile(3, { x: cwid + rib, y: ty + th, w: cwid, h: H - ty - th });
    ctx.fillStyle = mix(acc, "#000000", 0.14); ctx.fillRect(cwid, 0, rib, H);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 6; ctx.fillStyle = acc; ctx.fillRect(0, ty, W, th); ctx.restore();
    st.draw(65, W - 130, ty + 42, "center");
    if (num) sprNum(ctx, f, wgt, "tile", W / 2, ty + th + 14, 74, p.bg, num, year, m.flip ? 0.06 : -0.06);
    ctaTag(W / 2, H - 92, "#FFFFFF", 24);
    return;
  }

  if (m.kind === "pastel") {
    // Цветные клетки: каждое фото на своей пастельной плитке, заголовок полосой сверху, между рядами или снизу.
    const n = m.n === 6 ? 6 : 4, colsN = n === 6 ? 3 : 2, pos = m.pos === "mid" || m.pos === "bottom" ? m.pos : "top";
    const st = sprStack(ctx, a, f, { maxW: W - 130, maxH: 390, ink: p.fg, accent: hiBg, just: true, kmin: 2, kmax: 3, num: true });
    const th = Math.round(st.h + 84 + (hasCta ? 60 : 0)), rh = (H - th) / 2, cwd = W / colsN, cols = [mix(acc, "#FFFFFF", 0.72), mix(acc2, "#FFFFFF", 0.3), mix(mix(acc, acc2, 0.5), "#FFFFFF", 0.55), mix(p.fg, "#FFFFFF", 0.86)];
    const ty = pos === "top" ? 0 : pos === "bottom" ? H - th : Math.round(rh);
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < n; i++) {
      const rI = Math.floor(i / colsN), c = i % colsN, y0 = pos === "top" ? th + rI * rh : pos === "bottom" ? rI * rh : rI * rh + (rI >= 1 ? th : 0), b: Box = { x: c * cwd, y: y0, w: cwd, h: rh };
      ctx.fillStyle = cols[(rI * 2 + c + (colsN === 2 ? c + (rI % 2) : 0)) % 4]; ctx.fillRect(b.x, b.y, b.w + 0.6, b.h);
      const ins = n === 6 ? 20 : 30, rot = ((i % 2 ? 1 : -1) * (rI % 2 ? -1 : 1)) * 0.018;
      ctx.save(); ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(rot);
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.2)"; ctx.shadowBlur = 20; ctx.shadowOffsetY = 8; ctx.fillStyle = "#FFFFFF"; roundRect(ctx, -b.w / 2 + ins, -b.h / 2 + ins, b.w - ins * 2, b.h - ins * 2, 22); ctx.fill(); ctx.restore();
      photo(ctx, a, i, { x: -b.w / 2 + ins + 9, y: -b.h / 2 + ins + 9, w: b.w - ins * 2 - 18, h: b.h - ins * 2 - 18 }, "rect", 15);
      ctx.restore();
    }
    ctx.save(); if (pos === "mid") { ctx.shadowColor = "rgba(0,0,0,.18)"; ctx.shadowBlur = 22; } ctx.fillStyle = p.bg; ctx.fillRect(0, ty, W, th); ctx.restore();
    st.draw(65, W - 130, ty + 42, "center");
    if (hasCta) smallCta(ctx, a, f, 65, W - 130, ty + th - 36, p.fg, hiBg, "center", inkOn(hiBg));
    return;
  }

  if (m.kind === "stamps4") {
    // Четыре фото-«марки» с зубчатым краем и подписью, заголовок сверху или между рядами.
    const pos = m.pos === "mid" ? "mid" : "top";
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    const st = sprStack(ctx, a, f, { maxW: W - 130, maxH: pos === "mid" ? 320 : 380, ink: p.fg, accent: hiBg, just: true, kmin: 2, kmax: 3, num: true });
    const th = Math.round(st.h + 78 + (hasCta ? 60 : 0)), rh = (H - th - 30) / 2, cwid = (W - 40) / 2;
    const ty = pos === "top" ? 26 : Math.round(20 + rh);
    for (let i = 0; i < 4; i++) {
      const rI = Math.floor(i / 2), c = i % 2, y0 = pos === "top" ? 26 + th + rI * rh : 20 + rI * (rh + th), w = cwid - 26, h = rh - 26, t = cap.length ? cap[i % cap.length].toLocaleUpperCase() : "", capH = t ? 50 : 0;
      ctx.save(); ctx.translate(20 + c * cwid + cwid / 2, y0 + rh / 2); ctx.rotate(((i + rI) % 2 ? 1 : -1) * 0.022);
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.24)"; ctx.shadowBlur = 22; ctx.shadowOffsetY = 8; ctx.fillStyle = "#FFFDF8"; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.restore();
      ctx.fillStyle = p.bg; const nx = Math.round(w / 30), ny = Math.round(h / 30);
      for (let k = 0; k <= nx; k++) for (const yy of [-h / 2, h / 2]) { ctx.beginPath(); ctx.arc(-w / 2 + (w * k) / nx, yy, 8, 0, Math.PI * 2); ctx.fill(); }
      for (let k = 1; k < ny; k++) for (const xx of [-w / 2, w / 2]) { ctx.beginPath(); ctx.arc(xx, -h / 2 + (h * k) / ny, 8, 0, Math.PI * 2); ctx.fill(); }
      photo(ctx, a, i, { x: -w / 2 + 24, y: -h / 2 + 24, w: w - 48, h: h - 48 - capH });
      if (t) sprLine(ctx, t, f.sans, 800, 24, -w / 2 + 30, w - 60, h / 2 - 34, mix(p.fg, "#FFFFFF", 0.1), "center", 2.5);
      ctx.restore();
    }
    st.draw(65, W - 130, ty + 34, "center");
    if (hasCta) smallCta(ctx, a, f, 65, W - 130, ty + th - 30, p.fg, hiBg, "center", inkOn(hiBg));
    return;
  }

  if (m.kind === "thumbs") {
    // Текстовый пин с мини-фото: плакатный заголовок на цветном поле и ряд (или сетка) скруглённых кадров.
    const n = m.n === 6 ? 6 : 4, g = 14, r = s.radius ?? 20, ctaH = hasCta ? 84 : 0;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    let y = 58;
    if (label) { sprLine(ctx, label.toLocaleUpperCase(), f.sans, 800, 28, 60, W - 120, y + 28, hiBg, "center", 6); y += 62; }
    const st = sprStack(ctx, a, f, { maxW: W - 120, maxH: n === 6 ? 540 : 620, ink: p.fg, accent: hiBg, just: true, kmin: 3, kmax: 5, num: true });
    st.draw(60, W - 120, y); y += st.h + 48;
    const rem = H - y - 56 - ctaH, iw = W - 120;
    if (n === 6) { const tw = (iw - g * 2) / 3, th2 = (rem - g) / 2; for (let i = 0; i < 6; i++) tile(i, { x: 60 + (i % 3) * (tw + g), y: y + Math.floor(i / 3) * (th2 + g), w: tw, h: th2 }, r); }
    else { const tw = (iw - g * 3) / 4; for (let i = 0; i < 4; i++) tile(i, { x: 60 + i * (tw + g), y, w: tw, h: rem }, r); }
    if (hasCta) smallCta(ctx, a, f, 60, W - 120, H - 54, p.fg, hiBg, "center", inkOn(hiBg));
    return;
  }

  /* ===== Е. Коллажи на 6 фото ===== */

  if (m.kind === "ring6") {
    // Шесть фото вокруг карточки с заголовком: по два сверху и снизу, по одному узкому по бокам.
    const mg = 22, g = s.gutter ?? 12, r = s.radius ?? 18, rowH = 440, sideW = 168, my = mg + rowH + g, mh = H - 2 * (mg + rowH + g), hw = (W - mg * 2 - g) / 2;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    tile(0, { x: mg, y: mg, w: hw, h: rowH }, r); tile(1, { x: mg + hw + g, y: mg, w: hw, h: rowH }, r);
    tile(2, { x: mg, y: my, w: sideW, h: mh }, r); tile(3, { x: W - mg - sideW, y: my, w: sideW, h: mh }, r);
    tile(4, { x: mg, y: my + mh + g, w: hw, h: rowH }, r); tile(5, { x: mg + hw + g, y: my + mh + g, w: hw, h: rowH }, r);
    const cb: Box = { x: mg + sideW + g, y: my, w: W - 2 * (mg + sideW + g), h: mh }, inv = !!m.inv, fill = inv ? acc : p.soft, ink = inv ? inkOn(acc, p.onAccent) : p.fg, hi = inv ? (ratio(acc2, acc) >= 2.6 ? acc2 : ink) : fitContrast(acc, fill, 3);
    ctx.fillStyle = fill; roundRect(ctx, cb.x, cb.y, cb.w, cb.h, r); ctx.fill();
    if (!inv) { ctx.save(); ctx.strokeStyle = acc; ctx.lineWidth = 5; roundRect(ctx, cb.x + 12, cb.y + 12, cb.w - 24, cb.h - 24, Math.max(0, r - 6)); ctx.stroke(); ctx.restore(); }
    const st = sprStack(ctx, a, f, { maxW: cb.w - 84, maxH: cb.h - 100 - (hasCta ? 70 : 0), ink, accent: hi, just: true, kmin: 2, kmax: 5, num: true });
    const bh = st.h + (hasCta ? 76 : 0), y0 = cb.y + (cb.h - bh) / 2;
    st.draw(cb.x + 42, cb.w - 84, y0, "center");
    if (hasCta) smallCta(ctx, a, f, cb.x + 42, cb.w - 84, y0 + st.h + 62, ink, hi, "center", inkOn(hi));
    return;
  }

  if (m.kind === "tiles6") {
    // Сетка 3×3: шесть фото, широкая цветная плитка с заголовком и плитка с числом идей.
    const mg = 20, g = s.gutter ?? 12, r = s.radius ?? 20, cw = (W - mg * 2 - g * 2) / 3, ch = (H - mg * 2 - g * 2) / 3, flip = !!m.flip, row = m.v === 2 ? 1 : flip ? 2 : 0;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    const X = (c: number) => mg + c * (cw + g), Y = (k: number) => mg + k * (ch + g);
    const tc0 = flip ? 1 : 0, t1: Box = { x: X(tc0), y: Y(row), w: cw * 2 + g, h: ch }, nr = m.v === 2 ? (flip ? 0 : 2) : flip ? 0 : 2, nc = flip ? 0 : 2, t2: Box = { x: X(nc), y: Y(nr), w: cw, h: ch };
    let i = 0;
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) { if (k === row && (c === tc0 || c === tc0 + 1)) continue; if (k === nr && c === nc) continue; if (i < 6) tile(i++, { x: X(c), y: Y(k), w: cw, h: ch }, r); }
    // При v=2 свободных клеток семь: последняя закрывается второй цветной плиткой с годом.
    const ink1 = inkOn(acc, p.onAccent), hi2 = ratio(acc2, acc) >= 2.6 ? acc2 : ink1, fill2 = ratio(acc2, p.bg) >= 1.25 ? acc2 : mix(acc, p.bg, 0.72), ink2 = inkOn(fill2, p.fg);
    ctx.fillStyle = acc; roundRect(ctx, t1.x, t1.y, t1.w, t1.h, r); ctx.fill();
    const st = sprStack(ctx, a, f, { maxW: t1.w - 84, maxH: t1.h - 100 - (hasCta ? 64 : 0), ink: ink1, accent: hi2, just: true, kmin: 2, kmax: 4, num: false });
    const bh = st.h + (hasCta ? 70 : 0), y0 = t1.y + (t1.h - bh) / 2;
    st.draw(t1.x + 42, t1.w - 84, y0, "center");
    if (hasCta) smallCta(ctx, a, f, t1.x + 42, t1.w - 84, y0 + st.h + 58, ink1, hi2, "center", acc);
    ctx.fillStyle = fill2; roundRect(ctx, t2.x, t2.y, t2.w, t2.h, r); ctx.fill();
    if (num) { RS.numBadge = true; sprLine(ctx, num, f.title, wgt, 190, t2.x + 24, t2.w - 48, t2.y + t2.h * 0.52, ink2, "center"); sprLine(ctx, ideasWord(RS.lang, Number(num)).toLocaleUpperCase(), f.sans, 800, 32, t2.x + 24, t2.w - 48, t2.y + t2.h * 0.52 + 58, ink2, "center", 4); if (year) sprLine(ctx, year, f.sans, 800, 30, t2.x + 24, t2.w - 48, t2.y + t2.h - 44, ink2, "center", 6); }
    else if (year) sprLine(ctx, year, f.title, wgt, 130, t2.x + 24, t2.w - 48, t2.y + t2.h * 0.58, ink2, "center");
    return;
  }

  /* ===== Ж. Новые форматы ===== */

  if (m.kind === "searchbar") {
    // Строка поиска с запросом и подсказками, фото и крупный заголовок.
    const light = !!m.inv, x0 = 50, bw = W - 100, barH = 108, tags = cap.slice(0, 3);
    const head = 60 + barH + (tags.length ? 28 + 50 : 0) + 34;
    const q0 = ((a.text as { query?: string }).query || a.text.title.replace(/^\d+\s+/, "")).toLocaleLowerCase(), q = q0 + (year && !/20\d\d/.test(q0) ? " " + year : "");
    const st = sprStack(ctx, a, f, { maxW: W - 130, maxH: 360, ink: light ? p.fg : "#FFFFFF", accent: light ? hiBg : lightAcc, just: true, kmin: 1, kmax: 3, num: true });
    const bh = Math.round(st.h + 100 + (hasCta ? 72 : 0));
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    const pb: Box = { x: 0, y: head, w: W, h: H - head - (light ? bh : 0) }, info = bleed("bottom", pb);
    if (!light) { const deep = mix(info.pc, "#0A0A10", 0.76); shade("bottom", bh + 300, 0.94, deep); }
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.16)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8; ctx.fillStyle = "#FFFFFF"; roundRect(ctx, x0, 60, bw, barH, barH / 2); ctx.fill(); ctx.restore();
    ctx.save(); ctx.strokeStyle = rgba(p.fg, 0.16); ctx.lineWidth = 2.5; roundRect(ctx, x0, 60, bw, barH, barH / 2); ctx.stroke();
    ctx.strokeStyle = "#6E6E73"; ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.beginPath(); ctx.arc(x0 + 62, 60 + barH / 2 - 4, 19, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x0 + 76, 60 + barH / 2 + 11); ctx.lineTo(x0 + 90, 60 + barH / 2 + 25); ctx.stroke(); ctx.restore();
    sprLine(ctx, q, f.sans, 600, 46, x0 + 112, bw - 112 - 120, 60 + barH / 2 + 16, "#1C1C1E", "left");
    ctx.fillStyle = acc; ctx.beginPath(); ctx.arc(x0 + bw - 54, 60 + barH / 2, 36, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.strokeStyle = inkOn(acc, p.onAccent); ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath(); const ax0 = x0 + bw - 54, ay0 = 60 + barH / 2; ctx.moveTo(ax0 - 13, ay0); ctx.lineTo(ax0 + 13, ay0); ctx.moveTo(ax0 + 3, ay0 - 11); ctx.lineTo(ax0 + 14, ay0); ctx.lineTo(ax0 + 3, ay0 + 11); ctx.stroke(); ctx.restore();
    if (tags.length) sprChips(ctx, f.sans, tags, x0 + 6, 60 + barH + 28, bw - 12, 22, mix(acc, p.bg, 0.84), p.fg, "left", rgba(p.fg, 0.16));
    const ty = H - bh + 50;
    if (!light) { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 14; st.draw(65, W - 130, ty, "center"); ctx.restore(); } else st.draw(65, W - 130, ty, "center");
    if (hasCta) smallCta(ctx, a, f, 65, W - 130, H - 50, light ? p.fg : "#FFFFFF", light ? hiBg : lightAcc, "center", inkOn(light ? hiBg : lightAcc));
    return;
  }

  if (m.kind === "ask") {
    // Диалог: белое «сообщение» с вопросом и цветное — с заголовком.
    const { pos } = bleed();
    const subQ = ((a.text as { sub?: string }).sub || "").trim();
    const q = RS.lang ? "" : /\?\s*$/.test(subQ) ? subQ : ["Which one would you try first?", "Need fresh ideas this season?", "Looking for your next favorite?", "Not sure what to try next?"][seed % 4];
    const ink1 = inkOn(acc, p.onAccent), hi2 = ratio(acc2, acc) >= 2.6 ? acc2 : ink1;
    const st = sprStack(ctx, a, f, { maxW: 740, maxH: 440, ink: ink1, accent: hi2, kmax: 3, cap: s.title.max * 1.7, num: true });
    setFont(ctx, f.sans, 700, 52); const ql = q ? sprWrap(ctx, q, 660, 2) : [], qw = ql.length ? Math.max(...ql.map((l) => ctx.measureText(l).width)) + 96 : 0, qh = ql.length ? ql.length * 66 + 62 : 0;
    const b2w = st.width + 104, b2h = st.h + 96, total = qh + (qh ? 30 : 0) + b2h;
    shade(pos, total + 330, 0.4);
    let y = pos === "top" ? 74 : H - total - (hasCta ? 176 : 96);
    const bubble = (b: Box, fill: string, right: boolean) => { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.26)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8; ctx.fillStyle = fill; roundRect(ctx, b.x, b.y, b.w, b.h, 44); ctx.fill(); ctx.restore();
      ctx.fillStyle = fill; ctx.beginPath(); const tx = right ? b.x + b.w - 22 : b.x + 22, d = right ? 1 : -1; ctx.moveTo(tx - d * 46, b.y + b.h - 34); ctx.quadraticCurveTo(tx + d * 4, b.y + b.h - 8, tx + d * 34, b.y + b.h + 14); ctx.quadraticCurveTo(tx - d * 4, b.y + b.h + 6, tx - d * 30, b.y + b.h - 4); ctx.closePath(); ctx.fill(); };
    if (ql.length) { bubble({ x: 54, y, w: qw, h: qh }, "#FFFFFF", false); setFont(ctx, f.sans, 700, 52); ctx.fillStyle = "#1C1C1E"; ql.forEach((l, i) => drawTracked(ctx, l, 54 + 48, y + 82 + i * 66, 0)); y += qh + 30; }
    const b2: Box = { x: W - 54 - b2w, y, w: b2w, h: b2h }; bubble(b2, acc, true);
    st.draw(b2.x + 52, st.width, b2.y + 48, "left");
    ctaOnPhoto();
    return;
  }

  if (m.kind === "zoom") {
    // Кадр и вставка: большое фото и второе фото в скруглённой белой рамке с ярлыком; заголовок на листе снизу.
    const st = sprStack(ctx, a, f, { maxW: W - 130, maxH: 360, ink: p.fg, accent: hiBg, just: true, kmin: 1, kmax: 3, num: true });
    const bh = Math.round(st.h + 112 + (hasCta ? 70 : 0)), by = H - bh, pb: Box = { x: 0, y: 0, w: W, h: by + 60 };
    const { crop, img, subj } = bleed("bottom", pb);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = -6; ctx.fillStyle = p.bg; roundRect(ctx, 0, by, W, bh + 80, 56); ctx.fill(); ctx.restore();
    st.draw(65, W - 130, by + 64, "center");
    if (hasCta) smallCta(ctx, a, f, 65, W - 130, H - 46, p.fg, hiBg, "center", inkOn(hiBg));
    const L = 400, sfx = subj ? (subj.x0 + subj.x1) / 2 : 0.5, lxp = (m.flip ? sfx <= 0.5 : sfx > 0.62) ? 48 : W - L - 48, lyp = by - L - 64;
    void crop; void img;
    ctx.save(); ctx.translate(lxp + L / 2, lyp + L / 2); ctx.rotate(lxp < W / 2 ? -0.03 : 0.03); ctx.translate(-(lxp + L / 2), -(lyp + L / 2));
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.36)"; ctx.shadowBlur = 32; ctx.shadowOffsetY = 12; ctx.fillStyle = "#FFFFFF"; roundRect(ctx, lxp - 12, lyp - 12, L + 24, L + 24, 52); ctx.fill(); ctx.restore();
    tile(1, { x: lxp, y: lyp, w: L, h: L }, 42);
    ctx.restore();
    const t = cap.length ? cap[seed % cap.length] : "";
    if (t) tag(ctx, f.sans, t, lxp + L / 2, lyp + L - 30, 24, acc, { center: true, radius: 26 });
    return;
  }

  if (m.kind === "boardui") {
    // «Доска»: обложка из трёх фото в общей скруглённой рамке, название и строка «N идей» — как сохранённая подборка.
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    const bx = 50, bw = W - 100, g = 10, flip = !!m.flip;
    const st = sprStack(ctx, a, f, { maxW: bw - 20, maxH: 300, ink: p.fg, accent: hiBg, kmax: 3, num: false });
    const bhh = H - 56 - 46 - st.h - 34 - 60 - 64, lw = Math.round((bw - g) * 0.66), sw = bw - lw - g, by0 = 56;
    ctx.save(); roundRect(ctx, bx, by0, bw, bhh, 46); ctx.clip();
    tile(0, { x: flip ? bx + sw + g : bx, y: by0, w: lw, h: bhh }); tile(1, { x: flip ? bx : bx + lw + g, y: by0, w: sw, h: (bhh - g) / 2 }); tile(2, { x: flip ? bx : bx + lw + g, y: by0 + (bhh - g) / 2 + g, w: sw, h: (bhh - g) / 2 });
    ctx.restore();
    let y = by0 + bhh + 46; st.draw(bx + 10, bw - 20, y, "left"); y += st.h + 34;
    const meta = [num ? `${num} ${ideasWord(RS.lang, Number(num)).toLocaleLowerCase()}` : "", label || year].filter(Boolean).join("  ·  ");
    if (num) RS.numBadge = true;
    const hasBtn = hasCta;
    sprLine(ctx, meta, f.sans, 600, 38, bx + 10, bw - 20 - (hasBtn ? 400 : 0), y + 44, mix(p.fg, p.bg, 0.38), "left");
    if (hasBtn) tag(ctx, f.sans, a.text.cta || "", W - 60, y - 4, 28, acc, { right: true, radius: 30 });
    return;
  }

  /* ===== Круг 3 (аудит 26.12): прямые аналоги самых кликабельных форматов и приёмы из ресерча ===== */

  if (m.kind === "glasscard") {
    // Одна большая панель матового стекла с заголовком (аналог ИИ-шаблона frosted-glass-cover).
    const { pos, pc } = bleed(); sprBloom(ctx, 0.2);
    const dark = !m.inv, ink = dark ? "#FFFFFF" : p.fg, hi = dark ? lightAcc : fitContrast(acc, "#FFFFFF", 3.5), al = m.flip ? "left" as const : "center" as const;
    const cw = W - 120, iw = cw - 116, ix = 60 + 58;
    const st = sprStack(ctx, a, f, { maxW: iw, maxH: 430, ink, accent: hi, just: true, kmin: 2, kmax: 3, num: true });
    const labH = label ? 64 : 0, subH = sub ? 62 : 0, ch = Math.round(52 + labH + st.h + subH + 56);
    const cy0 = m.pos === "mid" ? Math.round((H - ch) * 0.58) : pos === "top" ? 70 : H - ch - (hasCta ? 170 : 70);
    ctaOnPhoto(H - 58);
    sprGlass(ctx, sprSnap(ctx), { x: 60, y: cy0, w: cw, h: ch }, 54, dark, m.v === 2 ? mix(pc, acc, 0.45) : undefined);
    let y = cy0 + 52;
    if (label) { sprLine(ctx, label.toLocaleUpperCase(), f.sans, 800, 28, ix, iw, y + 28, m.v === 2 ? "#FFFFFF" : hi, al, 6); y += labH; }
    st.draw(ix, iw, y, al); y += st.h;
    if (sub) sprLine(ctx, sub.toLocaleUpperCase(), f.sans, 700, 27, ix, iw, y + 48, ink, al, 3);
    return;
  }

  if (m.kind === "bigmin") {
    // Одно фото и очень крупный заголовок, больше ничего (аналог ИИ-шаблона big-type-minimal).
    const light = !!m.inv, { pos, pc } = bleed(); if (!light) sprBloom(ctx, 0.16);
    const deep = mix(pc, "#0A0A10", 0.78), ink = light ? p.fg : "#FFFFFF", hi = light ? fitContrast(acc, "#FFFFFF", 3.2) : lightAcc;
    const st = sprStack(ctx, a, f, { maxW: W - 100, maxH: 600, ink, accent: hi, just: true, kmin: 2, kmax: 4, num: true, cap: s.title.max * 3 });
    const zone = Math.round(st.h + (pos === "bottom" && hasCta ? 168 : 104));
    if (light) {
      const y0 = pos === "top" ? zone : H - zone, y1 = pos === "top" ? zone + 240 : H - zone - 240, gr = ctx.createLinearGradient(0, y0, 0, y1);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.5, "rgba(255,255,255,.6)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, W, H); tile(0, pos === "top" ? { x: 0, y: zone - 30, w: W, h: H - zone + 30 } : { x: 0, y: 0, w: W, h: H - zone + 30 }, 0);
      ctx.fillStyle = gr; ctx.fillRect(0, Math.min(y0, y1), W, 240); ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, pos === "top" ? 0 : H - zone, W, zone);
    } else { shade(pos, zone + 340, 0.93, deep); if (hasCta && pos === "top") shade("bottom", 230, 0.55, deep); }
    const ty = pos === "top" ? 58 : H - zone + 44;
    if (!light) { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.4)"; ctx.shadowBlur = 16; st.draw(50, W - 100, ty, "center"); ctx.restore(); } else st.draw(50, W - 100, ty, "center");
    if (hasCta && !(light && pos === "top")) smallCta(ctx, a, f, 50, W - 100, H - 56, pos === "top" ? "#FFFFFF" : ink, pos === "top" ? lightAcc : hi, "center", inkOn(pos === "top" ? lightAcc : hi));
    return;
  }

  if (m.kind === "echo") {
    // Плакат с «эхом»: под заголовком — его контурные повторы со сдвигом (весенняя версия нашего самого кликабельного Canvas echo-outline).
    const top = m.pos !== "bottom", so = { maxW: W - 150, maxH: 460, ink: p.fg, accent: hiBg, just: true, kmin: 2, kmax: 3, num: true, lead: 0.56 };
    const st = sprStack(ctx, a, f, so), dy = Math.round(st.size * 0.085), nE = 3;
    const th = Math.round(56 + st.h + dy * nE + 54 + (hasCta ? 62 : 0)), ty = top ? 0 : H - th, edge = top ? th : ty;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    tile(0, top ? { x: 0, y: th, w: W, h: H - th } : { x: 0, y: 0, w: W, h: H - th }, 0);
    ctx.fillStyle = acc; ctx.fillRect(0, top ? th - 10 : ty, W, 10);
    const host = getHost(), lc = host.createCanvas(W, th), lx = lc.getContext("2d");
    const st2 = sprStack(lx, a, f, { ...so, ink: hiBg, accent: hiBg }), R0 = Math.max(3, st.size * 0.018);
    for (let k = 0; k < 14; k++) { const an = (k / 14) * Math.PI * 2; st2.draw(75 + Math.cos(an) * R0, W - 150, 56 + Math.sin(an) * R0, "center"); }
    (lx as unknown as { globalCompositeOperation: string }).globalCompositeOperation = "destination-out";
    st2.draw(75, W - 150, 56, "center");
    const oi = (host.snapshot ? host.snapshot(lc) : lc) as unknown as CanvasImageSource;
    for (let k = nE; k >= 1; k--) { ctx.save(); (ctx as unknown as { globalAlpha: number }).globalAlpha = k === 1 ? 0.95 : k === 2 ? 0.6 : 0.32; ctx.drawImage(oi, 0, ty + (top ? 0 : 10) + k * dy); ctx.restore(); }
    st.draw(75, W - 150, ty + (top ? 0 : 10) + 56, "center");
    if (hasCta) smallCta(ctx, a, f, 75, W - 150, ty + th - (top ? 44 : 34), p.fg, hiBg, "center", inkOn(hiBg));
    if (label) tag(ctx, f.sans, label, 55, edge - 27, 26, p.fg, { radius: 27 });
    return;
  }

  if (m.kind === "sticker") {
    // Число-наклейка: фото, крупная «звезда» с числом идей и плакатный заголовок (весенняя версия Canvas number-sticker).
    const light = !!m.inv, ink = light ? p.fg : "#FFFFFF", hi = light ? hiBg : lightAcc;
    const st = sprStack(ctx, a, f, { maxW: W - 120, maxH: 440, ink, accent: hi, just: true, kmin: 2, kmax: 3, num: false });
    const bh = Math.round(st.h + 104 + (hasCta ? 70 : 0));
    let info: ReturnType<typeof bleed>;
    if (light) { ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H); info = bleed("bottom", { x: 0, y: 0, w: W, h: H - bh }); ctx.fillStyle = acc; ctx.fillRect(0, H - bh, W, 10); }
    else { info = bleed("bottom"); sprBloom(ctx, 0.18); shade("bottom", bh + 330, 0.93, mix(info.pc, "#0A0A10", 0.78)); }
    if (!light) { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.4)"; ctx.shadowBlur = 16; st.draw(60, W - 120, H - bh + 56, "center"); ctx.restore(); } else st.draw(60, W - 120, H - bh + 60, "center");
    if (hasCta) smallCta(ctx, a, f, 60, W - 120, H - 48, ink, hi, "center", inkOn(hi));
    const sj = info.subj, sfx = sj ? (sj.x0 + sj.x1) / 2 : 0.5, right = m.flip ? sfx > 0.5 : sfx <= 0.5, R1 = 158, cx = right ? W - 196 : 196, cy = light ? H - bh - 126 : H - bh - 150;
    const burst = (r: number) => { ctx.beginPath(); const nP = 18; for (let i = 0; i < nP * 2; i++) { const rr = i % 2 ? r * 0.87 : r, an = (i / (nP * 2)) * Math.PI * 2; if (i) ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); else ctx.moveTo(rr, 0); } ctx.closePath(); };
    RS.numBadge = true;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(right ? 0.12 : -0.12);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.32)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 10; ctx.fillStyle = "#FFFFFF"; burst(R1 + 13); ctx.fill(); ctx.restore();
    ctx.fillStyle = acc; burst(R1); ctx.fill();
    const sInk = inkOn(acc, p.onAccent), big = num || year;
    if (num) {
      sprLine(ctx, big, f.title, wgt, 176, -R1 * 0.74, R1 * 1.48, 34, sInk, "center");
      sprLine(ctx, ideasWord(RS.lang, Number(num)).toLocaleUpperCase(), f.sans, 800, 34, -R1 * 0.6, R1 * 1.2, 84, sInk, "center", 4);
    } else if (big) sprLine(ctx, big, f.title, wgt, 120, -R1 * 0.74, R1 * 1.48, 42, sInk, "center");
    ctx.restore();
    return;
  }

  if (m.kind === "smallbig") {
    // Мелко и крупно: главное слово во всю ширину, остальной заголовок — маленькими строками (весенняя версия Canvas small-big).
    const top = m.pos !== "bottom", upper = s.title.case === "upper";
    const ws = titleText(a.text.title, upper ? "upper" : "title").split(" ").filter(Boolean).filter((w) => !/^20\d\d$/.test(w));
    const nrm = (x: string) => x.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, ""), fw = (a.text.focus || "").split(/\s+/).map(nrm).filter(Boolean);
    const NOUN = /^(outfits?|nails?|hair|hairstyles?|haircuts?|shoes|dress(es)?|sundress(es)?|looks?|styles?|trends?|designs?|makeup|wardrobe|accessories|workwear|overalls|balayage|highlights|bangs|manicure|braids|bobs?|curls|jeans|skirts?|tops|jackets?|sandals|bags?|colors?|ideas)$/i;
    let hI = ws.findIndex((w) => NOUN.test(nrm(w))); if (hI < 0) hI = ws.findIndex((w) => fw.includes(nrm(w))); if (hI < 0) hI = ws.reduce((b, w, i) => (w.length > ws[b].length ? i : b), 0);
    const bigW = ws[hI] ?? "", pre = [num, ...ws.slice(0, hI)].filter(Boolean).join(" ").toLocaleUpperCase(), post = [...ws.slice(hI + 1), year].filter(Boolean).join(" ").toLocaleUpperCase();
    if (num) RS.numBadge = true;
    const x0 = 60, iw = W - 120, cap = s.title.max * 3.1;
    let bz = cap; setFont(ctx, f.title, wgt, bz); let bwid = ctx.measureText(bigW).width; if (bwid > iw) { bz *= iw / bwid; setFont(ctx, f.title, wgt, bz); bwid = ctx.measureText(bigW).width; }
    const mm = ctx.measureText(bigW), bA = mm.actualBoundingBoxAscent || bz * 0.72, bD = Math.max(0, mm.actualBoundingBoxDescent || 0);
    const sz = 62, lineH = 84, th = Math.round(56 + (pre ? lineH : 0) + bA + bD + (post ? lineH + 6 : 0) + 50 + (hasCta ? 62 : 0)), ty = top ? 0 : H - th, edge = top ? th : ty;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    tile(0, top ? { x: 0, y: th, w: W, h: H - th } : { x: 0, y: 0, w: W, h: H - th }, 0);
    ctx.fillStyle = acc; ctx.fillRect(0, top ? th - 10 : ty, W, 10);
    let y = ty + (top ? 0 : 10) + 56;
    const small = (t: string, yy: number) => {
      setFont(ctx, f.sans, 800, sz); const tw = Math.min(iw - 150, trackedWidth(ctx, t, sz * 0.12)), z = sprLine(ctx, t, f.sans, 800, sz, x0 + 75, iw - 150, yy, p.fg, "center", sz * 0.12), lw = (iw - tw) / 2 - 26;
      void z; if (lw > 30) { ctx.fillStyle = acc; ctx.fillRect(x0, yy - sz * 0.36 - 3, lw, 6); ctx.fillRect(x0 + iw - lw, yy - sz * 0.36 - 3, lw, 6); }
    };
    if (pre) { small(pre, y + sz * 0.74); y += lineH; }
    setFont(ctx, f.title, wgt, bz); ctx.fillStyle = hiBg; ctx.fillText(bigW, x0 + (iw - bwid) / 2, y + bA); y += bA + bD;
    if (post) small(post, y + 6 + sz * 0.9);
    if (hasCta) smallCta(ctx, a, f, x0, iw, ty + th - (top ? 44 : 34), p.fg, hiBg, "center", inkOn(hiBg));
    if (label) tag(ctx, f.sans, label, 55, edge - 27, 26, p.fg, { radius: 27 });
    return;
  }

  if (m.kind === "badge") {
    // Сетка фото и карточка с заголовком в центре (аналог ИИ-шаблона center-badge-quad): 4 фото 2×2 или 6 фото 3×2.
    const n = m.n === 6 ? 6 : 4, colsN = n === 6 ? 3 : 2, g = s.gutter ?? 10, cwid = (W - g * (colsN - 1)) / colsN, rh = (H - g) / 2;
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < n; i++) tile(i, { x: (i % colsN) * (cwid + g), y: Math.floor(i / colsN) * (rh + g), w: cwid, h: rh }, 0);
    const glass = m.v === 2, inv = !!m.inv, cw = 720, fill = inv ? acc : p.bg;
    const ink = glass ? "#FFFFFF" : inv ? inkOn(acc, p.onAccent) : p.fg, hi = glass ? lightAcc : inv ? (ratio(acc2, acc) >= 2.6 ? acc2 : ink) : hiBg;
    const st = sprStack(ctx, a, f, { maxW: cw - 104, maxH: 370, ink, accent: hi, just: true, kmin: 2, kmax: 3, num: true });
    const ch = Math.round(st.h + 104 + (hasCta ? 62 : 0)), cx0 = (W - cw) / 2, cy0 = Math.round((H - ch) / 2), rad = 40;
    if (glass) sprGlass(ctx, sprSnap(ctx), { x: cx0, y: cy0, w: cw, h: ch }, rad, true, acc);
    else {
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 34; ctx.shadowOffsetY = 12; ctx.fillStyle = fill; roundRect(ctx, cx0, cy0, cw, ch, rad); ctx.fill(); ctx.restore();
      ctx.save(); ctx.strokeStyle = inv ? rgba(ink, 0.55) : acc; ctx.lineWidth = 5; roundRect(ctx, cx0 + 13, cy0 + 13, cw - 26, ch - 26, rad - 10); ctx.stroke(); ctx.restore();
    }
    st.draw(cx0 + 52, cw - 104, cy0 + 54, "center");
    if (hasCta) smallCta(ctx, a, f, cx0 + 52, cw - 104, cy0 + ch - 42, ink, hi, "center", inkOn(hi));
    return;
  }

  if (m.kind === "scrap") {
    // Скрапбук (тренд «сделано руками»): два снимка на скотче на бумаге в точку и заголовок от руки.
    const top = m.pos === "top";
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = rgba(p.fg, 0.13); for (let yy = 34; yy < H; yy += 46) for (let xx = 34; xx < W; xx += 46) { ctx.beginPath(); ctx.arc(xx, yy, 2.6, 0, Math.PI * 2); ctx.fill(); }
    const st = sprStack(ctx, a, f, { maxW: W - 110, maxH: 420, ink: p.fg, accent: hiBg, kmax: 3, cap: s.title.max * 2.2, num: true, lead: 0.5 });
    const th = Math.round(st.h + 128 + (hasCta ? 60 : 0)), py = top ? th : 44, ph = H - th - 44;
    const print = (i: number, cx: number, cy: number, w: number, h: number, rot: number, tapeCol: string) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12; ctx.fillStyle = "#FFFFFF"; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.restore();
      photo(ctx, a, i, { x: -w / 2 + 18, y: -h / 2 + 18, w: w - 36, h: h - 36 });
      ctx.save(); ctx.translate(0, -h / 2 + 2); ctx.rotate(-rot * 1.6); ctx.fillStyle = rgba(tapeCol, 0.82); ctx.fillRect(-88, -25, 176, 50); ctx.fillStyle = "rgba(255,255,255,.22)"; ctx.fillRect(-88, -25, 176, 12); ctx.restore();
      ctx.restore();
    };
    const w1 = 620, h1 = Math.min(ph - 30, 900), w2 = 530, h2 = Math.min(ph - 150, 740), sw = !!m.flip;
    print(0, (sw ? W - 44 - w1 / 2 : 44 + w1 / 2), py + h1 / 2 + 14, w1, h1, sw ? 0.03 : -0.03, acc2);
    print(1, (sw ? 40 + w2 / 2 : W - 40 - w2 / 2), py + ph - h2 / 2 - 4, w2, h2, sw ? -0.045 : 0.045, mix(acc, "#FFFFFF", 0.35));
    const ty = top ? 60 : H - th + 76;
    st.draw(55, W - 110, ty, "center");
    const hb = st.hotBox;
    if (hb) { ctx.save(); ctx.strokeStyle = acc; ctx.lineWidth = Math.max(6, hb.h * 0.09); ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(hb.x - 6, hb.y + hb.h + hb.h * 0.2); ctx.quadraticCurveTo(hb.x + hb.w / 2, hb.y + hb.h + hb.h * 0.1, hb.x + hb.w + 8, hb.y + hb.h + hb.h * 0.22); ctx.stroke(); ctx.restore(); }
    if (hasCta) smallCta(ctx, a, f, 70, W - 140, (top ? th : H) - 34, p.fg, hiBg, "center", inkOn(hiBg));
    return;
  }

  if (m.kind === "plaid") {
    // Клетка (тренд Plaidstruck): пастельная клетка-фон, фото в скруглённом окне, заголовок на белой карточке.
    const top = m.pos === "top", cell = 78;
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = rgba(acc, 0.24); for (let x = 0; x < W; x += cell * 2) ctx.fillRect(x, 0, cell, H); for (let y = 0; y < H; y += cell * 2) ctx.fillRect(0, y, W, cell);
    ctx.fillStyle = rgba(acc2, 0.7); for (let x = cell * 1.5 - 3; x < W; x += cell * 2) ctx.fillRect(x, 0, 6, H); for (let y = cell * 1.5 - 3; y < H; y += cell * 2) ctx.fillRect(0, y, W, 6);
    const hiP = fitContrast(acc2, "#FFFFFF", 3.2), cw = W - 150, st = sprStack(ctx, a, f, { maxW: cw - 96, maxH: 380, ink: p.fg, accent: hiP, just: true, kmin: 2, kmax: 3, num: true });
    const ch = Math.round(st.h + 100 + (hasCta ? 60 : 0)), cy0 = top ? 48 : H - 48 - ch, pb: Box = { x: 52, y: top ? cy0 + ch - 70 : 52, w: W - 104, h: H - 104 - ch + 70 };
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 28; ctx.shadowOffsetY = 10; ctx.fillStyle = "#FFFFFF"; roundRect(ctx, pb.x - 12, pb.y - 12, pb.w + 24, pb.h + 24, 58); ctx.fill(); ctx.restore();
    tile(0, pb, 48);
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.26)"; ctx.shadowBlur = 28; ctx.shadowOffsetY = 10; ctx.fillStyle = "#FFFFFF"; roundRect(ctx, 75, cy0, cw, ch, 38); ctx.fill(); ctx.restore();
    ctx.save(); ctx.strokeStyle = acc; ctx.lineWidth = 5; roundRect(ctx, 75 + 12, cy0 + 12, cw - 24, ch - 24, 28); ctx.stroke(); ctx.restore();
    st.draw(75 + 48, cw - 96, cy0 + 52, "center");
    if (hasCta) smallCta(ctx, a, f, 75 + 48, cw - 96, cy0 + ch - 40, p.fg, hiP, "center", inkOn(hiP));
    return;
  }

  // note: бумажная записка со скотчем поверх фото, заголовок «от руки».
  const { pos } = bleed();
  const st = sprStack(ctx, a, f, { maxW: 690, maxH: 430, ink: p.fg, accent: hiBg, kmax: 3, cap: s.title.max * 2.1, num: true, lead: 0.5 });
  const nw = 800, nh = Math.max(360, st.h + 140), ncx = W / 2 + (m.flip ? 50 : -50), ncy = pos === "top" ? 96 + nh / 2 : H - nh / 2 - (hasCta ? 200 : 110), rot = m.flip ? 0.04 : -0.04;
  ctaOnPhoto();
  ctx.save(); ctx.translate(ncx, ncy); ctx.rotate(rot);
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.34)"; ctx.shadowBlur = 34; ctx.shadowOffsetY = 14; ctx.fillStyle = p.bg; ctx.beginPath(); ctx.moveTo(-nw / 2, -nh / 2); ctx.lineTo(nw / 2, -nh / 2); ctx.lineTo(nw / 2, nh / 2 - 70); ctx.lineTo(nw / 2 - 70, nh / 2); ctx.lineTo(-nw / 2, nh / 2); ctx.closePath(); ctx.fill(); ctx.restore();
  ctx.fillStyle = mix(p.bg, "#000000", 0.16); ctx.beginPath(); ctx.moveTo(nw / 2, nh / 2 - 70); ctx.lineTo(nw / 2 - 70, nh / 2 - 70); ctx.lineTo(nw / 2 - 70, nh / 2); ctx.closePath(); ctx.fill();
  ctx.save(); ctx.translate(0, -nh / 2 + 2); ctx.rotate(0.03); ctx.fillStyle = rgba(acc2, 0.78); ctx.fillRect(-84, -24, 168, 48); ctx.fillStyle = "rgba(255,255,255,.2)"; ctx.fillRect(-84, -24, 168, 11); ctx.restore();
  st.draw(-345, 690, -st.h / 2 + 8, "center");
  const hb = st.hotBox;
  if (hb) { ctx.save(); ctx.strokeStyle = acc; ctx.lineWidth = Math.max(6, hb.h * 0.09); ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(hb.x - 6, hb.y + hb.h + hb.h * 0.2); ctx.quadraticCurveTo(hb.x + hb.w / 2, hb.y + hb.h + hb.h * 0.12, hb.x + hb.w + 8, hb.y + hb.h + hb.h * 0.22); ctx.stroke(); ctx.restore(); }
  ctx.restore();
};
LAYOUTS.spr = drawSpr;

LAYOUTS.deco = drawDeco; LAYOUTS["deco-multi"] = drawDeco;
LAYOUTS.bigtype = drawBigtype; LAYOUTS.glass = drawGlass; LAYOUTS["badge-quad"] = drawBadgeQuad; LAYOUTS.collage = drawCollage;

/** Призыв у нижнего края пина: ярлык с текстом и стрелкой вниз либо одна круглая стрелка. Указывает на кнопку перехода под пином. */
function edgeCta(ctx: Ctx2D, f: { sans: string }, p: CanvasPalette, label: string) {
  const fill = ratio(p.accent, "#FFFFFF") >= 2.2 || lum(p.accent) < 0.75 ? p.accent : p.fg, ink = lum(fill) > 0.5 ? "#111111" : "#FFFFFF";
  const chevron = (cx: number, cy: number, r: number) => { ctx.save(); ctx.strokeStyle = ink; ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath(); ctx.moveTo(cx - r, cy - r * 0.5); ctx.lineTo(cx, cy + r * 0.5); ctx.lineTo(cx + r, cy - r * 0.5); ctx.stroke(); ctx.restore(); };
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 4;
  if (!label) {
    const R = 64, cy = H - 26;
    ctx.fillStyle = "#FFFFFF"; ctx.beginPath(); ctx.arc(W / 2, cy, R + 6, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = "transparent"; ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(W / 2, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.restore(); chevron(W / 2, cy - 16, 20); return;
  }
  const text = label.toLocaleUpperCase(), size = 36, tr = 4;
  setFont(ctx, f.sans, 700, size);
  const tw = trackedWidth(ctx, text, tr), bw = tw + 170, bh = 100, bx = (W - bw) / 2, by = H - bh, r = 30;
  const tabPath = (x: number, y: number, w: number, h: number, rr: number) => { ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x, y + rr); ctx.quadraticCurveTo(x, y, x + rr, y); ctx.lineTo(x + w - rr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rr); ctx.lineTo(x + w, y + h); ctx.closePath(); };
  ctx.fillStyle = "#FFFFFF"; tabPath(bx - 6, by - 6, bw + 12, bh + 6, r + 6); ctx.fill();
  ctx.shadowColor = "transparent"; ctx.fillStyle = fill; tabPath(bx, by, bw, bh, r); ctx.fill();
  ctx.fillStyle = ink; setFont(ctx, f.sans, 700, size); drawTracked(ctx, text, bx + 54, by + bh / 2 + size * 0.36, tr);
  ctx.restore(); chevron(bx + 54 + tw + 38, by + bh / 2 + 2, 15);
}

export const STUDIO_LAYOUTS = Object.keys(LAYOUTS) as StudioLayout[];
/** Сколько фото нужно раскладке. */
const COLLAGE_N: Record<string, number> = { rows2: 2, cols2: 2, cols3: 3, hero2: 3, quad: 4, hero3: 4, side3: 4, cols4: 4, g23: 6, g32: 6, top2bot4: 6, g42: 8, mix8: 8, ring8: 8, hero4: 5, mosaic6: 6 };
/** Сколько фото нужно раскладке; для коллажа и deco-multi число зависит от сетки (передайте spec). */
export function studioPhotoCount(layout: StudioLayout): 1 | 4;
export function studioPhotoCount(layout: StudioLayout, spec: StudioSpec): number;
export function studioPhotoCount(layout: StudioLayout, spec?: StudioSpec): number {
  if (["panel", "overlay", "card", "window", "label", "band", "matte", "highlight", "bigtype", "glass", "deco"].includes(layout)) return 1;
  if (layout === "collage" && spec?.collage) return COLLAGE_N[spec.collage.grid] ?? 4;
  if (layout === "quad4") return 4;
  if (layout === "mod") { const k = spec?.mod?.kind; return k === "bento" || k === "board" ? spec?.mod?.n ?? 4 : k === "gallery" ? (spec?.mod?.n === 3 ? 3 : 4) : k === "duo" || k === "numfill" ? 2 : k === "cutboard" || k === "mood" || k === "film" ? 3 : 1; }
  if (layout === "spr") { const k = spec?.spr?.kind; return k === "pinwheel" || k === "tiles2" || k === "cross4" || k === "stamps4" ? 4 : k === "pastel" || k === "thumbs" || k === "badge" ? spec?.spr?.n ?? 4 : k === "ring6" || k === "tiles6" ? 6 : k === "boardui" ? 3 : k === "zoom" || k === "scrap" ? 2 : 1; }
  if (layout === "white") return spec?.white?.kind?.startsWith("w") ? 4 : 1;
  if (layout === "top1") return spec?.top?.kind === "sidecol" ? 2 : 1;
  if (layout === "poster") { const k = spec?.poster?.kind; return k === "diamond" ? 6 : k === "diagonal" || k === "numbered" || k === "herocaps" || k === "stickers" ? 4 : 1; }
  if (layout === "deco-multi" && spec) return spec.deco?.kind === "carousel" ? 3 : spec.deco?.kind === "scrap" ? 4 : 2;
  return 4;
}

export async function renderStudioPin(a: StudioArgs): Promise<{ jpeg: Buffer; issues: string[] }> {
  if (!a.photos.length) throw new Error("Нет фото для рендера");
  const draw = LAYOUTS[a.studio.layout];
  if (!draw) throw new Error(`Неизвестная раскладка studio: ${a.studio.layout}`);
  const script = a.script || (/[а-яёіїєґ]/i.test(a.text.title) ? "cyrillic" : "latin");
  const lang = langPack(a.lang) ? a.lang! : null;
  // Шрифт без букв языка (нет польских знаков, нет ß) заменяется запасным, как и шрифт без нужной письменности.
  const ok = (fam: string | undefined, fb: string) => (fam && fontSupports(fam, script) && !fontLacksLang(fam, lang) ? fam : fb);
  const seed0 = a.seed || 0, pool = a.studio.fontPool;
  if (pool?.length) {
    // Шрифтовая пара меняется от прогона к прогону; пара без нужной письменности пропускается.
    const k = (seed0 >>> 1) % (pool.length + 1), pick = k > 0 ? pool[k - 1] : null;
    if (pick && fontSupports(pick.fonts.title, script) && !fontLacksLang(pick.fonts.title, lang)) a = { ...a, studio: { ...a.studio, fonts: pick.fonts, title: pick.title, big: a.studio.big ? { ...a.studio.big, squeeze: pick.squeeze ?? (pick.fonts.title === a.studio.fonts.title ? a.studio.big.squeeze : undefined) } : a.studio.big } };
  }
  const f = { title: ok(a.studio.fonts.title, FALLBACK.title), sans: ok(a.studio.fonts.sans, FALLBACK.sans), script: ok(a.studio.fonts.script, FALLBACK.script) };
  loadFontFamilies([f.title, f.sans, f.script]);
  a = { ...a, palette: a.studio.rotate && a.palettes?.length ? a.palettes[seed0 % a.palettes.length] : matchPalette(a.photos, a.palettes, a.palette, seed0) };
  // Белое поле: светлая фигура без фона сливается с ним — такую вырезку не ставим, пин идёт с фото в окне.
  if (a.cutout && (a.studio.layout === "white" || a.studio.layout === "poster") && lum(a.palette.bg) > 0.9 && a.studio.white?.kind !== "cstripe" && cutLightShare(a.cutout, a.subjects?.[0]) > 0.3) a = { ...a, cutout: null, cutoutFree: false };
  const host = getHost();
  const paint = (a0: StudioArgs) => {
    RS.lang = lang; RS.numInline = false; RS.numBadge = false; RS.noItalic = script === "cyrillic";
    let a = adaptArgs(a0);
    const canvas = host.createCanvas(W, H);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = a.palette.bg; ctx.fillRect(0, 0, W, H);
    const ctaMode = a.studio.ctaMode ?? "inline", ctaLabel = (a.text.cta || "").trim();
    if (ctaMode === "none") a = { ...a, text: { ...a.text, cta: "" } };
    draw(ctx, a, f);
    if (ctaMode === "tab" || ctaMode === "arrow") edgeCta(ctx, f, a.palette, ctaMode === "tab" ? ctaLabel : "");
    return canvas;
  };
  let canvas: ReturnType<typeof paint>;
  try {
    canvas = paint(a);
    // Число встало рядом с заголовком («28 …»), а язык требует после него другой падеж — рисуем заново с этой формой.
    if (lang && a.text.titleNum && a.ideaCount && RS.numInline && !RS.numBadge) canvas = paint({ ...a, text: { ...a.text, title: a.text.titleNum, focus: a.text.focusNum } });
  } finally { RS.lang = null; RS.noItalic = false; }
  const issues: string[] = [];
  if (a.photos.length < studioPhotoCount(a.studio.layout, a.studio)) issues.push("фото меньше, чем ячеек: кадры повторяются");
  return { jpeg: await host.encodeJpeg(canvas, 0.94), issues };
}
