/**
 * Fashion генератор: данные движка, которые лежат файлами — банки ниш (примеры порад и вставок, «живые» образцы абзацев),
 * факты ниш с источниками и словарь ошибок украинского.
 * Банки и факты лежат ВНЕ папки приложения (деплой делает rsync --delete): FASHION_BANK_DIR/<ниша>/bank-*.json, facts.json.
 * Словарь ошибок маленький и живёт в репозитории: src/data/fashion/uk-errors-v1.json.
 * Файлы читаются один раз и перечитываются, когда меняется время правки файла.
 */
import fs from "node:fs";
import path from "node:path";
import glossJson from "@/data/fashion/uk-errors-v1.json";
import type { Gloss } from "./engine/core";

export const FASHION_BANK_DIR = process.env.FASHION_BANK_DIR || "/var/www/zewex_tools_usr/data/fashion-bank";

export const gloss: Gloss = glossJson as unknown as Gloss;

type BankItem = Record<string, unknown> & { id?: string; q?: number; text?: string };
const cache = new Map<string, { mtimeMs: number; data: BankItem[] }>();

function readList(niche: string, file: string): BankItem[] {
  const full = path.join(FASHION_BANK_DIR, niche, file);
  let mtimeMs = 0;
  try {
    mtimeMs = fs.statSync(full).mtimeMs;
  } catch {
    return [];
  }
  const hit = cache.get(full);
  if (hit && hit.mtimeMs === mtimeMs) return hit.data;
  const j = JSON.parse(fs.readFileSync(full, "utf8")) as BankItem[] | { items?: BankItem[] };
  const data = Array.isArray(j) ? j : (j.items ?? []);
  cache.set(full, { mtimeMs, data });
  return data;
}

/** Банк порад или вставок ниши: записи с оценкой качества от 4 (как в тесте). */
export const bankOf = (niche: string, name: string): BankItem[] => readList(niche, `bank-${name}.json`).filter((b) => (b.q ?? 4) >= 4);
export const factsOf = (niche: string): BankItem[] => readList(niche, "facts.json");
export const liveOf = (niche: string): BankItem[] => readList(niche, "bank-live.json").filter((b) => (b.q ?? 4) >= 4 && b.text);

/** Все ли файлы ниши на месте (иначе статья выйдет без порад и вставок — такую не запускаем). */
export function bankProblem(niche: string, names: string[]): string | null {
  const miss = [...names.map((n) => `bank-${n}.json`), "bank-tips.json", "bank-live.json", "facts.json"].filter((f) => !fs.existsSync(path.join(FASHION_BANK_DIR, niche, f)));
  return miss.length ? `Нет файлов банка ниши ${niche} в ${FASHION_BANK_DIR}: ${miss.join(", ")}` : null;
}

/** Словарь признаков ниши: какие значения встречаются в банках и фактах по каждому признаку (для настройки темы). */
export function nicheVocab(niche: string, keys: string[], bankNames: string[]): Record<string, string[]> {
  const out: Record<string, Set<string>> = Object.fromEntries(keys.map((k) => [k, new Set<string>()]));
  const lists = [...bankNames.map((n) => bankOf(niche, n)), bankOf(niche, "tips"), factsOf(niche)];
  for (const list of lists) {
    for (const b of list) {
      const tags = (b.tags ?? {}) as Record<string, unknown>;
      for (const k of keys) {
        const v = tags[k];
        for (const x of Array.isArray(v) ? v : v ? [v] : []) out[k].add(String(x));
      }
    }
  }
  return Object.fromEntries(Object.entries(out).map(([k, s]) => [k, [...s].sort()]));
}
