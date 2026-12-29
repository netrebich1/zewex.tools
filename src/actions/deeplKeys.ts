"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { deeplHint } from "@/lib/deepl/deepl";
import { discoverSites, getSettings, keyHash, logEvent, probeKeys, syncSite } from "@/lib/deepl/keysync";
import { BASE_PATH } from "@/lib/deepl/types";

export type FormState = { error?: string; ok?: string };
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const fail = (e: unknown): FormState => ({ error: e instanceof Error ? e.message : String(e) });
const tag = (f: FormData, k: string, max = 120) => str(f, k).slice(0, max) || null;
const done = () => {
  for (const p of ["keys", "sites", "patterns", "log"]) revalidatePath(`${BASE_PATH}/${p}`);
};

/** Ключ DeepL — UUID, у бесплатного в конце «:fx». */
const KEY_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?::fx)?/gi;

/**
 * Добавить ключи в реестр с метками. Время добавления ставится само (до секунды). Каждый ключ проверяется в DeepL
 * через плагин одного из сайтов; отклонённый DeepL ключ тоже сохраняется — как заблокированный, он нужен статистике.
 */
export async function addRegistryKeys(_p: FormState, f: FormData): Promise<FormState> {
  try {
    const me = await requireUser();
    const found = [...new Set([...String(f.get("keys") ?? "").matchAll(KEY_RE)].map((m) => m[0].toLowerCase()))];
    if (!found.length) throw new Error("Не нашёл ни одного ключа DeepL. Ключ выглядит так: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx");
    if (found.length > 200) throw new Error(`За раз — до 200 ключей, вставлено ${found.length}`);
    const email = tag(f, "email", 190);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Почта выглядит неправильно — проверьте адрес");
    const labels = { email, tag1: tag(f, "tag1"), tag2: tag(f, "tag2"), tag3: tag(f, "tag3") };

    const have = new Map((await prisma.deeplKey.findMany({ where: { secretHash: { in: found.map(keyHash) } }, select: { id: true, secretHash: true, deletedAt: true } })).map((k) => [k.secretHash!, k]));
    const fresh = found.filter((s) => !have.has(keyHash(s)));
    const probe = fresh.length ? await probeKeys(fresh).catch(() => null) : null;
    let added = 0;
    let blocked = 0;
    let unchecked = 0;
    for (const secret of fresh) {
      const p = probe?.rows.get(secret);
      const at = new Date();
      const k = await prisma.deeplKey.create({
        data: {
          label: `DeepL ${secret.endsWith(":fx") ? "Free" : "Pro"} ${deeplHint(secret)}`,
          secretEnc: encryptSecret(secret),
          secretHash: keyHash(secret),
          hint: deeplHint(secret),
          source: "manual",
          ...labels,
          charLimit: p?.limit && p.limit > 0 ? p.limit : null,
          charUsed: p?.count ?? 0,
          limitManual: false,
          ...(p && p.status !== "error" ? { lastCheckedAt: at, usageAt: at, lastCheckOk: p.status !== "invalid", lastCheckNote: p.status === "ok" ? "ключ работает" : p.status === "quota" ? "ключ рабочий, но лимит символов исчерпан" : `DeepL отклонил ключ (403)${p.note ? `: ${p.note}` : ""}`.slice(0, 500) } : {}),
          ...(p?.status === "invalid" ? { isActive: false, deadAt: at, deadReason: "rejected" } : p?.status === "quota" ? { deadAt: at, deadReason: "exhausted" } : {}),
        },
        select: { id: true },
      });
      await logEvent("added", { keyId: k.id, note: `добавил ${me.name ?? me.email ?? "пользователь"}${email ? ` · почта ${email}` : ""}${p?.status === "invalid" ? " · DeepL отклонил ключ сразу" : ""}` });
      if (p?.status === "invalid") blocked++;
      else added++;
      if (!p || p.status === "error") unchecked++;
    }
    // Ключ уже есть в реестре (например, найден на сайте): дописываем метки, которые заполнены в форме.
    let labelled = 0;
    const patch = Object.fromEntries(Object.entries(labels).filter(([, v]) => v));
    for (const secret of found.filter((s) => have.has(keyHash(s)))) {
      const row = have.get(keyHash(secret))!;
      if (Object.keys(patch).length || row.deletedAt) {
        await prisma.deeplKey.update({ where: { id: row.id }, data: { ...patch, deletedAt: null } });
        labelled++;
      }
    }
    done();
    const parts = [`В резерв добавлено: ${added}`];
    if (blocked) parts.push(`DeepL сразу отклонил: ${blocked} (записаны как заблокированные)`);
    if (found.length - fresh.length) parts.push(`уже были в реестре: ${found.length - fresh.length}${labelled ? ` (метки дописаны у ${labelled})` : ""}`);
    if (unchecked) parts.push(probe ? `не удалось проверить: ${unchecked}` : "проверить в DeepL не через что — ни один сайт с плагином ещё не ответил; ключи проверятся при первом обходе");
    return blocked ? { error: parts.join(" · ") } : { ok: parts.join(" · ") };
  } catch (e) {
    return fail(e);
  }
}

