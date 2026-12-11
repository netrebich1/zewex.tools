/**
 * «Топ пинов»: лучшие пины аккаунта Pinterest из его аналитики → вкладки «Топ пинов» и «Типы пинов» в таблицах CRM команд.
 * Просьба владельца 10.12.2026: «анализировать лучшие пины… находить закономерности», раз в неделю, сравнение по типам пинов.
 *
 * Сбор — агент заливки 0.1.18+ (`captureTopPins` в agent/uploader/src/pinterest.ts): в визите за аналитикой повторяет запрос страницы
 * «Top Pins» по срезам (7 / 30 / 90 дней и «созданные за 30 дней»), топ-50 по каждой метрике; сырьё приходит действием `capture`
 * (src/lib/uploader/agent.ts) → `saveTopPins` → строки PrjTopPin (сайт, день сбора, срез, метрика, место). Включается флагом
 * UplAccount.topPins, раз в неделю в ночь на субботу (topPinsDue в lib/uploader/agent.ts, UplAccount.topPinsAt).
 * Ссылку пина на статью Pinterest в этом ответе не отдаёт: наш пин находим по заголовку среди пинов сайта (PinRunItem.title; обрезанный
 * Pinterest заголовок — по началу) и подтверждаем датой (колонка «Проверка»): дата пина на Pinterest совпала с нашей публикацией ±3 дня —
 * наш; пин появился позже — наш пин пересохранил другой пользователь (в топ попадают и такие, «Other Pins»; шаблон тот же);
 * пин появился раньше нашей публикации — заголовок наш, но это не наша запись (самопроверка 10.12.2026: таких 11 из 105 и 18 из 64),
 * тип и шаблон не ставим. Не нашёлся или не подтверждён — «не наш / старый».
 * «Топ пинов» — последний сбор каждого сайта, строка = пин в срезе и метрике, фильтры в шапке. «Типы пинов» — история сборов:
 * сколько мест в топ-50 и какую долю значения метрики дают ИИ / Canvas / фото / PinOra / не наши, рядом — доля типа среди залитых.
 * Воркер: topPinsTabTick раз в 30 минут (пишет только при изменениях); вручную — `npx tsx scripts/projects/toppins.ts`.
 */
import { createHash } from "node:crypto";
import { refreshTplData } from "./tplmade";
import { prisma } from "@/lib/db";
import { GRID_TARGETS } from "./grid";
import { pinSiteDomain } from "./stats";
import { writeTab, type Cell } from "./urltab";

export const TOP_TAB = "Топ пинов";
export const TYPES_TAB = "Типы пинов";
const TZ = process.env.SHEETS_TZ || "Europe/Kyiv";
const LISTS: Record<string, string> = { outboundClick: "Переходы на сайт", impression: "Показы", save: "Сохранения", pinClick: "Клики по пину", engagement: "Вовлечения" };
const VARIANTS: Record<string, string> = { "7d": "7 дней", "30d": "30 дней", "90d": "90 дней", "30d-new": "новые за 30 дн" };
const ENGINES: Record<string, string> = { OPENAI: "ИИ", PINORA: "PinOra", CANVAS: "Canvas", PHOTO: "Фото" };
const TYPES = ["ИИ", "Canvas", "Фото", "PinOra"];
const FOREIGN = "не наш / старый";

const dayOf = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const ddmm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(2_000_000_000, Math.round(v))) : null);

