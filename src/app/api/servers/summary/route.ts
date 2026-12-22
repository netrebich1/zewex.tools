import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { serversSummary } from "@/lib/servers/summary";

export const dynamic = "force-dynamic";

/** Серверы хостинга для плашки в шапке: админ видит все, сотрудник — серверы своих команд. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  try {
    return NextResponse.json(await serversSummary(me), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
