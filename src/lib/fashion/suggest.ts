/**
 * Fashion генератор: сырые подсказки Google по украинскому ключу темы (перенос тестового suggest27.py).
 * На каждый из вариантов запроса: сам запрос, запрос с пробелом и запрос + буква алфавита; считаем, сколько раз встретилась подсказка.
 * Наружу уходит только текст запроса (ключ темы): ни названий сайтов, ни данных владельца в запросе нет.
 */
import type { KeysRaw } from "./engine/core";
import { langOf } from "./lang";

const PAUSE_MS = 250;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function suggest(q: string, hl: string, gl: string): Promise<string[]> {
  const u = `https://suggestqueries.google.com/complete/search?client=firefox&hl=${hl}&gl=${gl}&ie=utf-8&oe=utf-8&q=${encodeURIComponent(q)}`;
  for (let t = 0; t < 3; t++) {
    try {
      const res = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = JSON.parse(new TextDecoder("utf-8").decode(await res.arrayBuffer())) as unknown[];
      return Array.isArray(j?.[1]) ? (j[1] as unknown[]).map(String) : [];
    } catch {
      await sleep(2000 + t * 3000);
    }
  }
  return [];
}

/** lang — язык статьи (по умолчанию украинский): язык и страна подсказок и алфавит перебора берутся из списка языков (lang.ts). */
export async function collectSuggestions(seeds: string[], lang = "uk"): Promise<KeysRaw> {
  const sg = langOf(lang).suggest; const ABC = [...sg.abc];
  const list = seeds.map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 4);
  const cnt = new Map<string, number>();
  for (const s of list) {
    for (const q of [s, `${s} `, ...ABC.map((c) => `${s} ${c}`)]) {
      for (const x0 of await suggest(q, sg.hl, sg.gl)) {
        const x = x0.trim().toLowerCase().replace(/\s+/g, " ");
        if (x) cnt.set(x, (cnt.get(x) ?? 0) + 1);
      }
      await sleep(PAUSE_MS);
    }
  }
  const tails = [...cnt.entries()].map(([q, n]) => ({ q, n })).sort((a, b) => b.n - a.n);
  return { key: list[0] ?? "", seeds: list, tails };
}