/** Ответ агента «<срез>:top» или «<срез>:top:<МЕТРИКА>» → PrjTopPin. Возвращает число сохранённых строк (0 — формат не узнан). */
export async function saveTopPins(pinSiteId: string, label: string, body: string): Promise<number> {
  const m = /^([a-z0-9-]{1,12}):top(?::[A-Z_]+)?$/.exec(label);
  if (!m) return 0;
  const variant = m[1];
  let data: Record<string, unknown> = {};
  try {
    const j = JSON.parse(body) as { data?: Record<string, { data?: Record<string, unknown> } | null> };
    data = Object.values(j.data ?? {})[0]?.data ?? {};
  } catch { return 0; }
  const site = await pinSiteDomain(pinSiteId);
  if (!site) return 0;
  const day = dayOf(new Date());
  type Item = { metrics?: Record<string, unknown>; pin?: { entityId?: string; gridTitle?: string; title?: string; description?: string; createdAt?: string; images_474x?: { url?: string }; images_170x?: { url?: string } } };
  const rows: Array<{ teamId: string; site: string; pinSiteId: string; day: string; variant: string; metric: string; rank: number; pinId: string; title: string; description: string; pinCreatedAt: Date | null; image: string; value: number; impressions: number | null; engagements: number | null; pinClicks: number | null; outboundClicks: number | null; saves: number | null }> = [];
  const metrics: string[] = [];
  for (const key of Object.keys(LISTS)) {
    const list = data[key];
    if (!Array.isArray(list) || !list.length) continue;
    metrics.push(key);
    (list as Item[]).slice(0, 60).forEach((it, i) => {
      const p = it.pin ?? {}, mt = it.metrics ?? {};
      if (!p.entityId) return;
      const created = p.createdAt ? new Date(p.createdAt) : null;
      rows.push({
        teamId: site.teamId, site: site.domain, pinSiteId, day, variant, metric: key, rank: i + 1, pinId: String(p.entityId).slice(0, 40),
        title: String(p.gridTitle || p.title || "").slice(0, 255), description: String(p.description ?? "").slice(0, 2000),
        pinCreatedAt: created && !Number.isNaN(created.getTime()) ? created : null, image: String(p.images_474x?.url ?? p.images_170x?.url ?? "").slice(0, 500),
        value: int(mt[`${key}Float`] ?? mt[key]) ?? 0,
        impressions: int(mt.impressionFloat), engagements: int(mt.engagementFloat), pinClicks: int(mt.pinClickFloat), outboundClicks: int(mt.outboundClickFloat), saves: int(mt.saveFloat),
      });
    });
  }
  if (!rows.length) return 0;
  await prisma.$transaction([
    prisma.prjTopPin.deleteMany({ where: { pinSiteId, day, variant, metric: { in: metrics } } }),
    prisma.prjTopPin.createMany({ data: rows }),
  ]);
  await prisma.uplAccount.updateMany({ where: { pinSiteId }, data: { topPinsAt: new Date() } });
  return rows.length;
}

type Ours = { engine: string; styleId: string | null; pinType: string; boardName: string; targetLink: string; run: string; sched: number | null; uploaded: number | null };
/** Насколько надёжна связка: exact — дата пина на Pinterest совпала с нашей публикацией (±3 дня); repin — пин появился позже нашей
 *  публикации (наш пин пересохранил другой пользователь: картинка та же, шаблон верный); none — заголовок наш, но этот пин — не наша запись. */
type Check = "exact" | "repin" | "none";
const DAY = 86_400_000;
const SEL = { title: true, engine: true, styleId: true, pinType: true, boardName: true, targetLink: true, scheduledAt: true, uploadedAt: true, run: { select: { name: true } } } as const;

/**
 * Наши пины сайта по заголовкам Pinterest: точное совпадение, а для обрезанных Pinterest заголовков («…» в конце или просто короче) —
 * по началу, если такой наш пин ровно один. Ключ — заголовок Pinterest (norm).
 */
