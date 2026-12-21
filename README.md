# CounterLab

**Turn a claim into an experiment, not a chat answer.**

Paste a public educational YouTube video. CounterLab retrieves the video's metadata, captions and top comments through **Monid**, pins down the testable claim and the assumptions underneath it, and **OpenUI** generates an interactive experiment workspace for that claim. Change an assumption and the result is recomputed instantly in your browser by validated, deterministic code. No model call happens when you move a control, and the model never writes a number.

**Live demo:** https://counterlab-psi.vercel.app

Built for the [Burn the Chat](https://www.burnthechat.com/) buildathon (Application track, Best Use of Monid).

| Supported lab | Claim | Assumption you change | What you see |
| --- | --- | --- | --- |
| Monty Hall host protocol | Switching wins 2/3, staying 1/3 | The host knows where the car is → the host opens an unpicked door at random | The six equally likely cases: the guessing host voids the two cases that were switch wins, so **4 of 6** becomes **2 of 4** (2/3 → 1/2). The seeded simulation agrees, with excluded games counted |
| Ideal projectile range | 45° maximises range | Equal launch and landing height → launch from height *h* | The best angle drops below 45° to arctan(v / √(v² + 2gh)) |

Any other source gets an honest "not supported" message. CounterLab doesn't try to model every topic.

## How it works

```
YouTube URL ─▶ strict URL check, same-origin + rate limit
             ─▶ Monid POST /v1/run (sft /free/youtube/video, /transcript, /comments), maxCost 0
                  provenance kept per call: runId, createdAt, completedAt, cost, price, HTTP, live/cached
             ─▶ claim analysis (model via OpenUI Gateway, JSON, schema-validated, reasoning_effort low)
                  • family must be monty_hall | projectile | unsupported; family terms must appear in the source
                  • family terms must appear in the retrieved source itself (a typed claim can't make an
                    unrelated video relevant)
                  • claim quote must match the captions token for token, keeping operators and whole numbers
                    ("> 45" ≠ "< 45", "4" ≠ "45"); the caption text itself is shown, not the model's wording
                  • if the model names no claim, the textbook statement is used and labelled "standard
                    statement · not quoted from the video"
                  • each model assumption is matched to a verbatim caption excerpt + timestamp, or marked
                    "standard model assumption, not stated in the video"
                  • focus: what the claim is about (e.g. host knowledge / long run / single game)
             ─▶ UI generation (OpenUI Gateway, streamed OpenUI Lang)
                  • brief = family, claim, question, focus, $variables, which assumptions the video states
                  • program validated on the parsed tree reachable from root: no parse errors or unresolved
                    refs, every family visual bound to the exact $variables in order (no constants), a control
                    per variable within the kernel's range, in-range defaults and presets, a full @Reset, and
                    SourceCard, ClaimCard, Assumptions and Limits present
                  • 2 live attempts, then a clearly labelled stored layout
                  • the server sends the validated program in a final event; the browser shows a lab as
                    finished only after it. A stream that stops early is discarded, never shown as done
             ─▶ <Renderer> in the browser; controls bound to $variables; kernels recompute every number
```

### Where Monid does real work
- `src/server/monid.ts` calls `POST https://api.monid.ai/v1/run` for three free **Simple Free Tools** endpoints, with the input shape `{ body: { video } }` re-checked against `POST /v1/inspect` on 2026-12-20, and `maxCost: 0` so a call can never be billed.
  - `/free/youtube/video`: title, channel, duration, thumbnail.
  - `/free/youtube/transcript`: timed caption segments. Used to verify the claim quote, to find **which model assumptions the video itself states** (with clickable timestamps), and to tell the generator which assumption is source-stated. The generator uses that to frame the lab ("the video states the host knows…").
  - `/free/youtube/comments`: up to 20 top comments, paraphrased into "what viewers asked" and linked to the originals.
- Each lab has an **Evidence trail** listing every call: endpoint, result and HTTP status, live or cached, CounterLab's round trip and Monid's own run time, `runId`, Monid's `completedAt`, actual `cost`, listed `price`, and the `maxCost` cap. A cached row is labelled as cached and repeats the original run's id and time; it is never shown as a new call.
- Anyone with the workspace key can confirm the run ids: `MONID_API_KEY=… node scripts/monid-verify.mjs <runId…>` (uses `GET /v1/runs/{id}`).
- Cost controls: free endpoints, `maxCost: 0`, 6-hour cache (memory + `.next/cache`), in-flight dedupe, and a per-instance daily ceiling on live calls (`MONID_DAILY_LIVE_LIMIT`, default 120) below the free tier.

### Where OpenUI does real work
- `src/lab/library.tsx` defines 24 components with `defineComponent`/`createLibrary`. Controls use `reactive()` + `useStateField`, so the model binds them to `$variables`. `CaseGrid` reads and writes `$protocol` itself, so flipping the host there also updates every other bound component.
- `npm run generate` runs `openui generate` to produce `src/generated/spec.json`, passed to `generateSystemPrompt({ cloud: true, library, promptOptions })`.
- `src/server/compose.ts` streams the program from OpenUI Gateway (`https://api.thesys.dev/v1`), whose Autofix repairs malformed output while it streams.
- The model chooses layout, grouping, labels, presets and which instruments to include. Different claims about the same video produce materially different labs. The three programs in [`docs/compositions/`](docs/compositions/) were generated live for one Numberphile video:
  - "If the host opens a door at random, switching no longer helps." Leads with the six cases; no convergence chart or door walkthrough.
  - "Over many games, the switching win rate settles near two thirds." Leads with the convergence chart and the games slider.
  - "In any single game, switching beats staying." Puts the door walkthrough and the six cases side by side; no convergence chart.
- Moving a control changes OpenUI reactive state only. The e2e suite asserts zero network requests after the build.

### Instant samples
The two sample buttons open a **recorded run**: a real build of this app (Monid run ids, model analysis, validated OpenUI program) saved in `src/samples/` and replayed through the same `<Renderer>` with no network call. It opens in well under a second and is labelled "Recorded run · <time> · nothing fetched now". The Evidence trail marks its Monid rows "Recorded live call". **Run it live** repeats the build for real; the label then changes to "Composed live by OpenUI · validated" (or "cached" rows where the server reused a Monid result).

### Latency
Measured on the production build (free model):

| | Before | Now |
| --- | --- | --- |
| Monty Hall sample, Monid cached | 29.1 s | 12.3 s |
| Projectile sample, 3 live Monid calls | ~32 s | 16.4 s (Monid 6.7, analysis 4.5, composition 5.1) |

The win came from reasoning tokens: on the free model they were about 95% of output tokens. Both model calls now send `reasoning_effort: "low"` (overridable with `ANALYSIS_REASONING_EFFORT` / `COMPOSE_REASONING_EFFORT`), with no loss in the checks above. Repeat analyses of the same video and claim are reused for 6 hours, labelled "cached" with their original time; the OpenUI composition is always generated live. While OpenUI composes, the verified claim and assumptions are already on screen. The stage tracker shows each stage's measured time.

## Scientific models (exactly what is computed)

**Monty Hall** (`src/kernels/montyHall.ts`)
- Car placed uniformly behind one of 3 doors, and the contestant picks uniformly.
- *Knowing host*: always opens an unpicked goat door (choosing uniformly when two qualify) and always offers the switch. Exact: stay 1/3, switch 2/3.
- *Random host*: opens one of the two unpicked doors uniformly without knowing where the car is. P(goat shown) = 2/3, P(car shown) = 1/3. **Conditional on a goat being shown**, stay and switch each win 1/2. Car-revealed games are excluded from the denominator and their count is displayed.
- *Six-case view* (`montyCases`): fix the first pick at A by symmetry. The 6 equally likely cases are (car door) × (the fair coin the host would use between B and C). In the two cases where the coin names the car door, a knowing host opens the other door (switch wins) while a guessing host reveals the car (void). Knowing: stay 2, switch 4 of 6. Guessing: stay 2, switch 2 of 4. Tests check this against the full 18-branch enumeration and a 100,000-game simulation.
- Exact values come from enumerating every branch with integer weights. Sampled values come from a seeded Mulberry32 PRNG: the same seed gives the same counts, and trials are clamped to 1–100,000.

**Projectile** (`src/kernels/projectile.ts`)
- No drag, point mass, g = 9.81 m/s², flat landing plane, h ≥ 0, v in [1, 100] m/s, θ in [0°, 90°].
- Flight time t = (v sinθ + √((v sinθ)² + 2gh)) / g. Range R = v cosθ · t. The path is plotted only until impact.
- Optimal angle θ* = arctan(v / √(v² + 2gh)), which is 45° when h = 0.
- All compared paths (yours, the best angle, 45°) use the same speed, height, landing plane and axes. The flight plot uses true scale (1 m = 1 m on both axes) when the shape allows; otherwise it says how much the height is stretched.
- Independently verified in `test/refinement.test.ts`: range and flight time match a numerical time-stepping integration to within 1 mm and 0.1 ms on a grid of inputs, and θ* matches a brute-force 0.001° sweep. Textbook values: 40.77 m at 45° and 20 m/s; θ* = 32.46° at h = 30 m.

Neither lab is a truth verdict. Each tests the stated model, not the video or its creator, and each lab says so in a "What this does not establish" section.

## Setup

Requirements: Node 22+ (tested on 22.23), npm.

```bash
npm ci
cp .env.example .env.local   # then fill in the two keys
npm run dev                  # http://localhost:3000
```

| Variable | Where it comes from |
| --- | --- |
| `THESYS_API_KEY` | OpenUI Gateway secret key. Run `npm run generate:apiKey` (`openui generate-api-key --file .env.local`) or create one at https://console.thesys.dev/keys |
| `MONID_API_KEY` | https://app.monid.ai/access/api-keys |
| `OPENUI_MODEL` *(optional)* | Gateway model id. Defaults to the free `google/gemini-4-hydrogen-free` |

Both keys are server-only: they are read only in `src/server/*` and never use a `NEXT_PUBLIC_` prefix.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Regenerates the library spec, then starts Next.js |
| `npm test` | Offline unit tests (kernels, six-case view, independent projectile references, URL validation, quote and assumption evidence, origin check, program validation). No credentials needed |
| `node scripts/e2e.cjs <baseUrl>` | Browser end-to-end checks (both labs, six-case flip, keyboard, zero requests after load, axe WCAG 2 A/AA, iPhone 13 layout). Makes real calls through the app |
| `MONID_API_KEY=… node scripts/monid-verify.mjs <runId…>` | Look up Monid runs shown in the Evidence trail |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run build` | Regenerates the spec, then builds for production |
| `npm run verify` | All of the above |
| `node --experimental-strip-types scripts/gateway-smoke.mjs <model> cloud <monty_hall\|projectile>` | Credentialed smoke test: one Gateway generation, parsed and validated |

## Security and abuse controls
- Errors shown to visitors are stable messages. Gateway's own text is passed through only for typed quota or billing refusals, which name the limit and its reset.
- Keys are read only in `src/server/*` (`server-only`), never `NEXT_PUBLIC_`; Monid errors never echo headers.
- `/api/build` accepts only same-origin JSON POSTs (cross-origin 403, wrong content type 415), bodies up to 4 KB (413), a strict YouTube URL allowlist (400), and 12 builds per 10 minutes per IP (429).
- Monid spend is capped at 0 USD per call, plus a daily live-call ceiling per instance.
- Security headers: a CSP that allows images only from `i.ytimg.com` and no third-party scripts, plus `frame-ancestors 'none'`, `nosniff`, a referrer policy and a permissions policy.
- Source text is treated as data: the claim analysis prompt says so, captions never enter the UI prompt (only a statedInSource boolean per assumption), and every quote shown is checked verbatim against Monid's transcript.

## Limitations
- Only two experiment families. Anything else is refused rather than faked.
- Claim extraction uses a free model. It is constrained and checked (schema, family guard, verbatim quotes), but its paraphrase of the claim can be imperfect. User-typed claims are labelled as such.
- Assumption evidence comes from verbatim caption matches. A video can state an assumption in words the matcher misses, in which case it is shown as "not stated in the video". It is never the other way round: an excerpt is shown only if it appears in the captions.
- Sample buttons show a recorded run, not a live one (clearly labelled); use "Run it live" or paste a URL for a live build.
- Monid outputs are checked for the requested video id and non-empty content (fresh and cached). Empty comments are treated as unavailable, and comments that take more than 3 s longer than the captions are skipped for that build.
- Monid's free tier has a daily limit per workspace. When it is reached, uncached videos fail with a clear message.
- The rate limiter, caches and live-call ceiling are in memory, per server instance; on serverless they reset when instances recycle.
- If live UI generation fails twice, a stored program for that lab (previously generated by the model through Gateway) is shown and labelled. The numbers still come from the same kernels.
- Nebius was not used: no credentials were available, and adding it would not have improved this product.

## Credits
- Scaffolded with `npx @openuidev/cli create --backend-framework vercel-ai-sdk` and the OpenUI skill (`npx skills add thesysdev/skills`). The chat shell was replaced with a single-purpose experiment bench.
- Source sample videos: *Monty Hall Problem* by Numberphile, *Understanding the Range Equation of Projectile Motion* by Flipping Physics. CounterLab links to the originals and does not republish transcripts.

MIT License.
