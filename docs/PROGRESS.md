# Build log and preflight evidence

Times are US Central (CST) on 2026-12-20. Submission closes 2026-12-21 at 01:59 CST.

## Preflight (verified)
| Check | Result |
| --- | --- |
| Repo | `renish5609-beep/counterlab`, Node v22.23.5, npm 10.9.9 |
| OpenUI skill | `npx skills add thesysdev/skills` installed `.claude/skills/openui` |
| Scaffold | `npx @openuidev/cli@latest create --backend-framework vercel-ai-sdk` (CLI 0.6.5) in a temp folder; sources copied in without `.git`. Pinned: `@openuidev/lang-core` 1.3.0, `react-lang` 1.3.0 |
| Gateway | `POST https://api.thesys.dev/v1/chat/completions` on `google/gemini-4-hydrogen-free` (free model) returned valid OpenUI Lang for both families (0 parse errors, 0 unresolved, 0 orphaned) with `generateSystemPrompt({ cloud: true })`, ~11–12 s per generation |
| Monid inspect | `sft /free/youtube/{video,transcript,comments}`: input `{ body: { video } }`, synchronous, price 0 USD, free tier "50/hour, 200/day shared … per workspace" |
| Monid run, Monty Hall `4Lb-6rxZxx0` | video 200 (title "Monty Hall Problem - Numberphile", 330 s), transcript 200 (en, 129 segments), comments 200 (20) |
| Monid run, projectile `kqSjeTZbiW0` | video 200 ("Understanding the Range Equation of Projectile Motion", Flipping Physics, 532 s), transcript 200 (7,794 chars; states the 45° maximum explicitly) |
| Returned fields | video: id, url, title, text, channel{id,name,handle}, likes, comments, views, durationSeconds, postedAt, thumbnailUrl. transcript: videoId, language, text, segments[startMs,durationMs,text]. comments: videoId, comments[id,author,text,likes,replies,postedAt] |
| Nebius | Not attempted; not needed for the build |

## Verified behaviour
- End to end (`/api/build`), Monty Hall: three live Monid calls, then a claim with a verified caption excerpt at 2:21, then a live OpenUI program validated (~25–31 s total).
- Browser (Playwright, production build): switching the host to random changes 1/3 vs 2/3 (339 / 1,000 vs 661 / 1,000, seed 42) into 1/2 vs 1/2 (360 / 695 vs 335 / 695) with 305 games excluded. **0 network requests to `/api` after the build.** The generated Reset restores the original values.
- Projectile: setting h = 30 m (v = 20 m/s) moves the best angle to 32.5°. The kernel checks this against brute force.
- Unsupported video (`jNQXAC9IVRw`): refused with a reason. Unrelated user claim on a supported video: refused. Related user claim: accepted and labelled "Provided by you".
- Invalid URLs (other hosts, look-alike hosts, bad ids, credentials in URL): HTTP 400 before any external call.
- Mobile (iPhone 13 emulation): no horizontal overflow, keyboard radio selection works, reload returns to a clean landing.
- Console in the core journey: no errors except the YouTube thumbnail (`i.ytimg.com`), which this sandbox's network policy blocks. The card hides a failed thumbnail.

## Deployment (verified)
- Vercel project `counterlab` (team drea), linked to this repo, production branch `main`. Commit `8b2741e` built in about 45 s, state READY.
- Public URL https://counterlab-psi.vercel.app returns 200. An invalid URL gets HTTP 400. The Monty Hall build made 3 live Monid calls (HTTP 200) and produced a live OpenUI program (~32 s).
- Clean Playwright session against the live URL: Monty Hall random host gives 360/695 vs 335/695 with 305 excluded. Projectile at h = 30 m gives a best angle of 32.5°. 0 API calls after interactions in both.
- Secrets are set in the Vercel dashboard by the owner as server-only variables. `OPENUI_MODEL` is a plain variable.

## Refinement pass (2026-12-20)

Implemented and verified:
- **Monid provenance.** Per call: endpoint, HTTP status, live or cached, CounterLab round trip, Monid run time (`completedAt - createdAt`), `runId`, `cost`, `price`, `maxCost: 0`. Run ids were cross-checked with `GET /v1/runs/{id}` (`scripts/monid-verify.mjs`). Input schema re-checked with `/v1/inspect`.
- **Source-grounded assumptions.** Each assumption is "Stated in the video at m:ss" with a verbatim caption excerpt, "Standard model assumption · not stated in the video", or "Changed by you". On the real captions: Numberphile 4/4 stated; Flipping Physics 2/4 stated (gravity, same height), with drag and level ground correctly marked as not stated.
- **Six-case Monty Hall view** (`CaseGrid`, `montyCases`): 4 of 6 → 2 of 4, the same two pivotal cases, reversible, keyboard-operable, bound to `$protocol`.
- **Focus-driven composition.** Three claims about one video produced three different component sets and layouts (`docs/compositions/`).
- **Latency.** `reasoning_effort: low` on both Gateway calls. Monty sample (cached Monid) 29.1 s → 12.3 s; fully live projectile 16.4 s. Repeat analyses reused for 6 h and labelled.
- **Reliability.** Run-id stale-response guard, Cancel, 125 s client timeout, evidence preview while composing, aborted builds stop cleanly.
- **Security.** Same-origin check (403), JSON-only (415), CSP and security headers, Monid daily live ceiling, `maxCost: 0`.
- **Projectile.** True-scale plot (or a labelled stretch), headline best angle, independent references (numerical integration, brute-force sweep).
- **Tests.** 36 unit tests; `scripts/e2e.cjs` 21/21 on the production build (axe WCAG 2 A/AA clean on landing and both labs; iPhone 13 no overflow).
