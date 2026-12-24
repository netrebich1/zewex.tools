"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const BASE = "/pinterest/analytics";
/** crm — только главным админам (там деньги): «Сегодня» и «Сайты». */
const ITEMS: { href: string; label: string; exact?: boolean; crm?: boolean; also?: string }[] = [
  { href: BASE, label: "Сегодня", exact: true, crm: true },
  { href: `${BASE}/sites`, label: "Сайты", crm: true },
  { href: `${BASE}/tasks`, label: "Задачи", crm: true },
  { href: `${BASE}/finance`, label: "PinFin", crm: true },
  { href: `${BASE}/tests`, label: "Тесты", crm: true },
  { href: `${BASE}/connect`, label: "Подключения", crm: true },
  { href: `${BASE}/urls`, label: "Страницы" },
  { href: `${BASE}/pins`, label: "Пины", also: `${BASE}/result` },
];
const PINS = [
  { href: `${BASE}/pins`, label: "Шаблоны пинов" },
  { href: `${BASE}/result`, label: "Какие шаблоны работают" },
];

/** Меню «CRM Pinterest» (пилюли под шапкой). Разделов мало нарочно: Трафик / Доход / Заливка — это виды внутри «Сайтов», а не вкладки. */
export function PinAnalyticsNav({ crm, tasks = 0 }: { crm: boolean; tasks?: number }) {
  const pathname = usePathname();
  const on = (it: { href: string; exact?: boolean; also?: string }) => (it.exact ? pathname === it.href : pathname.startsWith(it.href) || (!!it.also && pathname.startsWith(it.also)));
  const inPins = pathname.startsWith(`${BASE}/pins`) || pathname.startsWith(`${BASE}/result`);
  return (
    <div className="mb-5">
      <div className="-mx-4 flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-line px-4 pb-3 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        <span className="hidden sm:inline text-[13px] font-semibold text-muted mr-2">Пин-аналитика</span>
        {ITEMS.filter((it) => crm || !it.crm).map((it) => (
          <Link key={it.href} href={it.href} className={`tab shrink-0 whitespace-nowrap ${on(it) ? "active" : ""}`}>{it.label}{it.label === "Задачи" && tasks > 0 ? <span className="opacity-60">{tasks}</span> : null}</Link>
        ))}
      </div>
      {inPins && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {PINS.map((it) => <Link key={it.href} href={it.href} className={`tab !py-1 !text-[13.5px] ${pathname.startsWith(it.href) ? "active" : ""}`}>{it.label}</Link>)}
        </div>
      )}
    </div>
  );
}