async function ourPins(pinSiteId: string, titles: string[]): Promise<Map<string, Ours[]>> {
  const out = new Map<string, Ours[]>();
  const conv = (p: { engine: string; styleId: string | null; pinType: string; boardName: string; targetLink: string; scheduledAt: Date | null; uploadedAt: Date | null; run: { name: string } }): Ours =>
    ({ engine: p.engine, styleId: p.styleId, pinType: p.pinType, boardName: p.boardName, targetLink: p.targetLink, run: p.run.name, sched: p.scheduledAt?.getTime() ?? null, uploaded: p.uploadedAt?.getTime() ?? null });
  const uniq = [...new Set(titles.filter(Boolean))];
  for (let i = 0; i < uniq.length; i += 300) {
    const part = await prisma.pinRunItem.findMany({ where: { siteId: pinSiteId, title: { in: uniq.slice(i, i + 300) } }, select: SEL });
    for (const p of part) { const k = norm(p.title); (out.get(k) ?? out.set(k, []).get(k)!).push(conv(p)); }
  }
  // Обрезанные заголовки: все заголовки сайта одним запросом и сравнение в памяти (запрос LIKE на каждый заголовок шёл по минуте).
  const cut = uniq.filter((t) => !out.has(norm(t))).map((t) => ({ t, prefix: norm(t.replace(/(\.{3}|…)\s*$/, "")) })).filter((x) => x.prefix.length >= 25);
  if (cut.length) {
    const all = [...new Set((await prisma.pinRunItem.findMany({ where: { siteId: pinSiteId }, select: { title: true }, distinct: ["title"] })).map((x) => x.title))];
    const full = new Map<string, string>();
    for (const c of cut) {
      const hits = all.filter((x) => norm(x).startsWith(c.prefix));
      if (hits.length && new Set(hits.map(norm)).size === 1) full.set(c.t, hits[0]);
    }
    const titles = [...new Set(full.values())];
    const byFull = new Map<string, Ours[]>();
    for (let i = 0; i < titles.length; i += 300) {
      for (const p of await prisma.pinRunItem.findMany({ where: { siteId: pinSiteId, title: { in: titles.slice(i, i + 300) } }, select: SEL })) { const k = norm(p.title); (byFull.get(k) ?? byFull.set(k, []).get(k)!).push(conv(p)); }
    }
    for (const [t, f] of full) { const c = byFull.get(norm(f)); if (c?.length) out.set(norm(t), c); }
  }
  return out;
}

/** Сверка дат: когда пин появился на Pinterest против нашей публикации (расписание или фактическая заливка). */
function checkOf(o: Ours, pinAt: number | null): Check {
  if (pinAt == null) return "none";
  const refs = [o.sched, o.uploaded].filter((x): x is number => x != null);
  if (!refs.length) return "none";
  if (refs.some((r) => Math.abs(r - pinAt) <= 3 * DAY)) return "exact";
  return Math.min(...refs) < pinAt ? "repin" : "none";
}
const CHECK_TEXT: Record<Check, string> = { exact: "дата совпала", repin: "наш пин пересохранён другим", none: "заголовок наш, пин не подтверждён" };
const rank = (c: Check) => (c === "exact" ? 0 : c === "repin" ? 1 : 2);

/**
 * Сверка собранных топ-пинов с нашими пинами → поля PrjTopPin.our* (для страницы «Аналитика»). Берёт только ещё не сверенные строки
 * (ourCheck = null); `all` — пересверить всё. Возвращает число обновлённых строк.
 */
export async function matchTopPins(all = false): Promise<number> {
  if (all) await prisma.prjTopPin.updateMany({ where: { ourCheck: { not: null } }, data: { ourCheck: null } });
  const sites = await prisma.prjTopPin.groupBy({ by: ["pinSiteId"], where: { ourCheck: null } });
  let n = 0;
  for (const s of sites) {
    const rows = await prisma.prjTopPin.findMany({ where: { pinSiteId: s.pinSiteId, ourCheck: null }, select: { pinId: true, title: true, pinCreatedAt: true }, distinct: ["pinId"] });
    const ours = await ourPins(s.pinSiteId, rows.map((r) => r.title));
    const groups = new Map<string, { data: { ourCheck: string; ourEngine: string | null; ourStyle: string | null; ourLink: string | null; ourBoard: string | null; ourAt: Date | null; ourUp: boolean | null }; ids: string[] }>();
    for (const r of rows) {
      const c = ours.get(norm(r.title)), t = r.pinCreatedAt?.getTime() ?? null;
      const f = c?.length ? c.map((o) => ({ o, check: checkOf(o, t) })).sort((a, b) => rank(a.check) - rank(b.check))[0] : null;
      const at = f ? f.o.sched ?? f.o.uploaded : null;
      const data = f
        ? { ourCheck: f.check as string, ourEngine: f.o.engine, ourStyle: (f.o.styleId || f.o.pinType || "").slice(0, 120), ourLink: f.o.targetLink.slice(0, 700), ourBoard: f.o.boardName.slice(0, 191), ourAt: at ? new Date(at) : null, ourUp: f.o.uploaded != null }
        : { ourCheck: "no", ourEngine: null, ourStyle: null, ourLink: null, ourBoard: null, ourAt: null, ourUp: null };
      const k = JSON.stringify(data);
      (groups.get(k) ?? groups.set(k, { data, ids: [] }).get(k)!).ids.push(r.pinId);
    }
    for (const g of groups.values()) for (let i = 0; i < g.ids.length; i += 500) n += (await prisma.prjTopPin.updateMany({ where: { pinSiteId: s.pinSiteId, ourCheck: null, pinId: { in: g.ids.slice(i, i + 500) } }, data: g.data })).count;
  }
  return n;
}

