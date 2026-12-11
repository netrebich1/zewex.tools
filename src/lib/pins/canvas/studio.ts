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
  | "deco" | "deco-multi";

export interface StudioSpec {
  layout: StudioLayout;
  /** Запасные шрифтовые пары шаблона: в разных прогонах берётся разная (по seed), первая — основная из fonts/title. */
  fontPool?: Array<{ fonts: StudioSpec["fonts"]; title: StudioSpec["title"]; squeeze?: number }>;
  /** Палитры шаблона чередуются по seed (а не подбираются по тону фото). */
  rotate?: boolean;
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
}

export interface StudioArgs {
  studio: StudioSpec;
  palette: CanvasPalette;
  /** Все палитры стиля: если заданы, берётся ближайшая по тону к фото (см. matchPalette). */
  palettes?: CanvasPalette[];
  photos: HostImage[];
  subjects?: Array<SubjectRect | null | undefined>;
  accent?: string;
  text: { title: string; kicker?: string; cta?: string; focus?: string };
  domain?: string;
  ideaCount?: number;
  seed?: number;
  /** Письменность текста: шрифт без неё заменяется запасным. */
  script?: string;
  /**
   * Вырезанный главный объект первого фото: PNG с прозрачным фоном того же размера, что фото (без обрезки).
   * bigtype рисует его поверх заголовка (текст уходит за объект), а на ровном поле (solid) ставит без фона,
   * если объект не обрезан краями кадра (cutoutFree). Рамка объекта — subjects[0].
   */
  cutout?: HostImage | null;
  cutoutFree?: boolean;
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
const setFont = (ctx: Ctx2D, family: string, weight: number, size: number, italic = false) => { ctx.font = `${italic ? "italic " : ""}${weightOf(family, weight)} ${Math.round(size)}px "${family}"`; };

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

const titleText = (raw: string, mode: "upper" | "title") => {
  const clean = raw.replace(/\s+/g, " ").trim();
  return mode === "upper" ? clean.toLocaleUpperCase() : clean.replace(/(^|\s)\S/g, (m) => m.toLocaleUpperCase());
};

/* ---------- блок текста ---------- */

interface BlockOpts { maxW: number; maxH: number; tone: Tone; onPhoto?: boolean; noNumber?: boolean; noDomain?: boolean; scale?: number; /** Кегль цифры идей (иначе от кегля заголовка) и запрет медальона. */ numSize?: number; plainNumber?: boolean }

function buildBlock(ctx: Ctx2D, a: StudioArgs, f: Required<StudioSpec["fonts"]>, o: BlockOpts): Block {
  const s = a.studio, tone = o.tone, k = o.scale ?? 1;
  const items: Item[] = [];
  const kicker = (a.text.kicker || "").trim().toLocaleUpperCase();
  const cta = (a.text.cta || "").trim();
  const domain = o.noDomain ? "" : (a.domain || "").trim().toLocaleLowerCase();
  const num = !o.noNumber && s.number === "above" && a.ideaCount ? String(a.ideaCount) : "";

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
  if (big?.inlineNumber && a.ideaCount) lines.unshift(String(a.ideaCount));
  while (lines.length > maxWordLines) {
    let bi = 0, best = Infinity;
    for (let i = 0; i < lines.length - 1; i++) { const l = lines[i].length + lines[i + 1].length; if (l < best) { best = l; bi = i; } }
    lines.splice(bi, 2, lines[bi] + " " + lines[bi + 1]);
  }
  const out: BigLine[] = [];
  if (big?.numberHero && !big.inlineNumber && a.ideaCount) out.push({ text: String(a.ideaCount), kind: "num" });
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
  const gapOf = (r: { asc: number }) => r.asc * (s.title.leading - 1 + 0.16);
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
    const R = 104, sx = mirror ? 150 : W - 150, sy = H - 190, lines = (big.sticker || "").toLocaleUpperCase().split(" ");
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
  const numTop = big.numberHero && !inl && a.ideaCount ? String(a.ideaCount) : "";
  if (inl && a.ideaCount) words.unshift({ t: String(a.ideaCount), kind: "num" });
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
  const sp = ctx.measureText(" ").width * sq, asc = (ctx.measureText(upper ? "H0" : "Hd").actualBoundingBoxAscent || 72) / REF, gap = asc * (s.title.leading - 1 + 0.2);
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
  const num = String(a.ideaCount);
  setFont(ctx, f.title, a.studio.title.weight, R * 0.82); ctx.fillStyle = ink;
  const nw = ctx.measureText(num).width; ctx.fillText(num, -nw / 2, R * 0.16);
  setFont(ctx, f.sans, 700, R * 0.2); const lw = trackedWidth(ctx, label, 5); drawTracked(ctx, label, -lw / 2, R * 0.5, 5);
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
  const label = (d.label || "IDEAS").toLocaleUpperCase();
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
      const num = String(a.ideaCount); setFont(ctx, f.title, s.title.weight, 150); ctx.fillStyle = tone.accent;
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
  if (layout === "deco-multi" && spec) return spec.deco?.kind === "carousel" ? 3 : spec.deco?.kind === "scrap" ? 4 : 2;
  return 4;
}

export async function renderStudioPin(a: StudioArgs): Promise<{ jpeg: Buffer; issues: string[] }> {
  if (!a.photos.length) throw new Error("Нет фото для рендера");
  const draw = LAYOUTS[a.studio.layout];
  if (!draw) throw new Error(`Неизвестная раскладка studio: ${a.studio.layout}`);
  const script = a.script || (/[а-яёіїєґ]/i.test(a.text.title) ? "cyrillic" : "latin");
  const ok = (fam: string | undefined, fb: string) => (fam && fontSupports(fam, script) ? fam : fb);
  const seed0 = a.seed || 0, pool = a.studio.fontPool;
  if (pool?.length) {
    // Шрифтовая пара меняется от прогона к прогону; пара без нужной письменности пропускается.
    const k = (seed0 >>> 1) % (pool.length + 1), pick = k > 0 ? pool[k - 1] : null;
    if (pick && fontSupports(pick.fonts.title, script)) a = { ...a, studio: { ...a.studio, fonts: pick.fonts, title: pick.title, big: a.studio.big ? { ...a.studio.big, squeeze: pick.squeeze ?? (pick.fonts.title === a.studio.fonts.title ? a.studio.big.squeeze : undefined) } : a.studio.big } };
  }
  const f = { title: ok(a.studio.fonts.title, FALLBACK.title), sans: ok(a.studio.fonts.sans, FALLBACK.sans), script: ok(a.studio.fonts.script, FALLBACK.script) };
  loadFontFamilies([f.title, f.sans, f.script]);
  a = { ...a, palette: a.studio.rotate && a.palettes?.length ? a.palettes[seed0 % a.palettes.length] : matchPalette(a.photos, a.palettes, a.palette, seed0) };
  const host = getHost();
  const canvas = host.createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = a.palette.bg; ctx.fillRect(0, 0, W, H);
  const ctaMode = a.studio.ctaMode ?? "inline", ctaLabel = (a.text.cta || "").trim();
  if (ctaMode === "none") a = { ...a, text: { ...a.text, cta: "" } };
  draw(ctx, a, f);
  if (ctaMode === "tab" || ctaMode === "arrow") edgeCta(ctx, f, a.palette, ctaMode === "tab" ? ctaLabel : "");
  const issues: string[] = [];
  if (a.photos.length < studioPhotoCount(a.studio.layout, a.studio)) issues.push("фото меньше, чем ячеек: кадры повторяются");
  return { jpeg: await host.encodeJpeg(canvas, 0.94), issues };
}
