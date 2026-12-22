# Вырезка фигуры без фона для Canvas-пинов (src/lib/pins/canvas/cutout.ts).
#
#   python cutout.py <фото.jpg> <вырезка.png>
#
# Печатает одну строку JSON: {"verdict": "figure"|"clean"|"bad"|"skip", "why": [...], "box": [x0,y0,x1,y1], "sec": ...}.
# PNG (фото того же размера с прозрачным фоном) пишется только при verdict = "figure": чистая фигура в рост,
# не срезанная краями кадра. Всё остальное (ногти, причёски, портреты по плечи, рваный край, ореол фона)
# отсекается — пин тогда рисуется обычным фото.
#
# Два шага: быстрая модель (isnet, ~2 с) смотрит, похоже ли фото на фигуру в рост; только такие фото режет
# точная модель (BiRefNet lite, ~12 с на 4 ядрах). Одновременно на сервере работает одна вырезка (файл-замок).
#
# Окружение ставит scripts/cutout/install.sh в /var/www/zewex_tools_usr/data/cutout (вне папки приложения).
import fcntl
import json
import os
import sys
import time

FAST = os.environ.get("CUTOUT_FAST_MODEL", "isnet-general-use")
FINE = os.environ.get("CUTOUT_FINE_MODEL", "birefnet-general-lite")
os.environ.setdefault("OMP_NUM_THREADS", "3")

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
from scipy import ndimage  # noqa: E402


def shape(alpha):
    """Геометрия главного объекта по маске: рамка, касание краёв, похоже ли на фигуру в рост."""
    k = 640 / max(alpha.size)
    if k < 1:
        alpha = alpha.resize((round(alpha.size[0] * k), round(alpha.size[1] * k)), Image.LANCZOS)
    al = np.array(alpha.convert("L")).astype(np.float32)
    h, w = al.shape
    m0 = al > 128
    if m0.sum() < 0.03 * w * h:
        return None
    lab, n = ndimage.label(m0)
    sizes = ndimage.sum(m0, lab, range(1, n + 1))
    m = lab == (int(np.argmax(sizes)) + 1)
    ys, xs = np.where(m)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    bw, bh = x1 - x0, y1 - y0
    e = 3
    tl, tr, tt, tb = float(m[:, :e].mean()), float(m[:, -e:].mean()), float(m[:e, :].mean()), float(m[-e:, :].mean())
    aspect = bh / max(1, bw)
    free = tl < 0.02 and tr < 0.02 and tt < 0.02
    # Низ срезан кадром — это должны быть ноги или подол, а не плечи: срез заметно уже самой широкой части.
    cutw = float(m[-e:, :].any(0).sum()) / max(1.0, float(m.sum(1).max()))
    figure = free and aspect >= 1.5 and bh >= 0.55 * h and (tb < 0.02 or (bh >= 0.8 * h and cutw <= 0.7 and aspect >= 1.8))
    return {"al": al, "m0": m0, "m": m, "sizes": sizes, "w": w, "h": h, "free": bool(free), "figure": bool(figure),
            "aspect": round(float(aspect), 2), "box": [round(x0 / w, 4), round(y0 / h, 4), round(x1 / w, 4), round(y1 / h, 4)]}


