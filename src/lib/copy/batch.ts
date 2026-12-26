/**
 * Article Copy, партии: владелец задаёт «сколько статей по нишам и частотности на какие сайты», планировщик
 * раскладывает темы по сайтам (CopyBatchItem), воркер собирает пункты по порядку (copyBatchTick), текст и
 * публикацию делает очередь сервиса «Статьи». Партия — основной способ запуска; суточная автосборка — побочный.
 */
import { prisma } from "@/lib/db";
import { copySettings } from "./build";
import { AI_DOWN, audienceOf, buildCopyArticle, copySitesToday, seasonOfSet, siteNiches } from "./auto";
import { SHARED_TEAM, VOL_CLASSES, VOL_LABEL, clusterWords, groupOf, isSeasonal, isSkipped, nicheLabel, topicSig } from "./keys";

const ITEMS_PER_TICK = 30;
/** Сколько пунктов собирается одновременно: с проверкой каждого кадра зрением (14.12) сборка статьи идёт ~1–1,5 мин. */
const BUILD_PARALLEL = 6;
let running = false;
/**
 * Запись итога пункта — строго по очереди (25.12): 6 пунктов одной партии собираются одновременно, их транзакции
 * спорили за строку CopyBatch (deadlock) — статья была собрана, а пункт оставался в очереди и на следующем проходе
 * срывался как «тема уже есть на сайте». Заодно две замены подряд не выбирают одну и ту же тему.
 */
let recordChain: Promise<unknown> = Promise.resolve();
function inOrder<T>(fn: () => Promise<T>): Promise<T> {
  const p = recordChain.then(fn, fn);
  recordChain = p.catch(() => {});
  return p;
}

export type QuotaClass = (typeof VOL_CLASSES)[number] | "any";
export type Quotas = Record<string, Partial<Record<QuotaClass, number>>>;
export type BatchInput = { /** Темы из банка тем (CopyTopic.setKey, например spring27): доноры по focusKeyword, заголовки готовые, сезонный фильтр не действует. */ topicSet?: string; /** Только темы этой группы банка: s — со словом сезона, p — без. */ topicGrp?: string; /** Только опубликованные кадры обычных статей, без резерва и счётчиков повторов (CopyBatch.pubOnly). */ pubOnly?: boolean; name: string; siteIds: string[]; quotas: Quotas; word: string; /** Только эти ядра (точное совпадение), в этом порядке — для ручных и тестовых партий. */ cores?: string[]; /** volume — сначала самые частотные темы (дописывание на растущий сайт); по умолчанию — с самым большим резервом. */ order?: "reserve" | "volume"; photos: number; photosMax?: number | null; maxPerWord?: number; review: boolean; noSeason: boolean; year: number | null; /** Модель писателя вместо модели сценария (A/B тесты). */ writerModel?: string | null; /** Модель плана по фото и плана секций вместо модели сценария. */ planModel?: string | null; createdById: string };
export const QUOTA_CLASSES: QuotaClass[] = [...VOL_CLASSES, "any"];

type CoreRow = { id: string; niche: string; core: string; volClass: string | null; volume: number | null; byPhotos: number; siteIds: unknown; topicId?: string };
/** Слова сезона и года стоят в каждой теме сезонного набора — в «разнообразии слов» партии их не считаем. */
const SEASON_WORDS = new Set(["spring", "summer", "fall", "autumn", "winter", "early", "late"]);

