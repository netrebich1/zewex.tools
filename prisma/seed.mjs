import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const prisma = new PrismaClient();

const providers = [
  { slug: "openai", name: "OpenAI", kind: "LLM", adapter: "OPENAI_COMPAT", authType: "BEARER", baseUrl: "https://api.openai.com/v1", modelsEndpoint: "models", docsUrl: "https://platform.openai.com/docs", order: 1 },
  { slug: "openrouter", name: "OpenRouter", kind: "LLM", adapter: "OPENAI_COMPAT", authType: "BEARER", baseUrl: "https://openrouter.ai/api/v1", modelsEndpoint: "models", docsUrl: "https://openrouter.ai/docs", order: 2 },
  { slug: "laozhang", name: "laozhang.ai", kind: "LLM", adapter: "OPENAI_COMPAT", authType: "BEARER", baseUrl: "https://api.laozhang.ai/v1", modelsEndpoint: "models", docsUrl: "https://docs.laozhang.ai", order: 3 },
  { slug: "perplexity", name: "Perplexity", kind: "LLM", adapter: "OPENAI_COMPAT", authType: "BEARER", baseUrl: "https://api.perplexity.ai", modelsEndpoint: null, docsUrl: "https://docs.perplexity.ai", order: 4 },
  { slug: "dataforseo", name: "DataForSEO", kind: "DATA", adapter: "DATAFORSEO", authType: "BASIC", baseUrl: "https://api.dataforseo.com/v3", modelsEndpoint: null, docsUrl: "https://docs.dataforseo.com/v3/", order: 5 },
  { slug: "serpapi", name: "SerpAPI", kind: "DATA", adapter: "SERPAPI", authType: "QUERY", baseUrl: "https://serpapi.com", modelsEndpoint: null, docsUrl: "https://serpapi.com/search-api", order: 6 },
  // Прокси профилей Dolphin (заливка в Pinterest): командный ключ → баланс в шапке и автопочинка прокси (src/lib/uploader/proxy.ts).
  // Claude API напрямую (28.12.2026): ключи из кабинета platform.claude.com, остаток вписывается вручную (у API нет баланса по ключу).
  { slug: "anthropic", name: "Claude (Anthropic)", kind: "LLM", adapter: "ANTHROPIC", authType: "BEARER", baseUrl: "https://api.anthropic.com/v1", modelsEndpoint: "models", docsUrl: "https://platform.claude.com/docs", order: 8 },
  { slug: "proxyline", name: "Proxyline", kind: "DATA", adapter: "PROXYLINE", authType: "QUERY", baseUrl: "https://panel.proxyline.net/api", modelsEndpoint: null, docsUrl: "https://panel.proxyline.net/dev/", order: 7 },
];

const manualModels = {
  // Цены $ за 1 млн токенов: platform.claude.com/docs/en/about-claude/pricing (28.12.2026).
  anthropic: [
    { modelId: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", capabilities: "CHAT", inputPrice: 2, outputPrice: 10, contextLength: 1000000 },
    { modelId: "claude-opus-5-6", name: "Claude Opus 5.6", capabilities: "CHAT", inputPrice: 4, outputPrice: 20, contextLength: 1000000 },
    { modelId: "claude-haiku-5-5", name: "Claude Haiku 5.5", capabilities: "CHAT", inputPrice: 0.1, outputPrice: 0.5, contextLength: 200000 },
    { modelId: "claude-fable-5-2", name: "Claude Fable 5.2", capabilities: "CHAT", inputPrice: 8, outputPrice: 40, contextLength: 1000000 },
  ],
  perplexity: [
    { modelId: "sonar", name: "Sonar", capabilities: "CHAT", inputPrice: 1, outputPrice: 1, contextLength: 128000 },
    { modelId: "sonar-pro", name: "Sonar Pro", capabilities: "CHAT", inputPrice: 3, outputPrice: 15, contextLength: 200000 },
    { modelId: "sonar-reasoning-pro", name: "Sonar Reasoning Pro", capabilities: "CHAT", inputPrice: 2, outputPrice: 8, contextLength: 128000 },
    { modelId: "sonar-deep-research", name: "Sonar Deep Research", capabilities: "CHAT", inputPrice: 2, outputPrice: 8, contextLength: 128000 },
  ],
};

const sections = [
  { slug: "pinterest", name: "Pinterest", icon: "pin", order: 1 },
  { slug: "gambling", name: "Gambling", icon: "dice", order: 2 },
  { slug: "seo", name: "SEO", icon: "search", order: 3 },
  { slug: "discovery", name: "Discovery", icon: "compass", order: 4 },
  // Только закрытые инструменты (PRIVATE_TOOLS): без доступа раздел не виден.
  { slug: "wexora", name: "Wexora", icon: "chart", order: 5 },
  { slug: "analytics", name: "Аналитика", icon: "chart", order: 6 },
  { slug: "stylist", name: "Стилист", icon: "hanger", order: 7 },
];

// Seed only creates what is missing; it never overwrites values the admin may have edited in the UI.
for (const p of providers) {
  await prisma.provider.upsert({ where: { slug: p.slug }, update: {}, create: p });
}
for (const [slug, models] of Object.entries(manualModels)) {
  const provider = await prisma.provider.findUnique({ where: { slug } });
  for (const m of models) {
    await prisma.model.upsert({
      where: { providerId_modelId: { providerId: provider.id, modelId: m.modelId } },
      update: {},
      create: { ...m, providerId: provider.id, source: "MANUAL", isEnabled: true },
    });
  }
}
for (const s of sections) {
  await prisma.section.upsert({ where: { slug: s.slug }, update: {}, create: s });
}

// Модели по умолчанию: с ними ключ подключается к сервису одной галочкой, без выбора модели.
const defaults = {
  openrouter: { chat: ["google/gemini-3.1-flash-lite", "Gemini 3.1 Flash Lite (OpenRouter)", 0.25, 1.5], image: ["google/gemini-2.5-flash-image", "Gemini 2.5 Flash Image (OpenRouter)", null, null, 0.04] },
  laozhang: { chat: ["gemini-2.5-flash", "Gemini 2.5 Flash (laozhang)", 0.3, 2.5], image: ["gpt-image-2", "GPT Image 2 (laozhang)", null, null, 0.02] },
  // gpt-image-2 у OpenAI тарифицируется по токенам: текст запроса $5, готовая картинка $30 за 1M (цена «за картинку» давала неверный расход).
  openai: { chat: ["gpt-4.1-mini", "GPT-4.1 mini", 0.4, 1.6], image: ["gpt-image-2", "GPT Image 2", 5, 30, null] },
  perplexity: { chat: ["sonar", "Sonar", 1, 1] },
  anthropic: { chat: ["claude-sonnet-5-6", "Claude Sonnet 5.6", 2, 10] },
};
for (const [slug, d] of Object.entries(defaults)) {
  const provider = await prisma.provider.findUnique({ where: { slug } });
  if (!provider) continue;
  const patch = {};
  for (const [cap, [modelId, name, inputPrice, outputPrice, unitPrice]] of Object.entries(d)) {
    await prisma.model.upsert({
      where: { providerId_modelId: { providerId: provider.id, modelId } },
      update: { isEnabled: true },
      create: { providerId: provider.id, modelId, name, capabilities: cap === "image" ? "IMAGE" : "CHAT", inputPrice, outputPrice, unitPrice: unitPrice ?? null, source: "MANUAL", isEnabled: true },
    });
    if (cap === "chat" && !provider.defaultChatModel) patch.defaultChatModel = modelId;
    if (cap === "image" && !provider.defaultImageModel) patch.defaultImageModel = modelId;
  }
  if (Object.keys(patch).length) await prisma.provider.update({ where: { id: provider.id }, data: patch });
}

// Проект «Pinterest Pins» и его слоты: команды привязывают к ним свои ключи.
const pinterest = await prisma.section.findUnique({ where: { slug: "pinterest" } });
const pins = await prisma.project.upsert({
  where: { slug: "pins" },
  update: {},
  create: { sectionId: pinterest.id, slug: "pins", name: "Pinterest Pins", description: "Массовое создание пинов: прогоны, модерация, расписание, выгрузка CSV", url: "/pinterest/pins", status: "MIGRATING", order: 1 },
});
const pinSlots = [
  { key: "text_main", name: "Тексты (основная модель)", capability: "CHAT", description: "Промты ИИ-пинов, Pinora, тексты пинов, хуки Canvas, подбор досок", preferProviders: "openrouter,laozhang,openai" },
  { key: "text_fast", name: "Тексты (быстрая модель)", capability: "CHAT", description: "Ключевое слово, тема и ниша страницы; дешёвая модель", preferProviders: "openrouter,laozhang,openai" },
  { key: "image_main", name: "Картинки пинов", capability: "IMAGE", description: "Генерация ИИ-пинов (gpt-image-2 или аналог), 1024×1536", preferProviders: "openai,laozhang,openrouter" },
];
for (const sl of pinSlots) {
  await prisma.slot.upsert({ where: { projectId_key: { projectId: pins.id, key: sl.key } }, update: { preferProviders: sl.preferProviders }, create: { ...sl, projectId: pins.id } });
}
// Проект «Подбор доменов» (раздел Gambling): ИИ-отбор + анализ выдачи (DataForSEO, SerpAPI как запасной).
const gambling = await prisma.section.findUnique({ where: { slug: "gambling" } });
const domains = await prisma.project.upsert({
  where: { slug: "domains" },
  update: {},
  create: { sectionId: gambling.id, slug: "domains", name: "Подбор доменов", description: "Бренды × приставки × зоны: свободные домены по RDAP, анализ Google TOP-10, ИИ-отбор, выгрузка CSV/XLSX", url: "/gambling/domains", status: "ACTIVE", order: 1 },
});
const domainSlots = [
  { key: "text_main", name: "ИИ-отбор доменов", capability: "CHAT", description: "Выбор лучших свободных доменов под бренд-запрос", preferProviders: "openrouter,laozhang,openai" },
  { key: "serp_dfs", name: "Выдача Google (DataForSEO)", capability: "SEO_DATA", description: "TOP-10 по брендам для анализа приставок и зон; основной источник", preferProviders: "dataforseo" },
  { key: "serp_api", name: "Выдача Google (SerpAPI)", capability: "SERP", description: "Запасной источник TOP-10, если DataForSEO не подключён или недоступен", preferProviders: "serpapi" },
];
for (const sl of domainSlots) {
  await prisma.slot.upsert({ where: { projectId_key: { projectId: domains.id, key: sl.key } }, update: { preferProviders: sl.preferProviders }, create: { ...sl, projectId: domains.id } });
}
// Системная запись сайта для каждого сайта инструмента без неё (сайты, импортированные из легаси).
// Адрес выводится из имени, логин и Application Password владелец вводит в разделе «Сайты». Идемпотентно.
const orphans = await prisma.pinSite.findMany({ where: { wpConnectionId: null }, select: { id: true, name: true, teamId: true } });
for (const s of orphans) {
  const host = s.name.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/[^a-z0-9.-]/g, "");
  const name = host || s.name.trim();
  const baseUrl = `https://${host || s.name.trim().toLowerCase().replace(/[^a-z0-9.-]/g, "")}`;
  const access = await prisma.siteAccess.create({ data: { teamId: s.teamId, kind: "wordpress", name, baseUrl, username: "", appPasswordEnc: "", projects: ["pins"] } });
  await prisma.pinSite.update({ where: { id: s.id }, data: { wpConnectionId: access.id, name } });
}
if (orphans.length) console.log(`site accesses created for ${orphans.length} tool sites`);

