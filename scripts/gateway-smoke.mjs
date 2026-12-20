// Usage: THESYS_API_KEY=... node scripts/gateway-smoke.mjs <model> <cloud|full> [family]
import { readFileSync } from "node:fs";
import { generateSystemPrompt, createParser } from "@openuidev/lang-core";

const spec = JSON.parse(readFileSync(new URL("../src/generated/spec.json", import.meta.url)));
const opts = await import("../src/lab/prompt-options.ts").catch(() => null);
const model = process.argv[2] ?? "google/gemini-4-hydrogen-free";
const mode = process.argv[3] ?? "cloud";
const family = process.argv[4] ?? "monty_hall";
const promptOptions = opts?.promptOptions;
const system =
  mode === "cloud"
    ? generateSystemPrompt({ cloud: true, library: spec, promptOptions })
    : generateSystemPrompt({ library: spec, promptOptions: { ...promptOptions, bindings: true } });
const brief =
  family === "monty_hall"
    ? `<brief>{"family":"monty_hall","claim":"Switching doors wins two thirds of the time.","question":"What changes if the host opens a door at random?","variables":{"$protocol":"\\"knowing\\" or \\"random\\", default \\"knowing\\"","$trials":"integer 1-100000, default 1000","$seed":"integer 0-999999, default 42"},"viewerQuestionsAvailable":true}</brief>`
    : `<brief>{"family":"projectile","claim":"A 45 degree launch gives the maximum range.","question":"What happens to the best angle when you launch from a height?","variables":{"$angle":"degrees 0-90, default 45","$speed":"m/s 1-100, default 20","$height":"metres 0-100, default 0"},"viewerQuestionsAvailable":false}</brief>`;
const t0 = Date.now();
const res = await fetch("https://api.thesys.dev/v1/chat/completions", {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.THESYS_API_KEY}`, "Content-Type": "application/json" },
  body: JSON.stringify({ model, stream: false, messages: [{ role: "system", content: system }, { role: "user", content: brief }] }),
});
const body = await res.json();
console.log("HTTP", res.status, "ms", Date.now() - t0);
if (!res.ok) { console.log(JSON.stringify(body).slice(0, 600)); process.exit(1); }
const text = body.choices?.[0]?.message?.content ?? "";
console.log(text);
const parsed = createParser(spec.schema, spec.root).parse(text);
console.log("root:", parsed.root?.typeName, "errors:", JSON.stringify(parsed.meta.errors).slice(0, 800), "unresolved:", parsed.meta.unresolved, "orphaned:", parsed.meta.orphaned);
