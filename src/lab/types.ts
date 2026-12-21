import type { Family } from "./families";

export type RetrievalMode = "live" | "cached" | "recorded" | "offline-fixture";

export interface ToolTrace {
  /** Monid provider + endpoint, e.g. "sft /free/youtube/video". */
  tool: string;
  provider: string;
  endpoint: string;
  status: "ok" | "unavailable" | "error" | "skipped";
  httpStatus?: number;
  mode: RetrievalMode;
  /** When Monid completed the run (completedAt), as Monid reported it. */
  retrievedAt?: string;
  /** When Monid created the run (createdAt). */
  createdAt?: string;
  /** Monid's own run duration, completedAt - createdAt, in ms. */
  runMs?: number;
  /** Round trip measured by CounterLab for this request (0 for a cache hit). */
  latencyMs?: number;
  runId?: string;
  /** Actual cost Monid reported for the run. */
  cost?: { value: number; currency: string };
  /** Listed price for the endpoint, per call. */
  price?: { value: number; currency: string };
  /** Per-call spend cap CounterLab sent (maxCost). */
  maxCost?: number;
  outputSizeBytes?: number;
  /** For a cache hit: when this server served it from cache. */
  servedAt?: string;
  note?: string;
}

/** Where an assumption comes from, shown next to it. */
export interface AssumptionSource {
  id: string;
  /** "source": a verified transcript excerpt states it; "default": the model's standard assumption, not stated in the source. */
  origin: "source" | "default";
  quote?: string;
  startMs?: number;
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
  claimOrigin: "user" | "source" | "standard";
  evidence?: ClaimEvidence;
  question: string;
  /** What the claim is mainly about (a key of FOCI[family]). */
  focus: string;
  viewerQuestions: ViewerQuestion[];
  /** Per-assumption provenance, verified against the retrieved transcript. */
  assumptionSources: AssumptionSource[];
  /** "live" when the model analysed the source in this request; "cached" when this server reused an earlier analysis. */
  analysis?: { mode: "live" | "cached"; at: string; ms?: number };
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
  | { type: "timing"; stage: "retrieve" | "identify" | "build"; ms: number }
  | { type: "final"; program: string; mode: "live" | "offline-fixture" }
  | { type: "done"; totalMs?: number };