// ───────────────────────────── Pinterest Articles ─────────────────────────────
// Проект «Статьи» и его слоты; ниши, профили, наборы промтов, промты и рецепты из перенесённого сервиса
// (prisma/seed-data/articles/*.json, старые UUID сохранены). Идемпотентно: существующие записи не перезаписываются,
// кроме текстов промтов, которые ещё никто не правил в UI (нет версий). Промт с версиями (правили в портале)
// обновляется, только если в prompts.json у него новая метка `seedRev`: сид пишет новую версию «seed:<rev> …»
// (история правок остаётся, прежний текст можно вернуть из версии) — один раз на метку, дальше правки в UI не трогает.
// Рецептам дописываются только недостающие ключи stageModels (модель шага, выбранная в портале, не меняется).

const seedDir = join(dirname(fileURLToPath(import.meta.url)), "seed-data", "articles");
const articlesProject = await prisma.project.upsert({
  where: { slug: "articles" },
  update: {},
  create: { sectionId: pinterest.id, slug: "articles", name: "Pinterest Articles", description: "Статьи-подборки под Pinterest: реальные фото → модерация → текст → публикация в WordPress", url: "/pinterest/articles", status: "MIGRATING", order: 2 },
});
const articleSlots = [
  { key: "text_main", name: "Тексты статьи (писатель)", capability: "CHAT", description: "Секции, вступление и заключение, мета (deepseek-v4-flash/pro по рецепту)", preferProviders: "openrouter,laozhang,openai" },
  { key: "text_fast", name: "Быстрые шаги текста", capability: "CHAT", description: "Запросы поиска фото, план статьи, план секций, alt-тексты (gemini-2.5-flash-lite по рецепту)", preferProviders: "openrouter,laozhang,openai" },
  { key: "vision", name: "Оценка и отбор фото (vision)", capability: "CHAT", description: "Оценка кандидатов по картинкам, сравнение, финальный отбор, ИИ-модерация", preferProviders: "openrouter,laozhang,openai" },
  { key: "image_main", name: "Генерация картинок", capability: "IMAGE", description: "Формат «ИИ-фото»: gpt-image-2 (quality low, 1024×1536)", preferProviders: "openai,laozhang,openrouter" },
  { key: "photo_dfs", name: "Поиск фото (DataForSEO)", capability: "SEO_DATA", description: "Google Images через DataForSEO — основной источник реальных фото ($0.004/запрос)", preferProviders: "dataforseo" },
  { key: "photo_serp", name: "Поиск фото (SerpAPI)", capability: "SERP", description: "Запасной источник Google Images, если DataForSEO не подключён", preferProviders: "serpapi" },
];
for (const sl of articleSlots) {
  await prisma.slot.upsert({ where: { projectId_key: { projectId: articlesProject.id, key: sl.key } }, update: { preferProviders: sl.preferProviders }, create: { ...sl, projectId: articlesProject.id } });
}

