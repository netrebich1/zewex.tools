import { redirect } from "next/navigation";

/** С 29.12.2026 инструмент — «DeepL Keys». Список прогонов прежнего DeepL Articler переехал на /discovery/deepl/runs. */
export default function DeeplIndexPage() {
  redirect("/discovery/deepl/keys");
}