/** Темы банка как строки для раскладки: только с опубликованными статьями-донорами; сайты, где тема уже стоит. */
async function topicRows(setKey: string, grp: string | undefined, only: string[] | undefined): Promise<CoreRow[]> {
  const topics = await prisma.copyTopic.findMany({ where: { setKey, ...(grp ? { grp } : {}), ...(only?.length ? { focus: { in: only } } : {}) }, orderBy: [{ volume: "desc" }, { focus: "asc" }] });
  if (!topics.length) return [];
  const arts = await prisma.$queryRaw<Array<{ f: string; siteId: string; pub: number; mash: number }>>`
    SELECT LOWER(TRIM(a.focusKeyword)) f, a.siteId, (a.publishedAt IS NOT NULL AND a.wpUrl IS NOT NULL) pub, (c.articleId IS NOT NULL) mash
    FROM Article a LEFT JOIN CopyArticle c ON c.articleId = a.id
    WHERE a.focusKeyword <> '' AND a.status <> 'FAILED' AND LOWER(TRIM(a.focusKeyword)) IN (SELECT focus FROM CopyTopic WHERE setKey = ${setKey})`;
  const by = new Map<string, { sites: Set<string>; donors: number }>();
  for (const a of arts) {
    let r = by.get(a.f);
    if (!r) by.set(a.f, (r = { sites: new Set(), donors: 0 }));
    r.sites.add(a.siteId);
    if (Number(a.pub) && !Number(a.mash)) r.donors++;
  }
  const rows = topics.filter((t) => (by.get(t.focus)?.donors ?? 0) > 0).map((t) => ({ id: t.id, topicId: t.id, niche: t.niche, core: t.focus, volClass: t.volClass, volume: t.volume, byPhotos: by.get(t.focus)!.donors, siteIds: [...by.get(t.focus)!.sites] }));
  return only?.length ? only.map((c) => rows.find((r) => r.core === c)).filter((r): r is NonNullable<typeof r> => !!r) : rows;
}

/** Сколько ядер есть в каждой клетке «ниша × класс» (без учёта сайтов) — для формы новой партии. */
export async function availability(word = "", noSeason = true): Promise<Record<string, Record<string, number>>> {
  const st = await copySettings();
  const w = word.trim().toLowerCase();
  const rows = await prisma.copyCore.findMany({
    where: { ...(st.sharedBank ? { teamId: SHARED_TEAM } : {}), byPhotos: { gt: 0 }, core: { contains: w || " " } },
    select: { niche: true, core: true, volClass: true },
  });
  const out: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    if (!r.core.includes(" ") || isSkipped(r.core) || (noSeason && isSeasonal(r.core))) continue;
    const n = (out[r.niche] ??= { hi: 0, mid: 0, low: 0, any: 0 });
    n.any++;
    if (r.volClass && r.volClass in n) n[r.volClass]++;
  }
  return out;
}

