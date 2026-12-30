/**
 * Контракт этапа инфо-статьи (как у статей: worker/articles/stages/index.ts). Этап делает только недостающую работу
 * (идемпотентен), регулярно зовёт ctx.tick() — это продлевает lease и бросает StopRequested при «Стоп».
 * Этап НЕ меняет InfoPost.status/stage сам — это делает раннер по результату.
 */
import type { InfoPost, InfoSite, InfoStatus, SiteAccess } from "@prisma/client";
import type { InfoBrief, InfoCursor, InfoOutline, InfoRecipeSnapshot } from "@/lib/info/types";
import type { AiCtx } from "@/lib/info/ai";
import type { StageKey } from "@/lib/info/stages";
import type { WpCreds } from "@/lib/pins/wp/client";
import type { RetryKind } from "@/lib/articles/errors";

export type StageCtx = {
  post: InfoPost;
  site: InfoSite;
  access: SiteAccess | null;
  creds: () => WpCreds;
  recipe: InfoRecipeSnapshot;
  cursor: InfoCursor;
  brief: InfoBrief | null;
  outline: InfoOutline | null;
  ai: AiCtx;
  signal: AbortSignal;
  tick: (label?: string) => Promise<void>;
  log: (msg: string, extra?: unknown) => void;
  /** Сохранить изменённые cursor/brief/outline (частично). */
  save: (patch: { cursor?: InfoCursor; brief?: InfoBrief | null; outline?: InfoOutline | null; note?: string | null }) => Promise<void>;
  retries: Record<RetryKind, number>;
};

export type StageResult = {
  summary?: string;
  details?: unknown;
  /** Куда дальше: явный этап, ожидание человека или по умолчанию следующий по реестру */
  next?: StageKey | { wait: InfoStatus; note?: string };
  fatal?: string;
  retryInMs?: number;
  retryKind?: RetryKind;
  giveUp?: string;
};

export type StageHandler = (ctx: StageCtx) => Promise<StageResult>;

export class StopRequested extends Error {
  constructor() {
    super("stop requested");
    this.name = "StopRequested";
  }
}

import { research } from "./research";
import { outline } from "./outline";
import { videoStage } from "./video";
import { scenarioStage } from "./scenario";
import { photoSearch } from "./photoSearch";
import { photoFilter } from "./photoFilter";
import { photoRate } from "./photoRate";
import { photoSelect } from "./photoSelect";
import { write } from "./write";
import { aiImagesStage } from "./aiImages";
import { wrap } from "./wrap";
import { meta } from "./meta";
import { pinImages } from "./pinImages";
import { assemble } from "./assemble";
import { publish } from "./publish";

export const STAGES: Partial<Record<StageKey, StageHandler>> = {
  research,
  scenario: scenarioStage,
  video: videoStage,
  outline,
  photo_search: photoSearch,
  photo_filter: photoFilter,
  photo_rate: photoRate,
  photo_select: photoSelect,
  write,
  ai_images: aiImagesStage,
  wrap,
  meta,
  pin_images: pinImages,
  assemble,
  publish,
};
