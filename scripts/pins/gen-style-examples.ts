/**
 * Примеры для ИИ-стилей: промт через штатный конвейер (generateAiPrompts) → картинка (aiImage)
 * → PinExample + файл pins/examples/<id>.jpg. Ключи и расход — через портал (правила пользователя).
 *
 *   npx tsx scripts/pins/gen-style-examples.ts --user=<userId> --team=<teamId> --category=modern2027 \
 *     --keyword="trendy outfits 2027" --niche=outfit [--styles=id1,id2] [--season=winter] [--year=2027] [--force] [--concurrency=4] [--dry]
 *
 * Варианты, у которых пример уже есть, пропускаются (кроме --force).
 */
import { setDefaultResultOrder } from "dns";
import { mkdir, writeFile } from "fs/promises";
import { prisma } from "@/lib/db";
import { BLOG_AI_CATEGORY, listAiStyles } from "@/lib/pins/prompts/aiStyles";
import { ARTICLE_KIND_LABELS, kindKicker, pointsForStyle, type ArticleInfo, type ArticleKind } from "@/lib/pins/articleKind";
import { generateAiPrompts } from "@/lib/pins/prompts/aiPrompt";
import { aiImage, type AiCtx } from "@/lib/pins/ai/client";
import { toCleanJpeg } from "@/lib/pins/images";
import { exampleRel, writeFileAtomic } from "@/lib/pins/storage";

setDefaultResultOrder("ipv4first");

/** Статьи-образцы для примеров блоговых стилей (--category=blog): по одной на тип, пункты по разделам. */
const BLOG_SAMPLES: Record<ArticleKind, { title: string; niche: string; count: number | null; points: Record<string, string[]> }> = {
  how_to: { title: "How to Curl Hair with a Flat Iron", niche: "hair", count: 6, points: {
    steps: ["Prep with heat protectant", "Section dry hair", "Twist the iron away", "Glide slowly down", "Let curls cool", "Finish with light spray"],
    methods: ["Twist and glide", "Ribbon curls", "Flat waves"], what_you_need: ["Flat iron", "Heat protectant", "Clips", "Light hairspray"], tips: ["Use medium heat", "Work in small sections", "Don't brush hot curls"] } },
  tips: { title: "Tips for Glowing Skin", niche: "skincare", count: 8, points: {
    tips: ["Double cleanse at night", "SPF every morning", "Hydrate from inside", "Exfoliate gently twice a week", "Sleep on silk", "Add vitamin C serum", "Don't skip moisturizer", "Remove makeup before bed"],
    mistakes: ["Over-exfoliating", "Skipping SPF", "Sleeping in makeup", "Hot water rinses"], list_item: ["Morning routine", "Night routine", "Weekly masks"] } },
  checklist: { title: "Moving Day Checklist", niche: "home", count: 10, points: {
    list_group: ["Book the movers", "Pack an essentials box", "Label every box", "Change your address", "Set up utilities", "Defrost the fridge", "Photograph meter readings", "Clean the old place", "Keep keys together", "Check every room"],
    list_item: ["Tape and boxes", "Markers", "Snacks and water"], steps: ["Plan two weeks ahead", "Pack room by room", "Load heavy items first"] } },
  fix: { title: "How to Fix Frizzy Hair", niche: "hair", count: 5, points: {
    methods: ["Switch to sulfate-free shampoo", "Use a leave-in conditioner", "Air-dry with a microfiber towel", "Seal ends with oil", "Sleep on a silk pillowcase"],
    why_it_happens: ["Dry, thirsty strands", "Humidity in the air", "Rough towel drying"], prevention: ["Deep condition weekly", "Avoid hot tools daily", "Trim split ends"],
    tips: ["Don't brush dry curls", "Apply products on damp hair", "Use cool water rinse"], mistakes: ["Rubbing hair with a towel", "Skipping conditioner", "Over-washing"],
    myths: ["Frizz means damage", "Oil makes hair greasy"], quick_answer: ["Frizz is dry hair seeking moisture"] } },
  explain: { title: "Why Your Nail Polish Chips So Fast", niche: "nails", count: null, points: {
    why_it_happens: ["Oils left on the nail", "Coats applied too thick", "No top coat on the tip", "Hot water soon after painting"],
    quick_answer: ["Oil and thick coats stop polish from bonding"], myths: ["More coats last longer", "Base coat is optional"],
    tips: ["Wipe nails with alcohol", "Paint thin layers", "Cap the free edge"], what_you_need: ["Base coat", "Thin color coats", "Quick-dry top coat"] } },
  compare: { title: "Gel vs Acrylic Nails: Which Is Better", niche: "nails", count: null, points: {
    comparison_table: ["Gel: natural look", "Acrylic: extra length", "Gel: flexible and light", "Acrylic: very strong", "Gel: 2–3 weeks wear", "Acrylic: 3–4 weeks wear"],
    what_you_need: ["Short natural nails → gel", "Long dramatic nails → acrylic", "Weak nails → gel"], tips: ["Ask for a patch test", "Never peel them off", "Moisturize cuticles"],
    methods: ["Choose gel for natural nails", "Choose acrylic for length"] } },
  recipe: { title: "Easy Banana Bread Recipe", niche: "food", count: 6, points: {
    steps: ["Mash ripe bananas", "Whisk butter and sugar", "Add eggs and vanilla", "Fold in flour", "Pour into loaf pan", "Bake until golden"],
    recipe_card: ["Mash bananas", "Mix wet ingredients", "Fold in dry", "Bake 55 minutes"], what_you_need: ["Ripe bananas", "Flour", "Eggs", "Butter", "Brown sugar", "Cinnamon"] } },
  plan: { title: "30-Day Beginner Pilates Plan", niche: "fitness", count: 4, points: {
    plan_table: ["Week 1: Core basics", "Week 2: Add control", "Week 3: Build strength", "Week 4: Full flow"],
    list_item: ["Hundred", "Roll up", "Single leg stretch", "Bridge", "Side kicks"], steps: ["Warm up 5 minutes", "Core series", "Cool down stretch"] } },
};

