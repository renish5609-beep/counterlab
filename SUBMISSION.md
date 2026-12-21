# CounterLab: Burn the Chat submission

- **Project name:** CounterLab
- **One-liner:** Paste a science video, change one of the assumptions behind its claim, and see exactly when the claim stops holding.
- **Track:** Application
- **Bonus:** Best Use of Monid (opt in on the entry form)
- **Public repo:** https://github.com/renish5609-beep/counterlab
- **Live URL:** https://counterlab-psi.vercel.app (Vercel production, re-verified after the release-hardening pass on 2026-12-21 UTC)
- **Demo video:** _add YouTube/Loom link (viewable without sign-in)_

## What it does (validated)
CounterLab turns a public educational YouTube video into an experiment. Monid retrieves the video's metadata, timed captions and top comments. A model names the testable claim. CounterLab then ties the claim and **each model assumption** to verbatim caption excerpts with timestamps, or marks the assumption "not stated in the video". OpenUI generates a lab for that claim in OpenUI Lang, with controls bound to `$variables` and charts that recompute from unit-tested code. Moving a control never calls the model.

The flagship lab is **Monty Hall**. Its six-case view shows all six equally likely cases. Flipping the host from "knows" to "guesses" voids exactly the two cases that were switch wins, so 4 of 6 becomes 2 of 4 (2/3 → 1/2), next to a seeded simulation with excluded games counted. The second lab is **ideal projectile range**: the 45° optimum falls to arctan(v/√(v²+2gh)) from a height, plotted at true scale. Other sources get an explicit "not supported".

## Tech stack
Next.js 16 (App Router), React 19, TypeScript, Zod 4, `@openuidev/react-lang` + `@openuidev/lang-core` 1.3.0, OpenUI Gateway (free model `google/gemini-4-hydrogen-free`) via the AI SDK, Monid `sft` free YouTube tools, Vitest, Playwright + axe-core.

## Sponsor evidence
- **Monid** (all verified on 2026-12-20):
  - `POST /v1/run` with `sft /free/youtube/video | transcript | comments`, input `{ body: { video } }` (checked with `/v1/inspect`), `maxCost: 0`.
  - The transcript does more than supply a quote. It decides which model assumptions are "stated in the video" (clickable timestamps; 4 of 4 for the Numberphile sample, 2 of 4 for Flipping Physics), and the generator frames the lab around that.
  - Comments become linked viewer questions.
  - The in-app **Evidence trail** shows per call: endpoint, HTTP status, live or cached, round trip and Monid run time, `runId`, `completedAt`, cost 0 USD, price and cap.
  - Run ids are checkable with `scripts/monid-verify.mjs` (`GET /v1/runs/{id}`). Example run ids from a live production-build test: `01MA9BT7KB0NTQ8ZTWPXB4DZX4` (video), `01MA9BT7M45VTGP608K7H41YWB` (transcript), `01MA9BT7QQMGP9D7NFXCYCYCHF` (comments). The recorded samples carry the run ids of the live builds they were saved from (Numberphile: `01MAB6BDFEQW0B1E9RWM0BPYA6`, `01MAB6BDMYVHS9XW2FXAW7TRF5`, `01MAB6BDR034J72GDTRPMQ3BDQ`).
  - Every Monid output is checked to be for the requested video and to carry real content, on fresh responses and cache reads.
- **OpenUI:**
  - A 24-component library (`src/lab/library.tsx`), a spec from `openui generate`, the Cloud system prompt, and streamed OpenUI Lang rendered by `<Renderer>`. The program is visible in-app under Evidence trail → Generated OpenUI Lang.
  - Three different claims about the same video produced three materially different labs (`docs/compositions/`).
  - Reactive controls update every bound component with zero network requests (asserted by `scripts/e2e.cjs`).

## ~60 s demo script
1. **0–6 s.** Click *Monty Hall · Numberphile*. The lab opens instantly, labelled "Recorded run". "This video says switching wins two times in three. Is that always true?" Point at the claim's verbatim caption quote and its timestamp link.
2. **6–14 s.** Click **Run it live**. The stage tracker fills in (Monid ~7 s, model, OpenUI). The verified claim and assumptions appear while OpenUI composes. Cut the wait and label it "sped up". The bar ends with "Composed live by OpenUI · validated".
3. **14–32 s.** The six cases: **4 of 6** are switch wins. Click **Host guesses**: the two outlined cases void and the headline becomes **2 of 4** (2/3 → 1/2). Pause one second. The simulation table agrees (360/695 vs 335/695). Flip back to show it's reversible.
4. **32–42 s.** Open the **Evidence trail**: three Monid calls with run ids, completion times and cost 0 USD, then the generated OpenUI Lang.
5. **42–54 s.** *Projectile range*, then **Launch height** 30 m. The best angle moves from 45° to 32.5° on a true-scale plot. "Different claim, different lab."
6. **54–60 s.** "We don't tell you if the video is right. We show you exactly when it stops being right." Show the URL.

Don't present the recorded sample as live: say "recorded run", then press Run it live on camera.

## Known limitations
See README → Limitations. Nebius was not used: no credentials were available, and adding it would not have improved this product.

## Checklist
- [x] Repo builds from a fresh install (`npm ci && npm run verify`)
- [x] No secrets committed (`.env*` ignored, `.env.example` has names only)
- [x] Live Monid retrieval, with run ids and cost shown in the app
- [x] Real model output in OpenUI Lang, rendered by the official Renderer; controls drive tested calculations in the browser
- [x] Monty Hall exact and sampled results verified (unit tests + browser)
- [x] Second lab (projectile) with a different generated layout
- [x] Six-case Monty Hall view: 4 of 6 → 2 of 4, reversible, keyboard-operable
- [x] Per-assumption source evidence and full Monid provenance (run ids verified via `GET /v1/runs/{id}`)
- [x] e2e: 30/30 checks on the production build and on the live URL, including instant recorded samples, a real live build ending "validated", axe WCAG 2 A/AA and iPhone 13
- [x] Release hardening: parser-based program validation, final-event gating, token-exact quotes, Monid identity checks, sanitized errors (60 unit tests)
- [x] Unsupported URL, unsupported claim, invalid input, reset, reload and mobile checked
- [ ] Record the ~1 min demo and upload it (YouTube unlisted or Loom, viewable)
- [x] Deployed to https://counterlab-psi.vercel.app and tested both labs there in a clean session
- [ ] Submit at burnthechat.com: name, one-liner, Application track, repo, video, optional live URL, **select Best Use of Monid**
- [ ] Publish an X or LinkedIn post tagging @openuidev with the entry link, then complete post verification in the event flow
- [ ] Confirm the entry shows as accepted

## Suggested social post (edit before posting)
> Science videos love a clean rule. "Always switch doors." "45° goes farthest." Both are true, until one quiet assumption changes.
>
> For Burn the Chat I built CounterLab: paste the video, and it pulls the claim and its assumptions straight from the captions, then builds a lab where you flip one. Monid fetches the source, @openuidev generates the lab. Monty Hall drops from 2/3 to 1/2 the moment the host stops knowing where the car is.
>
> [entry link]
