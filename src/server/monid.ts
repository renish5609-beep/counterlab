import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { RetrievalMode, ToolTrace } from "@/lab/types";

/**
 * Monid client for the free "Simple Free Tools" (sft) YouTube endpoints.
 * Verified with POST /v1/inspect: input { body: { video } }, synchronous 200 responses,
 * price 0, shared free-tier daily limits per workspace.
 */
const PROVIDER = "sft";
const TIMEOUT_MS = 30_000;
const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 200;
const cacheDir = join(process.cwd(), ".next", "cache", "monid");

export const videoSchema = z.object({
  id: z.string(),
  url: z.string().nullish(),
  title: z.string(),
  text: z.string().nullish(),
  channel: z.object({ id: z.string().nullish(), name: z.string().nullish(), handle: z.string().nullish() }).nullish(),
  views: z.number().nullish(),
  likes: z.number().nullish(),
  comments: z.number().nullish(),
  durationSeconds: z.number().nullish(),
  postedAt: z.string().nullish(),
  thumbnailUrl: z.string().nullish(),
});
export const transcriptSchema = z.object({
  videoId: z.string(),
  language: z.string().nullish(),
  text: z.string(),
  segments: z.array(z.object({ startMs: z.number(), durationMs: z.number().nullish(), text: z.string() })),
});
export const commentsSchema = z.object({
  videoId: z.string(),
  comments: z.array(
    z.object({
      id: z.string(),
      author: z.string().nullish(),
      text: z.string(),
      likes: z.number().nullish(),
      replies: z.number().nullish(),
      postedAt: z.string().nullish(),
    }),
  ),
});

type Endpoint = "video" | "transcript" | "comments";
const schemas = { video: videoSchema, transcript: transcriptSchema, comments: commentsSchema } as const;
type Output<E extends Endpoint> = z.infer<(typeof schemas)[E]>;

/**
 * Content checks beyond the schema: the output must describe the requested video and carry real
 * content. Applied to fresh responses and to every cache read. Returns a problem, or null if usable.
 */
export function outputProblem(endpoint: Endpoint, videoId: string, data: unknown): string | null {
  const parsed = schemas[endpoint].safeParse(data);
  if (!parsed.success) return "unexpected shape";
  const d = parsed.data as Record<string, unknown>;
  const id = endpoint === "video" ? d.id : d.videoId;
  if (id !== videoId) return "output is for a different video";
  if (endpoint === "video" && !String(d.title ?? "").trim()) return "video has no title";
  if (endpoint === "transcript") {
    const t = parsed.data as z.infer<typeof transcriptSchema>;
    if (!t.text.trim()) return "transcript is empty";
    if (!t.segments.some((x) => x.text.trim())) return "transcript has no segments";
    if (t.segments.some((x) => !Number.isFinite(x.startMs) || x.startMs < 0)) return "transcript has invalid timestamps";
  }
  if (endpoint === "comments" && !(parsed.data as z.infer<typeof commentsSchema>).comments.some((c) => c.id && c.text.trim()))
    return "no comments";
  return null;
}

export interface MonidResult<E extends Endpoint> {
  data: Output<E> | null;
  trace: ToolTrace;
}

interface Entry {
  savedAt: number;
  retrievedAt: string;
  createdAt?: string;
  runId?: string;
  cost?: { value: number; currency: string };
  price?: { value: number; currency: string };
  outputSizeBytes?: number;
  providerStatus?: number;
  output: unknown;
}

const memory = new Map<string, Entry>();
const inflight = new Map<string, Promise<MonidResult<Endpoint>>>();

/** Every sft call is free; refuse to spend anything even if that ever changes. */
export const MAX_COST_USD = 0;

/**
 * Per-instance daily ceiling on live (uncached) Monid calls, well under the workspace's
 * free tier (200/day shared by the YouTube tools), so a public demo can't exhaust it.
 */