type Built = { top: Cell[][]; types: Cell[][]; sites: number; matched: number; total: number };

/** Строки обеих вкладок для команды; null — сборов ещё нет. */
export async function buildTopTabs(teamSlug: string): Promise<Built | null> {
  const team = await prisma.team.findUnique({ where: { slug: teamSlug }, select: { id: true } });
  if (!team) return null;
  const all = await prisma.prjTopPin.findMany({ where: { teamId: team.id }, orderBy: [{ site: "asc" }, { day: "desc" }, { variant: "asc" }, { metric: "asc" }, { rank: "asc" }] });
  if (!all.length) return null;
  const today = dayOf(new Date());
  const bySite = new Map<string, typeof all>();
  for (const r of all) (bySite.get(r.pinSiteId) ?? bySite.set(r.pinSiteId, []).get(r.pinSiteId)!).push(r);

  const top: Cell[][] = [], types: Cell[][] = [];
  let matched = 0, total = 0, lastDay = "";
  for (const [pinSiteId, rows] of bySite) {
    const ours = await ourPins(pinSiteId, rows.map((r) => r.title));
    const find = (r: (typeof rows)[number]): { o: Ours; check: Check } | null => {
      const c = ours.get(norm(r.title));
      if (!c?.length) return null;
      const t = r.pinCreatedAt?.getTime() ?? null;
      return c.map((o) => ({ o, check: checkOf(o, t) })).sort((a, b) => rank(a.check) - rank(b.check))[0];
    };
    // Доля каждого типа среди залитых пинов сайта — с чем сравнивать долю в топе.
    const up = await prisma.pinRunItem.groupBy({ by: ["engine"], where: { siteId: pinSiteId, uploadedAt: { not: null } }, _count: { _all: true } });
    const upAll = up.reduce((s, x) => s + x._count._all, 0);
    const upShare = (t: string) => (upAll ? Math.round(((up.find((x) => ENGINES[x.engine] === t)?._count._all ?? 0) / upAll) * 1000) / 1000 : "");
    const latest = rows[0].day;
    if (latest > lastDay) lastDay = latest;
    const groups = new Map<string, typeof rows>();
    for (const r of rows) (groups.get(`${r.day}|${r.variant}|${r.metric}`) ?? groups.set(`${r.day}|${r.variant}|${r.metric}`, []).get(`${r.day}|${r.variant}|${r.metric}`)!).push(r);
    for (const [key, list] of groups) {
      const [day, variant, metric] = key.split("|");
      const cnt = new Map<string, number>(), val = new Map<string, number>();
      let sum = 0;
      for (const r of list) {
        const f = find(r), o = f && f.check !== "none" ? f.o : null, type = o ? ENGINES[o.engine] ?? o.engine : FOREIGN;
        cnt.set(type, (cnt.get(type) ?? 0) + 1); val.set(type, (val.get(type) ?? 0) + r.value); sum += r.value;
        if (day !== latest) continue;
        total++; if (o) matched++;
        const age = r.pinCreatedAt ? Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dayOf(r.pinCreatedAt)}T00:00:00Z`)) / 86_400_000)) : "";
        top.push([r.site, VARIANTS[variant] ?? variant, LISTS[metric] ?? metric, r.rank, r.value, r.impressions ?? "", r.outboundClicks ?? "", r.saves ?? "", r.pinClicks ?? "", r.title, r.description.slice(0, 300), r.pinCreatedAt ? dayOf(r.pinCreatedAt) : "", age, type, o?.styleId || o?.pinType || "", f ? CHECK_TEXT[f.check] : "", o ? (o.uploaded ? dayOf(new Date(o.uploaded)) : o.sched ? `по расписанию ${dayOf(new Date(o.sched))}` : "") : "", o?.run ?? "", o?.boardName ?? "", o?.targetLink ?? "", r.image, `https://www.pinterest.com/pin/${r.pinId}/`]);
      }
      const share = (t: string) => (sum ? Math.round(((val.get(t) ?? 0) / sum) * 1000) / 1000 : "");
      types.push([day, list[0].site, VARIANTS[variant] ?? variant, LISTS[metric] ?? metric, list.length, ...[...TYPES, FOREIGN].flatMap((t) => [cnt.get(t) ?? 0, share(t)]), ...TYPES.map(upShare)]);
    }
  }
  const order = Object.values(VARIANTS), mOrder = Object.values(LISTS);
  top.sort((a, b) => String(a[0]).localeCompare(String(b[0])) || mOrder.indexOf(String(a[2])) - mOrder.indexOf(String(b[2])) || order.indexOf(String(a[1])) - order.indexOf(String(b[1])) || Number(a[3]) - Number(b[3]));
  types.sort((a, b) => String(b[0]).localeCompare(String(a[0])) || String(a[1]).localeCompare(String(b[1])) || mOrder.indexOf(String(a[3])) - mOrder.indexOf(String(b[3])) || order.indexOf(String(a[2])) - order.indexOf(String(b[2])));
  const topHead = ["Сайт", "Срез", "Топ по метрике", "Место", "Значение", "Показы", "Переходы", "Сохранения", "Клики по пину", "Заголовок пина", "Описание", "Создан", "Возраст, дн", "Тип пина", "Шаблон", "Проверка", "Мы залили", "Прогон", "Доска", "Статья", "Картинка", "Пин"];
  const typesHead = ["Сбор", "Сайт", "Срез", "Топ по метрике", "Пинов в топе", ...[...TYPES, FOREIGN].flatMap((t) => [`${t}, шт`, `${t}, доля значения`]), ...TYPES.map((t) => `${t}: доля среди залитых`)];
  return {
    top: [[`Лучшие пины аккаунтов · сбор ${lastDay ? ddmm(lastDay) : "—"} · сайтов ${bySite.size} · наших пинов найдено ${matched} из ${total} строк`, "Фильтры — в шапке ниже: сайт, срез, метрика, тип"], topHead, ...top],
    types: [["Кто попадает в топ-50: сколько мест и какая доля значения метрики у каждого типа пинов; справа — доля типа среди всех залитых пинов сайта (если доля в топе выше — тип работает лучше среднего)"], typesHead, ...types],
    sites: bySite.size, matched, total,
  };
}

