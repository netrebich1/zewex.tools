/**
 * SSH портала к серверам хостинга. Ключ портала один, закрытая часть лежит в базе в зашифрованном виде
 * и на диск попадает только во временную папку на время одного вызова. Пароль root (если сервер подключают
 * паролем) используется один раз для установки ключа и нигде не сохраняется.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { installScript, KEY_COMMENT } from "./script";

export type SshTarget = { host: string; port: number; hostKey: string | null };
export type SshResult = { code: number; out: string; err: string; hostKey: string | null };

const HOST_RE = /^(?:\d{1,3}\.){3}\d{1,3}$|^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i;
export function assertHost(host: string): void {
  if (!HOST_RE.test(host) || host.startsWith("-")) throw new Error("Адрес сервера — IP или домен без пробелов и протокола");
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^localhost$/i.test(host)) throw new Error("Внутренние адреса подключать нельзя");
}

function exec(cmd: string, args: string[], opts: { env?: NodeJS.ProcessEnv; stdin?: string; timeoutMs: number }): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { env: opts.env ?? process.env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const t = setTimeout(() => { err += "\nвремя ожидания вышло"; p.kill("SIGKILL"); }, opts.timeoutMs);
    p.stdout.on("data", (d) => { if (out.length < 2_000_000) out += d; });
    p.stderr.on("data", (d) => { if (err.length < 20_000) err += d; });
    p.on("error", (e) => { clearTimeout(t); resolve({ code: 255, out, err: err + String(e) }); });
    p.on("close", (code) => { clearTimeout(t); resolve({ code: code ?? 255, out, err }); });
    p.stdin.on("error", () => {});
    p.stdin.end(opts.stdin ?? "");
  });
}

/** Открытая часть ключа портала; при первом обращении ключ создаётся. */
export async function portalPublicKey(): Promise<string> {
  const row = await prisma.serverSshKey.findUnique({ where: { id: 1 } });
  if (row) return row.publicKey;
  const dir = await mkdtemp(path.join(os.tmpdir(), "zxkey-"));
  try {
    const file = path.join(dir, "k");
    const r = await exec("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", KEY_COMMENT, "-f", file], { timeoutMs: 20_000 });
    if (r.code !== 0) throw new Error(`Не удалось создать ключ портала: ${r.err.slice(0, 200)}`);
    const [priv, pub] = await Promise.all([readFile(file, "utf8"), readFile(`${file}.pub`, "utf8")]);
    // Два одновременных первых обращения: выигрывает первая запись, вторая читает её.
    await prisma.serverSshKey.create({ data: { id: 1, publicKey: pub.trim(), privateKeyEnc: encryptSecret(priv) } }).catch(() => {});
    return (await prisma.serverSshKey.findUniqueOrThrow({ where: { id: 1 } })).publicKey;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const baseOpts = (t: SshTarget, known: string) => [
  "-p", String(t.port), "-o", `UserKnownHostsFile=${known}`, "-o", "GlobalKnownHostsFile=/dev/null",
  "-o", `StrictHostKeyChecking=${t.hostKey ? "yes" : "accept-new"}`, "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=20", "-o", "LogLevel=ERROR",
];

async function withDir<T>(t: SshTarget, fn: (dir: string, known: string) => Promise<T>): Promise<T> {
  assertHost(t.host);
  const dir = await mkdtemp(path.join(os.tmpdir(), "zxssh-"));
  try {
    const known = path.join(dir, "known");
    await writeFile(known, t.hostKey ?? "", { mode: 0o600 });
    return await fn(dir, known);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const readKnown = (known: string) => readFile(known, "utf8").then((s) => s.trim() || null).catch(() => null);

/** Вызов сервера ключом портала. На сервере ключу разрешён только скрипт замеров, `mode` — его режим. */
export async function sshStat(t: SshTarget, mode: "fast" | "full"): Promise<SshResult> {
  await portalPublicKey();
  const row = await prisma.serverSshKey.findUniqueOrThrow({ where: { id: 1 } });
  return withDir(t, async (dir, known) => {
    const key = path.join(dir, "id");
    await writeFile(key, decryptSecret(row.privateKeyEnc), { mode: 0o600 });
    const r = await exec("ssh", [...baseOpts(t, known), "-i", key, "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", `root@${t.host}`, mode], { timeoutMs: mode === "full" ? 20 * 60_000 : 40_000 });
    return { ...r, hostKey: await readKnown(known) };
  });
}

/**
 * Установка ключа портала паролем root. Пароль уходит только в дочерний процесс ssh через переменную окружения
 * (SSH_ASKPASS), в базу, журнал и аргументы команд не попадает.
 */
export async function installWithPassword(t: SshTarget, password: string): Promise<SshResult> {
  const script = installScript(await portalPublicKey());
  return withDir(t, async (dir, known) => {
    const ask = path.join(dir, "ask.sh");
    await writeFile(ask, "#!/bin/sh\nprintf '%s\\n' \"$ZX_SSH_PW\"\n", { mode: 0o700 });
    const env = { ...process.env, ZX_SSH_PW: password, SSH_ASKPASS: ask, SSH_ASKPASS_REQUIRE: "force", DISPLAY: process.env.DISPLAY || ":0" };
    const r = await exec("ssh", [...baseOpts(t, known), "-o", "PreferredAuthentications=password,keyboard-interactive", "-o", "PubkeyAuthentication=no", "-o", "NumberOfPasswordPrompts=1", `root@${t.host}`, "bash -s"], { env, stdin: script, timeoutMs: 60_000 });
    return { ...r, hostKey: await readKnown(known) };
  });
}

/** Понятная причина сбоя ssh. */
export function sshError(r: { code: number; err: string }): string {
  const e = r.err.toLowerCase();
  if (e.includes("permission denied")) return "Сервер не принял вход: ключ портала на нём не установлен или пароль неверный";
  if (e.includes("host key verification failed") || e.includes("remote host identification has changed")) return "Отпечаток сервера изменился (переустановка или другой сервер на этом адресе). Подключите сервер заново";
  if (e.includes("timed out") || e.includes("время ожидания")) return "Сервер не ответил за отведённое время";
  if (e.includes("connection refused")) return "Сервер отклонил соединение (порт SSH закрыт или другой)";
  if (e.includes("could not resolve")) return "Адрес сервера не найден";
  return `Ошибка соединения: ${r.err.trim().split("\n").pop()?.slice(0, 200) || `код ${r.code}`}`;
}
