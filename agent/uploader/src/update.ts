/**
 * Автообновление: портал в каждом ответе присылает `latest` (версию) и `latestUrl` (ZIP на нашем сервере).
 * Если версия новее — качаем ZIP в <dataDir>/update, распаковываем (PowerShell Expand-Archive), пишем pending.txt
 * и выходим с кодом 75. ZewexUploader.cmd видит код 75, копирует распакованные файлы поверх своей папки и запускает агент снова.
 * С 0.1.6 агент сам копирует новые файлы в свою папку до выхода (у запускателя до 0.1.6 копирование не работало —
 * пустой %UPD% в блоке скобок; 01–02.11 агент перезапускался по кругу), а попытку обновления до версии помнит в файле:
 * если после перезапуска версия всё та же — 6 часов не пробует снова.
 * Работает только в собранной версии на Windows (dist/*.js); в режиме разработки (tsx) и на других системах — пропуск.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log";
import { dataDir } from "./paths";
import { AGENT_VERSION } from "./protocol";

export const UPDATE_EXIT_CODE = 75;

function sameFile(a: string, b: string): boolean {
  if (statSync(a).size !== statSync(b).size) return false;
  const sha = (f: string) => createHash("sha1").update(readFileSync(f)).digest("hex");
  return sha(a) === sha(b);
}
const tried = new Set<string>();

function olderVersion(a: string, b: string): boolean {
  const pa = a.split(".").map((x) => Number(x) || 0), pb = b.split(".").map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0);
  return false;
}

export function updatesSupported(): boolean {
  return process.platform === "win32" && __filename.endsWith(".js") && !process.env.ZEWEX_NO_UPDATE;
}

/**
 * Распаковка ZIP: сначала tar.exe из Windows 10+ (bsdtar читает zip), иначе PowerShell. Дочерний процесс — в отдельной
 * скрытой консоли (`detached`) и без общих потоков: 26.11 на Expand-Archive в общей консоли агент молча закрывался.
 */
function unzip(zip: string, out: string): void {
  mkdirSync(out, { recursive: true });
  const opts = { windowsHide: true, detached: true, stdio: "ignore" as const, timeout: 5 * 60_000 };
  const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  if (existsSync(tar) && spawnSync(tar, ["-xf", zip, "-C", out], opts).status === 0) return;
  const ps = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${out}' -Force`], opts);
  if (ps.status !== 0) throw new Error(`не удалось распаковать ZIP (tar и PowerShell), код ${ps.status ?? ps.error?.message}`);
}

/** Есть версия новее — скачать, распаковать, завершить процесс кодом 75 (перезапуск делает .cmd). */
export async function maybeUpdate(latest: string | undefined, latestUrl: string | null | undefined, busy: number): Promise<void> {
  if (!latest || latest === "0" || !latestUrl || !olderVersion(AGENT_VERSION, latest) || tried.has(latest)) return;
  if (!updatesSupported()) { if (!tried.has(latest)) { tried.add(latest); log.warn(`есть версия ${latest}, автообновление здесь недоступно — скачайте ZIP на странице «Агенты»`); } return; }
  if (busy > 0) { log.info(`есть версия ${latest}, обновлюсь после текущих заданий`); return; }
  tried.add(latest);
  const dir = join(dataDir(), "update");
  const zip = join(dir, `zewex-uploader-${latest}.zip`);
  const out = join(dir, latest);
  const mark = join(dir, `attempt-${latest}.txt`);
  try {
    const last = existsSync(mark) ? Number(readFileSync(mark, "utf8")) || 0 : 0;
    if (Date.now() - last < 6 * 3600_000) {
      log.warn(`обновление до ${latest} уже пробовал в ${new Date(last).toLocaleString("ru-RU")}, но запустилась ${AGENT_VERSION} — следующая попытка через 6 ч. Обновите вручную: ZIP на странице «Агенты»`);
      return;
    }
  } catch { /* нет отметки — пробуем */ }
  try {
    mkdirSync(dir, { recursive: true });
    log.setState(`обновление до ${latest}: скачиваю`);
    const res = await fetch(latestUrl, { signal: AbortSignal.timeout(10 * 60_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1_000_000) throw new Error(`слишком маленький файл (${buf.length} байт)`);
    writeFileSync(zip, buf);
    rmSync(out, { recursive: true, force: true });
    log.setState(`обновление до ${latest}: распаковываю`);
    unzip(zip, out);
    log.info(`обновление до ${latest}: распаковано`);
    const root = existsSync(join(out, "zewex-uploader", "dist", "index.js")) ? join(out, "zewex-uploader") : out;
    if (!existsSync(join(root, "dist", "index.js")) || !existsSync(join(root, "node.exe"))) throw new Error("в архиве нет dist/index.js или node.exe");
    // Сам запускатель не перезаписываем: он выполняется в этот момент (cmd читает файл по ходу).
    rmSync(join(root, "ZewexUploader.cmd"), { force: true });
    // 10.12.2026: xcopy запускателя обрывается на первом занятом файле, а node.exe занят, пока открыт любой процесс из этой папки
    // (на ПК владельца висело лишнее окно node.exe — обновление до 0.1.17 не скопировалось). Тот же самый node.exe не копируем вовсе.
    try { if (sameFile(join(root, "node.exe"), process.execPath)) rmSync(join(root, "node.exe"), { force: true }); } catch { /* копируем как есть */ }
    // Отметку попытки и pending.txt пишем ДО копирования: 28.11.2026 агент 0.1.11 молча падал внутри cpSync, отметка не успевала
    // записаться, и он с утра качал 35 МБ каждые 20 секунд по кругу. Теперь падение при копировании = одна попытка раз в 6 часов.
    writeFileSync(mark, String(Date.now()), "utf8");
    writeFileSync(join(dir, "pending.txt"), root, "utf8");
    // 09.12.2026: сами больше не копируем. cpSync поверх своей же папки на ПК владельца молча убивал процесс до первого файла
    // (16.11, 26.11, 28.11, 30.11, 09.12 — каждый раз ручная установка; в пустую папку тот же вызов проходит). Копирует запускатель
    // ZewexUploader.cmd (xcopy по pending.txt после кода 75) — уже после выхода node.exe, когда файлы никем не заняты.
    // Запускатели до 0.1.6 копировать не умели, но таких установок не осталось (все агенты ≥ 0.1.14).
    log.info(`обновление до ${latest} готово — выхожу, файлы скопирует запускатель`);
    process.exit(UPDATE_EXIT_CODE);
  } catch (e) {
    log.warn(`автообновление до ${latest} не удалось — продолжаю на ${AGENT_VERSION}`, e);
  }
}
