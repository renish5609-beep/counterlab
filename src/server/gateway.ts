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

/** Pull Gateway's own error message out of an AI SDK error, without request details. */
export function gatewayErrorMessage(error: unknown): string {
  const e = error as { responseBody?: string; message?: string; data?: { error?: { message?: string } } };
  try {
    if (e?.data?.error?.message) return e.data.error.message;
    if (e?.responseBody) {
      const body = JSON.parse(e.responseBody);
      if (body?.error?.message) return String(body.error.message);
    }
  } catch {
    // fall through
  }
  return e?.message ? String(e.message).slice(0, 300) : "The model request failed.";
}
