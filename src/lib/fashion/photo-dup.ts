/**
 * Fashion генератор: один и тот же снимок в двух файлах.
 * Правило «один файл один раз» проверяется по sha256 и не видит снимок, который лежит в банке двумя файлами: другая обрезка,
 * другой размер, другая статья-донор. Замер 28.12.2026 на первой волне modatavroda и styletrend (110 статей, 1 740 фото):
 * три такие пары внутри двух статей и пять пар между сайтами в одной теме. Читатель видит один кадр дважды под разными подписями.
 * Здесь кадры сравниваются по содержимому. Середина одного кадра ищется в другом в нескольких масштабах (кадр мог быть обрезан
 * или уменьшен), затем сравнивается ВСЯ общая область и каждая клетка сетки 3×3: у одного снимка в двух обрезках совпадает всё,
 * у двух разных фото из одной съёмки (та же рука, тот же фон) клетки расходятся. На замере у настоящих повторов оценка от 0,97,
 * у самых похожих разных фото до 0,83, порог SAME_SHOT между ними.
 * Модель не вызывается и денег это не стоит; файл скачивается один раз и уменьшается до 160 px.
 */
import sharp from "sharp";

type Gray = { w: number; h: number; d: Float32Array; ii?: { s1: Float64Array; s2: Float64Array } };
export type ShotSig = { big: Gray; small: Gray };

const BIG = 160;
const SMALL = 64;
const COARSE = [0.5, 0.62, 0.75, 0.88, 1, 1.15, 1.3, 1.5, 1.8];
const FINE = [0.88, 0.92, 0.96, 1, 1.04, 1.08, 1.12];
/** Ниже этого первая (грубая) стадия считает кадры разными и дальше не идёт. */
const COARSE_MIN = 0.45;
/** Оценка, с которой два файла считаются одним снимком. */
export const SAME_SHOT = 0.9;

async function gray(buf: Buffer, side: number): Promise<Gray> {
  const { data, info } = await sharp(buf).rotate().greyscale().resize({ width: side, height: side, fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  const d = new Float32Array(info.width * info.height);
  for (let i = 0, j = 0; i < d.length; i++, j += info.channels) d[i] = data[j] ?? 0;
  return { w: info.width, h: info.height, d };
}

/** Отпечаток снимка: серый кадр в двух размерах. */
export async function shotSig(buf: Buffer): Promise<ShotSig> {
  const [big, small] = await Promise.all([gray(buf, BIG), gray(buf, SMALL)]);
  return { big, small };
}

/** Отпечаток по адресу фото. Любой сбой (сеть, не картинка) — null: такое фото просто не сравнивается. */
export async function shotSigOfUrl(url: string): Promise<ShotSig | null> {
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "Mozilla/5.0" } });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500 || buf.length > 30_000_000) return null;
    const sig = await shotSig(buf);
    return sig.big.w >= 24 && sig.big.h >= 24 ? sig : null;
  } catch {
    return null;
  }
}

function at(g: Gray, x: number, y: number): number {
  const fx = Math.min(g.w - 1, Math.max(0, x - 0.5)), fy = Math.min(g.h - 1, Math.max(0, y - 0.5));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(g.w - 1, x0 + 1), y1 = Math.min(g.h - 1, y0 + 1);
  const ax = fx - x0, ay = fy - y0, d = g.d;
  return ((d[y0 * g.w + x0] ?? 0) * (1 - ax) + (d[y0 * g.w + x1] ?? 0) * ax) * (1 - ay) + ((d[y1 * g.w + x0] ?? 0) * (1 - ax) + (d[y1 * g.w + x1] ?? 0) * ax) * ay;
}

/** Часть кадра [x0,y0,x1,y1] в размере ow×oh; при уменьшении каждая точка усредняет свой участок. */
function resample(g: Gray, x0: number, y0: number, x1: number, y1: number, ow: number, oh: number): Gray {
  const d = new Float32Array(ow * oh);
  const fw = (x1 - x0) / ow, fh = (y1 - y0) / oh;
  const kx = Math.max(1, Math.min(4, Math.ceil(fw))), ky = Math.max(1, Math.min(4, Math.ceil(fh)));
  for (let j = 0; j < oh; j++) {
    for (let i = 0; i < ow; i++) {
      let s = 0;
      for (let b = 0; b < ky; b++) for (let a = 0; a < kx; a++) s += at(g, x0 + (i + (a + 0.5) / kx) * fw, y0 + (j + (b + 0.5) / ky) * fh);
      d[j * ow + i] = s / (kx * ky);
    }
  }
  return { w: ow, h: oh, d };
}

