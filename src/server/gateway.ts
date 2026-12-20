import "server-only";
import { createOpenAI } from "@ai-sdk/openai";

export const GATEWAY_URL = "https://api.thesys.dev/v1";
export const DEFAULT_MODEL = "google/gemini-4-hydrogen-free";

export function gatewayModelId() {
  const m = process.env.OPENUI_MODEL?.trim();
  return m && /^[\w.~-]+\/[\w.:~-]+$/.test(m) ? m : DEFAULT_MODEL;
}

export function gateway() {
  return createOpenAI({ baseURL: GATEWAY_URL, apiKey: process.env.THESYS_API_KEY ?? "" });
}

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