const artCfg = JSON.parse(readFileSync(join(seedDir, "config.json"), "utf8"));
const artPrompts = JSON.parse(readFileSync(join(seedDir, "prompts.json"), "utf8"));
for (const n of artCfg.niches) {
  await prisma.artNiche.upsert({ where: { code: n.code }, update: {}, create: n });
}
for (const p of artCfg.profiles) {
  // Профиль без описанной ниши пропускаем, иначе seed падает на внешнем ключе и ломает деплой.
  if (!artCfg.niches.some((n) => n.code === p.nicheCode)) { console.warn(`seed: profile for unknown niche "${p.nicheCode}" skipped (add it to config.json niches)`); continue; }
  await prisma.artNicheProfile.upsert({ where: { nicheCode: p.nicheCode }, update: {}, create: p });
}
for (const s of artPrompts.sets) {
  await prisma.artPromptSet.upsert({ where: { id: s.id }, update: {}, create: s });
}
let promptsCreated = 0, promptsVersioned = 0;
for (const p of artPrompts.prompts) {
  const { createdAt, seedRev, ...rest } = p;
  const existing = await prisma.artPrompt.findUnique({
    where: { id: p.id },
    select: { id: true, text: true, system: true, versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, text: true, system: true } } },
  });
  if (!existing) {
    await prisma.artPrompt.create({ data: { ...rest, createdAt: new Date(createdAt) } });
    promptsCreated++;
  } else if (!existing.versions.length) {
    // Текст ещё не редактировали в портале — обновляем до версии из переноса (исправления аудита).
    await prisma.artPrompt.update({ where: { id: p.id }, data: { system: rest.system, text: rest.text, name: rest.name } });
  } else if (seedRev) {
    // Промт правили в портале: новая версия от сида, один раз на метку seedRev (аудит текстов 2026-10-15).
    const mark = `seed:${seedRev}`;
    const applied = await prisma.artPromptVersion.findFirst({ where: { promptId: p.id, changeSummary: { startsWith: mark } }, select: { id: true } });
    const same = existing.text === rest.text && (existing.system ?? null) === (rest.system ?? null);
    if (!applied && !same) {
      const last = existing.versions[0];
      let next = last.version + 1;
      const ops = [];
      // Текущий текст расходится с последней версией (правка мимо UI) — сначала сохраняем его снимком.
      if (last.text !== existing.text || (last.system ?? null) !== (existing.system ?? null)) {
        ops.push(prisma.artPromptVersion.create({ data: { promptId: p.id, version: next++, system: existing.system, text: existing.text, changeSummary: "seed: снимок текущего текста перед обновлением" } }));
      }
      ops.push(prisma.artPrompt.update({ where: { id: p.id }, data: { system: rest.system, text: rest.text } }));
      ops.push(prisma.artPromptVersion.create({ data: { promptId: p.id, version: next, system: rest.system ?? null, text: rest.text, changeSummary: `${mark} — обновление из prompts.json (аудит текстов); прежний текст — версия ${next - 1}` } }));
      await prisma.$transaction(ops);
      promptsVersioned++;
    }
  }
}
let recipesPatched = 0;
for (const r of artCfg.recipes) {
  const ex = await prisma.artRecipe.findUnique({ where: { id: r.id }, select: { stageModels: true } });
  if (!ex) {
    await prisma.artRecipe.create({ data: r });
    continue;
  }
  const cur = ex.stageModels && typeof ex.stageModels === "object" ? ex.stageModels : {};
  const missing = Object.entries(r.stageModels ?? {}).filter(([k]) => !(k in cur));
  if (missing.length) {
    await prisma.artRecipe.update({ where: { id: r.id }, data: { stageModels: { ...cur, ...Object.fromEntries(missing) } } });
    recipesPatched++;
  }
}
console.log(`articles seed: ${artCfg.niches.length} niches, ${artCfg.profiles.length} profiles, ${artPrompts.sets.length} sets, ${artPrompts.prompts.length} prompts (${promptsCreated} new, ${promptsVersioned} new seed versions), ${artCfg.recipes.length} recipes (${recipesPatched} with new stage models)`);

// ───────────────────────────── Pin Blog Article (инфо-статьи) ─────────────────────────────
// Отдельный сервис рядом со «Статьями»: проект `blog`, свои слоты ключей, рецепт по умолчанию с промтами всех этапов
// (prisma/seed-data/blog/recipes.json). Идемпотентно: рецепт создаётся, если его нет; промты и параметры обновляются
// только пока их никто не правил в портале (нет BlogRecipeVersion) или при новой метке seedRev (новая версия).
const blogProject = await prisma.project.upsert({
  where: { slug: "blog" },
  update: {},
  create: { sectionId: pinterest.id, slug: "blog", name: "Pin Blog Article", description: "Инфо-статьи под Pinterest: исследование темы → адаптивный план → реальные фото по разделам → текст → проверка → WordPress", url: "/pinterest/blog", status: "ACTIVE", order: 4 },
});
const blogSlots = [
  { key: "text_main", name: "Тексты статьи (писатель)", capability: "CHAT", description: "План, секции, вступление и заключение, FAQ (модель по рецепту)", preferProviders: "openrouter,laozhang,openai" },
  { key: "text_fast", name: "Быстрые шаги", capability: "CHAT", description: "Исследование темы, починка меты, категория WordPress (gemini-2.5-flash по рецепту)", preferProviders: "openrouter,laozhang,openai" },
  { key: "vision", name: "Оценка фото (vision)", capability: "CHAT", description: "Релевантность кадра разделу статьи, качество, настоящее ли фото", preferProviders: "openrouter,laozhang,openai" },
  { key: "photo_dfs", name: "Поиск фото (DataForSEO)", capability: "SEO_DATA", description: "Google Images через DataForSEO — основной источник реальных фото", preferProviders: "dataforseo" },
  { key: "photo_serp", name: "Поиск фото (SerpAPI)", capability: "SERP", description: "Запасной источник Google Images", preferProviders: "serpapi" },
  { key: "serp_organic", name: "Выдача Google (SerpAPI)", capability: "SERP", description: "People Also Ask и заголовки топа для исследования темы (необязательно, включается в рецепте)", preferProviders: "serpapi" },
  { key: "image_main", name: "ИИ-картинки шагов", capability: "IMAGE", description: "gpt-image-2: картинка из панелей для секций-инструкций (включается в рецепте)", preferProviders: "openai,laozhang,openrouter" },
];
for (const sl of blogSlots) {
  await prisma.slot.upsert({ where: { projectId_key: { projectId: blogProject.id, key: sl.key } }, update: { preferProviders: sl.preferProviders }, create: { ...sl, projectId: blogProject.id } });
}
{
  const blogSeed = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "seed-data", "blog", "recipes.json"), "utf8"));
  let created = 0, updated = 0;
  for (const r of blogSeed.recipes) {
    const { seedRev, ...data } = r;
    const ex = await prisma.blogRecipe.findUnique({ where: { id: r.id }, select: { id: true, prompts: true, params: true, versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, changeSummary: true } } } });
    if (!ex) {
      await prisma.blogRecipe.create({ data });
      created++;
      continue;
    }
    const mark = `seed:${seedRev ?? 0}`;
    const applied = await prisma.blogRecipeVersion.findFirst({ where: { recipeId: r.id, changeSummary: { startsWith: mark } }, select: { id: true } });
    if (!ex.versions.length) {
      // Никто не правил в портале — подтягиваем свежие промты и параметры из сида (модели и настройки поиска не трогаем).
      await prisma.blogRecipe.update({ where: { id: r.id }, data: { prompts: r.prompts, params: r.params } });
      updated++;
    } else if (seedRev && !applied) {
      const next = ex.versions[0].version + 1;
      await prisma.$transaction([
        prisma.blogRecipeVersion.create({ data: { recipeId: r.id, version: next, prompts: ex.prompts, params: ex.params, changeSummary: "seed: снимок текущих промтов перед обновлением" } }),
        prisma.blogRecipe.update({ where: { id: r.id }, data: { prompts: r.prompts, params: r.params } }),
        prisma.blogRecipeVersion.create({ data: { recipeId: r.id, version: next + 1, prompts: r.prompts, params: r.params, changeSummary: `${mark} — обновление из recipes.json; прежние промты — версия ${next}` } }),
      ]);
      updated++;
    }
  }
  console.log(`blog seed: ${blogSeed.recipes.length} recipes (${created} new, ${updated} updated)`);
}

