import { portalPublicKey } from "@/lib/servers/ssh";
import { installScript } from "@/lib/servers/script";

export const dynamic = "force-dynamic";

/**
 * Скрипт подключения сервера к разделу «Серверы»: `curl -fsSL https://zewex.tools/api/servers/install | bash` от root.
 * Открыт без входа: в нём только открытая часть ключа портала и скрипт замеров (только чтение).
 */
export async function GET() {
  try {
    return new Response(installScript(await portalPublicKey()), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  } catch {
    return new Response("echo 'zewex.tools: ключ портала недоступен'; exit 1\n", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
