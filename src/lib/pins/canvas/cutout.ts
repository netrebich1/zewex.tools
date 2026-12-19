/**
 * Вырезка фигуры без фона для Canvas-пинов (шаблоны «фигура на ровном цветном поле»).
 * Режет Python-скрипт scripts/cutout/cutout.py на самом сервере (без платных сервисов): быстрая модель
 * отсеивает фото, не похожие на фигуру в рост, точная режет, строгая проверка качества решает, брать ли.
 * Берём только чистую фигуру в рост, не срезанную краями кадра; всё остальное — null, пин идёт обычным фото.
 * Считается один раз на фото, кэш рядом с фото: pins/photos/<sha1(url)>.cut.json (+ .cut.png, если взяли).
 * Окружения нет (scripts/cutout/install.sh не запускали) — функция молча возвращает null.
 */
import { execFile } from "child_process";
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import { sha1 } from "../images";
import { absPath, exists, writeFileAtomic } from "../storage";

const CUT_DIR = process.env.PINS_CUTOUT_DIR || "/var/www/zewex_tools_usr/data/cutout";
const PYTHON = join(CUT_DIR, "env/bin/python");
const SCRIPT = join(process.cwd(), "scripts/cutout/cutout.py");
const VERSION = 1;

export type CutBox = { x0: number; y0: number; x1: number; y1: number };
export type Cutout = { png: Buffer; box: CutBox };
type CutMeta = { v: number; verdict: string; why?: string[]; box?: [number, number, number, number] | null; sec?: number; at: string };

export const cutoutAvailable = () => process.env.PINS_CUTOUT !== "off" && existsSync(PYTHON) && existsSync(SCRIPT);

function runPython(src: string, dst: string, signal?: AbortSignal): Promise<CutMeta> {
  return new Promise((resolve, reject) => {
    // Таймаут считает и ожидание общего замка вырезки (одна на сервер): при 2 процессах × 6 пинов очередь бывает 5+ минут (19.12.2026).
    execFile(PYTHON, [SCRIPT, src, dst], { timeout: 900_000, maxBuffer: 1 << 20, signal, env: { ...process.env, U2NET_HOME: join(CUT_DIR, "models") } }, (err, stdout) => {
      const line = String(stdout || "").trim().split("\n").pop() || "";
      try {
        const j = JSON.parse(line) as Omit<CutMeta, "v" | "at">;
        if (j.verdict === "error") return reject(new Error(`cutout: ${(j.why ?? []).join(" ")}`));
        resolve({ ...j, v: VERSION, at: new Date().toISOString() });
      } catch { reject(err ?? new Error(`cutout: непонятный ответ: ${line.slice(0, 120)}`)); }
    });
  });
}

/** Вырезка первого фото пина; null — не фигура в рост, брак вырезки, сбой или окружение не установлено. Ошибки не бросает. */
export async function cutoutFor(url: string, log?: (msg: string) => void, signal?: AbortSignal): Promise<Cutout | null> {
  if (!cutoutAvailable()) return null;
  const base = `pins/photos/${sha1(url)}`, metaRel = `${base}.cut.json`, pngRel = `${base}.cut.png`;
  const give = async (m: CutMeta): Promise<Cutout | null> => {
    if (m.verdict !== "figure" || !m.box || !(await exists(pngRel))) return null;
    const [x0, y0, x1, y1] = m.box;
    return { png: await readFile(absPath(pngRel)), box: { x0, y0, x1, y1 } };
  };
  try {
    if (await exists(metaRel)) {
      const m = JSON.parse(await readFile(absPath(metaRel), "utf8")) as CutMeta;
      if (m.v === VERSION) return await give(m);
    }
  } catch { /* битый кэш — пересчитаем */ }
  if (!(await exists(`${base}.jpg`))) return null;
  try {
    const m = await runPython(absPath(`${base}.jpg`), absPath(pngRel), signal);
    await writeFileAtomic(metaRel, Buffer.from(JSON.stringify(m))).catch(() => {});
    log?.(`cutout: ${m.verdict}${m.why?.length ? ` (${m.why.join(",")})` : ""} ${m.sec ?? "?"}s`);
    return await give(m);
  } catch (e) {
    log?.(`cutout failed: ${(e as Error).message}`); // сбой не кэшируем
    return null;
  }
}