/** Создать партию: выбрать темы под квоты и разложить по сайтам. */
export async function planBatch(input: BatchInput): Promise<{ id: string; planned: number; note: string }> {
  const st = await copySettings();
  const sites = await prisma.artSite.findMany({ where: { id: { in: input.siteIds }, isActive: true }, select: { id: true, teamId: true, name: true, nicheCode: true } });
  if (!sites.length) throw new Error("Не выбран ни один сайт");
  const siteInfo = await Promise.all(sites.map(async (s) => {
    const niches = await siteNiches(s.id);
    const grp = s.nicheCode || niches.size ? groupOf(s.nicheCode ?? [...niches.keys()][0]) : null;
    return { ...s, grp, niches, count: 0 };
  }));
  const unknown = siteInfo.filter((s) => !s.grp).map((s) => s.name);
  const usable = siteInfo.filter((s) => s.grp);
  if (!usable.length) throw new Error(`У сайтов ${unknown.join(", ")} нет статей и не указана ниша — неизвестно, какие темы им подходят`);

  const teamIds = [...new Set(usable.map((s) => s.teamId))];
  const word = input.word.trim().toLowerCase();
  const only = input.cores?.map((c) => c.trim().toLowerCase()).filter(Boolean);
  let cores: CoreRow[] = input.topicSet ? await topicRows(input.topicSet, input.topicGrp, only) : await prisma.copyCore.findMany({
    where: { teamId: st.sharedBank ? SHARED_TEAM : { in: teamIds }, ...(input.pubOnly ? { photosPublished: { gt: 0 } } : { byPhotos: { gt: 0 } }), ...(only?.length ? { core: { in: only } } : { core: { contains: word || " " } }) },
    orderBy: input.order === "volume" ? [{ volume: "desc" }, { photosReserve: "desc" }] : [{ photosReserve: "desc" }, { photosPublished: "desc" }],
    select: { id: true, niche: true, core: true, volClass: true, volume: true, byPhotos: true, siteIds: true },
  });
  if (only?.length && !input.topicSet) cores = only.map((c) => cores.find((r) => r.core === c)).filter((r): r is CoreRow => !!r);
  // Темы, уже собранные мешапом (карта может отставать на часы): ядро на сайте — больше не ставим.
  const done = new Set((await prisma.copyArticle.findMany({ select: { siteId: true, niche: true, core: true } })).map((a) => `${a.siteId}|${a.niche}|${a.core}`));
  // Темы сайта по смыслу (topicSig): все его статьи, кроме сбойных, и пункты идущих партий — «Cute Cute Almond Nails»
  // и «bathroom colors» не должны пропустить на сайт «almond nails» и «bathroom color».
  const usableIds = usable.map((s) => s.id);
  const siteSigs = new Map<string, Set<string>>(usableIds.map((id) => [id, new Set<string>()]));
  for (const a of await prisma.article.findMany({ where: { siteId: { in: usableIds }, status: { not: "FAILED" } }, select: { siteId: true, keyword: true } })) siteSigs.get(a.siteId)?.add(topicSig(a.keyword));
  for (const i of await prisma.copyBatchItem.findMany({ where: { siteId: { in: usableIds }, status: "pending", batch: { status: { in: ["running", "paused"] } } }, select: { siteId: true, core: true } })) siteSigs.get(i.siteId)?.add(topicSig(i.core));

  const items: Array<{ niche: string; core: string; volClass: string | null; volume: number | null; siteId: string; topicId?: string }> = [];
  const usedCores = new Set<string>();
  // Разнообразие семантики: слово ядра («almond», «bob», «linen») — не чаще maxPerWord раз на партию.
  const maxPerWord = Math.max(1, input.maxPerWord ?? 3);
  const wordCount = new Map<string, number>();
  const divWords = (core: string) => clusterWords(core).filter((w) => !input.topicSet || !SEASON_WORDS.has(w));
  const diverse = (core: string) => divWords(core).every((w) => (wordCount.get(w) ?? 0) < maxPerWord);
  const takeWords = (core: string) => { for (const w of divWords(core)) wordCount.set(w, (wordCount.get(w) ?? 0) + 1); };
  const shortfalls: string[] = [];
  // Женская партия — только женские темы (16.12: в женские мешапы попадали мужские, детские и свадебные темы).
  const womenOnly = !!input.topicSet;
  const fits = (s: (typeof usable)[number], c: CoreRow) =>
    !(womenOnly && groupOf(c.niche) === "women" && audienceOf(c.core) !== "women") && s.grp === groupOf(c.niche) && (!s.niches.size || s.niches.has(c.niche)) && !((c.siteIds as string[] | null) ?? []).includes(s.id) && !done.has(`${s.id}|${c.niche}|${c.core}`) && !siteSigs.get(s.id)?.has(topicSig(c.core));

  for (const [niche, q] of Object.entries(input.quotas)) {
    for (const cls of QUOTA_CLASSES) {
      const want = Math.max(0, Math.floor(q[cls] ?? 0));
      if (!want) continue;
      let got = 0;
      for (const c of cores) {
        if (got >= want) break;
        // Тема в партии один раз — по смыслу и во всех нишах (bantu knots бывает и в «Волосах», и в «Образах»).
        if (c.niche !== niche || !c.core.includes(" ") || isSkipped(c.core) || (input.noSeason && !input.topicSet && isSeasonal(c.core)) || usedCores.has(topicSig(c.core))) continue;
        if (cls !== "any" && c.volClass !== cls) continue;
        if (!diverse(c.core)) continue;
        // Сайт с наименьшим числом статей в партии, которому тема подходит, — раскладка получается ровной.
        const site = usable.filter((s) => fits(s, c)).sort((a, b) => a.count - b.count)[0];
        if (!site) continue;
        site.count++;
        usedCores.add(topicSig(c.core));
        siteSigs.get(site.id)?.add(topicSig(c.core));
        takeWords(c.core);
        items.push({ niche: c.niche, core: c.core, volClass: c.volClass, volume: c.volume, siteId: site.id, ...(c.topicId ? { topicId: c.topicId } : {}) });
        got++;
      }
      if (got < want) shortfalls.push(`${nicheLabel(niche)} · ${VOL_LABEL[cls]}: нашлось ${got} из ${want}`);
    }
  }
  const notes = [...shortfalls];
  if (unknown.length) notes.push(`Пропущены сайты без статей и ниши: ${unknown.join(", ")}`);
  const noWriting = (await copySitesToday()).filter((s) => usable.some((u) => u.id === s.id) && !s.writingOn).map((s) => s.name);
  if (noWriting.length) notes.push(`У сайтов ${noWriting.join(", ")} выключено «Написание» в «Статьях» — собранные статьи будут ждать, пока его не включат`);
  const note = notes.join("\n") || null;

  const batch = await prisma.copyBatch.create({
    data: {
      name: input.name.trim() || `Партия ${new Date().toLocaleDateString("ru-RU")}`, createdById: input.createdById, status: items.length ? "running" : "done",
      siteIds: usable.map((s) => s.id), quotas: input.quotas, word, photos: input.photos, photosMax: input.photosMax && input.photosMax > input.photos ? input.photosMax : null, maxPerWord, review: input.review, pubOnly: !!input.pubOnly, noSeason: input.noSeason, year: input.year, writerModel: input.writerModel?.trim() || null, planModel: input.planModel?.trim() || null, planned: items.length, note, finishedAt: items.length ? null : new Date(),
    },
    select: { id: true },
  });
  for (let i = 0; i < items.length; i += 500) {
    await prisma.copyBatchItem.createMany({ data: items.slice(i, i + 500).map((it, j) => ({ ...it, batchId: batch.id, position: i + j + 1 })) });
  }
  return { id: batch.id, planned: items.length, note: note ?? "" };
}

