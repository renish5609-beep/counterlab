import "server-only";

const WINDOW_MS = 10 * 60 * 1000;
const LIMIT = 12;
const hits = new Map<string, number[]>();

/** Small in-memory sliding window per client, to protect the free Monid and Gateway quotas. */
export function allow(clientKey: string): boolean {
  const now = Date.now();
  const list = (hits.get(clientKey) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= LIMIT) {
    hits.set(clientKey, list);
    return false;
  }
  list.push(now);
  hits.set(clientKey, list);
  if (hits.size > 5000) hits.delete(hits.keys().next().value!);
  return true;
}

/**
 * Browsers send Origin on cross-site POSTs. Reject a request whose Origin is another site, so other
 * pages can't spend this deployment's free quotas. Requests without Origin (curl) still face the rate limit.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    return Boolean(host) && o.host === host;
  } catch {
    return false;
  }
}
