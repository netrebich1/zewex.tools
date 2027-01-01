/** Действия на Pinterest: проверка входа и имени, массовая загрузка CSV, пины в расписании на вкладке Created. */
import type { Page, Request } from "playwright-core";
import { AgentError } from "./errors";
import { browseFeed, humanClick, pause, rand, sleep } from "./humanize";
import { log } from "./log";
import type { PinStatDay, PinStats, TopCapture, UplHumanize, VerifyResult } from "./protocol";
import { PINTEREST as S } from "./selectors";

export async function screenshot(page: Page): Promise<string | null> {
  try {
    const buf = await page.screenshot({ type: "jpeg", quality: 55 });
    return `data:image/jpeg;base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}
export async function pageHtml(page: Page): Promise<string | null> {
  try { return (await page.content()).slice(0, 200_000); } catch { return null; }
}

async function firstVisible(page: Page, selectors: string[], timeoutMs: number): Promise<string | null> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    for (const s of selectors) {
      try { if (await page.locator(s).first().isVisible({ timeout: 200 })) return s; } catch { /* дальше */ }
    }
    await sleep(300);
  }
  return null;
}

/** Открыть главную, подождать, убедиться, что вошли. Лента — по настройке. */
export async function openPinterest(page: Page, h: UplHumanize): Promise<void> {
  await page.goto(S.home, { waitUntil: "domcontentloaded", timeout: 60000 });
  await pause(h.afterOpen);
  await assertLoggedIn(page);
  if (h.browseFeed) await browseFeed(page, h);
}

export async function assertLoggedIn(page: Page): Promise<void> {
  if (S.loginUrl.test(page.url())) throw new AgentError("not_logged_in", "Pinterest открыл страницу входа", await screenshot(page));
  const ok = await firstVisible(page, S.loggedIn, 8000);
  if (ok) return;
  const login = await firstVisible(page, S.loginButtons, 1500);
  if (login) throw new AgentError("not_logged_in", "на странице кнопка «Log in» — сессии нет", await screenshot(page));
  // Ни того ни другого: не блокируем, но запишем — дальше загрузка сама покажет.
  log.warn("не нашёл ни признаков входа, ни кнопки входа — продолжаю");
}

/** Имя пользователя из настроек (ещё один естественный переход). Пусто — если не прочиталось. */
export async function readUsername(page: Page): Promise<string | null> {
  try {
    await page.goto(S.settings, { waitUntil: "domcontentloaded", timeout: 60000 });
    await sleep(rand(1500, 3500));
    if (S.loginUrl.test(page.url())) throw new AgentError("not_logged_in", "Pinterest открыл страницу входа", await screenshot(page));
    const sel = await firstVisible(page, S.usernameInput, 10000);
    if (!sel) return null;
    const v = await page.locator(sel).first().inputValue();
    return v.trim().replace(/^@/, "").toLowerCase() || null;
  } catch (e) {
    if (e instanceof AgentError) throw e;
    return null;
  }
}

/** Перейти на страницу массовой загрузки: заданный адрес или кандидаты; при необходимости клик «Bulk create». Возвращает селектор поля файла. */
async function openBulkPage(page: Page, bulkUrl: string | null, h: UplHumanize): Promise<string> {
  const urls = bulkUrl ? [bulkUrl, ...S.bulkUrls] : S.bulkUrls;
  for (const url of urls) {
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
    } catch (e) {
      log.warn(`не открылась ${url}`, e);
      continue;
    }
    await sleep(rand(2000, 4000));
    if (S.loginUrl.test(page.url())) throw new AgentError("not_logged_in", "Pinterest открыл страницу входа", await screenshot(page));
    // input[type=file] почти всегда скрыт — ищем в DOM по приоритету (csv → text → не картинка/видео).
    // 09.12.2026: на медленном прокси страница настроек рисуется дольше 2–4 с (пустое тело или крутилка) — ждём поле до 30 с.
    let input = await waitFileInput(page, 30_000);
    if (input) return input;
    const entry = await firstVisible(page, S.bulkEntry, 4000);
    if (entry) {
      await humanClick(page, entry, h);
      input = await waitFileInput(page, 15_000);
      if (input) return input;
    }
    // Не дорисовалась — одна перезагрузка и ещё 45 с.
    log.warn(`страница массовой загрузки не дорисовалась — перезагружаю ${url}`);
    try {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
      if (S.loginUrl.test(page.url())) throw new AgentError("not_logged_in", "Pinterest открыл страницу входа", await screenshot(page));
      input = await waitFileInput(page, 45_000);
      if (input) return input;
    } catch (e) {
      if (e instanceof AgentError) throw e;
      log.warn(`перезагрузка не удалась ${url}`, e);
    }
  }
  // Вместо страницы загрузки — главная Pinterest для гостей («Log in / Sign up», 01.01.2027): в профиле нет входа, это не сеть.
  if (await firstVisible(page, S.guestButtons, 1500)) throw new AgentError("not_logged_in", "в профиле Dolphin нет входа в Pinterest — открылась главная страница для гостей", await screenshot(page));
  // Текста блока загрузки на странице нет — она не загрузилась (сеть/прокси), это временный сбой: портал даст ещё попытку.
  const body = (await page.locator("body").innerText().catch(() => "")).slice(0, 20000);
  if (!S.bulkPageText.test(body)) throw new AgentError("network", "страница массовой загрузки Pinterest не догрузилась (медленный прокси или сбой Pinterest)", await screenshot(page));
  throw new AgentError("upload_form_changed", "не нашёл страницу массовой загрузки и поле выбора файла", await screenshot(page), await pageHtml(page));
}

/** Ждать появления поля выбора файла в DOM. */
async function waitFileInput(page: Page, timeoutMs: number): Promise<string | null> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    for (const s of S.fileInput) {
      try { if ((await page.locator(s).count()) > 0) return s; } catch { /* страница перерисовывается */ }
    }
    if (Date.now() >= until) return null;
    await sleep(700);
  }
}

/** Загрузить CSV: поле файла → (кнопка отправки, если есть) → ждать подтверждения. */
export async function bulkUpload(page: Page, filePath: string, bulkUrl: string | null, h: UplHumanize, onStep: (s: string) => Promise<void>): Promise<{ rowsSeen: number | null; message: string | null }> {
  // 09.12.2026: «Hmm…that didn't work. Sorry, something went wrong. Please try again later» — разовый сбой на стороне Pinterest
  // (файл тот же, что у соседних сайтов). Один повтор тем же визитом через 1–1,5 мин; отказ и во второй раз — уже pinterest_rejected.
  for (let attempt = 1; ; attempt++) {
    await onStep(attempt === 1 ? "открываю массовую загрузку" : "открываю массовую загрузку ещё раз");
    const input = await openBulkPage(page, bulkUrl, h);
    await pause(h.beforeUpload);
    const before = (await page.locator("body").innerText().catch(() => "")).slice(0, 20000);
    await onStep("выбираю файл");
    await page.locator(input).first().setInputFiles(filePath);
    await sleep(rand(1500, 3500));
    const submit = await firstVisible(page, S.submit, 5000);
    if (submit) {
      await onStep("отправляю");
      await humanClick(page, submit, h);
    }
    await onStep("жду подтверждения");
    const until = Date.now() + 90_000;
    let text = "";
    let again = false;
    while (Date.now() < until) {
      await sleep(1500);
      text = (await page.locator("body").innerText().catch(() => "")).slice(0, 20000);
      const fresh = diff(before, text);
      if (S.failure.test(fresh) && !S.success.test(fresh)) {
        const said = fresh.replace(/\s+/g, " ").slice(0, 200);
        if (attempt === 1 && S.tryLater.test(fresh) && !S.hardLimit.test(fresh)) {
          log.warn(`Pinterest: ${said} — повторю один раз`);
          again = true;
          break;
        }
        // 09.12.2026: общий текст «something went wrong» причину не называет — открываем «See errors» и читаем подробности.
        const details = await readUploadErrors(page, text);
        if (details) log.warn(`Pinterest, подробности отказа: ${details}`);
        const why = details ? `${details.slice(0, 170)} · ${said.slice(0, 60)}` : said;
        throw new AgentError("pinterest_rejected", `Pinterest${attempt > 1 ? " (дважды подряд)" : ""}: ${why}`.slice(0, 250), await screenshot(page), await pageHtml(page));
      }
      if (S.success.test(fresh)) {
        const m = /(\d+)\s*pins?/i.exec(fresh);
        await pause(h.afterUpload);
        return { rowsSeen: m ? Number(m[1]) : null, message: fresh.replace(/\s+/g, " ").slice(0, 250) || null };
      }
    }
    if (!again) throw new AgentError("upload_form_changed", "после выбора файла Pinterest не показал ни подтверждения, ни ошибки за 90 с", await screenshot(page), await pageHtml(page));
    await onStep("Pinterest ответил «попробуйте позже» — жду минуту и повторяю");
    await sleep(rand(60_000, 90_000));
  }
}

/** Нажать «See errors» у отклонённого файла и вернуть появившийся текст (до 1500 знаков); нет кнопки или текста — null. */
async function readUploadErrors(page: Page, before: string): Promise<string | null> {
  try {
    // Всплывающее «Hmm…that didn't work» перекрывает страницу — закрываем его.
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(800);
    const btn = await firstVisible(page, S.seeErrors, 3000);
    if (!btn) return null;
    await page.locator(btn).first().click({ timeout: 5000 });
    await sleep(3000);
    const after = (await page.locator("body").innerText().catch(() => "")).slice(0, 40000);
    const fresh = diff(before, after).replace(/\s+/g, " ").trim();
    return fresh ? fresh.slice(0, 1500) : null;
  } catch {
    return null;
  }
}

/** Новые строки текста страницы (после загрузки) — чтобы не ловить старые надписи. */
function diff(before: string, after: string): string {
  const old = new Set(before.split("\n").map((l) => l.trim()).filter(Boolean));
  return after.split("\n").map((l) => l.trim()).filter((l) => l && !old.has(l)).join("\n");
}

/**
 * Проверка после заливки: профиль → вкладка Created → блок «Scheduled Pins» («N Pins · Only visible to you»).
 * Возвращает число пинов в расписании (0 — блока нет, null — страница профиля не открылась) и снимок с этим блоком.
 */
export async function readScheduled(page: Page, username: string | null, h: UplHumanize, onStep: (s: string) => Promise<void>): Promise<{ result: VerifyResult; shot: string | null }> {
  await onStep("открываю профиль → Created");
  let url = username ? S.createdUrl(username) : null;
  if (!url) {
    await page.goto(S.home, { waitUntil: "domcontentloaded", timeout: 60000 });
    await sleep(rand(2000, 4000));
    const link = await firstVisible(page, S.profileLink, 8000);
    const href = link ? await page.locator(link).first().getAttribute("href").catch(() => null) : null;
    const name = href?.split("/").filter(Boolean)[0] ?? null;
    if (name) url = S.createdUrl(name);
  }
  if (!url) return { result: { published: null, failed: null, processing: false, scheduled: null, text: "не нашёл адрес профиля" }, shot: await screenshot(page) };
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await pause(h.afterOpen);
  if (S.loginUrl.test(page.url())) throw new AgentError("not_logged_in", "Pinterest открыл страницу входа", await screenshot(page));
  // Блок расписания подгружается не сразу — ждём заголовок до 15 с; нет — значит пинов в расписании нет.
  const title = page.getByText(S.scheduledTitle).first();
  let found = false;
  try { await title.waitFor({ state: "visible", timeout: 15000 }); found = true; } catch { /* блока нет */ }
  if (found) {
    await title.scrollIntoViewIfNeeded().catch(() => {});
    await page.mouse.wheel(0, -200).catch(() => {});
    await sleep(rand(1500, 3000));
  }
  const body = (await page.locator("body").innerText().catch(() => "")).slice(0, 20000);
  const m = S.scheduledCount.exec(body);
  const scheduled = m ? Number(m[1].replace(/[,\s.]/g, "")) : found ? null : 0;
  const shot = await screenshot(page);
  const at = body.search(S.scheduledTitle);
  const text = at >= 0 ? body.slice(at, at + 200).replace(/\s+/g, " ").trim() : "блока «Scheduled Pins» на вкладке Created нет";
  // 0 сразу после заливки — Pinterest ещё создаёт пины (до ~2 ч): портал зайдёт ещё раз.
  return { result: { published: null, failed: null, processing: scheduled === 0, scheduled, text: `${page.url()}\n${text}` }, shot };
}

/**
 * Аналитика аккаунта за 90 дней по дням: показы, вовлечения, клики по пину, клики на сайт, сохранения.
 * Открываем обзор аналитики, ловим запрос страницы за дневным рядом (хэш запроса у Pinterest меняется от выкладки к выкладке)
 * и повторяем его из страницы со всеми метриками. Не бизнес-аккаунт или страница не открылась — ok=false с пояснением, без сбоя задания.
 */
export async function readAnalytics(page: Page, h: UplHumanize, onStep: (s: string) => Promise<void>): Promise<PinStats> {
  await onStep("открываю аналитику");
  const cap: { body: string | null; headers: Record<string, string> } = { body: null, headers: {} };
  const onReq = (req: Request) => {
    try {
      if (req.method() !== "POST" || !req.url().includes("/_/graphql")) return;
      const body = req.postData();
      if (body && body.includes('"useDailyBuckets"') && body.includes('"metricTypes"')) { cap.body = body; cap.headers = req.headers(); }
    } catch { /* не тот запрос */ }
  };
  page.on("request", onReq);
  try {
    await page.goto(S.analytics, { waitUntil: "domcontentloaded", timeout: 60000 });
    await pause(h.afterOpen);
    if (S.loginUrl.test(page.url())) throw new AgentError("not_logged_in", "Pinterest открыл страницу входа", await screenshot(page));
    const until = Date.now() + 30_000;
    while (!cap.body && Date.now() < until) await sleep(500);
    if (!cap.body) {
      const text = (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 160);
      const where = S.analyticsHost.test(page.url()) ? "страница аналитики не запросила данные" : "аналитика не открылась (не бизнес-аккаунт?)";
      return { ok: false, days: [], note: `${where}: ${text}`.slice(0, 250), url: page.url() };
    }
    await onStep("читаю статистику по дням");
    const q = JSON.parse(cap.body) as { queryHash?: string; variables?: Record<string, unknown> };
    const pv: Record<string, unknown> = { ...(q.variables ?? {}) };
    const isDay = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
    // До какого дня страница аналитики сама просит данные — «последний день» по мнению Pinterest (для разбора задержек на портале).
    const pageEnd = isDay(pv.endDate) ? pv.endDate : null;
    const headers: Record<string, string> = { "content-type": "application/json" };
    for (const [k, val] of Object.entries(cap.headers)) if (/^(x-|accept$)/i.test(k)) headers[k] = val;
    const ask = (vars: Record<string, unknown>) => page.evaluate(async (a: { body: string; headers: Record<string, string> }) => {
      // Токен CSRF страница кладёт в заголовок сама; если в перехваченном запросе его не видно — берём из cookie этой же страницы.
      if (!Object.keys(a.headers).some((k) => k.toLowerCase() === "x-csrftoken")) {
        const m = /(?:^|;\s*)csrftoken=([^;]+)/.exec(document.cookie);
        if (m) a.headers["x-csrftoken"] = decodeURIComponent(m[1]);
      }
      const r = await fetch("/_/graphql/", { method: "POST", credentials: "include", headers: a.headers, body: a.body });
      return { status: r.status, text: await r.text() };
    }, { body: JSON.stringify({ ...q, variables: vars }), headers });
    const all = { metricTypes: S.analyticsMetrics, useDailyBuckets: true, useHourlyBuckets: false, splitField: "NO_SPLIT" };
    // 1) Как показывает сама страница (последние 30 дней с данными в реальном времени): даты страницы не трогаем, только метрики.
    //    28.11.2026: запрос на 90 дней с endDate «сегодня» отдавал после 20.11 одни нули, а страница показывала дни до 27.11.
    const live = await ask({ ...pv, ...all });
    // 2) История за 90 дней — для дней раньше окна страницы.
    const end = pageEnd ?? new Date().toISOString().slice(0, 10);
    const startMs = Date.parse(`${end}T00:00:00Z`) - 89 * 86_400_000;
    const hist = await ask({ ...pv, ...all, startDate: new Date(startMs).toISOString().slice(0, 10), endDate: end, startTimestamp: Math.round(startMs / 1000) });
    const fresh = parseAnalytics(live.text), old = parseAnalytics(hist.text);
    // Склейка: день из окна страницы важнее дня из 90-дневной выборки; пустой (все нули) день страницы не затирает непустой исторический.
    const byDay = new Map(old.map((d) => [d.d, d]));
    const empty = (d: PinStatDay) => !d.im && !d.en && !d.pc && !d.oc && !d.sv;
    for (const d of fresh) { const o = byDay.get(d.d); if (!o || !empty(d) || empty(o)) byDay.set(d.d, d); }
    const days = [...byDay.values()].sort((a, b) => a.d.localeCompare(b.d));
    // Сырые последние дни ответа страницы (дата, статус, метрики) — чтобы на портале отличить «Pinterest ещё не посчитал» от смены формата.
    const tail = rawTail(live.text);
    // Немного «почитать» страницу, как человек.
    await page.mouse.wheel(0, rand(300, 700)).catch(() => {});
    await sleep(rand(2000, 5000));
    if (!days.length) return { ok: false, days: [], note: `ответ аналитики не разобран (HTTP ${live.status}/${hist.status})`, url: page.url(), raw: (live.text || hist.text).slice(0, 20_000), pageEnd, tail };
    return { ok: true, days, note: null, url: page.url(), pageEnd, tail };
  } finally {
    page.off("request", onReq);
  }
}

/**
 * «Top Pins» аккаунта (0.1.18, формат проверен 10.12.2026): страница аналитики сама шлёт POST /_/graphql/ с запросом лучших пинов
 * (variables.numOfPins = 50, sortByMetrics, startDate/endDate, createdInLastNDays). Ловим его и повторяем по срезам `S.topVariants`
 * (7 / 30 / 90 дней и «созданные за 30 дней»), прося сразу все метрики; если Pinterest так не отдаёт — по одной метрике.
 * Порталу уходит ответ как есть (`<срез>:top`, для одиночных — `<срез>:top:<МЕТРИКА>`), разбор — на портале. Возвращает число отправленных ответов.
 */
export async function captureTopPins(page: Page, h: UplHumanize, onStep: (s: string) => Promise<void>, send: (c: TopCapture) => Promise<void>): Promise<number> {
  await onStep("топ пинов: открываю аналитику");
  const cap: { body: string | null; headers: Record<string, string> } = { body: null, headers: {} };
  const onReq = (req: Request) => {
    try {
      if (req.method() !== "POST" || !req.url().includes("/_/graphql")) return;
      const body = req.postData();
      if (body && body.includes('"numOfPins"') && body.includes('"sortByMetrics"')) { cap.body = body; cap.headers = req.headers(); }
    } catch { /* не тот запрос */ }
  };
  page.on("request", onReq);
  try {
    await page.goto(S.analytics, { waitUntil: "domcontentloaded", timeout: 60000 });
    await pause(h.afterOpen);
    // Таблица лучших пинов внизу страницы: запрос уходит при прокрутке.
    const until = Date.now() + 40_000;
    while (!cap.body && Date.now() < until) { await page.mouse.wheel(0, rand(500, 900)).catch(() => {}); await sleep(rand(1200, 2500)); }
    if (!cap.body) { await send({ label: "top:error", url: page.url(), req: null, body: "страница аналитики не запросила лучшие пины" }); return 0; }
    const q = JSON.parse(cap.body) as { queryHash?: string; variables?: Record<string, unknown> };
    const pv: Record<string, unknown> = { ...(q.variables ?? {}) };
    const headers: Record<string, string> = { "content-type": "application/json" };
    for (const [k, val] of Object.entries(cap.headers)) if (/^(x-|accept$)/i.test(k)) headers[k] = val;
    const ask = (vars: Record<string, unknown>) => page.evaluate(async (a: { body: string; headers: Record<string, string> }) => {
      if (!Object.keys(a.headers).some((k) => k.toLowerCase() === "x-csrftoken")) {
        const m = /(?:^|;\s*)csrftoken=([^;]+)/.exec(document.cookie);
        if (m) a.headers["x-csrftoken"] = decodeURIComponent(m[1]);
      }
      const r = await fetch("/_/graphql/", { method: "POST", credentials: "include", headers: a.headers, body: a.body });
      return { status: r.status, text: await r.text() };
    }, { body: JSON.stringify({ ...q, variables: vars }), headers });
    const end = typeof pv.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(pv.endDate) ? pv.endDate : new Date().toISOString().slice(0, 10);
    const flags = (on: string[]) => ({ isImpression: on.includes("IMPRESSION"), isEngagement: on.includes("ENGAGEMENT"), isPinClick: on.includes("PIN_CLICK"), isOutboundClick: on.includes("OUTBOUND_CLICK"), isSave: on.includes("SAVE") });
    const lists = (text: string): number => {
      try {
        const j = JSON.parse(text) as { data?: Record<string, { data?: Record<string, unknown> } | null> };
        const d = Object.values(j.data ?? {})[0]?.data ?? {};
        return Object.values(d).filter((v) => Array.isArray(v) && v.length > 0).length;
      } catch { return 0; }
    };
    let sent = 0, combined = true;
    for (const v of S.topVariants) {
      await onStep(`топ пинов: ${v.label}`);
      const startMs = Date.parse(`${end}T00:00:00Z`) - v.days * 86_400_000;
      const base = { ...pv, startDate: new Date(startMs).toISOString().slice(0, 10), endDate: end, startTimestamp: Math.round(startMs / 1000), createdInLastNDays: v.createdInLastNDays, numOfPins: 50 };
      let got = 0;
      if (combined) {
        const r = await ask({ ...base, sortByMetrics: S.topMetrics, metricTypes: S.analyticsMetrics, ...flags(S.topMetrics) });
        got = lists(r.text);
        if (got >= 2) { await send({ label: `${v.label}:top`, url: null, req: JSON.stringify(base).slice(0, 4000), body: r.text.slice(0, 780_000) }); sent++; }
        else combined = false;
      }
      if (!combined) {
        for (const m of S.topMetrics) {
          await sleep(rand(1500, 4000));
          const r = await ask({ ...base, sortByMetrics: [m], metricTypes: S.analyticsMetrics, ...flags([m]) });
          if (lists(r.text) >= 1) { await send({ label: `${v.label}:top:${m}`, url: null, req: JSON.stringify(base).slice(0, 4000), body: r.text.slice(0, 780_000) }); sent++; }
          else await send({ label: `${v.label}:error`, url: null, req: m, body: `HTTP ${r.status}: ${r.text.slice(0, 1500)}` });
        }
      }
      await sleep(rand(2500, 6000));
    }
    return sent;
  } finally {
    page.off("request", onReq);
  }
}

/** Последние 10 дней ответа аналитики как есть (обрезано до 4000 символов); не разобрали — начало ответа. */
function rawTail(text: string): string {
  try {
    const j = JSON.parse(text) as { data?: Record<string, { data?: Array<{ key?: string; series?: { dailyMetrics?: unknown[] } }> } | null> };
    const node = Object.values(j.data ?? {}).find((x) => Array.isArray(x?.data));
    const list = node?.data ?? [];
    const series = list.find((x) => x.key === "all") ?? list[0];
    const dm = series?.series?.dailyMetrics ?? [];
    return JSON.stringify({ keys: list.map((x) => x.key ?? null), days: dm.slice(-10) }).slice(0, 4000);
  } catch {
    return text.slice(0, 2000);
  }
}

/** Дневной ряд из ответа v3AnalyticsMetricsGraphqlQuery: data[0].series.dailyMetrics[{date, dataStatus, metrics}]. */
function parseAnalytics(text: string): PinStatDay[] {
  try {
    type Series = { key?: string; series?: { dailyMetrics?: Array<{ date?: string; dataStatus?: string; metrics?: Record<string, number | null> }> } };
    const j = JSON.parse(text) as { data?: Record<string, { data?: Series[] } | null> };
    const node = Object.values(j.data ?? {}).find((x) => Array.isArray(x?.data));
    const list = node?.data ?? [];
    const series = list.find((x) => x.key === "all") ?? list[0];
    const n = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0);
    const out: PinStatDay[] = [];
    for (const d of series?.series?.dailyMetrics ?? []) {
      if (!d.date || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
      const m = d.metrics ?? {};
      out.push({ d: d.date, e: d.dataStatus !== "READY", im: n(m.impressionFloat), en: n(m.engagementFloat), pc: n(m.pinClickFloat), oc: n(m.outboundClickFloat), sv: n(m.saveFloat) });
    }
    return out;
  } catch {
    return [];
  }
}
