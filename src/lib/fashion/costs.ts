/**
 * Fashion генератор: разбивка расхода статьи по группам (из журнала шагов FashionArticle.steps). Чистые функции без базы —
 * годятся и серверу, и клиентским компонентам. Статья = сумма шагов; прогон = сумма статей + разовые расходы тем.
 */
export type StepCost = { step: string; cost: number };

export const COST_GROUPS = [
  // Шаги состава «q3» (27.12.2026) разложены по тем же группам: подписи фото — к фото, справка темы — к знаниям темы.
  { key: "photos", label: "Фото (разбор и подписи)", steps: ["photos", "tags", "q3cap"] },
  { key: "plan", label: "План, ключи и заголовки", steps: ["plan", "keys", "q3keys", "q3plan", "q3check"] },
  { key: "draft", label: "Текст автора", steps: ["draft", "q3write", "q3pick"] },
  { key: "check", label: "Проверка языка, повторов и ключа", steps: ["check", "blocks", "q3edit", "q3vet"] },
  { key: "tips", label: "Порады", steps: ["tips"] },
  { key: "ins", label: "Вставки", steps: ["ins"] },
  { key: "meta", label: "Метатеги, адрес и ссылки", steps: ["meta", "links", "q3meta"] },
  // У статей без прогона (написаны до 25.12.2026) знания темы лежат в шагах первой статьи темы; у статей прогона — в разовых расходах прогона.
  { key: "know", label: "Знания темы", steps: ["know", "brief"] },
] as const;
export type CostGroupKey = (typeof COST_GROUPS)[number]["key"];
export type CostGroups = Record<CostGroupKey, number>;

const GROUP_OF = new Map<string, CostGroupKey>(COST_GROUPS.flatMap((g) => g.steps.map((s) => [s, g.key] as [string, CostGroupKey])));

export const emptyGroups = (): CostGroups => ({ photos: 0, plan: 0, draft: 0, check: 0, tips: 0, ins: 0, meta: 0, know: 0 });

export function groupCosts(steps: StepCost[]): CostGroups {
  const out = emptyGroups();
  for (const s of steps) {
    const g = GROUP_OF.get(s.step);
    if (g) out[g] += Number(s.cost) || 0;
  }
  return out;
}

export function addGroups(a: CostGroups, b: CostGroups): CostGroups {
  const out = emptyGroups();
  for (const g of COST_GROUPS) out[g.key] = a[g.key] + b[g.key];
  return out;
}

export const groupsTotal = (g: CostGroups) => COST_GROUPS.reduce((s, x) => s + g[x.key], 0);
export const usd4 = (n: number) => `$${(Number(n) || 0).toFixed(4)}`;
export const usd2 = (n: number) => `$${(Number(n) || 0).toFixed(2)}`;
