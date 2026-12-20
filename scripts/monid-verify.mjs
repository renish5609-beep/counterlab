#!/usr/bin/env node
/**
 * Look up Monid runs by id, for anyone holding the workspace's API key (for example an organizer
 * verifying the run ids CounterLab shows in its Evidence trail).
 *   MONID_API_KEY=... node scripts/monid-verify.mjs <runId> [runId...]
 * Uses GET https://api.monid.ai/v1/runs/{runId}. Prints metadata only (no output body, no key).
 */
const ids = process.argv.slice(2).filter((s) => /^[0-9A-Z]{20,32}$/.test(s));
if (!ids.length || !process.env.MONID_API_KEY) {
  console.error("Usage: MONID_API_KEY=... node scripts/monid-verify.mjs <runId> [runId...]");
  process.exit(2);
}
for (const id of ids) {
  const res = await fetch(`https://api.monid.ai/v1/runs/${id}`, { headers: { Authorization: `Bearer ${process.env.MONID_API_KEY}` } });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.log(`${id}  HTTP ${res.status}  ${r.message ?? ""}`);
    continue;
  }
  console.log(
    [id, r.provider, r.endpoint, r.status, `input=${JSON.stringify(r.input?.body ?? r.input)}`, `cost=${r.cost?.value} ${r.cost?.currency}`, `created=${r.createdAt}`, `completed=${r.completedAt}`].join("  "),
  );
}
