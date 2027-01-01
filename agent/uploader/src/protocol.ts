/** Копия протокола портала (src/lib/uploader/types.ts) — ровно то, что нужно агенту. При изменении протокола править оба файла. */

export const AGENT_VERSION = "0.1.20";
export const PROTOCOL = 1;

export type StepKind = "upload_csv" | "check_history" | "analytics";
export type Step = { kind: StepKind };

export type ErrorKind = "dolphin_offline" | "dolphin_auth" | "profile_not_found" | "profile_busy" | "proxy_failed" | "browser_missing" | "not_logged_in" | "pinterest_rejected" | "rate_limited" | "upload_form_changed" | "no_file" | "network" | "stopped" | "unknown";

export type UplHumanize = {
  betweenSites: [number, number];
  afterOpen: [number, number];
  feedScrolls: [number, number];
  scrollPause: [number, number];
  beforeUpload: [number, number];
  afterUpload: [number, number];
  typeMs: [number, number];
  browseFeed: boolean;
};
export const DEFAULT_HUMANIZE: UplHumanize = {
  betweenSites: [60, 180], afterOpen: [3, 8], feedScrolls: [1, 3], scrollPause: [2, 5], beforeUpload: [2, 6], afterUpload: [5, 15], typeMs: [60, 180], browseFeed: true,
};

/** scheduled — сколько пинов в блоке «Scheduled Pins» на вкладке Created профиля (null — блок не прочитан). */
export type VerifyResult = { published: number | null; failed: number | null; processing: boolean; scheduled?: number | null; text?: string | null };

/** День аналитики аккаунта Pinterest: e — день ещё не закрыт (оценка), показы, вовлечения, клики по пину, клики на сайт, сохранения. */
export type PinStatDay = { d: string; e: boolean; im: number; en: number; pc: number; oc: number; sv: number };
/** Аналитика аккаунта за ~90 дней. ok=false — прочитать не удалось (note — почему, raw — кусок ответа для разбора). */
/** pageEnd — до какого дня страница аналитики Pinterest сама запрашивает данные; tail — сырые последние дни ответа (0.1.12+). */
export type PinStats = { ok: boolean; days: PinStatDay[]; note: string | null; url: string | null; raw?: string | null; pageEnd?: string | null; tail?: string | null };

/** Сырой кусок со страницы аналитики для разбора на портале (0.1.17+): label = «<срез>:net|dom|error». */
export type TopCapture = { label: string; url: string | null; req: string | null; body: string };

export type AgentTask = {
  id: string;
  runId: string;
  /** После аналитики снять «Top Pins» по срезам (0.1.17+, тест на отдельных аккаунтах) */
  topPins?: boolean;
  /** stats — визит только за аналитикой (0.1.8+) */
  phase: "upload" | "verify" | "stats";
  /** После заливки в этот же визит снять аналитику аккаунта (0.1.8+) */
  stats?: boolean;
  /** Перед повторной заливкой посмотреть «Scheduled Pins» и спросить портал, нужна ли она (агент 0.1.19+) */
  precheck?: boolean;
  steps: Step[];
  site: { id: string; name: string };
  profileId: string;
  profileName: string | null;
  day: string;
  fileName: string | null;
  rows: number | null;
  fileUrl: string | null;
  pinUsername: string | null;
  expectFileName: string | null;
};

export type HelloResponse = { protocol: number; agent: { id: string; name: string }; dolphinToken: string | null; humanize: UplHumanize; bulkUrl: string | null; pollSec: number; latest?: string; latestUrl?: string | null };
/** syncProfiles — в портале нажали «Обновить профили»: прислать список профилей Dolphin сейчас, не дожидаясь часа. */
export type NextResponse = { tasks: AgentTask[]; stop: string[]; wait?: number; reason?: string; latest?: string; latestUrl?: string | null; syncProfiles?: boolean };
