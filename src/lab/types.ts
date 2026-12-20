import type { Family } from "./families";

export type RetrievalMode = "live" | "cached" | "offline-fixture";

export interface ToolTrace {
  /** Monid provider + endpoint, e.g. "sft /free/youtube/video". */
  tool: string;
  status: "ok" | "unavailable" | "error" | "skipped";
  httpStatus?: number;
  mode: RetrievalMode;
  retrievedAt?: string;
  runId?: string;
  note?: string;
}

export interface SourceInfo {
  videoId: string;
  url: string;
  title: string;
  channel: string;
  durationSeconds?: number;
  postedAt?: string;
  thumbnailUrl?: string | null;
  captions: "retrieved" | "unavailable";
  captionLanguage?: string;
  comments: "retrieved" | "unavailable";
  commentCount?: number;
  traces: ToolTrace[];
}

export interface ClaimEvidence {
  /** Verbatim excerpt that was found in the retrieved transcript. */
  quote: string;
  /** Start time of the caption segment containing the excerpt, if verified. */
  startMs?: number;
}

export interface ViewerQuestion {
  paraphrase: string;
  /** Link to the original comment on YouTube. */
  commentUrl: string;
}

export interface ExperimentSpec {
  family: Family;
  claim: string;
  claimOrigin: "user" | "source";
  evidence?: ClaimEvidence;
  question: string;
  viewerQuestions: ViewerQuestion[];
}

export interface LabPayload {
  source: SourceInfo;
  spec: ExperimentSpec;
}

/** Events streamed from /api/build as NDJSON. */
export type BuildEvent =
  | { type: "stage"; stage: "retrieve" | "identify" | "build"; status: "active" | "done" | "error"; detail?: string }
  | { type: "source"; source: SourceInfo }
  | { type: "spec"; spec: ExperimentSpec }
  | { type: "unsupported"; reason: string; source?: SourceInfo }
  | { type: "ui"; delta: string }
  | { type: "ui-meta"; model: string; attempt: number; mode: "live" | "offline-fixture"; note?: string }
  | { type: "error"; message: string; retryable: boolean }
  | { type: "ui-reset" }
  | { type: "done" };