/** Правка меток ключа и удаление из реестра. */
export async function updateRegistryKey(_p: FormState, f: FormData): Promise<FormState> {
  try {
    await requireUser();
    const id = str(f, "id");
    const op = str(f, "op");
    if (op === "labels") {
      // Поле почты из форм убрано (владелец, 29.12.2026): правятся только три метки, сохранённая почта не трогается.
      await prisma.deeplKey.update({ where: { id }, data: { tag1: tag(f, "tag1"), tag2: tag(f, "tag2"), tag3: tag(f, "tag3") } });
    } else if (op === "hold") {
      // «Занят вне портала» ↔ «можно в резерв».
      const k = await prisma.deeplKey.findUniqueOrThrow({ where: { id }, select: { reserveOk: true } });
      await prisma.deeplKey.update({ where: { id }, data: { reserveOk: !k.reserveOk } });
    } else if (op === "delete") {
      const on = await prisma.deeplKeySite.count({ where: { keyId: id, removedAt: null } });
      if (on) throw new Error("Ключ сейчас стоит на сайте. Сначала уберите его на сайте — после обхода он освободится");
      // Удаление мягкое: строка нужна закономерностям.
      await prisma.deeplKey.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      await logEvent("removed", { keyId: id, note: "удалён из реестра вручную" });
    } else throw new Error("Неизвестное действие");
    done();
    return { ok: "Сохранено" };
  } catch (e) {
    return fail(e);
  }
}

/** Обойти один сайт сейчас (с заменой заблокированных, если автозамена включена). */
export async function syncDeeplSite(_p: FormState, f: FormData): Promise<FormState> {
  try {
    await requireUser();
    const s = await getSettings();
    const r = await syncSite(str(f, "accessId"), { replace: s.autoReplace });
    done();
    return r.ok ? { ok: `${r.domain}: ${r.note}` } : { error: `${r.domain}: ${r.note}` };
  } catch (e) {
    return fail(e);
  }
}

export async function toggleDeeplSite(_p: FormState, f: FormData): Promise<FormState> {
  try {
    await requireUser();
    const s = await prisma.deeplSite.findUniqueOrThrow({ where: { accessId: str(f, "accessId") } });
    if (str(f, "op") === "active") {
      await prisma.deeplSite.update({ where: { id: s.id }, data: { active: !s.active } });
      done();
      return { ok: s.active ? "Сайт снова на обычной норме ключей" : "Сайт отмечен как активно наполняемый: запасных ключей будет больше" };
    }
    await prisma.deeplSite.update({ where: { id: s.id }, data: { enabled: !s.enabled } });
    done();
    return { ok: s.enabled ? "Сайт выключен из обхода" : "Сайт включён в обход" };
  } catch (e) {
    return fail(e);
  }
}

/** Найти новые сайты с плагином среди украинских сайтов раздела «Сайты». */
export async function findDeeplSites(_p: FormState, _f: FormData): Promise<FormState> {
  try {
    await requireUser();
    const r = await discoverSites();
    done();
    return { ok: r.added.length ? `Найдено сайтов с плагином: ${r.added.length} (${r.added.join(", ")})` : `Новых сайтов с плагином нет (проверено ${r.checked})` };
  } catch (e) {
    return fail(e);
  }
}

/** Полный обход всех сайтов делает воркер: здесь только ставим его в очередь (ближайшая минута). */
export async function requestDeeplRun(_p: FormState, _f: FormData): Promise<FormState> {
  try {
    await requireUser();
    await getSettings();
    await prisma.deeplKeysSettings.update({ where: { id: "main" }, data: { lastRunAt: null } });
    done();
    return { ok: "Обход всех сайтов поставлен в очередь: начнётся в течение минуты, итог появится в журнале через 2–5 минут" };
  } catch (e) {
    return fail(e);
  }
}

/** Сбор ключей из таблицы владельца вне расписания: воркер заберёт таблицу в ближайшую минуту. */
export async function requestDeeplSheet(_p: FormState, _f: FormData): Promise<FormState> {
  try {
    await requireUser();
    await getSettings();
    await prisma.deeplKeysSettings.update({ where: { id: "main" }, data: { sheetLastSlot: "now" } });
    done();
    return { ok: "Сбор из таблицы поставлен в очередь: начнётся в течение минуты, итог появится в журнале." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveDeeplKeysSettings(_p: FormState, f: FormData): Promise<FormState> {
  try {
    await requireUser();
    const everyHours = Number(str(f, "everyHours"));
    if (![12, 24, 72].includes(everyHours)) throw new Error("Выберите частоту из списка");
    await getSettings();
    const spareDefault = Number(str(f, "spareDefault"));
    const spareActive = Number(str(f, "spareActive"));
    if (![spareDefault, spareActive].every((n) => Number.isInteger(n) && n >= 0 && n <= 9)) throw new Error("Число запасных ключей — от 0 до 9");
    await prisma.deeplKeysSettings.update({ where: { id: "main" }, data: { everyHours, autoReplace: f.get("autoReplace") === "on", spareDefault, spareActive } });
    done();
    return { ok: "Настройки сохранены" };
  } catch (e) {
    return fail(e);
  }
}
