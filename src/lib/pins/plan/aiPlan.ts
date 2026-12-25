/**
 * План ИИ-пинов (engine = OPENAI): какой набор и какие шаблоны получает каждый URL.
 * Планируем только недостающее: existingAiCount — число УЖЕ созданных OPENAI-элементов
 * страницы (Pinora/Canvas/фото в квоту не входят). Чистая функция, детерминирована по seed.
 */
import { BalancedPicker, exclusionSet, nicheKey, pickSetForPage, type PinSetLike } from "@/lib/pins/plan/balanced";
import { mulberry32 } from "@/lib/pins/plan/seed";

/** Страница прогона в терминах планировщика ИИ-пинов. */
export interface AiPlanPage {
  id: string;
  topic: string;
  /** Сколько OPENAI-пинов у страницы уже есть. */
  existingAiCount: number;
  /** Пер-URL квота (PinRunPage.pinQuota); null/0 → perPage из рецепта. */
  quota?: number | null;
  /** Уже назначенный набор (PinRunPage.pinSetId); если его нет в `sets` — выбирается заново. */
  setId?: string | null;
  /** Шаблоны уже созданных пинов страницы — чтобы не повторять их при дозаполнении. */
  existingStyleIds?: string[];
  /** Шаблоны ИИ-пинов этого же URL из прошлых прогонов сайта: их семьи стараемся не повторять (мягко, из пула не убираются). */
  priorStyleIds?: string[];
  /** Ниша статьи (PinRunPage.niche) — для нишевых шаблонов набора (PinSetLike.nicheStyles). */
  niche?: string;
}

export interface AiPlanInput {
  pages: AiPlanPage[];
  sets: PinSetLike[];
  /** PinStyleExclusion сайта (kind = ai): пара «тема|шаблон» не назначается. */
  exclusions: Array<{ topic: string; styleId: string }>;
  /** Сколько ИИ-пинов на URL по рецепту (mix.ai). */
  perPage: number;
  seed: number;
  /** Сколько раз каждый шаблон уже использован в прогоне (для баланса между дозаполнениями). */
  usedCounts?: Map<string, number>;
  /** «Семья» шаблона (подстили одного стиля): внутри страницы стараемся не брать два шаблона одной семьи. */
  familyOf?: (styleId: string) => string;
  /** Делить пины страницы поровну между всеми наборами (по кругу), а не брать один набор на страницу. */
  splitSets?: boolean;
  /** Доли наборов при splitSets: id набора → сколько пинов из каждых sum(весов) (3 + 1 → три пина из первого, один из второго). */
  setWeights?: Record<string, number>;
}

export interface AiPlanRow {
  pageId: string;
  styleId: string;
  setId: string;
  sortOrder: number;
}

/** Квота ИИ-пинов для страницы: пер-URL override сильнее perPage; отрицательные → 0. */
export function resolveAiQuota(page: Pick<AiPlanPage, "quota">, perPage: number): number {
  const override = Number(page.quota ?? 0);
  if (Number.isFinite(override) && override > 0) return Math.floor(override);
  return Math.max(0, Math.floor(Number(perPage) || 0));
}

/** Строит строки будущих PinRunItem (engine OPENAI) только для недостающих пинов каждой страницы. */
export function planAiPins(input: AiPlanInput): AiPlanRow[] {
  const sets = input.sets.filter((s) => s.styleIds.length > 0);
  if (!sets.length) return [];
  const rng = mulberry32(input.seed);
  const picker = new BalancedPicker(rng);
  picker.seedCounts(input.usedCounts);
  const excluded = exclusionSet(input.exclusions);
  const setById = new Map(sets.map((s) => [s.id, s] as const));
  const out: AiPlanRow[] = [];

  for (const page of input.pages) {
    if (input.splitSets && sets.length > 1) {
      // Круг наборов: без весов — по одному разу каждый, с весами — набор повторяется столько раз, каков его вес.
      const ring = input.setWeights ? sets.flatMap((s) => Array.from({ length: Math.max(0, Math.min(20, Math.floor(Number(input.setWeights![s.id] ?? 1)))) }, () => s)) : sets;
      if (!ring.length) continue;
      const existing = Math.max(0, Math.floor(page.existingAiCount || 0));
      const need = resolveAiQuota(page, input.perPage) - existing;
      if (need <= 0) continue;
      const topic = (page.topic || "").trim();
      const have = (page.existingStyleIds ?? []).filter(Boolean);
      // сдвиг по странице — при нечётной квоте лишний пин достаётся разным наборам
      const shift = Math.floor(rng() * ring.length);
      for (let i = 0; i < need; i++) {
        const set = ring[(existing + i + shift) % ring.length];
        const allowed = set.styleIds.filter((id) => !excluded.has(`${topic}|${id}`));
        // Нишевые шаблоны набора (Hair / Nails): первый пин статьи из этого набора — нишевый, как и без деления наборов.
        const nichePool = (set.nicheStyles?.[nicheKey(page.niche)] ?? []).filter((id) => !excluded.has(`${topic}|${id}`));
        const useNiche = nichePool.length > 0 && !have.some((id) => nichePool.includes(id));
        const [styleId] = picker.pick(useNiche ? nichePool : allowed.length ? allowed : set.styleIds, 1, have, input.familyOf, page.priorStyleIds);
        if (!styleId) continue;
        have.push(styleId);
        out.push({ pageId: page.id, styleId, setId: set.id, sortOrder: existing + i });
      }
      continue;
    }
    const set = (page.setId ? setById.get(page.setId) : undefined) ?? pickSetForPage(sets, page, rng);
    if (!set) continue;
    const existing = Math.max(0, Math.floor(page.existingAiCount || 0));
    const need = resolveAiQuota(page, input.perPage) - existing;
    if (need <= 0) continue;

    const topic = page.topic || "";
    const allowed = set.styleIds.filter((id) => !excluded.has(`${topic.trim()}|${id}`));
    const pool = allowed.length ? allowed : set.styleIds;
    const have = (page.existingStyleIds ?? []).filter(Boolean);
    // Нишевые шаблоны набора (владелец 11.12.2026): статье Nails / Hair при квоте от 2 пинов один пин — обязательно из
    // нишевых, остальные — из общего набора; при одном пине на URL берём общий набор (он сильнее по переходам).
    const nichePool = (set.nicheStyles?.[nicheKey(page.niche)] ?? []).filter((id) => !excluded.has(`${topic.trim()}|${id}`));
    const picked: string[] = [];
    if (nichePool.length && existing + need >= 2 && !have.some((id) => nichePool.includes(id))) {
      picked.push(...picker.pick(nichePool, 1, have, input.familyOf, page.priorStyleIds));
    }
    picked.push(...picker.pick(pool, need - picked.length, [...have, ...picked], input.familyOf, page.priorStyleIds));
    picked.forEach((styleId, i) => {
      out.push({ pageId: page.id, styleId, setId: set.id, sortOrder: existing + i });
    });
  }
  return out;
}