// ───────────────────────────── Инфо-статьи под Google (раздел Discovery) ─────────────────────────────
// Копия сервиса Pin Blog Article (решение владельца 30.12.2026): отдельный инструмент — проект `info`, свои слоты,
// свои таблицы Info* и свой рецепт (prisma/seed-data/info/recipes.json). Правила ключей при первом сиде копируются
// с правил Pin Blog Article (тот же ключ команды и модель); дальше настраиваются отдельно и сидом не трогаются.
const discoveryInfo = await prisma.section.findUnique({ where: { slug: "discovery" } });
if (discoveryInfo) {
  const infoProject = await prisma.project.upsert({
    where: { slug: "info" },
    update: {},
    create: { sectionId: discoveryInfo.id, slug: "info", name: "Инфо-статьи", description: "Информационные статьи под Google («как выбрать», «как ухаживать»): исследование темы → план под вопрос → видео и фото → текст → проверка → WordPress. Отдельно от Pin Blog Article: свои модели и цена", url: "/discovery/info", status: "ACTIVE", order: 6 },
  });
  for (const sl of blogSlots) {
    const slot = await prisma.slot.upsert({ where: { projectId_key: { projectId: infoProject.id, key: sl.key } }, update: { preferProviders: sl.preferProviders }, create: { ...sl, projectId: infoProject.id } });
    if (await prisma.binding.findFirst({ where: { slotId: slot.id }, select: { id: true } })) continue;
    const src = await prisma.slot.findUnique({ where: { projectId_key: { projectId: blogProject.id, key: sl.key } }, select: { id: true } });
    if (!src) continue;
    const rules = await prisma.binding.findMany({ where: { slotId: src.id } });
    for (const r of rules) {
      await prisma.binding.create({ data: { scope: r.scope, slotId: slot.id, userId: r.userId, teamId: r.teamId, capability: r.capability, providerId: r.providerId, modelId: r.modelId, apiKeyId: r.apiKeyId } });
    }
    if (rules.length) console.log(`info: ${rules.length} rule(s) copied for slot ${sl.key}`);
  }
  {
    const infoSeed = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "seed-data", "info", "recipes.json"), "utf8"));
    let created = 0, updated = 0;
    for (const r of infoSeed.recipes) {
      const { seedRev, ...data } = r;
      const ex = await prisma.infoRecipe.findUnique({ where: { id: r.id }, select: { id: true, prompts: true, params: true, versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, changeSummary: true } } } });
      if (!ex) {
        await prisma.infoRecipe.create({ data });
        created++;
        continue;
      }
      const mark = `seed:${seedRev ?? 0}`;
      const applied = await prisma.infoRecipeVersion.findFirst({ where: { recipeId: r.id, changeSummary: { startsWith: mark } }, select: { id: true } });
      if (!ex.versions.length) {
        // Никто не правил в портале — подтягиваем свежие промты и параметры из сида (модели и настройки поиска не трогаем).
        await prisma.infoRecipe.update({ where: { id: r.id }, data: { prompts: r.prompts, params: r.params } });
        updated++;
      } else if (seedRev && !applied) {
        const next = ex.versions[0].version + 1;
        await prisma.$transaction([
          prisma.infoRecipeVersion.create({ data: { recipeId: r.id, version: next, prompts: ex.prompts, params: ex.params, changeSummary: "seed: снимок текущих промтов перед обновлением" } }),
          prisma.infoRecipe.update({ where: { id: r.id }, data: { prompts: r.prompts, params: r.params } }),
          prisma.infoRecipeVersion.create({ data: { recipeId: r.id, version: next + 1, prompts: r.prompts, params: r.params, changeSummary: `${mark} — обновление из recipes.json; прежние промты — версия ${next}` } }),
        ]);
        updated++;
      }
    }
    console.log(`info seed: ${infoSeed.recipes.length} recipes (${created} new, ${updated} updated)`);
  }
}

// ───────────────────────────── Article Copy (мешап статей из одобренных фото) ─────────────────────────────
await prisma.project.upsert({
  where: { slug: "copy" },
  update: {},
  create: { sectionId: pinterest.id, slug: "copy", name: "Article Copy", description: "Новые статьи из уже одобренных фото: карта ключей, запас по сайтам, сборка без повторной модерации", url: "/pinterest/copy", status: "ACTIVE", order: 5 },
});

