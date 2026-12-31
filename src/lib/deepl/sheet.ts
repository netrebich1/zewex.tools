/**
 * DeepL Keys: сбор ключей из таблицы владельца (Google Sheets, вкладка «API»: дата, время, почтовый сервис, ключ, сайт назначения).
 * Три раза в день по киевскому времени (SHEET_HOURS) воркер забирает таблицу по открытой ссылке, вносит новые ключи с метками
 * (метка 1 — почтовый сервис, метка 2 — сайт назначения, метка 3 — «таблица API», время добавления = время регистрации из таблицы)
 * и проверяет в DeepL через плагин сайта новые ключи и все живые ключи, которые сейчас не стоят на сайтах.
 * Ключ с сайтом назначения в резерв не идёт (`reserveOk = false`), пока портал не увидит его на подключённом сайте.
 */
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { deeplHint } from "./deepl";
import { checkKeys, getSettings, keyHash, logEvent, reserveKeys, runAll, withEvents } from "./keysync";
import { notifyRun } from "./notify";

/** Часы сбора по Киеву. */
export const SHEET_HOURS = [13, 17, 23];
/** Строки раньше этой даты не берём: ноябрьские ключи владелец вносить не просил. */
const FROM = "2026-12-01";
export const SHEET_TAG = "таблица API";

const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(:fx)?$/i;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const kyivParts = (d: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
};

/** Киевские дата и время → момент UTC (зимой +2, летом +3). */
function kyivToUtc(date: string, hh: number, mm: number): Date {
  for (const off of [2, 3]) {
    const d = new Date(`${date}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+0${off}:00`);
    const k = kyivParts(d);
    if (k.date === date && k.hour === hh) return d;
  }
  return new Date(`${date}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+02:00`);
}

const host = (s: string) => s.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0]!.trim().toLowerCase();

export type SheetRow = { row: number; at: Date; service: string; dest: string; key: string };

async function readSheet(): Promise<{ rows: SheetRow[]; skipped: number }> {
  // ID таблицы лежит в базе (DeeplKeysSettings.sheetId), а не в коде: в таблице сами ключи.
  const id = (await getSettings()).sheetId;
  if (!id || !/^[\w-]{20,80}$/.test(id)) throw new Error("не задана таблица с ключами (DeeplKeysSettings.sheetId)");
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=0`, { redirect: "follow", signal: AbortSignal.timeout(60_000) });
  const text = await res.text();
  if (!res.ok || /^\s*<(!doctype|html)/i.test(text)) throw new Error(`таблица не отдалась по ссылке (ответ ${res.status}): проверьте, что доступ «все, у кого есть ссылка» не закрыт`);
  const out: SheetRow[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (const [i, raw] of parseCsv(text).entries()) {
    if (i === 0) continue;
    const [d = "", t = "", svc = "", key = "", e = ""] = raw.map((c) => c.trim());
    if (!key) continue;
    const m = d.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
    const k = key.toLowerCase();
    if (!m || !KEY_RE.test(k)) { skipped++; continue; }
    const date = `20${m[3]!.slice(-2)}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
    if (date < FROM || seen.has(k)) continue;
    seen.add(k);
    const tm = t.match(/^(\d{1,2})[:.](\d{2})$/);
    out.push({ row: i + 1, at: kyivToUtc(date, tm ? Number(tm[1]) : 12, tm ? Number(tm[2]) : 0), service: host(svc) || "не указан", dest: /^https?:/i.test(e) ? host(e) : e, key: k });
  }
  return { rows: out, skipped };
}