/**
 * Статьи-образцы для универсальных блоговых стилей (blog-uni-*): разные ниши, чтобы на примерах было видно,
 * как один каркас подстраивается под тему. Подстили одного стиля получают разные темы (по кругу).
 */
const UNIVERSAL_SAMPLES: Array<{ kind: ArticleKind; title: string; niche: string; count: number | null; points: Record<string, string[]> }> = [
  { kind: "tips", title: "Tips for Glowing Skin", niche: "skincare", count: 6, points: { tips: ["Double cleanse at night", "SPF every morning", "Hydrate from inside", "Exfoliate twice a week", "Sleep on silk", "Add vitamin C"] } },
  { kind: "plan", title: "How to Budget Your First Paycheck", niche: "personal finance", count: 4, points: { steps: ["List fixed bills", "Set a savings goal", "Cap fun money", "Track every week"] } },
  { kind: "checklist", title: "Weekly Cleaning Checklist", niche: "home cleaning", count: 8, points: { list_group: ["Wipe kitchen counters", "Clean bathroom sink", "Vacuum floors", "Change bed sheets", "Dust shelves", "Empty trash bins", "Mop the floor", "Clean mirrors"] } },
  { kind: "plan", title: "4-Week Beginner Workout Plan", niche: "fitness", count: 4, points: { plan_table: ["Week 1: Walk daily", "Week 2: Add squats", "Week 3: Light weights", "Week 4: Full circuit"] } },
  { kind: "checklist", title: "Carry-On Packing Checklist", niche: "travel", count: 7, points: { list_group: ["Passport and documents", "Chargers", "Toiletries bag", "Change of clothes", "Snacks", "Neck pillow", "Reusable bottle"] } },
  { kind: "recipe", title: "Easy One-Pan Chicken Dinner", niche: "cooking", count: 5, points: { steps: ["Season the chicken", "Sear until golden", "Add vegetables", "Roast 25 minutes", "Finish with herbs"] } },
  { kind: "how_to", title: "How to Start a Vegetable Garden", niche: "gardening", count: 5, points: { steps: ["Pick a sunny spot", "Build a raised bed", "Add rich compost", "Plant easy crops", "Water deeply"] } },
  { kind: "how_to", title: "How to Leash Train Your Puppy", niche: "pets / dogs", count: 4, points: { steps: ["Start indoors", "Reward calm walking", "Stop when it pulls", "Keep walks short"] } },
  { kind: "explain", title: "Why You Procrastinate (and How to Stop)", niche: "psychology / self-help", count: null, points: { why_it_happens: ["Fear of failure", "Unclear first step", "Too many distractions"], tips: ["Start tiny", "Set a timer", "Remove distractions"] } },
  { kind: "fix", title: "How to Fix a Leaky Faucet", niche: "home repair / DIY", count: 4, points: { methods: ["Shut off the water", "Replace the washer", "Tighten the packing nut", "Check the O-ring"] } },
  { kind: "compare", title: "Linen vs Cotton Sheets: Which to Choose", niche: "home / bedding", count: null, points: { comparison_table: ["Linen: cool and breathable", "Cotton: soft and smooth", "Linen: lasts longer", "Cotton: easier care"] } },
  { kind: "tips", title: "Capsule Wardrobe Tips for Beginners", niche: "fashion", count: 5, points: { tips: ["Pick a neutral palette", "Choose 30 key pieces", "Mix textures", "Invest in shoes", "Edit every season"] } },
  { kind: "fix", title: "Why Houseplant Leaves Turn Yellow", niche: "houseplants", count: 4, points: { methods: ["Water less often", "Move to brighter light", "Check drainage holes", "Feed once a month"] } },
  { kind: "tips", title: "Toddler Bedtime Routine Tips", niche: "parenting", count: 5, points: { tips: ["Same time every night", "Warm bath first", "Dim the lights", "Read one book", "Keep goodbyes short"] } },
  { kind: "how_to", title: "How to Paint a Room Like a Pro", niche: "home improvement", count: 5, points: { steps: ["Prep the walls", "Tape the edges", "Cut in first", "Roll in a W shape", "Add a second coat"] } },
];

