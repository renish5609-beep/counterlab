# CounterLab

**Turn a claim into an experiment, not a chat answer.**

Paste a public educational YouTube video. CounterLab retrieves the video's metadata, captions and top comments through **Monid**, pins down the testable claim and the assumptions underneath it, and **OpenUI** generates an interactive experiment workspace for that claim. Change an assumption and the result is recomputed instantly in your browser by validated, deterministic code. No model call happens when you move a control, and the model never writes a number.

**Live demo:** https://counterlab-psi.vercel.app

Built for the [Burn the Chat](https://www.burnthechat.com/) buildathon (Application track, Best Use of Monid).

| Supported lab | Claim | Assumption you change | What you see |
| --- | --- | --- | --- |
| Monty Hall host protocol | Switching wins 2/3, staying 1/3 | The host knows where the car is → the host opens an unpicked door at random | 1/3 vs 2/3 becomes 1/2 vs 1/2 among goat-revealed games, with the excluded car-revealed games counted separately |
| Ideal projectile range | 45° maximises range | Equal launch and landing height → launch from height *h* | The best angle drops below 45° to arctan(v / √(v² + 2gh)) |

Any other source gets an honest "not supported" message. CounterLab doesn't try to model every topic.

## How it works

```
YouTube URL ─▶ strict URL check ─▶ Monid (sft /free/youtube/video, /transcript, /comments)
                                         │  live / cached, provenance recorded
                                         ▼
                 claim extraction (model via OpenUI Gateway, JSON, schema-validated)
                   • family must be monty_hall | projectile | unsupported
                   • family terms must appear in the source (deterministic guard)
                   • quoted excerpt must appear verbatim in the captions, else dropped
                   • viewer questions must point at real retrieved comments
                                         ▼
                 UI generation (OpenUI Gateway, streamed OpenUI Lang)
                   • CounterLab component library → system prompt (cloud: true)
                   • program validated: Lab root, core result, every $variable declared
                   • up to 2 live attempts, then a clearly labelled stored layout
                                         ▼
                 <Renderer> in the browser
                   • controls are two-way bound to $protocol/$trials/$seed or $angle/$speed/$height
                   • visual components recompute from pure kernels (src/kernels)
```

### Where OpenUI does real work
- `src/lab/library.tsx` defines the CounterLab component library with `defineComponent`/`createLibrary` from `@openuidev/react-lang`. Controls use `reactive()` + `useStateField` so the model can bind them to `$variables`.
- `npm run generate` runs `openui generate` to produce `src/generated/spec.json`, which the server passes to `generateSystemPrompt({ cloud: true, library, promptOptions })`.
- `src/server/compose.ts` streams the model's **OpenUI Lang** program from OpenUI Gateway (`https://api.thesys.dev/v1`). Gateway's Autofix repairs malformed output while it streams.
- `src/components/bench.tsx` renders the streamed program with the official `<Renderer>`. The model decides the layout, grouping, labels, presets and which visuals to include for the claim. Open **View the generated OpenUI Lang** under any lab to see the exact program.
- Moving a control changes OpenUI reactive state only. The network panel shows no request after the build finishes, and the e2e check below asserts this.

### Where Monid does real work
- `src/server/monid.ts` calls `POST https://api.monid.ai/v1/run` with the free **Simple Free Tools** endpoints, using the input shape confirmed via `POST /v1/inspect`:
  - `sft /free/youtube/video` for title, channel, duration and thumbnail
  - `sft /free/youtube/transcript` for timed caption segments (used to verify quotes and timestamp links)
  - `sft /free/youtube/comments` for up to 20 top comments (paraphrased into "what viewers asked", linked to the originals)
- Responses are schema-validated with Zod, deduplicated while in flight and cached for 6 hours (memory plus `.next/cache`). The UI shows each call's result, HTTP status, retrieval time, and whether it was a **live call** or a **cached result**. A missing transcript or missing comments is shown as unavailable and never invented.
- The free tier lists 0 USD per call with shared daily limits (checked with `/v1/inspect` on 2026-12-20: 50/hour, 200/day across sft social tools per workspace). Check https://docs.monid.ai/guide/pricing.html for current terms.

## Scientific models (exactly what is computed)

**Monty Hall** (`src/kernels/montyHall.ts`)
- Car placed uniformly behind one of 3 doors, and the contestant picks uniformly.
- *Knowing host*: always opens an unpicked goat door (choosing uniformly when two qualify) and always offers the switch. Exact: stay 1/3, switch 2/3.
- *Random host*: opens one of the two unpicked doors uniformly without knowing where the car is. P(goat shown) = 2/3, P(car shown) = 1/3. **Conditional on a goat being shown**, stay and switch each win 1/2. Car-revealed games are excluded from the denominator and their count is displayed.
- Exact values come from enumerating every branch with integer weights. Sampled values come from a seeded Mulberry32 PRNG: the same seed gives the same counts, and trials are clamped to 1–100,000.

**Projectile** (`src/kernels/projectile.ts`)
- No drag, point mass, g = 9.81 m/s², flat landing plane, h ≥ 0, v in [1, 100] m/s, θ in [0°, 90°].
- Flight time t = (v sinθ + √((v sinθ)² + 2gh)) / g. Range R = v cosθ · t. The path is plotted only until impact.
- Optimal angle θ* = arctan(v / √(v² + 2gh)), which is 45° when h = 0.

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
| `npm test` | Offline unit tests (kernels, URL validation, quote verification, program validation). No credentials needed |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run build` | Regenerates the spec, then builds for production |
| `npm run verify` | All of the above |
| `node --experimental-strip-types scripts/gateway-smoke.mjs <model> cloud <monty_hall\|projectile>` | Credentialed smoke test: one Gateway generation, parsed and validated |

## Limitations
- Only two experiment families. Anything else is refused rather than faked.
- Claim extraction uses a free model. It is constrained and checked (schema, family guard, verbatim-quote check), but its paraphrase of the claim can still be imperfect. User-typed claims are labelled as such.
- Monid's free tier has a daily limit per workspace. After it is reached, uncached videos fail with a clear message.
- The rate limiter and caches are in-memory (per server instance).
- If live UI generation fails twice, a stored program for that lab (previously generated by the model through Gateway) is shown and **labelled** "Stored layout · live generation unavailable". The numbers still come from the same kernels.

## Credits
- Scaffolded with `npx @openuidev/cli create --backend-framework vercel-ai-sdk` and the OpenUI skill (`npx skills add thesysdev/skills`). The chat shell was replaced with a single-purpose experiment bench.
- Source sample videos: *Monty Hall Problem* by Numberphile, *Understanding the Range Equation of Projectile Motion* by Flipping Physics. CounterLab links to the originals and does not republish transcripts.
- Nebius: not used in this build.

MIT License.
