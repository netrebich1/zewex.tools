"use server";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { parsePermissions } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import type { FormState } from "@/components/ActionForm";
import { accountWhere, requireAnalytics } from "@/lib/analytics/access";
import { scOwnerWhere, scSiteFor, strList } from "@/lib/gsc/access";
import { parseIndexingKey } from "@/lib/gsc/api";
import { refreshAccountScSites } from "@/lib/gsc/sync";
import { oauthRedirectUri, resetOauthConfigCache } from "@/lib/analytics/google";
import { INDEXING_DAILY_QUOTA, RECRAWL_DEFAULT, RECRAWL_MAX } from "@/lib/gsc/types";

/** Действия вкладки «Search Console» инструмента «Трафик сайтов». Всё долгое (сбор, индексация, HTTP, переобход) делает воркер. */

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const touch = () => revalidatePath("/analytics/search", "layout");

/** «мода, кулинария; декор» → ["мода","кулинария","декор"] */
const splitList = (s: string, upper = false) => [...new Set(s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).map((x) => (upper ? x.toUpperCase() : x).slice(0, 100)))];

async function viewable(id: string) {
  const me = await requireAnalytics();
  const site = await scSiteFor(me, id);
  return { me, site };
}

/* ---------- Аккаунты и сайты ---------- */