/** Темы примеров для универсальных стилей обычных категорий (ny-interior): реальные ключи статей-подборок, у каждого подстиля своя. */
const TOPIC_SAMPLES: Record<string, string[]> = {
  "ny-interior": [
    "navy blue christmas tree", "christmas mantel decor", "christmas front porch decor", "living room christmas decor", "christmas centerpiece ideas",
    "christmas wreath ideas", "scandinavian christmas decor", "christmas staircase decor", "pink christmas decor", "rustic christmas tree ideas",
    "christmas kitchen decor", "black and gold christmas tree", "new year's party decor", "christmas coffee table decor", "farmhouse christmas decor",
  ],
  // Мужские проекты: ключи реальных статей mens-club / mens-talk (стрижки, борода, образы), чередуются.
  men: [
    "low taper haircut", "beard shaping", "chelsea boots outfit mens", "korean perm men", "grey beard",
    "mens linen shirt", "flat top haircut", "handlebar mustache", "winter outfits men streetwear", "men blonde hair",
    "bald beard", "grey suit men", "thick hair men", "goatee beard styles", "90s mens fashion",
    "spiky hair men", "business casual outfits men work", "wolf cut for men", "mens flannel shirt", "mullet haircut for men",
    "cowboy aesthetic men", "curly hair men", "dunks outfits men", "painted buzzcut", "mens penny loafers",
  ],
  // Детские: причёски девочек и мальчиков, детская одежда по сезонам и поводам (чередуются причёски и одежда).
  kids: [
    "toddler girl hairstyles", "kids school outfits", "boys haircuts", "toddler girl outfits", "little girl braids",
    "kids christmas outfits", "toddler boy haircut", "baby boy outfits", "picture day hairstyles", "girls spring outfits",
    "kids braids with beads", "boys winter outfits", "easy hairstyles for kids", "kids fall outfits", "curly hairstyles for girls",
    "kids easter outfits", "boys fade haircut", "toddler boy outfits", "hair bow hairstyles", "girls birthday party outfits",
    "back to school hairstyles", "family photo outfits kids", "little girl ponytail hairstyles", "baby girl summer outfits", "curly haircuts for boys",
  ],
  // Тату: место на теле, стиль и мотив; женские, мужские и парные темы чередуются.
  tattoo: [
    "small tattoos for women", "forearm tattoos for men", "fine line flower tattoo", "spine tattoos for women", "sleeve tattoos for men",
    "butterfly tattoo", "minimalist tattoo ideas", "hand tattoos for women", "traditional tattoo ideas", "collarbone tattoo",
    "snake tattoo", "matching tattoos for best friends", "chest tattoos for men", "rose tattoo", "ankle tattoos for women",
    "dragon tattoo", "script tattoo ideas", "back tattoos for men", "wrist tattoos for women", "red ink tattoo",
    "finger tattoos", "lion tattoo for men", "moon tattoo", "thigh tattoos for women", "patchwork tattoo",
  ],
  // Свадьба: разделы свадебного пула (платье невесты, гости, причёски, ногти, подружки и мамы, образы до и после, макияж, аксессуары).
  wedding: [
    "lace wedding dress", "wedding guest outfit", "wedding hairstyles for long hair", "wedding nails for bride", "sage green bridesmaid dresses",
    "bridal shower outfit", "natural bridal makeup", "wedding veil ideas", "satin wedding dress", "fall wedding guest dress",
    "wedding updo", "mother of the bride dresses", "rehearsal dinner outfit", "bridal shoes", "boho wedding dress",
    "summer wedding guest dress", "bridesmaid hairstyles", "french tip wedding nails", "engagement photo outfits", "long sleeve wedding dress",
    "beach wedding guest dress", "short hair wedding styles", "black bridesmaid dresses", "courthouse wedding outfit", "pearl wedding accessories",
  ],
};

