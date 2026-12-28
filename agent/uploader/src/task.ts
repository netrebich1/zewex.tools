/** Один визит в профиль: Dolphin → CDP → Pinterest → отчёт порталу. */
import { chromium, type Browser, type Page } from "playwright-core";
import type { PortalClient } from "./api";
import type { Dolphin } from "./dolphin";
import { AgentError, toAgentError } from "./errors";
import { pause, rand, sleep } from "./humanize";
import { log } from "./log";
import { assertLoggedIn, bulkUpload, captureTopPins, openPinterest, pageHtml, readAnalytics, readScheduled, readUsername, screenshot } from "./pinterest";
import type { AgentTask, UplHumanize } from "./protocol";

export type TaskEnv = { api: PortalClient; dolphin: Dolphin; humanize: UplHumanize; bulkUrl: string | null; stopped: () => boolean };

export async function runTask(task: AgentTask, env: TaskEnv): Promise<void> {
  const { api, dolphin, humanize: h } = env;
  const t0 = Date.now();
  const timings: Record<string, number> = {};
  const label = `${task.site.name} (${task.profileName ?? task.profileId})`;
  const step = async (s: string, shot?: string | null) => {
    log.setState(`${task.site.name}: ${s}`);
    await api.progress(task.id, s, shot ? { screenshot: shot } : {}).catch((e) => log.warn("progress не ушёл", e));
  };
  let browser: Browser | null = null;
  let page: Page | null = null;
  let started = false;
  // «Top Pins» (тест на отдельных аккаунтах): после аналитики, в том же визите; сбой ничего не портит.
  const topPins = async (p: Page, live: boolean) => {
    if (!task.topPins || env.stopped()) return;
    try {
      const n = await captureTopPins(p, h, live ? step : async (s) => { log.setState(`${task.site.name}: ${s}`); }, async (c) => { await api.capture(task.id, c); });
      log.info(`${label}: топ пинов — отправлено кусков ${n}`);
    } catch (e) { log.warn(`${label}: топ пинов не снят`, e); }
  };
  try {
    if (env.stopped()) throw new AgentError("stopped", "остановлено до начала");
    let file: { path: string; fileName: string; rows: number } | null = null;
    const download = async () => {
      await step("скачиваю файл");
      file = await api.downloadFile(task);
      log.info(`${label}: файл ${file.fileName}, строк ${file.rows}`);
      return file;
    };
    // При повторной заливке файл качаем после проверки: портал при выдаче файла пересчитывает время пинов.
    if (task.phase === "upload" && !task.precheck) await download();
    await step("открываю профиль Dolphin");
    const cdp = await dolphin.start(task.profileId);
    started = true;
    timings.dolphin = Date.now() - t0;
    browser = await chromium.connectOverCDP(cdp.ws, { timeout: 60000 });
    const ctx = browser.contexts()[0] ?? (await browser.newContext());
    page = await ctx.newPage();
    await page.setViewportSize({ width: 1280 + Math.round(rand(0, 160)), height: 760 + Math.round(rand(0, 160)) });
    page.setDefaultTimeout(30000);
    await step("открываю Pinterest");
    await openPinterest(page, h);
    if (env.stopped()) throw new AgentError("stopped", "остановлено");
    const username = await readUsername(page);
    if (username) {
      await api.progress(task.id, "сверил аккаунт", { username }).catch(() => {});
      if (task.pinUsername && task.pinUsername !== username) {
        throw new AgentError("profile_not_found", `в профиле открыт @${username}, а для сайта записан @${task.pinUsername} — проверьте сопоставление`, await screenshot(page));
      }
    }
    await assertLoggedIn(page);
    if (task.phase === "upload" && task.precheck) {
      const { result: v, shot } = await readScheduled(page, username ?? task.pinUsername, h, step);
      const { skip } = await api.precheck(task.id, v, shot);
      log.info(`${label}: перед повторной заливкой в расписании ${v.scheduled ?? "?"} пинов — ${skip ? "пины уже есть, файл не заливаю" : "заливаю"}`);
      if (skip) return;
      if (env.stopped()) throw new AgentError("stopped", "остановлено");
      file = await download();
    }
    if (task.phase === "upload" && file) {
      const r = await bulkUpload(page, file.path, env.bulkUrl, h, step);
      timings.upload = Date.now() - t0 - timings.dolphin;
      const shot = await screenshot(page);
      await step("файл принят", null);
      await pause([2, 5]);
      timings.total = Date.now() - t0;
      await api.finishUpload(task.id, { rowsSeen: r.rowsSeen, message: r.message, screenshot: shot, timings });
      log.info(`${label}: загружено${r.rowsSeen != null ? `, строк ${r.rowsSeen}` : ""}`);
      // Аналитика аккаунта — тем же визитом, уже после отчёта о заливке: её сбой заливку не портит.
      if (task.stats && !env.stopped()) {
        try {
          await pause(h.afterUpload);
          const st = await readAnalytics(page, h, async (s) => { log.setState(`${task.site.name}: ${s}`); });
          await api.stats(task.id, st);
          log.info(`${label}: аналитика — ${st.ok ? `${st.days.length} дней` : st.note}`);
          if (st.ok) await topPins(page, false);
        } catch (e) { log.warn(`${label}: аналитика не снята`, e); }
      }
    } else if (task.phase === "stats") {
      const st = await readAnalytics(page, h, step);
      const shot = await screenshot(page);
      if (st.ok) await topPins(page, true);
      timings.total = Date.now() - t0;
      await api.finishStats(task.id, st, shot);
      log.info(`${label}: аналитика — ${st.ok ? `${st.days.length} дней` : st.note}`);
    } else {
      const { result: v, shot } = await readScheduled(page, username ?? task.pinUsername, h, step);
      timings.total = Date.now() - t0;
      await api.finishVerify(task.id, v, shot);
      log.info(`${label}: в расписании ${v.scheduled ?? "?"} пинов`);
      // Проверка заливки — тот же заход в профиль: сразу снимаем и аналитику (если при заливке не сняли).
      if (task.stats && !env.stopped()) {
        try {
          const st = await readAnalytics(page, h, async (s) => { log.setState(`${task.site.name}: ${s}`); });
          await api.stats(task.id, st);
          log.info(`${label}: аналитика — ${st.ok ? `${st.days.length} дней` : st.note}`);
          if (st.ok) await topPins(page, false);
        } catch (e) { log.warn(`${label}: аналитика не снята`, e); }
      }
    }
  } catch (e) {
    const err = toAgentError(e);
    const shot = err.screenshot ?? (page ? await screenshot(page) : null);
    const html = err.html ?? (page && (err.kind === "unknown" || err.kind === "upload_form_changed") ? await pageHtml(page) : null);
    log.error(`${label}: ${err.kind} — ${err.message}`);
    await api.fail(task.id, err.kind, err.message, shot, html).catch((e2) => log.warn("fail не ушёл", e2));
  } finally {
    try { if (page) { await sleep(rand(1000, 2500)); await page.close().catch(() => {}); } } catch { /* тихо */ }
    try { if (browser) await browser.close().catch(() => {}); } catch { /* тихо */ }
    if (started) await dolphin.stop(task.profileId);
    log.setState("жду задания");
  }
}