const DAILY_LIVE_LIMIT = Number(process.env.MONID_DAILY_LIVE_LIMIT) > 0 ? Number(process.env.MONID_DAILY_LIVE_LIMIT) : 120;
let budgetDay = "";
let budgetUsed = 0;
function takeBudget(): boolean {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== budgetDay) {
    budgetDay = day;
    budgetUsed = 0;
  }
  if (budgetUsed >= DAILY_LIVE_LIMIT) return false;
  budgetUsed++;
  return true;
}

export class MonidError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

function keyFor(endpoint: Endpoint, videoId: string) {
  return createHash("sha256").update(JSON.stringify([PROVIDER, endpoint, videoId])).digest("hex");
}

async function readCache(key: string): Promise<Entry | null> {
  const hit = memory.get(key);
  if (hit && Date.now() - hit.savedAt < TTL_MS) return hit;
  try {
    const disk = JSON.parse(await readFile(join(cacheDir, key + ".json"), "utf8")) as Entry;
    if (Date.now() - disk.savedAt < TTL_MS) {
      memory.set(key, disk);
      return disk;
    }
  } catch {
    // cache miss
  }
  return null;
}

async function writeCache(key: string, entry: Entry) {
  memory.set(key, entry);
  if (memory.size > MAX_ENTRIES) memory.delete(memory.keys().next().value!);
  try {
    await mkdir(cacheDir, { recursive: true });
    const tmp = join(cacheDir, `${key}.${randomUUID()}`);
    await writeFile(tmp, JSON.stringify(entry));
    await rename(tmp, join(cacheDir, key + ".json"));
  } catch {
    // read-only filesystem (serverless): memory cache only
  }
}

export function monidConfigured() {
  return Boolean(process.env.MONID_API_KEY);
}

const money = z.object({ value: z.number(), currency: z.string() });
const runBody = z
  .object({
    status: z.string().optional(),
    runId: z.string().optional(),
    output: z.unknown().optional(),
    createdAt: z.string().optional(),
    completedAt: z.string().optional(),
    outputSizeBytes: z.number().optional(),
    cost: money.optional().catch(undefined),
    price: z.object({ amount: money.optional() }).optional().catch(undefined),
    providerResponse: z.object({ httpStatus: z.number().optional() }).optional().catch(undefined),
    errorCode: z.string().optional(),
    message: z.string().optional(),
  })
  .passthrough();

function runMs(createdAt?: string, completedAt?: string) {
  if (!createdAt || !completedAt) return undefined;
  const d = Date.parse(completedAt) - Date.parse(createdAt);
  return Number.isFinite(d) && d >= 0 ? d : undefined;
}

