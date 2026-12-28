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
 *  всё как раньше. capUsd — свой потолок расхода статьи, $ (модели Claude дороже боевых), не выше 10.
 *  preset (28.12.2026) — готовый состав-смесь по имени (Q3_PRESETS): его модели шагов, потолок и пакетный режим; свои models
 *  и capUsd статьи сильнее состава. batch — пакетный режим Claude для шагов на моделях «claude:…»: вдвое дешевле, ответ позже
 *  (ai.ts: callJson); нет поля — как задано составом, без состава выключен. */
export type Q3Cfg = { site?: string; year?: boolean; small?: boolean; lead?: boolean; meta2?: boolean; models?: Record<string, string>; capUsd?: number; preset?: string; batch?: boolean; /** режим моделей запуска (Q3_MODES), по которому статье назначена схема preset */ mode?: string; /** формат статьи, заданный запуском (Q3_FORMATS); без него формат выбирается из набора шаблона сайта */ tpl?: string };

/** Форматы статей (структуры движка). Новые (29.12.2026) — ea, tp, oc, wh: включаются только настройкой статьи q3cfg.tpl. */
export const Q3_FORMATS: Record<string, string> = { ch: "Главы", fl: "Список", pr: "Пары", gd: "Разбор", ea: "Каждое фото — H2", tp: "Топ редакции", oc: "По случаю", wh: "Кому подойдёт" };

/**
 * Готовые составы-смеси (28.12.2026, тест моделей Claude на vshafi.com.ua): Claude пишет только там, где он заметно сильнее
 * боевых моделей, — текст статьи и справку темы; план, проверка, подписи, вступление, метатеги и вычитка остаются на боевых
 * моделях (на Claude эти шаги стоили 35–106 центов на статью против 2,6 цента и текст лучше не делали).
 *  mix-sonnet — текст и справка: Claude Sonnet 5.6;  mix-opus — текст: Claude Opus 5.6, справка: Claude Sonnet 5.6.
 * Усилие — лёгкое (low), как в тесте. Оба состава идут пакетным режимом Claude (вдвое дешевле, ответ позже).
 */
export const Q3_PRESETS: Record<string, { label: string; models: Record<string, string>; capUsd: number; batch: boolean }> = {
  // Режим «GPT»: текст и служебные шаги — боевые модели; справку темы пишет Claude Sonnet пакетом (4,4 цента вместо 8,7 через
  // OpenRouter): слово владельца 28.12.2026 «всё, что обращается к Claude, — пакетами». Своего потолка расхода нет (общий).
  gpt: { label: "GPT: текст пишет GPT, справку темы — Claude Sonnet 5.6 пакетом, остальные шаги — боевые модели", models: { brief: "claude:claude-sonnet-5-6@low" }, capUsd: 0, batch: true },
  "mix-sonnet": { label: "Смесь Sonnet: текст и справку темы пишет Claude Sonnet 5.6, остальные шаги — боевые модели", models: { brief: "claude:claude-sonnet-5-6@low", q3write: "claude:claude-sonnet-5-6@low" }, capUsd: 0.6, batch: true },
  "mix-opus": { label: "Смесь Opus: текст пишет Claude Opus 5.6, справку темы — Claude Sonnet 5.6, остальные шаги — боевые модели", models: { brief: "claude:claude-sonnet-5-6@low", q3write: "claude:claude-opus-5-6@low" }, capUsd: 1, batch: true },
};

/**
 * Режимы моделей (28.12.2026, слово владельца): режим выбирается на запуск сайта, по нему каждой статье назначается схема —
 * состав из Q3_PRESETS. Схема статьи хранится в её настройке (q3cfg.preset) и в столбце FashionArticle.scheme: по нему видно,
 * какой моделью написана каждая статья, и считается цена по схемам. Все вызовы Claude идут пакетным режимом.
 *  price — замер 28.12.2026 на vshafi.com.ua, центов за статью всё включено (по 3 статьи, одна статья на тему); cash — из них
 *  деньгами через OpenRouter, остальное списывается с кредитов Claude. У «GPT» цена — расчёт (справка переведена на пакет).
 */