/** Причины, при которых тему стоит заменить другой (не сбой сайта/ключей): мало кадров, нет формулировок, тема уже есть. */
const VOL_RANK: Record<string, number> = { hi: 0, mid: 1, low: 2 };
const REPLACEABLE = /^(набралось|свободных формулировок|тема уже есть|нет опубликованных)/;

/**
 * Замена несобравшейся темы (владелец 24.11: «всё дособрать»): следующее ядро той же ниши для того же сайта,
 * сначала того же класса частотности и с большим резервом кадров; по смыслу (topicSig) его нет ни на сайте,
 * ни в идущих партиях, ни в этой партии (включая уже снятые и несобравшиеся темы).
 */
async function pickReplacement(b: { id: string; noSeason: boolean }, it: { siteId: string; niche: string; volClass: string | null; topicId?: string | null }, teamId: string): Promise<{ niche: string; core: string; volClass: string | null; volume: number | null; topicId?: string } | null> {
  const taken = new Set<string>();
  for (const a of await prisma.article.findMany({ where: { siteId: it.siteId, status: { not: "FAILED" } }, select: { keyword: true } })) taken.add(topicSig(a.keyword));
  for (const i of await prisma.copyBatchItem.findMany({ where: { OR: [{ batchId: b.id }, { siteId: it.siteId, status: "pending", batch: { status: { in: ["running", "paused"] } } }] }, select: { core: true } })) taken.add(topicSig(i.core));
  if (it.topicId) {
    // Тема банка заменяется темой того же набора и той же ниши: сначала той же группы и класса частотности.
    const cur = await prisma.copyTopic.findUnique({ where: { id: it.topicId }, select: { setKey: true, grp: true } });
    if (!cur) return null;
    const rows = (await topicRows(cur.setKey, undefined, undefined)).filter((c) => c.niche === it.niche && audienceOf(c.core) === "women" && !((c.siteIds as string[]) ?? []).includes(it.siteId) && !taken.has(topicSig(c.core)));
    const grpOf = new Map((await prisma.copyTopic.findMany({ where: { setKey: cur.setKey }, select: { id: true, grp: true } })).map((t) => [t.id, t.grp]));
    const rank = (c: CoreRow) => (grpOf.get(c.id) === cur.grp ? 0 : 2) + (c.volClass === it.volClass ? 0 : 1);
    const c = [...rows].sort((a, b) => rank(a) - rank(b) || b.byPhotos - a.byPhotos)[0];
    return c ? { niche: c.niche, core: c.core, volClass: c.volClass, volume: c.volume, topicId: c.id } : null;
  }
  const cores = await prisma.copyCore.findMany({
    where: { teamId, niche: it.niche, byPhotos: { gt: 0 }, core: { contains: " " } },
    orderBy: [{ photosReserve: "desc" }, { photosPublished: "desc" }],
    select: { niche: true, core: true, volClass: true, volume: true, siteIds: true },
  });
  // Только ядра с известной частотностью: без неё в замену шли обрывки вроде «looks nail», «hand nails» (30.11).
  const ok = cores.filter((c) => c.volClass && c.volClass in VOL_RANK && !isSkipped(c.core) && !(b.noSeason && isSeasonal(c.core)) && !((c.siteIds as string[] | null) ?? []).includes(it.siteId) && !taken.has(topicSig(c.core)));
  // Того же класса, иначе ближайший по частотности (ВЧ → СЧ → НЧ), с большим резервом кадров.
  const want = VOL_RANK[it.volClass ?? "mid"] ?? 1;
  return ok.find((c) => c.volClass === it.volClass) ?? [...ok].sort((a, b) => Math.abs(VOL_RANK[a.volClass!] - want) - Math.abs(VOL_RANK[b.volClass!] - want))[0] ?? null;
}