/** Run one sft YouTube endpoint. Never logs or returns auth headers. */
export async function runYouTube<E extends Endpoint>(endpoint: E, videoId: string): Promise<MonidResult<E>> {
  const key = keyFor(endpoint, videoId);
  const path = `/free/youtube/${endpoint}`;
  const base = { tool: `${PROVIDER} ${path}`, provider: PROVIDER, endpoint: path, maxCost: MAX_COST_USD };
  const cached = await readCache(key);
  if (cached) {
    const parsed = schemas[endpoint].safeParse(cached.output);
    if (parsed.success && !outputProblem(endpoint, videoId, cached.output)) {
      return {
        data: parsed.data as Output<E>,
        trace: {
          ...base,
          status: "ok",
          httpStatus: cached.providerStatus,
          mode: "cached",
          retrievedAt: cached.retrievedAt,
          createdAt: cached.createdAt,
          runMs: runMs(cached.createdAt, cached.retrievedAt),
          latencyMs: 0,
          runId: cached.runId,
          cost: cached.cost,
          price: cached.price,
          outputSizeBytes: cached.outputSizeBytes,
          servedAt: new Date().toISOString(),
          note: "Served from this server's cache of an earlier live Monid run; no new Monid call was made.",
        },
      };
    }
  }
  const existing = inflight.get(key);
  if (existing) return existing as Promise<MonidResult<E>>;
  const p = (async (): Promise<MonidResult<E>> => {
    const mode: RetrievalMode = "live";
    if (!takeBudget()) {
      return { data: null, trace: { ...base, status: "error", httpStatus: 429, mode, note: "CounterLab's daily Monid budget for this server is used up. Try a sample video (cached) or come back tomorrow." } };
    }
    const t0 = Date.now();
    let response: Response;
    try {
      response = await fetch("https://api.monid.ai/v1/run", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.MONID_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ provider: PROVIDER, endpoint: path, input: { body: { video: videoId } }, maxCost: MAX_COST_USD }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch {
      return { data: null, trace: { ...base, status: "error", mode, latencyMs: Date.now() - t0, note: "Monid did not respond in time." } };
    }
    const latencyMs = Date.now() - t0;
    const parsedBody = runBody.safeParse(await response.json().catch(() => null));
    const body = parsedBody.success ? parsedBody.data : null;
    const providerStatus = body?.providerResponse?.httpStatus;
    const httpStatus = providerStatus ?? response.status;
    const meta = {
      ...base,
      mode,
      latencyMs,
      runId: body?.runId,
      createdAt: body?.createdAt,
      retrievedAt: body?.completedAt,
      runMs: runMs(body?.createdAt, body?.completedAt),
      cost: body?.cost,
      price: body?.price?.amount,
      outputSizeBytes: body?.outputSizeBytes,
    };
    if (response.status === 401 || response.status === 403)
      return { data: null, trace: { ...meta, status: "error", httpStatus: response.status, note: "Monid rejected the API key." } };
    if (response.status === 429 || providerStatus === 429)
      return { data: null, trace: { ...meta, status: "error", httpStatus: 429, note: "Monid's free-tier limit was reached." } };
    if (providerStatus === 404 || response.status === 404)
      return { data: null, trace: { ...meta, status: "unavailable", httpStatus: 404, note: "Not available for this video." } };
    if (response.status === 402 || body?.status === "BLOCKED" || body?.errorCode === "MAX_COST_EXCEEDED")
      return { data: null, trace: { ...meta, status: "error", httpStatus: response.status, note: "Monid blocked the call: it would have cost money, and CounterLab caps spend at $0." } };
    const parsed = schemas[endpoint].safeParse(body?.output);
    if (!response.ok || body?.status !== "COMPLETED" || (providerStatus !== undefined && providerStatus >= 400) || !parsed.success)
      return { data: null, trace: { ...meta, status: "error", httpStatus, note: "Monid returned no usable data." } };
    const problem = outputProblem(endpoint, videoId, parsed.data);
    if (problem === "no comments" || problem === "transcript is empty" || problem === "transcript has no segments")
      return { data: null, trace: { ...meta, status: "unavailable", httpStatus: providerStatus, note: "Monid ran, but returned nothing for this video." } };
    if (problem) return { data: null, trace: { ...meta, status: "error", httpStatus: providerStatus, note: `Monid's response was rejected: ${problem}.` } };
    const retrievedAt = body.completedAt ?? new Date().toISOString();
    await writeCache(key, {
      savedAt: Date.now(),
      retrievedAt,
      createdAt: body.createdAt,
      runId: body.runId,
      cost: body.cost,
      price: body.price?.amount,
      outputSizeBytes: body.outputSizeBytes,
      providerStatus,
      output: parsed.data,
    });
    // Only the provider status Monid reported; never an assumed 200.
    return { data: parsed.data as Output<E>, trace: { ...meta, status: "ok", httpStatus: providerStatus, retrievedAt } };
  })();
  inflight.set(key, p as Promise<MonidResult<Endpoint>>);
  try {
    return await p;
  } finally {
    inflight.delete(key);
  }
}
