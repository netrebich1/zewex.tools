/**
 * Fashion генератор, состав статьи «q3» (27.12.2026): что хранится у статьи и как это называется. Без зависимостей — модуль
 * подключают очередь статей, выгрузка и страницы портала.
 * Статья состава «q3» помечена `data.recipe = "q3"`; её настройки — `data.q3cfg`, рабочие данные — `data.q3`:
 *  - files — «файлы» движка, как на стенде качества: план (p3-…), названия, подписи и alt фото (c3-…), готовая статья (a3-…);
 *  - linkMap — номер соседней статьи в разметке ссылок [[номер|анкор]] → id статьи-цели;
 *  - factBank — номер факта в плане → id факта в банке фактов ниши;
 *  - cover — три фото обложки-коллажа.
 * Справка темы и учёт занятого (углы, знания, виды заголовков) — общие для всех статей темы у команды: таблица FashionQ3File.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Q3Art } from "./html";

/** site — шаблон сайта (A, B, C: свой голос, структуры и блоки); year — год в заголовке и метатегах (только сильные темы); small — малая справка темы (28 знаний: тема на одну-две статьи); lead: false — верх статьи как раньше (вступление одним абзацем, «Коротко» списком сразу за ним), без выбора вида (lead.ts); meta2: false — метатеги прежним шагом (жёсткие виды заголовка), а не по таблице ключей статьи (meta2.ts).
 *  models (28.12.2026) — своя модель шага вместо боевой: ключ — шаг состава (brief, q3plan, q3check, q3cap, q3write, q3pick, q3meta,
 *  q3edit, q3vet) или "*" (все эти шаги), значение — «модель» или «модель@усилие», например "claude:claude-sonnet-5-6@medium"
 *  (без усилия — как задаёт сам шаг). У справки темы меняется только автор, проверяющая модель остаётся боевой. Нет настройки —
 *  всё как раньше. capUsd — свой потолок расхода статьи, $ (модели Claude дороже боевых), не выше 10. */
export type Q3Cfg = { site?: string; year?: boolean; small?: boolean; lead?: boolean; meta2?: boolean; models?: Record<string, string>; capUsd?: number };
export type Q3Data = { files?: Record<string, any>; linkMap?: Record<string, string>; factBank?: Record<string, string>; cover?: number[] };

export const Q3_STEPS = ["photos", "q3keys", "brief", "q3plan", "q3check", "q3cap", "q3write", "q3pick", "q3meta", "q3edit", "q3vet", "render"] as const;
export type Q3StepKey = (typeof Q3_STEPS)[number];
export type Q3OwnStep = Exclude<Q3StepKey, "photos" | "render">;
export const Q3_STEP_LABEL: Record<Q3OwnStep, string> = {
  q3keys: "Поисковые фразы темы",
  brief: "Справка темы",
  q3plan: "План статьи",
  q3check: "Проверка плана по фото",
  q3cap: "Названия, подписи и alt фото",
  q3write: "Текст",
  q3pick: "Выбор вступления",
  q3meta: "Метатеги",
  q3edit: "Вычитка",
  q3vet: "Перепроверка правок",
};

export const q3File = {
  art: (id: string) => `a3-${id}-q.json`,
  plan: (id: string) => `p3-${id}-q.json`,
  cap: (id: string) => `c3-${id}.json`,
  brief: (cfgRowId: string) => `brief-${cfgRowId}.json`,
  usage: (cfgRowId: string) => `usage-brief-${cfgRowId}-net.json`,
};

export const isQ3 = (data: { recipe?: unknown } | null | undefined): boolean => data?.recipe === "q3";

/** Готовая статья состава «q3» из данных строки FashionArticle; null — статья ещё не написана. */
export function q3ArtOf(id: string, data: { q3?: Q3Data } | null | undefined): Q3Art | null {
  const A = data?.q3?.files?.[q3File.art(id)];
  return A && Array.isArray(A.blocks) && A.blocks.length ? (A as Q3Art) : null;
}