/** Забрать таблицу, внести новые ключи, проверить новые и все живые ключи вне сайтов. */
export async function collectSheet(by: string): Promise<string> {
  const { rows, skipped } = await readSheet();
  const known = new Map((await prisma.deeplKey.findMany({ where: { secretHash: { not: null } }, select: { id: true, secretHash: true, tag3: true } })).map((k) => [k.secretHash!, k]));
  const fresh: string[] = [];
  for (const r of rows) {
    const hash = keyHash(r.key);
    const have = known.get(hash);
    const labels = { tag1: r.service, tag2: r.dest || null, tag3: SHEET_TAG, source: "manual", createdAt: r.at };
    if (have) {
      // Ключ, найденный раньше на сайте: дописываем метки и время регистрации из таблицы.
      if (have.tag3 !== SHEET_TAG) await prisma.deeplKey.update({ where: { id: have.id }, data: labels });
      continue;
    }
    const k = await prisma.deeplKey.create({
      data: { label: `DeepL Free ${deeplHint(r.key)}`, secretEnc: encryptSecret(r.key), secretHash: hash, hint: deeplHint(r.key), charLimit: null, limitManual: false, reserveOk: !r.dest, ...labels },
      select: { id: true },
    });
    await logEvent("added", { keyId: k.id, note: `из таблицы API, строка ${r.row}: сервис ${r.service}${r.dest ? `, для ${r.dest}` : ""}` });
    fresh.push(k.id);
  }
  // Живые ключи, которые не стоят на сайтах (резерв и «заняты вне портала»): стоящие на сайтах проверяет обход.
  const loose = await prisma.deeplKey.findMany({ where: { deletedAt: null, deadAt: null, sites: { none: { removedAt: null } } }, select: { id: true } });
  const ids = [...new Set([...fresh, ...loose.map((k) => k.id)])];
  let checked = "проверять нечего";
  if (ids.length) {
    try {
      const c = await checkKeys(ids);
      checked = `проверено ${ids.length}: рабочих ${(c.ok ?? 0) + (c.new ?? 0)}, заблокировано ${c.invalid ?? 0}${c.quota ? `, лимит исчерпан ${c.quota}` : ""}${c.error ? `, без ответа ${c.error}` : ""}`;
    } catch (e) {
      checked = `проверка не удалась: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
    }
  }
  const note = `Сбор из таблицы (${by}): строк с ключами ${rows.length} · новых ${fresh.length} · ${checked}${skipped ? ` · строк без даты или с битым ключом ${skipped}` : ""}`;
  await logEvent("sheet", { note });
  return note;
}

/** Раз в минуту из воркера: наступил ли очередной час сбора (13, 17, 23 по Киеву) и не собирали ли уже. */
export async function sheetTick(): Promise<string | null> {
  const k = kyivParts(new Date());
  const due = SHEET_HOURS.filter((h) => h <= k.hour).pop();
  const s = await getSettings();
  const slot = due === undefined ? null : `${k.date} ${due}`;
  if (s.sheetLastSlot === "now") return run("кнопкой", slot ?? "manual");
  if (!slot || s.sheetLastSlot === slot) return null;
  // По расписанию сразу за сбором идёт обход сайтов: сначала проверены все ключи вне сайтов (сбор) и резерв (обход),
  // затем прочитаны ключи на каждом сайте, и только потом заблокированные меняются на проверенные.
  const { result, events } = await withEvents(async () => {
    const sheet = await run(`по расписанию, ${due}:00`, slot);
    const sites = await runAll({ by: `по расписанию, ${due}:00` });
    return { sheet, sites };
  });
  const { sheet, sites } = result;
  const sent = await notifyRun({
    time: `${due}:00`, events, reserve: (await reserveKeys()).length, shortfall: sites.sites.reduce((a, r) => a + r.noReserve, 0),
    failed: sites.sites.filter((r) => !r.ok).map((r) => r.domain), sheetError: sheet.includes("не удался") ? sheet : null, remind: due === SHEET_HOURS[0],
  }).catch((e) => `сообщение в бот не ушло: ${e instanceof Error ? e.message : String(e)}`);
  if (sent) await logEvent("notify", { note: sent });
  return `${sheet} | обход: ${sites.note}${sent ? ` | ${sent}` : ""}`;
}

async function run(by: string, slot: string): Promise<string> {
  // Слот отмечаем до сбора: при ошибке не повторяем каждую минуту, а ждём следующего часа сбора.
  await prisma.deeplKeysSettings.update({ where: { id: "main" }, data: { sheetLastSlot: slot, sheetLastAt: new Date() } });
  let note: string;
  try {
    note = await collectSheet(by);
  } catch (e) {
    note = `Сбор из таблицы (${by}) не удался: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
    await logEvent("sheet", { note });
  }
  await prisma.deeplKeysSettings.update({ where: { id: "main" }, data: { sheetLastNote: note } });
  return note;
}