// Финансы Wexora: закрытый инструмент (PRIVATE_TOOLS), видят владелец и те, кому он выдал доступ.
const wexora = await prisma.section.findUnique({ where: { slug: "wexora" } });
await prisma.project.upsert({
  where: { slug: "finance" },
  update: {},
  create: { sectionId: wexora.id, slug: "finance", name: "Финансы", description: "Доходы и расходы по направлениям, кто что платил и кто кому должен", url: "/finance", status: "ACTIVE", order: 1 },
});
// ───────────────────────────── Здоровье (закрытый инструмент, только владелец) ─────────────────────────────
await prisma.project.upsert({
  where: { slug: "health" },
  update: {},
  create: { sectionId: wexora.id, slug: "health", name: "Здоровье", description: "Личный дневник: еда, вес, добавки и самочувствие через свой Telegram-бот (текст и фото)", url: "/health", status: "ACTIVE", order: 3 },
});
{
  const healthProject = await prisma.project.findUnique({ where: { slug: "health" } });
  await prisma.slot.upsert({
    where: { projectId_key: { projectId: healthProject.id, key: "parse" } },
    update: {},
    create: { projectId: healthProject.id, key: "parse", name: "Разбор сообщения", capability: "CHAT", description: "Текст или фото еды → продукты, порции, калории и БЖУ. Нужна модель, которая видит картинки." },
  });
}
// ───────────────────────────── Задачи (закрытый инструмент, владелец + Никита) ─────────────────────────────
await prisma.project.upsert({
  where: { slug: "tasks" },
  update: {},
  create: { sectionId: wexora.id, slug: "tasks", name: "Задачи", description: "Задачник на двоих: направления и проекты, канбан, дерево, «Сегодня/Завтра», регламенты, Telegram-бот с голосовыми отчётами", url: "/tasks", status: "ACTIVE", order: 2 },
});
{
  const tasksProject = await prisma.project.findUnique({ where: { slug: "tasks" } });
  // Расшифровка голосовых отчётов (OpenAI audio/transcriptions) и выделение пунктов «что сделано» (дешёвая текстовая модель).
  await prisma.slot.upsert({
    where: { projectId_key: { projectId: tasksProject.id, key: "transcribe" } },
    update: { preferProviders: "openai" },
    create: { projectId: tasksProject.id, key: "transcribe", name: "Расшифровка голосовых", capability: "CHAT", description: "Голосовые отчёты из Telegram → текст (модель gpt-4o-mini-transcribe, ≈$0.003 за минуту)", preferProviders: "openai" },
  });
  await prisma.slot.upsert({
    where: { projectId_key: { projectId: tasksProject.id, key: "text" } },
    update: {},
    create: { projectId: tasksProject.id, key: "text", name: "Разбор отчёта", capability: "CHAT", description: "Из расшифровки — список пунктов «что сделано» (дешёвая модель, например gpt-4o-mini)" },
  });
  const openai = await prisma.provider.findUnique({ where: { slug: "openai" } });
  if (openai) {
    for (const [modelId, name, inputPrice, outputPrice] of [["gpt-4o-mini-transcribe", "GPT-4o mini Transcribe", 1.25, 5], ["gpt-4o-transcribe", "GPT-4o Transcribe", 2.5, 10]]) {
      await prisma.model.upsert({ where: { providerId_modelId: { providerId: openai.id, modelId } }, update: {}, create: { providerId: openai.id, modelId, name, capabilities: "CHAT", inputPrice, outputPrice, source: "MANUAL", isEnabled: true } });
    }
  }
  if ((await prisma.tkProject.count()) === 0) {
    for (const [i, [name, color]] of [["Pinterest", "#e11d48"], ["Сайты", "#2563eb"], ["Гемблинг", "#7c3aed"], ["Wexora", "#f59e0b"]].entries()) {
      await prisma.tkProject.create({ data: { name, color, order: i + 1 } });
    }
  }
  if ((await prisma.tkLabel.count()) === 0) {
    for (const [i, [name, color]] of [["Срочно", "#dc2626"], ["Идея", "#a855f7"], ["Деньги", "#16a34a"], ["Клиент", "#0ea5e9"], ["Баг", "#f97316"]].entries()) {
      await prisma.tkLabel.create({ data: { name, color, order: i + 1 } });
    }
  }
}
// Направления и категории — только в пустую базу, дальше правятся в настройках инструмента.
if ((await prisma.finDirection.count()) === 0) {
  const tree = [["Пинтерест", ["Кулинария", "Женское"]], ["Гемблинг", []], ["Укр сайты", []], ["Общее Wexora", []]];
  for (const [i, [name, kids]] of tree.entries()) {
    const d = await prisma.finDirection.create({ data: { name, order: i + 1 } });
    for (const [j, k] of kids.entries()) await prisma.finDirection.create({ data: { name: k, parentId: d.id, order: j + 1 } });
  }
}
// Категория → строка P&L (lib/finance/pnl.ts); kind выводится из строки.
const finCats = [
  ["Серверы и хостинг", "OPEX"], ["ИИ и API", "COGS"], ["Домены", "COGS"], ["Сервисы и подписки", "OPEX"],
  ["Реклама", "OPEX"], ["Люди и фриланс", "COGS"], ["Налоги и комиссии", "TAX"], ["Партнёрки", "REVENUE"], ["Продажа", "REVENUE"], ["Прочее", "OTHER"],
];
const pnlKind = { REVENUE: "INCOME", COGS: "EXPENSE", OPEX: "EXPENSE", TAX: "EXPENSE", OTHER: "ANY" };
if ((await prisma.finCategory.count()) === 0) {
  for (const [i, [name, pnl]] of finCats.entries()) await prisma.finCategory.create({ data: { name, pnl, kind: pnlKind[pnl], order: i + 1 } });
} else if ((await prisma.finCategory.count({ where: { pnl: { not: "OPEX" } } })) === 0) {
  // Категории созданы до появления строк P&L (все OPEX по умолчанию): разложить один раз, дальше правится в настройках.
  for (const [name, pnl] of finCats) {
    const n = await prisma.finCategory.updateMany({ where: { name }, data: { pnl, kind: pnlKind[pnl] } });
    if (!n.count && pnl === "TAX") await prisma.finCategory.create({ data: { name, pnl, kind: "EXPENSE", order: 7 } });
  }
  await prisma.finCategory.updateMany({ where: { kind: "INCOME", pnl: "OPEX" }, data: { pnl: "REVENUE" } });
}
// ───────────────────────────── DeepL Articler (раздел Discovery) ─────────────────────────────
// Пакетная адаптация статей WP: цепочка переводов DeepL → H2 → постредактура → ключи. Ключи DeepL — в настройках
// инструмента (DeeplKey), редактура — слот text_main (OpenRouter). Промты и сценарии — только если их ещё нет.
const discovery = await prisma.section.findUnique({ where: { slug: "discovery" } });
if (discovery) {
  const deeplProject = await prisma.project.upsert({
    where: { slug: "deepl" },
    // 29.12.2026: инструмент переделан в «DeepL Keys» (реестр ключей, автозамена на сайтах, закономерности блокировок).
    update: { name: "DeepL Keys", description: "Ключи DeepL: реестр с метками, проверка и автозамена на сайтах, закономерности блокировок", url: "/discovery/deepl/keys" },
    create: { sectionId: discovery.id, slug: "deepl", name: "DeepL Keys", description: "Ключи DeepL: реестр с метками, проверка и автозамена на сайтах, закономерности блокировок", url: "/discovery/deepl/keys", status: "ACTIVE", order: 1 },
  });
  await prisma.slot.upsert({
    where: { projectId_key: { projectId: deeplProject.id, key: "text_main" } },
    update: { preferProviders: "openrouter" },
    create: { projectId: deeplProject.id, key: "text_main", name: "Редактура (OpenRouter)", capability: "CHAT", description: "H2, постредактура после перевода, добор ключей", preferProviders: "openrouter" },
  });
  // Модели OpenRouter, выбранные стендом для DeepL Articler (цены $ за 1M токенов; точная стоимость всё равно приходит в ответе).
  const or = await prisma.provider.findUnique({ where: { slug: "openrouter" } });
  if (or) {
    for (const [modelId, name, inputPrice, outputPrice] of [["openai/gpt-5.6-luna", "GPT-5.6 Luna", 0.2, 1.2], ["mistralai/mistral-small-3.2-24b-instruct", "Mistral Small 3.2", 0.075, 0.2], ["deepseek/deepseek-v4.1-flash", "DeepSeek V4.1 Flash", 0.045, 0.5], ["deepseek/deepseek-v4-flash", "DeepSeek V4 Flash", 0.091, 0.182], ["openai/gpt-6-luna", "GPT-6 Luna", 0.1, 0.5]]) {
      await prisma.model.upsert({ where: { providerId_modelId: { providerId: or.id, modelId } }, update: { isEnabled: true }, create: { providerId: or.id, modelId, name, capabilities: "CHAT", inputPrice, outputPrice, source: "MANUAL", isEnabled: true } });
    }
  }
  const deeplSeed = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "seed-data", "deepl", "prompts.json"), "utf8"));
  for (const p of deeplSeed.prompts) await prisma.deeplPrompt.upsert({ where: { id: p.id }, update: {}, create: p });
  for (const s of deeplSeed.scenarios) await prisma.deeplScenario.upsert({ where: { id: s.id }, update: {}, create: s });
  console.log(`deepl seed: ${deeplSeed.prompts.length} prompts, ${deeplSeed.scenarios.length} scenarios`);
}
// ───────────────────────────── Трафик сайтов (Google Analytics 4) ─────────────────────────────
// Свои аккаунты Google подключаются внутри инструмента (OAuth / сервисный аккаунт), слоты ключей ИИ не нужны.
const analyticsSection = await prisma.section.findUnique({ where: { slug: "analytics" } });
if (analyticsSection) {
  await prisma.project.upsert({
    where: { slug: "analytics" },
    update: { url: "/analytics/search", description: "Все аккаунты Google Analytics и Search Console в одном кабинете: визиты, клики, показы, позиции, запросы, страницы, индексация, метки сайтов, сравнение периодов" },
    create: { sectionId: analyticsSection.id, slug: "analytics", name: "Трафик сайтов", description: "Все аккаунты Google Analytics и Search Console в одном кабинете: визиты, клики, показы, позиции, запросы, страницы, индексация, метки сайтов, сравнение периодов", url: "/analytics/search", status: "ACTIVE", order: 1 },
  });
}
// Серверы хостинга: место на дисках, сайты по серверам, журнал работ. Страница /servers, доступ — по командам серверов.
if (analyticsSection) {
  await prisma.project.upsert({
    where: { slug: "servers" },
    update: {},
    create: { sectionId: analyticsSection.id, slug: "servers", name: "Серверы", description: "Серверы хостинга по командам: место на диске, какие сайты где лежат и сколько занимают, что уже оптимизировано и что осталось", url: "/servers", status: "ACTIVE", order: 2 },
  });
}
// ───────────────────────────── Подбор ключей Pinterest ─────────────────────────────
// Выдачу снимает расширение Zewex Collector, частотность — Ads Manager; слоты ключей ИИ не нужны.
if (pinterest) {
  await prisma.project.upsert({
    where: { slug: "keywords" },
    update: {},
    create: { sectionId: pinterest.id, slug: "keywords", name: "Подбор ключей", description: "Вечнозелёные ключи Pinterest: частотность Ads Manager, лёгкость выдачи, оценка 0–100, конкуренты", url: "/pinterest/keywords", status: "ACTIVE", order: 3 },
  });
  const kwProject = await prisma.project.findUnique({ where: { slug: "keywords" } });
  // Модель со зрением смотрит картинки пинов топа: коллаж / фото с надписью / чистое фото.
  await prisma.slot.upsert({
    where: { projectId_key: { projectId: kwProject.id, key: "vision" } },
    update: { preferProviders: "openrouter,laozhang,openai" },
    create: { projectId: kwProject.id, key: "vision", name: "Оформление пинов (vision)", capability: "CHAT", description: "Коллаж, фото с надписью или чистое фото — по картинкам пинов топ-10; модель со зрением (например, google/gemini-3.1-flash-lite)", preferProviders: "openrouter,laozhang,openai" },
  });
}
// ───────────────────────────── Проекты (CRM по Pinterest-сайтам) ─────────────────────────────
// Карточка = сайт из «Сайтов»; слоты ключей ИИ не нужны. Финансы внутри видят только главные админы.
if (pinterest) {
  await prisma.project.upsert({
    where: { slug: "projects" },
    update: {},
    create: { sectionId: pinterest.id, slug: "projects", name: "Проекты", description: "Все сайты в одном месте: прогоны и запас пинов, выгрузки и заливка в Pinterest, статьи, этапы, задачи, история, финансы", url: "/pinterest/projects", status: "ACTIVE", order: 5 },
  });
}
// ───────────────────────────── Pin Uploader (автозаливка CSV в Pinterest через Dolphin Anty) ─────────────────────────────
// Слоты ключей ИИ не нужны: инструмент раздаёт задания агенту на ПК сотрудника и пишет отметки в «Проекты».
if (pinterest) {
  await prisma.project.upsert({
    where: { slug: "uploader" },
    update: {},
    create: { sectionId: pinterest.id, slug: "uploader", name: "Заливка в Pinterest", description: "Автозаливка файлов выгрузки пинов в Pinterest через Dolphin Anty: сайт ↔ профиль, запуск кнопкой и по расписанию, статусы и отметки в «Проектах»", url: "/pinterest/uploader", status: "ACTIVE", order: 6 },
  });
}
// ───────────────────────────── Аналитика Pinterest (шаблоны пинов, URL) ─────────────────────────────
// Слоты ключей не нужны: считает по собранным агентом топ-50 пинов аккаунтов (PrjTopPin) и нашим пинам.
if (pinterest) {
  await prisma.project.upsert({
    where: { slug: "pin-analytics" },
    update: {},
    create: { sectionId: pinterest.id, slug: "pin-analytics", name: "Аналитика Pinterest", description: "Шаблоны пинов: какие попадают в топ-50 аккаунтов и сколько приносят переходов, в целом и по каждому сайту. URL: что выросло и что упало", url: "/pinterest/analytics", status: "ACTIVE", order: 7 },
  });
}
// ───────────────────────────── Новости (Google Discover / Google News, раздел Discovery) ─────────────────────────────
// Слоты: классификация пачками (CHAT) и эмбеддинги заголовков (EMBEDDING), оба через OpenRouter.
// Правила команды WexOra (инструмент для неё) создаются, только если их ещё нет. Стартовый проект beautydaily.com.ua
// с проверенными лентами и примерами сущностей — только если проектов модуля ещё нет (seed-data/news/beautydaily.json).
const discoveryNews = await prisma.section.findUnique({ where: { slug: "discovery" } });
if (discoveryNews) {
  const newsProject = await prisma.project.upsert({
    where: { slug: "news" },
    update: {},
    create: { sectionId: discoveryNews.id, slug: "news", name: "Новости для Discover", description: "Мониторинг новостей под Google Discover и Google News: ленты, Google News и Trends, склейка дублей, балл «почему первая», срочные — в Telegram", url: "/discovery/news", status: "ACTIVE", order: 2 },
  });
  const newsSlots = [
    { key: "text_main", name: "Классификация материалов", capability: "CHAT", description: "Категория, сущности, визуальность, чувствительность — пачками по 10 (deepseek-v4-flash)", preferProviders: "openrouter" },
    { key: "embed", name: "Эмбеддинги заголовков", capability: "EMBEDDING", description: "Склейка дублей в кластеры и фильтр «наше / не наше» (baai/bge-m3)", preferProviders: "openrouter" },
    { key: "brief", name: "Углы и ТЗ", capability: "CHAT", description: "Три угла по кнопке «В работу» и ТЗ для Claude в стиле редакции (google/gemini-3.1-flash-lite)", preferProviders: "openrouter" },
  ];
  for (const s of newsSlots) {
    await prisma.slot.upsert({ where: { projectId_key: { projectId: newsProject.id, key: s.key } }, update: { preferProviders: s.preferProviders }, create: { projectId: newsProject.id, ...s } });
  }
  const orNews = await prisma.provider.findUnique({ where: { slug: "openrouter" } });
  const wexora = await prisma.team.findUnique({ where: { slug: "wexora" } });
  if (orNews) {
    await prisma.model.upsert({ where: { providerId_modelId: { providerId: orNews.id, modelId: "baai/bge-m3" } }, update: { isEnabled: true }, create: { providerId: orNews.id, modelId: "baai/bge-m3", name: "BGE-M3 (эмбеддинги)", capabilities: "EMBEDDING", inputPrice: 0.01, outputPrice: 0, source: "MANUAL", isEnabled: true } });
  }
  if (orNews && wexora) {
    const key = await prisma.apiKey.findFirst({ where: { teamId: wexora.id, providerId: orNews.id, status: "ACTIVE" }, orderBy: { createdAt: "asc" } });
    const models = {
      text_main: await prisma.model.findUnique({ where: { providerId_modelId: { providerId: orNews.id, modelId: "deepseek/deepseek-v4-flash" } } }),
      embed: await prisma.model.findUnique({ where: { providerId_modelId: { providerId: orNews.id, modelId: "baai/bge-m3" } } }),
      brief: await prisma.model.findUnique({ where: { providerId_modelId: { providerId: orNews.id, modelId: "google/gemini-3.1-flash-lite" } } }),
    };
    if (key) {
      for (const s of newsSlots) {
        const slot = await prisma.slot.findUnique({ where: { projectId_key: { projectId: newsProject.id, key: s.key } } });
        const has = await prisma.binding.findFirst({ where: { scope: "TEAM_PROJECT", slotId: slot.id, teamId: wexora.id } });
        if (!has && models[s.key]) {
          await prisma.binding.create({ data: { scope: "TEAM_PROJECT", slotId: slot.id, teamId: wexora.id, providerId: orNews.id, modelId: models[s.key].id, apiKeyId: key.id } });
          console.log(`news: rule ${s.key} → WexOra / ${models[s.key].modelId}`);
        }
      }
    }
  }
  if (wexora && (await prisma.newsProject.count()) === 0) {
    const data = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "seed-data", "news", "beautydaily.json"), "utf8"));
    const owners = (process.env.ALLOWED_REGISTRATION_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    const owner = (owners.length ? await prisma.user.findFirst({ where: { email: { in: owners } } }) : null) ?? (await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } }));
    const site = await prisma.siteAccess.findFirst({ where: { baseUrl: { contains: "beautydaily.com.ua" } }, orderBy: { createdAt: "asc" } });
    const p = await prisma.newsProject.create({ data: { teamId: wexora.id, siteAccessId: site?.id ?? null, name: data.project.name, siteUrl: data.project.siteUrl, settings: {}, createdById: owner?.id ?? null } });
    for (const s of data.sources) {
      await prisma.newsSource.create({ data: { projectId: p.id, kind: s.kind, name: s.name, url: s.url, tier: s.tier, lang: s.lang ?? "uk", weight: s.weight, profile: !!s.profile, includeCats: s.includeCats ?? undefined, excludeCats: s.excludeCats ?? undefined, includeUrls: s.includeUrls ?? undefined, intervalMin: s.intervalMin ?? null } });
    }
    for (const e of data.entities) {
      await prisma.newsEntity.create({ data: { projectId: p.id, name: e.name, type: e.type, grp: e.grp, weight: e.weight, aliases: e.aliases } });
    }
    console.log(`news seed: project ${p.name}, ${data.sources.length} sources, ${data.entities.length} entities`);
  }
}
// ───────────────────────────── Соцсети (раздел Discovery): посты под сети + импорт Metricool ─────────────────────────────
// Инструмент команды WexOra: правило слота создаётся для неё, только если его ещё нет (ключ OpenRouter команды).
const discoverySocial = await prisma.section.findUnique({ where: { slug: "discovery" } });
if (discoverySocial) {
  const socialProject = await prisma.project.upsert({
    where: { slug: "social" },
    update: {},
    create: { sectionId: discoverySocial.id, slug: "social", name: "Соцсети", description: "Посты из статей под Instagram, Threads, X, Facebook, TikTok и другие сети: свой текст и фото под каждую, расписание и файлы импорта Metricool", url: "/discovery/social", status: "ACTIVE", order: 3 },
  });
  const socialSlot = await prisma.slot.upsert({
    where: { projectId_key: { projectId: socialProject.id, key: "text_main" } },
    update: { preferProviders: "openrouter" },
    create: { projectId: socialProject.id, key: "text_main", name: "Тексты постов", capability: "CHAT", description: "Посты для всех выбранных сетей одним вызовом на статью (google/gemini-3.1-flash-lite)", preferProviders: "openrouter" },
  });
  const orSocial = await prisma.provider.findUnique({ where: { slug: "openrouter" } });
  const wexoraSocial = await prisma.team.findUnique({ where: { slug: "wexora" } });
  if (orSocial && wexoraSocial) {
    const key = await prisma.apiKey.findFirst({ where: { teamId: wexoraSocial.id, providerId: orSocial.id, status: "ACTIVE" }, orderBy: { createdAt: "asc" } });
    const model = await prisma.model.findUnique({ where: { providerId_modelId: { providerId: orSocial.id, modelId: "google/gemini-3.1-flash-lite" } } });
    const has = await prisma.binding.findFirst({ where: { scope: "TEAM_PROJECT", slotId: socialSlot.id, teamId: wexoraSocial.id } });
    if (!has && key && model) {
      await prisma.binding.create({ data: { scope: "TEAM_PROJECT", slotId: socialSlot.id, teamId: wexoraSocial.id, providerId: orSocial.id, modelId: model.id, apiKeyId: key.id } });
      console.log("social: rule text_main → WexOra / google/gemini-3.1-flash-lite");
    }
  }
}
// ───────────────────────────── Анализ конкурентов (раздел Discovery): новые площадки Collaborator + семантика ─────────────────────────────
// Инструмент команды WexOra: правила слотов создаются для неё, только если их ещё нет (ключи DataForSEO и OpenRouter команды).
const discoveryComp = await prisma.section.findUnique({ where: { slug: "discovery" } });
if (discoveryComp) {
  const compProject = await prisma.project.upsert({
    where: { slug: "competitors" },
    update: {},
    create: { sectionId: discoveryComp.id, slug: "competitors", name: "Анализ конкурентов", description: "Новые площадки Collaborator.pro с трафиком и заказами: какие запросы и кластеры дают им трафик, выводы и выгрузка в Excel", url: "/discovery/competitors", status: "ACTIVE", order: 4 },
  });
  const compSlots = [
    { key: "seo_dfs", name: "Запросы сайта (DataForSEO)", capability: "SEO_DATA", description: "Запросы площадки в топ-30 Google по базе её страны (DataForSEO Labs, около $0.05 за сайт)", preferProviders: "dataforseo", provider: "dataforseo", model: null },
    { key: "text_main", name: "Кластеры и выводы", capability: "CHAT", description: "Группировка запросов в кластеры и вывод по площадке (google/gemini-3.1-flash-lite, около $0.01 за сайт)", preferProviders: "openrouter", provider: "openrouter", model: "google/gemini-3.1-flash-lite" },
  ];
  const wexoraComp = await prisma.team.findUnique({ where: { slug: "wexora" } });
  for (const sl of compSlots) {
    const { provider: providerSlug, model: modelId, ...slotData } = sl;
    const slot = await prisma.slot.upsert({ where: { projectId_key: { projectId: compProject.id, key: sl.key } }, update: { preferProviders: sl.preferProviders }, create: { ...slotData, projectId: compProject.id } });
    const provider = await prisma.provider.findUnique({ where: { slug: providerSlug } });
    if (!provider || !wexoraComp) continue;
    const has = await prisma.binding.findFirst({ where: { scope: "TEAM_PROJECT", slotId: slot.id, teamId: wexoraComp.id } });
    if (has) continue;
    const key = await prisma.apiKey.findFirst({ where: { teamId: wexoraComp.id, providerId: provider.id, status: "ACTIVE" }, orderBy: { createdAt: "asc" } });
    const model = modelId ? await prisma.model.findUnique({ where: { providerId_modelId: { providerId: provider.id, modelId } } }) : null;
    if (!key || (modelId && !model)) continue;
    await prisma.binding.create({ data: { scope: "TEAM_PROJECT", slotId: slot.id, teamId: wexoraComp.id, providerId: provider.id, modelId: model?.id ?? null, apiKeyId: key.id } });
    console.log(`competitors: rule ${sl.key} → WexOra / ${modelId ?? providerSlug}`);
  }
  // Первая установка: авторазбор стоит (0 площадок в сутки), пока владелец не проверит первый сбор и не задаст лимит в настройках.
  const compState = await prisma.compState.findUnique({ where: { id: "main" } });
  if (!compState) {
    await prisma.compState.create({ data: { id: "main", settings: { enabled: true, countries: ["Украина"], periodDays: 61, minDeals: 1, minClicks: 1, kwLimit: 300, dailyLimit: 0 } } });
  }
}
// ───────────────────────────── Fashion генератор (раздел Discovery): статьи под Google на наших опубликованных фото ─────────────────────────────
// Первая часть — банк тем (FashionTopic). Слот текста заведён заранее, правило слота для команды появится вместе с генерацией.
const discoveryFashion = await prisma.section.findUnique({ where: { slug: "discovery" } });
if (discoveryFashion) {
  const fashionProject = await prisma.project.upsert({
    where: { slug: "fashion" },
    update: {},
    create: { sectionId: discoveryFashion.id, slug: "fashion", name: "Fashion генератор", description: "Статьи под Google на наших опубликованных фото: банк тем по одежде, причёскам, стрижкам, окрашиванию и ногтям — сколько уникальных фото и сколько раз тему можно написать", url: "/discovery/fashion", status: "ACTIVE", order: 5 },
  });
  await prisma.slot.upsert({
    where: { projectId_key: { projectId: fashionProject.id, key: "text_main" } },
    update: {},
    create: { projectId: fashionProject.id, key: "text_main", name: "Тексты статей", capability: "CHAT", description: "Написание статей генератора (подключается на этапе запуска написания)", preferProviders: "openrouter" },
  });
  // Написание статей (24.12.2026): слот зрения и правила обоих слотов для каждой команды, у которой есть свой ключ OpenRouter.
  // Модель в правиле — запасная: движок сам задаёт модель каждого шага (src/lib/fashion/engine/core.ts). Готовые правила не трогаем.
  const fashionText = await prisma.slot.findUnique({ where: { projectId_key: { projectId: fashionProject.id, key: "text_main" } } });
  const fashionVision = await prisma.slot.upsert({
    where: { projectId_key: { projectId: fashionProject.id, key: "vision" } },
    update: {},
    create: { projectId: fashionProject.id, key: "vision", name: "Карточки фото (зрение)", capability: "CHAT", description: "Модель смотрит каждое фото статьи и описывает, что на нём видно; фото не по теме отсеиваются (openai/gpt-6-luna)", preferProviders: "openrouter" },
  });
  // Шаги на Claude (28.12.2026): модель «claude:<id>» идёт через этот слот, правило — ключ Claude (Anthropic) команды или общий,
  // подключённый к команде на странице ключа. Правило создаётся там же, при подключении ключа к «Fashion генератору».
  await prisma.slot.upsert({
    where: { projectId_key: { projectId: fashionProject.id, key: "claude" } },
    update: {},
    create: { projectId: fashionProject.id, key: "claude", name: "Claude (Anthropic)", capability: "CHAT", description: "Шаги генератора на моделях Claude (claude:…): ключ Claude, подключённый к команде", preferProviders: "anthropic" },
  });
  const orFashion = await prisma.provider.findUnique({ where: { slug: "openrouter" } });
  if (orFashion && fashionText) {
    for (const team of await prisma.team.findMany({ select: { id: true, name: true } })) {
      const key = await prisma.apiKey.findFirst({ where: { teamId: team.id, providerId: orFashion.id, status: "ACTIVE" }, orderBy: { createdAt: "asc" } });
      if (!key) continue;
      for (const [slot, modelId] of [[fashionText, "openai/gpt-6-luna-pro"], [fashionVision, "openai/gpt-6-luna"]]) {
        if (await prisma.binding.findFirst({ where: { scope: "TEAM_PROJECT", slotId: slot.id, teamId: team.id } })) continue;
        const model = await prisma.model.findUnique({ where: { providerId_modelId: { providerId: orFashion.id, modelId } } });
        if (!model) continue;
        await prisma.binding.create({ data: { scope: "TEAM_PROJECT", slotId: slot.id, teamId: team.id, providerId: orFashion.id, modelId: model.id, apiKeyId: key.id } });
        console.log(`fashion: rule ${slot.key} → ${team.name} / ${modelId}`);
      }
    }
  }
}
// ───────────────────────────── Стилист: каталог вещей магазинов, образы и аналоги (команда Zewex) ─────────────────────────────
const stylistSection = await prisma.section.findUnique({ where: { slug: "stylist" } });
if (stylistSection) {
  await prisma.project.upsert({
    where: { slug: "stylist" },
    update: {},
    create: { sectionId: stylistSection.id, slug: "stylist", name: "Стилист", description: "Вещи магазинов Мальты и Украины в одном каталоге: тип, цвет, фасон, цена и фото с сайта магазина; образы из вещей разных магазинов с общей ценой и аналогами", url: "/stylist", status: "ACTIVE", order: 1 },
  });
  // Слот ИИ «в духе бренда»: правило создаётся для команды Zewex, только если у неё уже есть ключ OpenRouter.
  const stProject = await prisma.project.findUnique({ where: { slug: "stylist" } });
  const stSlot = await prisma.slot.upsert({
    where: { projectId_key: { projectId: stProject.id, key: "vision" } },
    update: {},
    create: { projectId: stProject.id, key: "vision", name: "В духе какого бренда (фото)", capability: "CHAT", description: "Модель смотрит фото вещи и справочник ДНК люксовых домов: «в духе Prada», «похоже на знаковую вещь» (google/gemini-3.1-flash-lite, меньше цента за вещь)", preferProviders: "openrouter" },
  });
  const stTeam = await prisma.team.findUnique({ where: { slug: "zewex" } });
  const stProvider = await prisma.provider.findUnique({ where: { slug: "openrouter" } });
  if (stTeam && stProvider && !(await prisma.binding.findFirst({ where: { scope: "TEAM_PROJECT", slotId: stSlot.id, teamId: stTeam.id } }))) {
    const key = await prisma.apiKey.findFirst({ where: { teamId: stTeam.id, providerId: stProvider.id, status: "ACTIVE" }, orderBy: { createdAt: "asc" } });
    const model = await prisma.model.findUnique({ where: { providerId_modelId: { providerId: stProvider.id, modelId: "google/gemini-3.1-flash-lite" } } });
    if (key && model) {
      await prisma.binding.create({ data: { scope: "TEAM_PROJECT", slotId: stSlot.id, teamId: stTeam.id, providerId: stProvider.id, modelId: model.id, apiKeyId: key.id } });
      console.log("stylist: rule vision → Zewex / google/gemini-3.1-flash-lite");
    }
  }
  // Магазины создаются один раз (по slug); дальше их правят на странице «Магазины».
  const stStores = JSON.parse(readFileSync(new URL("./seed-data/stylist-stores.json", import.meta.url), "utf8"));
  // Адреса, телефоны, почты и часы обычных магазинов (ресерч) — обновляются из файла при каждом сиде.
  let stContacts = {};
  try { stContacts = JSON.parse(readFileSync(new URL("./seed-data/stylist-locations.json", import.meta.url), "utf8")); } catch { /* файла ещё нет */ }
  // Комментарии к магазинам: откуда каталог или почему не собирается (обновляются при каждом сиде).
  let stNotes = {};
  try { stNotes = JSON.parse(readFileSync(new URL("./seed-data/stylist-store-notes.json", import.meta.url), "utf8")); } catch { /* файла ещё нет */ }
  for (const s of stStores) {
    const auto = s.adapter && s.adapter !== "manual";
    const was = await prisma.stStore.findUnique({ where: { slug: s.slug }, select: { adapter: true } });
    if (was && auto && (was.adapter === "manual" || was.adapter === "feed")) {
      await prisma.stStore.update({ where: { slug: s.slug }, data: { adapter: s.adapter, config: s.config ?? undefined, baseUrl: s.baseUrl ?? "", isActive: true } });
      console.log(`stylist: ${s.slug} → автосбор (${s.adapter})`);
    }
    await prisma.stStore.upsert({
      where: { slug: s.slug },
      update: {},
      create: { slug: s.slug, name: s.name, brand: s.brand ?? s.name, segment: s.segment, geo: s.geo, adapter: s.adapter ?? "manual", baseUrl: s.baseUrl ?? "", currency: s.currency ?? (s.geo === "UA" ? "UAH" : "EUR"), config: s.config ?? undefined, isActive: !!auto },
    });
    if (stNotes[s.slug]) await prisma.stStore.update({ where: { slug: s.slug }, data: { comment: stNotes[s.slug] } });
    if (stContacts[s.slug] && s.adapter !== "itx") await prisma.stStore.update({ where: { slug: s.slug }, data: { contacts: stContacts[s.slug] } });
  }
}
console.log("seed done");
await prisma.$disconnect();