/** Ниша темы примера: у мужских — по слову в ключе (борода / волосы / образ). */
function topicNiche(category: string, topic: string, def: string): string {
  if (category === "kids") return /hair|braid|bun|ponytail|cut|bow|curl/.test(topic) ? "hair" : "outfit";
  if (category === "tattoo") return "tattoo";
  if (category === "wedding") return /nail/.test(topic) ? "nails" : /hair|updo/.test(topic) ? "hair" : /makeup/.test(topic) ? "makeup" : "outfit";
  if (category !== "men") return def;
  if (/beard|mustache|goatee/.test(topic)) return "beard";
  if (/hair|cut|perm|fade|taper|buzz|mullet/.test(topic)) return "hair";
  return "outfit";
}

const flag = (k: string, def = "") => (process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=") ?? (process.argv.includes(`--${k}`) ? "1" : def));

async function main() {
  const userId = flag("user"), teamId = flag("team");
  const category = flag("category", "modern2027");
  const keyword = flag("keyword", "trendy outfits 2027");
  const niche = flag("niche", "outfit");
  const only = flag("styles").split(",").map((s) => s.trim()).filter(Boolean);
  const force = flag("force") === "1";
  const dry = flag("dry") === "1";
  const concurrency = Number(flag("concurrency", "4"));
  const season = flag("season", "fall");
  const year = flag("year", "2027");
  if (!userId || !teamId) throw new Error("--user и --team обязательны");

  let styles = listAiStyles(category || undefined);
  if (only.length) styles = styles.filter((s) => only.includes(s.id) || only.includes(s.variantOf ?? ""));
  if (!force) {
    const have = new Set((await prisma.pinExample.findMany({ where: { styleId: { in: styles.map((s) => s.id) }, imagePath: { not: "" } }, select: { styleId: true } })).map((e) => e.styleId));
    styles = styles.filter((s) => !have.has(s.id));
  }
  console.log(`styles to render: ${styles.length}`);
  if (!styles.length) return;

  const ctx: AiCtx = { userId, teamId };
  // Блоговые стили: пример на статью своего типа (первый из articleKinds) с пунктами, как в прогоне.
  const sampleOf = new Map<string, { keyword: string; niche: string }>();
  let prompts: Awaited<ReturnType<typeof generateAiPrompts>>;
  if (category === BLOG_AI_CATEGORY) {
    prompts = [];
    // Универсальные: каждому подстилю — своя тема из UNIVERSAL_SAMPLES (по кругу со сдвигом на стиль), без «замка ниши», как в прогоне.
    const uni = styles.filter((s) => s.universal);
    const families = [...new Set(listAiStyles(BLOG_AI_CATEGORY).filter((s) => s.universal).map((s) => s.variantOf ?? s.id))];
    const bySample = new Map<number, typeof styles>();
    for (const s of uni) {
      const fi = families.indexOf(s.variantOf ?? s.id);
      const vi = Math.max(0, Number((s.id.match(/-(\d)$/) ?? [])[1] ?? 1) - 1);
      // соседние стили — соседние темы, подстили одного стиля — через 3 темы: темы разные и в строке, и в столбце галереи
      const k = (fi + vi * 3) % UNIVERSAL_SAMPLES.length;
      bySample.set(k, [...(bySample.get(k) ?? []), s]);
    }
    for (const [k, list] of bySample) {
      const b = UNIVERSAL_SAMPLES[k];
      const info: ArticleInfo = { kind: b.kind, count: b.count, source: "blog", title: b.title, pointsBy: b.points, sizes: Object.fromEntries(Object.entries(b.points).map(([x, v]) => [x, v.length])) };
      for (const s of list) sampleOf.set(s.id, { keyword: b.title, niche: b.niche });
      for (let i = 0; i < list.length; i += 4) {
        prompts.push(...await generateAiPrompts(ctx, {
          keyword: b.title, topic: b.title, niche: "", language: "en", audience: "women", siteName: "", year, ideaCount: b.count ?? undefined,
          styles: list.slice(i, i + 4).map((s) => {
            const pts = pointsForStyle(info, s);
            return { id: s.id, tags: { season: false, year: false, number: false, siteName: false, cta: true }, article: { kind: b.kind, label: ARTICLE_KIND_LABELS[b.kind], kicker: kindKicker(b.kind, "en"), count: pts.count, title: b.title, points: pts.points, section: pts.section } };
          }),
        }));
      }
    }
    const byKind = new Map<ArticleKind, typeof styles>();
    for (const s of styles.filter((x) => !x.universal)) { const k = (s.articleKinds?.[0] ?? "how_to") as ArticleKind; byKind.set(k, [...(byKind.get(k) ?? []), s]); }
    for (const [kind, list] of byKind) {
      const b = BLOG_SAMPLES[kind];
      const info: ArticleInfo = { kind, count: b.count, source: "blog", title: b.title, pointsBy: b.points, sizes: Object.fromEntries(Object.entries(b.points).map(([k, v]) => [k, v.length])) };
      for (const s of list) sampleOf.set(s.id, { keyword: b.title, niche: b.niche });
      prompts.push(...await generateAiPrompts(ctx, {
        keyword: b.title, topic: b.title, niche: b.niche, language: "en", audience: "women", siteName: "", year, ideaCount: b.count ?? undefined,
        styles: list.map((s) => {
          const pts = pointsForStyle(info, s);
          return { id: s.id, tags: { season: false, year: false, number: false, siteName: false, cta: true }, article: { kind, label: ARTICLE_KIND_LABELS[kind], kicker: kindKicker(kind, "en"), count: pts.count, title: b.title, points: pts.points, section: pts.section } };
        }),
      }));
    }
  } else if (TOPIC_SAMPLES[category]) {
    // Подстиль k семейства i — тема (i + 5·(k−1)) по кругу: соседние стили и подстили одного стиля на разных темах.
    const topics = TOPIC_SAMPLES[category];
    const families = [...new Set(listAiStyles(category).map((s) => s.variantOf ?? s.id))];
    const byTopic = new Map<string, typeof styles>();
    for (const s of styles) {
      const vi = Math.max(0, Number((s.id.match(/-(\d)$/) ?? [])[1] ?? 1) - 1);
      const t = topics[(families.indexOf(s.variantOf ?? s.id) + vi * 5) % topics.length];
      byTopic.set(t, [...(byTopic.get(t) ?? []), s]);
    }
    prompts = [];
    const men = category === "men" || category === "kids" || category === "tattoo" || category === "wedding";
    for (const [t, list] of byTopic) {
      const tn = topicNiche(category, t, niche);
      for (const s of list) sampleOf.set(s.id, { keyword: t, niche: tn });
      // мужские и детские статьи — с годом 2027 и по ~25 идей, как реальные статьи сайтов (аудиторию men/kids
      // генератор промтов ставит сам по категории стиля)
      prompts.push(...await generateAiPrompts(ctx, {
        keyword: t, topic: t, niche: tn, language: "en", audience: category === "men" ? "men" : "women", siteName: "", year, season, seasonWord: season, ideaCount: men ? 25 : 12,
        styles: list.map((s) => ({ id: s.id, tags: { season: false, year: men, number: s.type === "listicle", siteName: false, cta: true } })),
      }));
    }
  } else {
    prompts = await generateAiPrompts(ctx, {
      keyword, topic: keyword, niche, language: "en", audience: "women", siteName: "",
      year, season, seasonWord: season, ideaCount: 12,
      styles: styles.map((s) => ({ id: s.id, tags: { season: false, year: true, number: s.type === "listicle", siteName: false, cta: true } })),
    });
  }
  console.log(`prompts: ${prompts.length}/${styles.length}`);
  if (dry) { for (const p of prompts) console.log(`\n--- ${p.styleId}\n${p.prompt}`); return; }

  // Сравнение качества (--compare=low,medium,high --out=/tmp/dir): один промт в каждом качестве, файлы в out, цена в лог;
  // примеры галереи не создаются. Для решений «стоит ли поднять качество боевых картинок».
  const compare = flag("compare").split(",").map((s) => s.trim()).filter((q): q is "low" | "medium" | "high" => q === "low" || q === "medium" || q === "high");
  if (compare.length) {
    const out = flag("out", "/tmp/pin-quality");
    await mkdir(out, { recursive: true });
    const jobs = prompts.flatMap((p) => compare.map((q) => ({ p, q })));
    const cost: Record<string, number[]> = {};
    let k = 0;
    const cw = async () => {
      for (;;) {
        const j = jobs.shift();
        if (!j) return;
        const n = ++k;
        try {
          const img = await aiImage(ctx, { prompt: j.p.prompt, size: "1024x1536", quality: j.q });
          const jpeg = await toCleanJpeg(img.bytes, { maxSide: 1536, quality: 90 });
          await writeFile(`${out}/${j.p.styleId}__${j.q}.jpg`, jpeg.data);
          (cost[j.q] ??= []).push(img.costUsd ?? NaN);
          console.log(`[${n}] ok ${j.p.styleId} ${j.q} $${img.costUsd?.toFixed(4) ?? "?"} ${img.model ?? ""}`);
        } catch (e) {
          console.log(`[${n}] FAIL ${j.p.styleId} ${j.q}: ${(e as Error).message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: concurrency }, cw));
    for (const [q, list] of Object.entries(cost)) console.log(`quality ${q}: ${list.length} img, avg $${(list.reduce((a, b) => a + b, 0) / list.length).toFixed(4)}`);
    await writeFile(`${out}/prompts.json`, JSON.stringify(prompts.map((p) => ({ ...p, topic: sampleOf.get(p.styleId)?.keyword })), null, 1));
    return;
  }

  const quality = (["low", "medium", "high"] as const).find((q) => q === flag("quality")) ?? "medium";
  let ok = 0, fail = 0, i = 0;
  const queue = [...prompts];
  const worker = async () => {
    for (;;) {
      const p = queue.shift();
      if (!p) return;
      const n = ++i;
      try {
        const img = await aiImage(ctx, { prompt: p.prompt, size: "1024x1536", quality });
        const jpeg = await toCleanJpeg(img.bytes, { maxSide: 1536, quality: 90 });
        const smp = sampleOf.get(p.styleId) ?? { keyword, niche };
        const ex = await prisma.pinExample.create({ data: { niche: smp.niche, styleId: p.styleId, topic: smp.keyword, caption: p.prompt, sortOrder: 0 } });
        const rel = exampleRel(ex.id, "jpg");
        await writeFileAtomic(rel, jpeg.data);
        await prisma.pinExample.update({ where: { id: ex.id }, data: { imagePath: rel } });
        ok++;
        console.log(`[${n}/${prompts.length}] ok ${p.styleId}`);
      } catch (e) {
        fail++;
        console.log(`[${n}/${prompts.length}] FAIL ${p.styleId}: ${(e as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  console.log(`done: ok ${ok}, fail ${fail}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