const lastHash = new Map<string, string>();
let running = false;

export async function topPinsTabTick(force = false): Promise<{ written: string[]; errors: string[] }> {
  await matchTopPins().catch((e) => console.error("[toppins] сверка", e));
  await refreshTplData().catch((e) => console.error("[toppins] шаблоны", e));
  if (running) return { written: [], errors: [] };
  running = true;
  const written: string[] = [], errors: string[] = [];
  try {
    for (const t of GRID_TARGETS) {
      try {
        const b = await buildTopTabs(t.team);
        if (!b) continue;
        const key = `${t.sheet}|${t.team}`;
        const hash = createHash("sha1").update(JSON.stringify([b.top, b.types])).digest("hex");
        if (!force && lastHash.get(key) === hash) continue;
        const suf = t.suffix ?? "";
        await writeTab(t.sheet, TOP_TAB + suf, b.top, { widths: [150, 110, 130, 60, 85, 85, 85, 95, 100, 330, 300, 95, 85, 120, 170, 200, 110, 220, 200, 330, 200, 240], frozenCols: 1 });
        await writeTab(t.sheet, TYPES_TAB + suf, b.types, { widths: [90, 150, 110, 130, 90, ...Array(10).fill(95), ...Array(4).fill(120)], sharePct: [6, 8, 10, 12, 14, 15, 16, 17, 18], frozenCols: 2 });
        lastHash.set(key, hash);
        written.push(`${t.team}${suf}: сайтов ${b.sites}, строк ${b.total}, наших ${b.matched}`);
      } catch (e) {
        errors.push(`${t.team}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
      }
    }
  } finally {
    running = false;
  }
  return { written, errors };
}