export const Q3_SCHEMES = ["gpt", "mix-sonnet", "mix-opus"] as const;
export type Q3Scheme = (typeof Q3_SCHEMES)[number];
export const Q3_SCHEME_LABEL: Record<string, string> = { gpt: "GPT", "mix-sonnet": "Sonnet", "mix-opus": "Opus", test: "тест моделей", old: "прежний состав" };
export const Q3_SCHEME_INFO: Record<Q3Scheme, { text: string; brief: string; price: number; cash: number; measured: boolean }> = {
  gpt: { text: "GPT (Terra)", brief: "Claude Sonnet 5.6, пакетом", price: 9.1, cash: 4.7, measured: false },
  "mix-sonnet": { text: "Claude Sonnet 5.6, пакетом", brief: "Claude Sonnet 5.6, пакетом", price: 16.5, cash: 3.1, measured: true },
  "mix-opus": { text: "Claude Opus 5.6, пакетом", brief: "Claude Sonnet 5.6, пакетом", price: 21.9, cash: 3.3, measured: true },
};
/** Сильная тема для режима «сильные — Opus»: частота ключа в месяц от этого числа. */
export const Q3_STRONG_VOLUME = 1000;
export const Q3_MODES = ["gpt", "mix-sonnet", "mix-opus", "mix-random", "mix-strong"] as const;
export type Q3Mode = (typeof Q3_MODES)[number];
export const Q3_MODE_LABEL: Record<Q3Mode, string> = {
  gpt: "Всё GPT",
  "mix-sonnet": "Смесь Sonnet",
  "mix-opus": "Смесь Opus",
  "mix-random": "Микс случайно",
  "mix-strong": "Сильные — Opus, остальные — Sonnet",
};
export const Q3_MODE_HELP: Record<Q3Mode, string> = {
  gpt: "Текст каждой статьи пишет GPT. Самый дешёвый режим; в слепой оценке текст GPT — на последнем месте.",
  "mix-sonnet": "Текст каждой статьи пишет Claude Sonnet.",
  "mix-opus": "Текст каждой статьи пишет Claude Opus: лучший текст в слепой оценке, самый дорогой режим.",
  "mix-random": "Каждой статье случайно достаётся Sonnet или Opus, примерно поровну. Выбор закреплён за статьёй и записан.",
  "mix-strong": `Темы с частотой от ${Q3_STRONG_VOLUME} запросов в месяц пишет Opus, остальные — Sonnet.`,
};
export const isQ3Mode = (v: unknown): v is Q3Mode => typeof v === "string" && (Q3_MODES as readonly string[]).includes(v);
const modeHash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
/** Схема статьи по режиму запуска: seed — что-то постоянное у статьи (сайт и ключ), volume — частота ключа темы. */
export function q3SchemeFor(mode: Q3Mode, p: { seed: string; volume: number }): Q3Scheme {
  if (mode === "mix-random") return modeHash(`mode|${p.seed}`) % 2 ? "mix-opus" : "mix-sonnet";
  if (mode === "mix-strong") return p.volume >= Q3_STRONG_VOLUME ? "mix-opus" : "mix-sonnet";
  return mode;
}
/** Какой схемой написана статья, по её данным: состав q3 без смеси — GPT; свои модели шагов — тест; прежний состав — old. */
export function q3SchemeOf(data: { recipe?: unknown; q3cfg?: Q3Cfg | null } | null | undefined): string {
  if (!isQ3(data)) return "old";
  const c = data?.q3cfg;
  if (c?.models && typeof c.models === "object") return "test";
  return c?.preset && Q3_PRESETS[c.preset] ? c.preset : "gpt";
}

const presetOf = (cfg: Q3Cfg | null | undefined) => (cfg?.preset ? Q3_PRESETS[cfg.preset] ?? null : null);
/** Свои модели шагов статьи: из её настройки, иначе из состава. */
export const q3ModelsOf = (cfg: Q3Cfg | null | undefined): Record<string, string> | null => (cfg?.models && typeof cfg.models === "object" ? cfg.models : presetOf(cfg)?.models ?? null);
/** Свой потолок расхода статьи, $: из её настройки, иначе из состава; null — общий потолок. */
export const q3CapOf = (cfg: Q3Cfg | null | undefined): number | null => (typeof cfg?.capUsd === "number" && cfg.capUsd > 0 ? cfg.capUsd : presetOf(cfg)?.capUsd ?? null);
/** Идут ли шаги статьи на моделях Claude пакетным режимом. */
export const q3BatchOf = (cfg: Q3Cfg | null | undefined): boolean => (typeof cfg?.batch === "boolean" ? cfg.batch : !!presetOf(cfg)?.batch);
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