function integral(g: Gray): { s1: Float64Array; s2: Float64Array } {
  if (g.ii) return g.ii;
  const W = g.w + 1, s1 = new Float64Array(W * (g.h + 1)), s2 = new Float64Array(W * (g.h + 1));
  for (let y = 0; y < g.h; y++) {
    let r1 = 0, r2 = 0;
    for (let x = 0; x < g.w; x++) {
      const v = g.d[y * g.w + x] ?? 0;
      r1 += v;
      r2 += v * v;
      s1[(y + 1) * W + x + 1] = (s1[y * W + x + 1] ?? 0) + r1;
      s2[(y + 1) * W + x + 1] = (s2[y * W + x + 1] ?? 0) + r2;
    }
  }
  g.ii = { s1, s2 };
  return g.ii;
}

function win(t: Float64Array, W: number, x: number, y: number, w: number, h: number): number {
  return (t[(y + h) * W + x + w] ?? 0) - (t[y * W + x + w] ?? 0) - (t[(y + h) * W + x] ?? 0) + (t[y * W + x] ?? 0);
}

/** Лучшее место шаблона t в кадре I (нормированная корреляция); окно поиска можно сузить. */
function nccBest(I: Gray, t: Gray, xa = 0, xb = I.w - t.w, ya = 0, yb = I.h - t.h): { v: number; x: number; y: number } {
  const best = { v: 0, x: 0, y: 0 };
  if (t.w > I.w || t.h > I.h || t.w < 8 || t.h < 8) return best;
  const n = t.w * t.h;
  let mean = 0;
  for (let k = 0; k < n; k++) mean += t.d[k] ?? 0;
  mean /= n;
  const z = new Float32Array(n);
  let tn = 0;
  for (let k = 0; k < n; k++) { const v = (t.d[k] ?? 0) - mean; z[k] = v; tn += v * v; }
  tn = Math.sqrt(tn);
  if (tn < 1e-3) return best;
  const { s1, s2 } = integral(I), W = I.w + 1, d = I.d;
  xa = Math.max(0, xa); ya = Math.max(0, ya); xb = Math.min(I.w - t.w, xb); yb = Math.min(I.h - t.h, yb);
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const a = win(s1, W, x, y, t.w, t.h), varr = win(s2, W, x, y, t.w, t.h) - (a * a) / n;
      if (varr < n * 20) continue;
      let c = 0;
      for (let j = 0; j < t.h; j++) {
        const row = (y + j) * I.w + x, tr = j * t.w;
        for (let i = 0; i < t.w; i++) c += (d[row + i] as number) * (z[tr + i] as number);
      }
      const v = c / (Math.sqrt(varr) * tn);
      if (v > best.v) { best.v = v; best.x = x; best.y = y; }
    }
  }
  return best;
}

/** Корреляция двух одинаковых по размеру кадров в прямоугольнике и разброс яркости каждого в нём. */
function nccBox(A: Gray, B: Gray, x0: number, y0: number, x1: number, y1: number): { v: number; sa: number; sb: number } {
  const n = (x1 - x0) * (y1 - y0);
  if (n <= 0) return { v: 0, sa: 0, sb: 0 };
  let ma = 0, mb = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { ma += A.d[y * A.w + x] ?? 0; mb += B.d[y * B.w + x] ?? 0; }
  ma /= n; mb /= n;
  let ab = 0, aa = 0, bb = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const a = (A.d[y * A.w + x] ?? 0) - ma, b = (B.d[y * B.w + x] ?? 0) - mb;
      ab += a * b; aa += a * a; bb += b * b;
    }
  }
  const den = Math.sqrt(aa * bb);
  return { v: den > 1e-3 ? ab / den : 0, sa: Math.sqrt(aa / n), sb: Math.sqrt(bb / n) };
}

const box = (g: Gray) => ({ x0: Math.round(g.w * 0.25), y0: Math.round(g.h * 0.2), x1: Math.round(g.w * 0.75), y1: Math.round(g.h * 0.7) });

