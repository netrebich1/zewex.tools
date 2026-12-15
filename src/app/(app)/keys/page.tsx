import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canCreateKey, keyWhere } from "@/lib/permissions";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { fmtDate, fmtMoney, monthStart } from "@/lib/utils";
import { keyRemaining, manualBalanceProvider, manualBalances } from "@/lib/balances";
import { Icon } from "@/components/Icons";

export const dynamic = "force-dynamic";

export default async function KeysPage() {
  const me = await requireUser();
  const where = keyWhere(me);
  if (!where) redirect("/?denied=1");
  const keys = await prisma.apiKey.findMany({
    where,
    orderBy: [{ provider: { order: "asc" } }, { label: "asc" }],
    include: { provider: true, owner: { select: { name: true } }, team: { select: { name: true } }, _count: { select: { bindings: true } } },
  });
  const spend = await prisma.usageLog.groupBy({ by: ["apiKeyId"], _sum: { costUsd: true }, where: { createdAt: { gte: monthStart() }, apiKeyId: { in: keys.map((k) => k.id) } } });
  const spendMap = new Map(spend.map((s) => [s.apiKeyId, s._sum.costUsd ?? 0]));
  const balances = await manualBalances(keys);
  // Остатки ключей с балансом по API (OpenRouter, laozhang, DataForSEO, Proxyline) — кэш 5 минут, как у плашки в шапке.
  const live = new Map(await Promise.all(keys.filter((k) => k.status === "ACTIVE" && !manualBalanceProvider(k.provider)).map(async (k) => [k.id, await keyRemaining(k).catch(() => null)] as const)));
  const remainingOf = (id: string) => balances.get(id)?.remaining ?? live.get(id) ?? null;
  // Сводка «Балансы по командам»: строка — команда (или общие/личные), колонка — провайдер, в ячейке сумма остатков её активных ключей.
  // laozhang: один счёт на все ключи провайдера — в строке команды не повторяем.
  const dashProviders = [...new Map(keys.filter((k) => k.status === "ACTIVE" && remainingOf(k.id) != null).map((k) => [k.provider.id, k.provider])).values()].sort((a, b) => a.order - b.order);
  const rowName = (k: (typeof keys)[number]) => (k.team ? k.team.name : k.owner ? `личные · ${k.owner.name}` : "общие");
  const dash = new Map<string, Map<string, number>>();
  const seenAccount = new Set<string>();
  for (const k of keys) {
    const v = k.status === "ACTIVE" ? remainingOf(k.id) : null;
    if (v == null) continue;
    const acc = k.provider.slug === "laozhang" ? `${rowName(k)}|${k.provider.id}` : k.id;
    if (seenAccount.has(acc)) continue;
    seenAccount.add(acc);
    const row = dash.get(rowName(k)) ?? new Map<string, number>();
    row.set(k.provider.id, (row.get(k.provider.id) ?? 0) + v);
    dash.set(rowName(k), row);
  }
  const dashRows = [...dash.entries()].sort((a, b) => Number(a[0].startsWith("личные") || a[0] === "общие") - Number(b[0].startsWith("личные") || b[0] === "общие") || a[0].localeCompare(b[0]));
  const tone = (v: number) => (v < 5 ? "text-danger font-medium" : v < 20 ? "text-warn font-medium" : "");
  const byProvider = new Map<string, typeof keys>();
  for (const k of keys) byProvider.set(k.provider.name, [...(byProvider.get(k.provider.name) ?? []), k]);
  const addBtn = canCreateKey(me) ? <Link href="/keys/new" className="btn-brand"><Icon.plus width={16} height={16} /> Добавить ключ</Link> : undefined;

  return (
    <>
      <PageHeader title="Ключи" subtitle="Ключ бывает личным, командным или общим. На него ссылаются правила: один ключ можно подключить к нескольким сервисам и командам." actions={addBtn} />
      {keys.length === 0 ? (
        <Empty title="Ключей пока нет" hint={addBtn ? "Добавьте первый ключ, затем подключите его к сервисам и командам." : "Ключи, доступные вам, появятся здесь."} action={addBtn} />
      ) : (
        <div className="space-y-4">
          {dashRows.length > 0 && (
            <Card title="Балансы по командам" description="Сколько денег на ключах у каждой команды, по провайдерам. Proxyline — в валюте счёта Proxyline (прокси профилей Dolphin для заливки). Цифры обновляются раз в 5 минут.">
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Команда</th>{dashProviders.map((p) => <th key={p.id} className="text-right">{p.name}</th>)}</tr></thead>
                  <tbody>{dashRows.map(([name, row]) => (
                    <tr key={name}><td className="font-medium">{name}</td>{dashProviders.map((p) => { const v = row.get(p.id); return <td key={p.id} className={`text-right tabular-nums ${v != null ? tone(v) : ""}`}>{v != null ? fmtMoney(v) : <span className="text-muted">—</span>}</td>; })}</tr>
                  ))}</tbody>
                </table>
              </div>
            </Card>
          )}
          {[...byProvider.entries()].map(([providerName, list]) => (
            <Card key={providerName} title={providerName}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Название</th><th className="col-sm">Ключ</th><th>Чей</th><th className="col-sm">Статус</th><th className="col-sm">Проверка</th><th>Расход за месяц</th><th title="Остаток на счёте провайдера; у OpenAI и подобных — вписанная сумма минус расход через портал">Остаток</th><th className="col-sm">Правил</th></tr></thead>
                  <tbody>
                    {list.map((k) => {
                      const spent = spendMap.get(k.id) ?? 0;
                      const over = k.monthlyLimitUsd != null && spent >= k.monthlyLimitUsd;
                      const left = remainingOf(k.id);
                      return (
                        <tr key={k.id}>
                          <td>
                            <Link href={`/keys/${k.id}`} className="font-medium hover:underline">{k.label}</Link>
                            {/* На телефоне вместо колонок «Ключ», «Статус», «Проверка» — строкой под названием. */}
                            <div className="font-mono text-[11.5px] text-muted sm:hidden">{k.secretHint}</div>
                            {k.status !== "ACTIVE" && <div className="mt-1 sm:hidden"><Badge tone="danger">выключен</Badge></div>}
                            {k.lastCheckOk === false && <div className="help text-danger sm:hidden">✕ проверка: {k.lastCheckNote ?? "ошибка"}</div>}
                          </td>
                          <td className="col-sm font-mono text-[12px] text-muted">{k.secretHint}</td>
                          <td>{k.owner ? <Badge tone="brand">личный · {k.owner.name}</Badge> : k.team ? <Badge tone="ink">команда · {k.team.name}</Badge> : <Badge>общий</Badge>}</td>
                          <td className="col-sm">{k.status === "ACTIVE" ? <Badge tone="ok">активен</Badge> : <Badge tone="danger">выключен</Badge>}</td>
                          <td className="col-sm">{k.lastCheckOk == null ? <span className="text-muted">—</span> : k.lastCheckOk ? <span className="text-ok" title={k.lastCheckNote ?? ""}>✓ {fmtDate(k.lastCheckedAt)}</span> : <span className="text-danger" title={k.lastCheckNote ?? ""}>✕ ошибка</span>}</td>
                          <td className={over ? "text-danger font-medium" : ""}>{fmtMoney(spent)}{k.monthlyLimitUsd != null ? <span className="text-muted"> / {fmtMoney(k.monthlyLimitUsd)}</span> : null}</td>
                          <td className="tabular-nums">{left == null ? <span className="text-muted">—</span> : <span className={tone(left)}>{fmtMoney(left)}</span>}</td>
                          <td className="col-sm">{k._count.bindings}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