/** Сервисный аккаунт вместо входа Google: его почту добавляют пользователем в Search Console каждого сайта. */
export async function addScServiceAccount(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAnalytics();
  try {
    const { parseServiceKey } = await import("@/lib/analytics/google");
    const key = parseServiceKey(String(form.get("json") ?? ""));
    const label = String(form.get("label") ?? "").trim();
    const existing = await prisma.gaAccount.findFirst({ where: { email: key.client_email, kind: "service", userId: me.id }, select: { id: true } });
    const data = { saKeyEnc: encryptSecret(JSON.stringify(key)), status: "OK", lastError: null, label };
    const acc = existing ? await prisma.gaAccount.update({ where: { id: existing.id }, data }) : await prisma.gaAccount.create({ data: { userId: me.id, kind: "service", email: key.client_email, ...data } });
    const r = await refreshAccountScSites(acc.id);
    touch();
    return { ok: r.total ? `Подключено. Найдено сайтов: ${r.total}. Отметьте ниже, какие показывать.` : `Ключ принят, но аккаунту ${key.client_email} пока не открыт ни один сайт. В Search Console: Настройки → Пользователи и разрешения → Добавить пользователя → эта почта, затем «Обновить список сайтов».` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function refreshScAccountAction(form: FormData): Promise<void> {
  const me = await requireAnalytics();
  const acc = await prisma.gaAccount.findFirst({ where: { id: String(form.get("id") ?? ""), ...accountWhere(me) }, select: { id: true } });
  if (acc) await refreshAccountScSites(acc.id).catch(() => {});
  touch();
}

/** Включить/выключить сайт. При включении история (16 мес) загружается заново. */
export async function setScSiteEnabled(id: string, enabled: boolean): Promise<{ error?: string }> {
  const me = await requireAnalytics();
  const s = await prisma.scSite.findFirst({ where: { id, ...scOwnerWhere(me) }, select: { id: true } });
  if (!s) return { error: "Сайт не найден или подключён не вами" };
  await prisma.scSite.update({ where: { id }, data: enabled ? { enabled: true, syncState: {}, nextSyncAt: new Date(), lastSyncError: null, topsAt: null } : { enabled: false } });
  touch();
  return {};
}

export async function setAllScSitesAction(form: FormData): Promise<void> {
  const me = await requireAnalytics();
  const accountId = String(form.get("accountId") ?? "");
  const enabled = form.get("enabled") === "1";
  const acc = await prisma.gaAccount.findFirst({ where: { id: accountId, ...accountWhere(me) }, select: { id: true } });
  if (!acc) return;
  await prisma.scSite.updateMany({ where: { accountId, removed: false, enabled: !enabled }, data: enabled ? { enabled: true, syncState: {}, nextSyncAt: new Date(), lastSyncError: null, topsAt: null } : { enabled: false } });
  touch();
}

/** Имя, метки, страны сайта. */
export async function updateScSite(_: FormState, form: FormData): Promise<FormState> {
  const { site } = await viewable(String(form.get("id") ?? ""));
  if (!site) return { error: "Сайт не найден" };
  await prisma.scSite.update({
    where: { id: site.id },
    data: {
      displayName: String(form.get("displayName") ?? "").trim().slice(0, 190),
      tags: splitList(String(form.get("tags") ?? "")),
      countries: splitList(String(form.get("countries") ?? ""), true).filter((c) => /^[A-Z]{2,3}$/.test(c)),
    },
  });
  touch();
  return { ok: "Сохранено" };
}

/** Метки из строки сайта (быстрый редактор). */
export async function setScSiteTags(id: string, tags: string[]): Promise<{ error?: string }> {
  const { site } = await viewable(id);
  if (!site) return { error: "Сайт не найден" };
  await prisma.scSite.update({ where: { id }, data: { tags: [...new Set(tags.map((t) => t.trim().slice(0, 100)).filter(Boolean))] } });
  touch();
  return {};
}

/** Пометка сайта в таблице: «на паузе» и комментарий. Может ставить любой, кто видит сайт. */
export async function setScSiteNote(id: string, paused: boolean, note: string): Promise<{ error?: string }> {
  const { site } = await viewable(id);
  if (!site) return { error: "Сайт не найден" };
  await prisma.scSite.update({ where: { id }, data: { paused: !!paused, note: note.trim().slice(0, 300) || null } });
  touch();
  return {};
}

/* ---------- Карты сайта ---------- */

export async function addSitemapAction(_: FormState, form: FormData): Promise<FormState> {
  const { site } = await viewable(String(form.get("siteId") ?? ""));
  if (!site) return { error: "Сайт не найден" };
  const url = String(form.get("url") ?? "").trim();
  if (!/^https?:\/\/\S+$/i.test(url)) return { error: "Нужен полный адрес карты, например https://site.com/post-sitemap.xml" };
  await prisma.scSitemap.upsert({ where: { siteId_url: { siteId: site.id, url: url.slice(0, 500) } }, create: { siteId: site.id, url: url.slice(0, 500) }, update: { enabled: true } });
  touch();
  return { ok: "Карта добавлена. Нажмите «Проверить индексацию», чтобы прочитать её." };
}

export async function toggleSitemapAction(form: FormData): Promise<void> {
  const m = await prisma.scSitemap.findUnique({ where: { id: String(form.get("id") ?? "") } });
  if (!m) return;
  const { site } = await viewable(m.siteId);
  if (!site) return;
  await prisma.scSitemap.update({ where: { id: m.id }, data: { enabled: !m.enabled } });
  touch();
}

export async function removeSitemapAction(form: FormData): Promise<void> {
  const m = await prisma.scSitemap.findUnique({ where: { id: String(form.get("id") ?? "") } });
  if (!m) return;
  const { site } = await viewable(m.siteId);
  if (!site) return;
  await prisma.scSitemap.delete({ where: { id: m.id } });
  touch();
}

/* ---------- Проверки ---------- */

/** Проверить индексацию сейчас (reload=1 — сначала удалить все адреса и прочитать карту заново). */
export async function requestIndexCheckAction(form: FormData): Promise<void> {
  const { site } = await viewable(String(form.get("id") ?? ""));
  if (!site) return;
  const reload = form.get("reload") === "1";
  await prisma.scSite.update({ where: { id: site.id }, data: { indexRequestedAt: new Date(), indexNote: reload ? "В очереди: перезагрузка карты и проверка" : "В очереди на проверку индексации", ...(reload ? { indexReload: true } : {}) } });
  touch();
}

/** Проверить индексацию всех видимых сайтов (из обзора). */
export async function requestIndexCheckAllAction(): Promise<void> {
  const me = await requireAnalytics();
  const { visibleScSites } = await import("@/lib/gsc/access");
  const ids = (await visibleScSites(me)).map((s) => s.id);
  if (ids.length) await prisma.scSite.updateMany({ where: { id: { in: ids }, indexRequestedAt: null }, data: { indexRequestedAt: new Date(), indexNote: "В очереди на проверку индексации" } });
  touch();
}

export async function requestHttpCheckAction(form: FormData): Promise<void> {
  const { site } = await viewable(String(form.get("id") ?? ""));
  if (!site) return;
  await prisma.scSite.update({ where: { id: site.id }, data: { httpRequestedAt: new Date(), httpNote: "В очереди на проверку ответов сервера" } });
  touch();
}

/** Проверить перевод сайта сейчас: all=1 — все страницы заново, иначе новые и проблемные. */
export async function requestTranslationAction(form: FormData): Promise<void> {
  const { site } = await viewable(String(form.get("id") ?? ""));
  if (!site) return;
  const all = form.get("all") === "1";
  await prisma.scSite.update({ where: { id: site.id }, data: { trRequestedAt: new Date(), trNote: all ? "В очереди: перепроверка перевода всех страниц" : "В очереди на проверку перевода", ...(all ? { trAll: true } : {}) } });
  touch();
}

/** Перепроверить перевод всех страниц на всех видимых сайтах. */
export async function requestTranslationAllAction(): Promise<void> {
  const me = await requireAnalytics();
  const { visibleScSites } = await import("@/lib/gsc/access");
  const ids = (await visibleScSites(me)).map((s) => s.id);
  if (ids.length) await prisma.scSite.updateMany({ where: { id: { in: ids }, enabled: true }, data: { trRequestedAt: new Date(), trAll: true, trNote: "В очереди: перепроверка перевода всех страниц" } });
  touch();
}

/** Сайт пересобрать заново: вся история цифр и топы. */
export async function resyncScSiteAction(form: FormData): Promise<void> {
  const { site } = await viewable(String(form.get("id") ?? ""));
  if (!site) return;
  await prisma.scSite.update({ where: { id: site.id }, data: { syncState: {}, nextSyncAt: new Date(), topsAt: null, sitemapsGscAt: null, lastSyncError: null } });
  touch();
}

/* ---------- Переобход (Indexing API) ---------- */

/** Поставить на переобход: не проиндексированные адреса сайта (до max) или свой список адресов. */
export async function requestRecrawlAction(_: FormState, form: FormData): Promise<FormState> {
  const { me, site } = await viewable(String(form.get("siteId") ?? ""));
  if (!site) return { error: "Сайт не найден" };
  const keys = await prisma.scIndexKey.count({ where: { enabled: true } });
  if (!keys) return { error: "Нет ни одного ключа Indexing API. Добавьте сервисный аккаунт в настройках Search Console (раздел «Indexing API»)." };
  const max = Math.min(RECRAWL_MAX, Math.max(1, Number(form.get("max")) || RECRAWL_DEFAULT));
  const list = String(form.get("urls") ?? "").split(/\s+/).map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u)).slice(0, RECRAWL_MAX);
  const pending = await prisma.scRecrawl.findMany({ where: { siteId: site.id, status: "queued" }, select: { url: true } });
  const skip = new Set(pending.map((p) => p.url));
  let rows: Array<{ id: string | null; url: string; verdict: string | null }>;
  if (list.length) {
    const known = await prisma.scUrl.findMany({ where: { siteId: site.id, url: { in: list } }, select: { id: true, url: true, verdict: true } });
    const byUrl = new Map(known.map((k) => [k.url, k]));
    rows = list.map((u) => ({ id: byUrl.get(u)?.id ?? null, url: u, verdict: byUrl.get(u)?.verdict ?? null }));
  } else {
    const urls = await prisma.scUrl.findMany({ where: { siteId: site.id, verdict: { in: ["NEUTRAL", "PARTIAL", "FAIL"] } }, orderBy: [{ lastmod: "desc" }], take: max + skip.size, select: { id: true, url: true, verdict: true } });
    rows = urls.map((u) => ({ id: u.id, url: u.url, verdict: u.verdict }));
  }
  rows = rows.filter((r) => !skip.has(r.url)).slice(0, max);
  if (!rows.length) return { error: list.length ? "Эти адреса уже ждут отправки." : "Нет адресов «не в индексе»: сначала проверьте индексацию." };
  await prisma.scRecrawl.createMany({ data: rows.map((r) => ({ siteId: site.id, urlId: r.id, url: r.url.slice(0, 1000), requestedBy: me.id, verdictBefore: r.verdict })) });
  touch();
  return { ok: `Поставлено на переобход: ${rows.length}. Отправка — в течение пары минут, результат замерим через 48 часов.` };
}

export async function addIndexKeyAction(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAnalytics();
  try {
    const key = parseIndexingKey(String(form.get("json") ?? ""));
    const quota = Math.max(1, Math.min(10_000, Number(form.get("quota")) || INDEXING_DAILY_QUOTA));
    const ex = await prisma.scIndexKey.findFirst({ where: { email: key.client_email }, select: { id: true } });
    const data = { keyEnc: encryptSecret(JSON.stringify(key)), projectId: key.project_id ?? "", dailyQuota: quota, enabled: true, lastError: null };
    if (ex) await prisma.scIndexKey.update({ where: { id: ex.id }, data });
    else await prisma.scIndexKey.create({ data: { ...data, userId: me.id, email: key.client_email } });
    touch();
    return { ok: `Ключ ${key.client_email} добавлен. Не забудьте добавить эту почту владельцем (Owner) в Search Console каждого сайта.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

const keyWhere = (me: { id: string; role: string }) => (me.role === "ADMIN" ? {} : { userId: me.id });

export async function toggleIndexKeyAction(form: FormData): Promise<void> {
  const me = await requireAnalytics();
  const k = await prisma.scIndexKey.findFirst({ where: { id: String(form.get("id") ?? ""), ...keyWhere(me) } });
  if (k) await prisma.scIndexKey.update({ where: { id: k.id }, data: { enabled: !k.enabled } });
  touch();
}

export async function removeIndexKeyAction(form: FormData): Promise<void> {
  const me = await requireAnalytics();
  await prisma.scIndexKey.deleteMany({ where: { id: String(form.get("id") ?? ""), ...keyWhere(me) } });
  touch();
}

/* ---------- Доступ сотрудников (только админ) ---------- */

export async function addScAccessAction(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAnalytics();
  if (me.role !== "ADMIN") return { error: "Доступ выдаёт только администратор" };
  const userId = String(form.get("userId") ?? "");
  const target = String(form.get("target") ?? "");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  if (!user) return { error: "Выберите сотрудника" };
  const [kind, value] = [target.slice(0, target.indexOf(":")), target.slice(target.indexOf(":") + 1)];
  if (kind === "site") {
    const s = await prisma.scSite.findUnique({ where: { id: value }, select: { id: true } });
    if (!s) return { error: "Сайт не найден" };
    if (!(await prisma.scAccess.findFirst({ where: { userId, siteId: value } }))) await prisma.scAccess.create({ data: { userId, siteId: value } });
  } else if (kind === "tag" && value) {
    if (!(await prisma.scAccess.findFirst({ where: { userId, tag: value } }))) await prisma.scAccess.create({ data: { userId, tag: value.slice(0, 100) } });
  } else return { error: "Выберите сайт или метку" };
  touch();
  return { ok: `Доступ выдан: ${user.name}` };
}

/**
 * Карточка сотрудника (админ): открыть «Трафик сайтов» и какие метки он видит. Отмеченные метки — ScAccess по метке
 * (действуют и на Search Console, и на сайты Google Analytics с тем же адресом); снятые — забираются. Отдельные сайты не трогаем.
 */
export async function setUserTrafficAccessAction(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAnalytics();
  if (me.role !== "ADMIN") return { error: "Доступ выдаёт только администратор" };
  const userId = String(form.get("userId") ?? "");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, permissions: true } });
  if (!user) return { error: "Сотрудник не найден" };
  const tool = form.get("tool") === "1";
  const tags = [...new Set(form.getAll("tags").map((t) => String(t).trim().slice(0, 100)).filter(Boolean))];
  const perms = parsePermissions(user.permissions);
  if (perms.tools !== "all") {
    const next = tool ? [...new Set([...perms.tools, "analytics"])] : perms.tools.filter((t) => t !== "analytics");
    await prisma.user.update({ where: { id: userId }, data: { permissions: { ...perms, tools: next } as Prisma.InputJsonValue } });
  }
  await prisma.scAccess.deleteMany({ where: { userId, tag: { not: null }, ...(tags.length ? { NOT: { tag: { in: tags } } } : {}) } });
  const have = new Set((await prisma.scAccess.findMany({ where: { userId, tag: { in: tags } }, select: { tag: true } })).map((g) => g.tag));
  const add = tags.filter((t) => !have.has(t));
  if (add.length) await prisma.scAccess.createMany({ data: add.map((tag) => ({ userId, tag })) });
  touch();
  revalidatePath(`/users/${userId}`);
  return { ok: tool || perms.tools === "all" ? `Сохранено: ${user.name} видит метки ${tags.length ? tags.join(", ") : "— (ни одной)"}` : `Сохранено: инструмент закрыт для ${user.name}` };
}

export async function removeScAccessAction(form: FormData): Promise<void> {
  const me = await requireAnalytics();
  if (me.role !== "ADMIN") return;
  await prisma.scAccess.deleteMany({ where: { id: String(form.get("id") ?? "") } });
  touch();
}

/** Для подсказок в формах: все метки сайтов, видимых пользователю. */
export async function allScTags(): Promise<string[]> {
  const me = await requireAnalytics();
  const { visibleScSites } = await import("@/lib/gsc/access");
  return [...new Set((await visibleScSites(me)).flatMap((s) => strList(s.tags)))].sort();
}

/* ---------- OAuth-клиент Google (вместо .env) ---------- */

/**
 * Ключи приложения из Google Cloud: загружается скачанный JSON-файл OAuth-клиента ({"web": {"client_id", "client_secret", …}}).
 * Только админ; секрет шифруется, в ответ не возвращается.
 */
export async function saveOAuthClientAction(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireAnalytics();
  if (me.role !== "ADMIN") return { error: "Только администратор" };
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Выберите JSON-файл, скачанный из Google Cloud" };
  if (file.size > 100_000) return { error: "Это не тот файл: ключ приложения весит меньше 1 КБ" };
  let data: { web?: Record<string, unknown>; installed?: Record<string, unknown>; type?: string };
  try {
    data = JSON.parse(await file.text());
  } catch {
    return { error: "Файл не читается как JSON. Нужен файл client_secret_….json из Google Cloud (кнопка «Download JSON»)." };
  }
  if (data.type === "service_account") return { error: "Это ключ сервисного аккаунта, а нужен ключ OAuth-клиента (Google Auth Platform → Clients → Download JSON). Сервисный аккаунт подключается кнопкой «Подключить сервисный аккаунт» ниже." };
  const c = data.web ?? data.installed;
  const clientId = String(c?.client_id ?? "").trim();
  const secret = String(c?.client_secret ?? "").trim();
  if (!data.web) return { error: data.installed ? "Это ключ для приложения на компьютере. Нужен клиент типа «Web application»." : "В файле нет ключа OAuth-клиента. Нужен файл client_secret_….json из Google Cloud." };
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId) || secret.length < 10) return { error: "В файле нет client_id или client_secret" };
  const uris = Array.isArray(c?.redirect_uris) ? (c!.redirect_uris as unknown[]).map(String) : [];
  const want = oauthRedirectUri();
  if (uris.length && !uris.includes(want)) return { error: `В этом клиенте Google не указан адрес возврата ${want}. Добавьте его в Google Cloud (Clients → клиент → Authorized redirect URIs) и скачайте JSON заново.` };
  await prisma.gaOAuthClient.upsert({
    where: { id: "default" },
    update: { clientId, secretEnc: encryptSecret(secret), updatedBy: me.email },
    create: { id: "default", clientId, secretEnc: encryptSecret(secret), updatedBy: me.email },
  });
  resetOauthConfigCache();
  touch();
  revalidatePath("/analytics/settings");
  return { ok: "Ключ приложения загружен. Теперь нажмите «Подключить Google-аккаунт» и войдите нужной почтой Gmail." };
}