/** Тик воркера (раз в минуту): собирает до ITEMS_PER_TICK пунктов идущих партий, старшие партии раньше. */
export async function copyBatchTick(): Promise<{ built: number; failed: number }> {
  if (running) return { built: 0, failed: 0 };
  const batches = await prisma.copyBatch.findMany({ where: { status: "running" }, orderBy: [{ priority: "desc" }, { createdAt: "asc" }], select: { id: true, name: true, photos: true, photosMax: true, review: true, pubOnly: true, year: true, writerModel: true, planModel: true, noSeason: true, priority: true } });
  if (!batches.length) return { built: 0, failed: 0 };
  running = true;
  let built = 0, failed = 0;
  try {
    const st = await copySettings();
    // Партии идут поочерёдно (24.11: новые партии стояли, пока старая не соберётся целиком): по пункту от каждой по кругу.
    // Партии с приоритетом собираются первыми и забирают весь проход; остальные — на оставшиеся места (сортировка по priority выше).
    const per = Math.max(1, Math.ceil(ITEMS_PER_TICK / batches.length));
    const queues: { b: (typeof batches)[number]; items: Awaited<ReturnType<typeof prisma.copyBatchItem.findMany>> }[] = [];
    for (const b of batches) {
      const items = await prisma.copyBatchItem.findMany({ where: { batchId: b.id, status: "pending" }, orderBy: { position: "asc" }, take: b.priority > 0 ? ITEMS_PER_TICK : per });
      if (!items.length) await prisma.copyBatch.update({ where: { id: b.id }, data: { status: "done", finishedAt: new Date() } });
      else queues.push({ b, items });
    }
    const order: { b: (typeof batches)[number]; it: (typeof queues)[number]["items"][number] }[] = [];
    for (const q of queues) if (q.b.priority > 0) for (const it of q.items) order.push({ b: q.b, it });
    for (let k = 0; k < per; k++) for (const q of queues) if (q.b.priority <= 0 && q.items[k]) order.push({ b: q.b, it: q.items[k] });
    const stopped = new Set<string>();
    // Одна тема на разных сайтах собирается строго по очереди (26.12: 19 партий Spring шли в порядке одной раскладки, тема попадала
    // на несколько сайтов в одну секунду, проверка «не больше maxOverlapPct общих кадров» не видела соседей — наборы фото совпадали до 100 %).
    const topicTail = new Map<string, Promise<unknown>>();
    const withTopic = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
      const next = (topicTail.get(key) ?? Promise.resolve()).then(fn, fn);
      topicTail.set(key, next.catch(() => {}));
      return next;
    };
    // Проверка зрением не работает (ключ, провайдер): темы не срываем, проход заканчиваем, пункты ждут следующего.
    let aiDown = false;
    const one = async ({ b, it }: (typeof order)[number]) => {
      if (aiDown || stopped.has(b.id)) return;
      {
        const site = await prisma.artSite.findUnique({ where: { id: it.siteId }, select: { id: true, teamId: true, name: true, nicheCode: true } });
        const topic = it.topicId ? await prisma.copyTopic.findUnique({ where: { id: it.topicId }, select: { focus: true, titles: true, setKey: true } }) : null;
        const row = !site ? null : it.topicId ? (topic ? { niche: it.niche, core: topic.focus, formulations: [] } : null)
          : await prisma.copyCore.findFirst({ where: { teamId: st.sharedBank ? SHARED_TEAM : site.teamId, niche: it.niche, core: it.core }, select: { niche: true, core: true, formulations: true } });
        let result: Awaited<ReturnType<typeof buildCopyArticle>>;
        if (!site) result = { ok: false, core: it.core, reason: "сайт удалён или выключен" };
        else if (!row) result = { ok: false, core: it.core, reason: it.topicId ? "темы больше нет в банке тем" : "ядра больше нет в карте" };
        else result = await withTopic(`${row.niche}:${row.core.toLowerCase()}`, () => buildCopyArticle(site, st, row, { ...(topic ? { topic: { focus: topic.focus, titles: (topic.titles as string[] | null) ?? [], season: seasonOfSet(topic.setKey) } } : {}), review: b.review, pubOnly: b.pubOnly, photos: b.photosMax ? b.photos + Math.floor(Math.random() * (b.photosMax - b.photos + 1)) : b.photos, batchId: b.id, runName: `Article Copy · ${b.name}`, year: b.year ?? undefined, writerModel: b.writerModel ?? undefined, planModel: b.planModel ?? undefined, priority: b.priority || undefined }).catch((e) => ({ ok: false as const, core: it.core, reason: e instanceof Error ? e.message : String(e) })));
        if (!result.ok && result.reason.startsWith(AI_DOWN)) { aiDown = true; return; }
        // Статья этого пункта уже собрана прошлым проходом, а отметка не записалась (сбой записи): пункт закрываем, а не заменяем.
        if (!result.ok && site && result.reason === "тема уже есть на сайте") {
          const prev = await prisma.copyArticle.findFirst({ where: { batchId: b.id, siteId: site.id, niche: it.niche, core: it.core }, select: { articleId: true, keyword: true } });
          const taken = prev ? await prisma.copyBatchItem.count({ where: { batchId: b.id, articleId: prev.articleId } }) : 1;
          if (prev && !taken) {
            built++;
            await inOrder(() => prisma.$transaction([
              prisma.copyBatchItem.update({ where: { id: it.id }, data: { status: "done", articleId: prev.articleId, keyword: prev.keyword, doneAt: new Date() } }),
              prisma.copyBatch.update({ where: { id: b.id }, data: { built: { increment: 1 } } }),
            ]));
            return;
          }
        }
        if (result.ok) {
          built++;
          const ok = result;
          await inOrder(() => prisma.$transaction([
            prisma.copyBatchItem.update({ where: { id: it.id }, data: { status: "done", articleId: ok.articleId, keyword: ok.keyword, doneAt: new Date() } }),
            prisma.copyBatch.update({ where: { id: b.id }, data: { built: { increment: 1 } } }),
          ]));
        } else {
          failed++;
          const bad = result;
          await inOrder(async () => {
          const repl = site && REPLACEABLE.test(bad.reason) ? await pickReplacement(b, it, st.sharedBank ? SHARED_TEAM : site.teamId) : null;
          const reason = `${bad.reason}${repl ? ` → заменена: «${repl.core}»` : ""}`.slice(0, 2000);
          await prisma.$transaction(async (tx) => {
            await tx.copyBatchItem.update({ where: { id: it.id }, data: { status: "failed", reason, doneAt: new Date() } });
            await tx.copyBatch.update({ where: { id: b.id }, data: { failed: { increment: 1 }, ...(repl ? { planned: { increment: 1 } } : {}) } });
            if (repl) {
              const last = await tx.copyBatchItem.aggregate({ where: { batchId: b.id }, _max: { position: true } });
              await tx.copyBatchItem.create({ data: { batchId: b.id, siteId: it.siteId, niche: repl.niche, core: repl.core, volClass: repl.volClass, volume: repl.volume, ...(repl.topicId ? { topicId: repl.topicId } : {}), position: (last._max.position ?? 0) + 1 } });
            }
          });
          });
        }
        // Партию могли поставить на паузу с экрана.
        const fresh = await prisma.copyBatch.findUnique({ where: { id: b.id }, select: { status: true } });
        if (fresh?.status !== "running") stopped.add(b.id);
      }
    };
    // Порядок — по кругу между партиями, так что соседние пункты обычно из разных партий (разные сайты).
    for (let k = 0; k < order.length && built + failed < ITEMS_PER_TICK; k += BUILD_PARALLEL) await Promise.all(order.slice(k, k + BUILD_PARALLEL).map(one));
    return { built, failed };
  } finally {
    running = false;
  }
}
