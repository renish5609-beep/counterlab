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