/** Насколько два отпечатка — один снимок: 0…1, от SAME_SHOT считаем повтором. */
export function shotScore(a: ShotSig, b: ShotSig): number {
  const dirs: Array<[ShotSig, ShotSig]> = [[a, b], [b, a]];
  let best: { v: number; dir: number; pw: number; x: number; y: number } | null = null;
  for (let dir = 0; dir < 2; dir++) {
    const I = (dirs[dir] as [ShotSig, ShotSig])[0].small, T = (dirs[dir] as [ShotSig, ShotSig])[1].small, bx = box(T);
    for (const s of COARSE) {
      const pw = Math.max(8, Math.round((bx.x1 - bx.x0) * s)), ph = Math.max(8, Math.round((bx.y1 - bx.y0) * s));
      if (pw > I.w || ph > I.h) continue;
      const r = nccBest(I, resample(T, bx.x0, bx.y0, bx.x1, bx.y1, pw, ph));
      if (!best || r.v > best.v) best = { v: r.v, dir, pw, x: r.x, y: r.y };
    }
  }
  if (!best || best.v < COARSE_MIN) return 0;
  const pair = dirs[best.dir] as [ShotSig, ShotSig];
  const I = pair[0].big, T = pair[1].big, Is = pair[0].small, bs = box(pair[1].small), bx = box(T);
  const bw = bx.x1 - bx.x0, bh = bx.y1 - bx.y0;
  // Грубое совпадение переносим в большой размер: масштаб и центр найденного участка.
  const ph0 = Math.max(8, Math.round(((bs.y1 - bs.y0) * best.pw) / Math.max(1, bs.x1 - bs.x0)));
  const s0 = ((best.pw / Is.w) * I.w) / bw;
  const cx = ((best.x + best.pw / 2) / Is.w) * I.w, cy = ((best.y + ph0 / 2) / Is.h) * I.h;
  let fine = { v: 0, pw: 0, ph: 0, x: 0, y: 0 };
  for (const f of FINE) {
    const pw = Math.round(bw * s0 * f), ph = Math.round(bh * s0 * f);
    if (pw < 12 || ph < 12 || pw > I.w || ph > I.h) continue;
    const x0 = Math.round(cx - pw / 2), y0 = Math.round(cy - ph / 2);
    const r = nccBest(I, resample(T, bx.x0, bx.y0, bx.x1, bx.y1, pw, ph), x0 - 6, x0 + 6, y0 - 6, y0 + 6);
    if (r.v > fine.v) fine = { v: r.v, pw, ph, x: r.x, y: r.y };
  }
  if (fine.v <= 0) return 0;
  // Весь кадр T в координатах I, общая область двух кадров.
  const sx = fine.pw / bw, sy = fine.ph / bh, left = fine.x - bx.x0 * sx, top = fine.y - bx.y0 * sy;
  const ox0 = Math.max(0, left), oy0 = Math.max(0, top), ox1 = Math.min(I.w, left + T.w * sx), oy1 = Math.min(I.h, top + T.h * sy);
  if (ox1 - ox0 < 16 || oy1 - oy0 < 16) return 0;
  if (((ox1 - ox0) * (oy1 - oy0)) / Math.min(I.w * I.h, T.w * sx * T.h * sy) < 0.25) return 0;
  const k = 48 / Math.max(ox1 - ox0, oy1 - oy0);
  const ow = Math.max(12, Math.round((ox1 - ox0) * k)), oh = Math.max(12, Math.round((oy1 - oy0) * k));
  const RI = resample(I, ox0, oy0, ox1, oy1, ow, oh);
  const RT = resample(T, (ox0 - left) / sx, (oy0 - top) / sy, (ox1 - left) / sx, (oy1 - top) / sy, ow, oh);
  const full = nccBox(RI, RT, 0, 0, ow, oh).v;
  const cells: number[] = [];
  for (let cy3 = 0; cy3 < 3; cy3++) {
    for (let cx3 = 0; cx3 < 3; cx3++) {
      const c = nccBox(RI, RT, Math.floor((ow * cx3) / 3), Math.floor((oh * cy3) / 3), Math.floor((ow * (cx3 + 1)) / 3), Math.floor((oh * (cy3 + 1)) / 3));
      if (c.sa < 6 && c.sb < 6) continue;
      cells.push(c.v);
    }
  }
  if (!cells.length) return 0;
  cells.sort((p, q) => p - q);
  const m = cells.length >> 1;
  const med = cells.length % 2 ? (cells[m] as number) : ((cells[m - 1] as number) + (cells[m] as number)) / 2;
  return Math.max(0, Math.min(full, med));
}
