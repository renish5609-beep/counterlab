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

export interface MonidResult<E extends Endpoint> {
  data: Output<E> | null;
  trace: ToolTrace;
}

interface Entry {
  savedAt: number;
  retrievedAt: string;
  runId?: string;
  output: unknown;
}

const memory = new Map<string, Entry>();
const inflight = new Map<string, Promise<MonidResult<Endpoint>>>();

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

/** Run one sft YouTube endpoint. Never logs or returns auth headers. */
export async function runYouTube<E extends Endpoint>(endpoint: E, videoId: string): Promise<MonidResult<E>> {
  const key = keyFor(endpoint, videoId);
  const tool = `${PROVIDER} /free/youtube/${endpoint}`;
  const cached = await readCache(key);
  if (cached) {
    const parsed = schemas[endpoint].safeParse(cached.output);
    if (parsed.success) {
      return {
        data: parsed.data as Output<E>,
        trace: { tool, status: "ok", httpStatus: 200, mode: "cached", retrievedAt: cached.retrievedAt, runId: cached.runId },
      };
    }
  }
  const existing = inflight.get(key);
  if (existing) return existing as Promise<MonidResult<E>>;
  const p = (async (): Promise<MonidResult<E>> => {
    const mode: RetrievalMode = "live";
    let response: Response;
    try {
      response = await fetch("https://api.monid.ai/v1/run", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.MONID_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ provider: PROVIDER, endpoint: `/free/youtube/${endpoint}`, input: { body: { video: videoId } } }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch {
      return { data: null, trace: { tool, status: "error", mode, note: "Monid did not respond in time." } };
    }
    const body = (await response.json().catch(() => null)) as {
      status?: string;
      runId?: string;
      output?: unknown;
      completedAt?: string;
      providerResponse?: { httpStatus?: number };
      message?: string;
      errorCode?: string;
    } | null;
    const providerStatus = body?.providerResponse?.httpStatus;
    const httpStatus = providerStatus ?? response.status;
    if (response.status === 401 || response.status === 403)
      return { data: null, trace: { tool, status: "error", httpStatus: response.status, mode, note: "Monid rejected the API key." } };
    if (response.status === 429 || providerStatus === 429)
      return { data: null, trace: { tool, status: "error", httpStatus: 429, mode, note: "Monid's free daily limit was reached." } };
    if (providerStatus === 404)
      return { data: null, trace: { tool, status: "unavailable", httpStatus: 404, mode, runId: body?.runId, retrievedAt: body?.completedAt, note: "Not available for this video." } };
    if (response.status === 402 || body?.status === "BLOCKED")
      return { data: null, trace: { tool, status: "error", httpStatus: response.status, mode, note: "Monid blocked the call (credits or budget)." } };
    const parsed = schemas[endpoint].safeParse(body?.output);
    if (!response.ok || body?.status !== "COMPLETED" || (providerStatus ?? 200) >= 400 || !parsed.success)
      return { data: null, trace: { tool, status: "error", httpStatus, mode, runId: body?.runId, note: "Monid returned no usable data." } };
    const retrievedAt = body.completedAt ?? new Date().toISOString();
    await writeCache(key, { savedAt: Date.now(), retrievedAt, runId: body.runId, output: parsed.data });
    return { data: parsed.data as Output<E>, trace: { tool, status: "ok", httpStatus: 200, mode, retrievedAt, runId: body.runId } };
  })();
  inflight.set(key, p as Promise<MonidResult<Endpoint>>);
  try {
    return await p;
  } finally {
    inflight.delete(key);
  }
}