def assess(alpha, photo):
    """Строгая проверка вырезки: figure — берём; clean — чисто, но не фигура в рост; bad — брак (причины в why)."""
    g = shape(alpha)
    if not g:
        return {"verdict": "bad", "why": ["empty"]}
    al, m0, m, sizes, w, h = g["al"], g["m0"], g["m"], g["sizes"], g["w"], g["h"]
    rgb = np.array(photo.convert("RGB").resize((w, h))).astype(np.float32)
    area0, area = float(m0.sum()), float(m.sum())
    q_frag = 1 - area / area0
    n_frag = int((sizes > 0.002 * area0).sum()) - 1
    r = max(6, int(0.03 * max(h, w)))
    ring = ndimage.binary_dilation(m, iterations=r) & ~ndimage.binary_dilation(m, iterations=3)
    bg_mean = rgb[ring].mean(0) if ring.sum() > 50 else np.array([127.0, 127.0, 127.0])
    inner = ndimage.binary_erosion(m, iterations=8)
    q_contrast = float(np.sqrt(((rgb[inner] - bg_mean) ** 2).sum(-1)).mean()) if inner.sum() > 50 else 0.0
    holes = ndimage.binary_fill_holes(m) & ~m
    q_soft = float(((al > 25) & (al < 230)).sum()) / area0
    per = float((m & ~ndimage.binary_erosion(m)).sum())
    q_rag = per * per / (4 * np.pi * area)
    q_conf = float(al[m].mean()) / 255
    sg = max(6.0, 0.02 * max(h, w))

    def local(mask):
        wgt = mask.astype(np.float32)
        den = ndimage.gaussian_filter(wgt, sg) + 1e-4
        return np.stack([ndimage.gaussian_filter(rgb[:, :, k] * wgt, sg) / den for k in range(3)], -1), den

    lb, db = local(~ndimage.binary_dilation(m, iterations=2))
    lf, df = local(ndimage.binary_erosion(m, iterations=7))
    # Ореол: край по цвету ближе к местному фону, чем к самому объекту.
    edge = m & ~ndimage.binary_erosion(m, iterations=5) & (db > 0.02) & (df > 0.02)
    q_halo = 0.0
    if edge.sum() > 50:
        d_b = np.sqrt(((rgb - lb) ** 2).sum(-1))[edge]
        d_f = np.sqrt(((rgb - lf) ** 2).sum(-1))[edge]
        q_halo = float(((d_b < d_f * 0.6) & (d_b < 40)).mean())
    # Дыры: просвет между рукой и телом — норма (там фон); брак — когда «выедена» часть самого объекта.
    q_holes = 0.0
    if holes.sum() > 0:
        d_hb = np.sqrt(((rgb - lb) ** 2).sum(-1))[holes]
        d_hf = np.sqrt(((rgb - lf) ** 2).sum(-1))[holes]
        q_holes = float((d_hf < d_hb).sum()) / area
    why = []
    if q_frag > 0.03 or n_frag >= 2: why.append("fragments")
    if q_holes > 0.012: why.append("holes")
    if q_contrast < 42: why.append("lowcontrast")
    if q_halo > 0.22: why.append("halo")
    if q_soft > 0.09: why.append("soft")
    if q_rag > 14: why.append("ragged")
    if q_conf < 0.93: why.append("unsure")
    verdict = "bad" if why else ("figure" if g["figure"] else "clean")
    return {"verdict": verdict, "why": why, "box": g["box"], "free": g["free"], "aspect": g["aspect"],
            "q": {"frag": round(q_frag, 3), "holes": round(q_holes, 4), "contrast": round(q_contrast, 1), "halo": round(q_halo, 3),
                  "soft": round(q_soft, 3), "rag": round(q_rag, 1), "conf": round(q_conf, 3)}}


def mask(photo, model):
    from rembg import new_session, remove
    out = remove(photo, session=new_session(model), post_process_mask=False)
    return out.split()[-1]


def run(src, dst):
    t0 = time.time()
    photo = Image.open(src).convert("RGB")
    g = shape(mask(photo, FAST))
    if not g or not g["figure"]:
        return {"verdict": "skip", "why": ["empty" if not g else "notfigure"], "box": g["box"] if g else None, "sec": round(time.time() - t0, 1)}
    alpha = mask(photo, FINE)
    res = assess(alpha, photo)
    if res["verdict"] == "figure":
        rgba = photo.copy()
        rgba.putalpha(alpha.resize(photo.size) if alpha.size != photo.size else alpha)
        tmp = dst + ".tmp"
        rgba.save(tmp, "PNG", compress_level=3)
        os.replace(tmp, dst)
    res["sec"] = round(time.time() - t0, 1)
    return res


if __name__ == "__main__":
    lock = open(os.environ.get("CUTOUT_LOCK", "/tmp/zewex-cutout.lock"), "w")
    fcntl.flock(lock, fcntl.LOCK_EX)
    try:
        os.nice(10)
    except OSError:
        pass
    try:
        print(json.dumps(run(sys.argv[1], sys.argv[2])))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"verdict": "error", "why": [str(e)[:200]]}))
        sys.exit(1)
