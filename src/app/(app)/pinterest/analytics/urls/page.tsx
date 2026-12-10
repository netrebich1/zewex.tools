import { requireUser } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Раздел «URL» инструмента «Аналитика Pinterest»: пока данные живут во вкладках таблицы CRM (lib/projects/urltab.ts). */
export default async function PinAnalyticsUrlsPage() {
  await requireUser();
  return (
    <div>
      <PageHeader title="URL" subtitle="Страницы сайтов: что выросло, что упало, статьи по возрасту" />
      <Card>
        <p className="text-[14px]">Этот раздел ещё не перенесён в портал. Сейчас те же данные обновляются каждые 30 минут во вкладках таблицы «Pinterest CRM»: «URL», «Упали», «Выросли», «Статьи 60–90 дн», «Статьи 90+», «Возраст».</p>
      </Card>
    </div>
  );
}
