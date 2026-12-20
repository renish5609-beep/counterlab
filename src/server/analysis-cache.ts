import "server-only";
import { createHash } from "node:crypto";
import type { ExtractResult } from "./extract";
import { gatewayModelId } from "./gateway";

/**
 * Reuse a claim analysis for the same video + claim + model for six hours, so repeat visits skip a
 * model call. A reused analysis is labelled "cached" with its original time; it is never presented
 * as fresh. The OpenUI composition is always generated live.
 */
const TTL_MS = 6 * 60 * 60 * 1000;
const MAX = 300;
const store = new Map<string, { at: number; result: ExtractResult }>();

function key(videoId: string, claim?: string) {
  const c = (claim ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  return createHash("sha256").update(JSON.stringify([videoId, c, gatewayModelId(), 4])).digest("hex");
}

export function cachedAnalysis(videoId: string, claim?: string): ExtractResult | null {
  const hit = store.get(key(videoId, claim));
  if (!hit || Date.now() - hit.at > TTL_MS) return null;
  if (!hit.result.ok) return hit.result;
  const spec = structuredClone(hit.result.spec);
  spec.analysis = { mode: "cached", at: spec.analysis?.at ?? new Date(hit.at).toISOString(), ms: spec.analysis?.ms };
  return { ok: true, spec };
}

export function storeAnalysis(videoId: string, claim: string | undefined, result: ExtractResult) {
  store.set(key(videoId, claim), { at: Date.now(), result: structuredClone(result) });
  if (store.size > MAX) store.delete(store.keys().next().value!);
}
