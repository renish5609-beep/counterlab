import "server-only";
import { createOpenAI } from "@ai-sdk/openai";

export const GATEWAY_URL = "https://api.thesys.dev/v1";
export const DEFAULT_MODEL = "google/gemini-4-hydrogen-free";

export function gatewayModelId() {
  const m = process.env.OPENUI_MODEL?.trim();
  return m && /^[\w.~-]+\/[\w.:~-]+$/.test(m) ? m : DEFAULT_MODEL;
}

export type ReasoningEffort = "minimal" | "low" | "medium" | "high";

/**
 * Reasoning tokens dominate latency on the free model (about 95% of output tokens by default).
 * Gateway accepts reasoning_effort minimal|low|medium|high; the SDK doesn't know this model's
 * capabilities, so the field is added to the request body here.
 */
export function gateway(effort?: ReasoningEffort) {
  const inject: typeof fetch = async (input, init) => {
    if (effort && init?.body && typeof init.body === "string") {
      try {
        const body = JSON.parse(init.body);
        if (body && typeof body === "object" && !("reasoning_effort" in body)) init = { ...init, body: JSON.stringify({ ...body, reasoning_effort: effort }) };
      } catch {
        // not JSON: send unchanged
      }
    }
    return fetch(input, init);
  };
  return createOpenAI({ baseURL: GATEWAY_URL, apiKey: process.env.THESYS_API_KEY ?? "", fetch: inject });
}

function effortFrom(v: string | undefined, fallback: ReasoningEffort): ReasoningEffort {
  return v === "minimal" || v === "low" || v === "medium" || v === "high" ? v : fallback;
}
export const ANALYSIS_EFFORT = effortFrom(process.env.ANALYSIS_REASONING_EFFORT, "low");
export const COMPOSE_EFFORT = effortFrom(process.env.COMPOSE_REASONING_EFFORT, "low");

export function gatewayConfigured() {
  return Boolean(process.env.THESYS_API_KEY);
}

/** Gateway refusal types whose message tells the operator which limit was hit and how to fix it. */
const ACTIONABLE = /^(limit_exceeded|promotion_blocked|insufficient_balance|org_blocked|org_inactive|enrollment_incomplete)$/;

/**
 * Public-safe message for a failed model call. Gateway's own message is passed through only for
 * typed billing and quota refusals (it names the limit and its reset). Anything else becomes a
 * stable message, so stack traces, URLs or provider internals never reach the browser.
 */
export function gatewayErrorMessage(error: unknown): string {
  const e = error as { name?: string; responseBody?: string; statusCode?: number; data?: { error?: { message?: string; type?: string } } };
  let err: { message?: string; type?: string } | undefined = e?.data?.error;
  try {
    if (!err && e?.responseBody) err = JSON.parse(e.responseBody)?.error;
  } catch {
    // not JSON
  }
  if (err?.type && ACTIONABLE.test(err.type) && err.message) return String(err.message).slice(0, 400);
  const status = e?.statusCode;
  if (status === 401 || status === 403 || (err?.type && /auth|api_key|permission/.test(err.type))) return "The model service rejected this app's credentials.";
  if (status === 429) return "The model service is busy right now. Try again in a minute.";
  if (e?.name === "AbortError" || e?.name === "TimeoutError") return "The model request timed out.";
  return "The model request failed. Try again.";
}
