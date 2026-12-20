# CounterLab: Burn the Chat submission

- **Project name:** CounterLab
- **One-liner:** Open a video, turn its claim into a source-grounded interactive experiment, and see which assumptions make it true.
- **Track:** Application
- **Bonus:** Best Use of Monid (opt in on the entry form)
- **Public repo:** https://github.com/renish5609-beep/counterlab
- **Live URL:** https://counterlab-psi.vercel.app (Vercel production, tested in a clean browser session on 2026-12-20)
- **Demo video:** _add YouTube/Loom link (viewable without sign-in)_

## What it does (validated)
CounterLab turns a public educational YouTube video into an experiment. Monid retrieves the video's metadata, timed captions and top comments. A model names the testable claim, which CounterLab checks against the captions (verbatim quote and timestamp, or no quote at all). OpenUI then generates a workspace for that claim in OpenUI Lang: controls bound to `$variables`, plus visuals that recompute through deterministic, unit-tested kernels. Moving a control never calls the model.

Two labs are supported and tested: **Monty Hall host protocols** (1/3 vs 2/3 becomes 1/2 vs 1/2 conditional on a goat reveal, with excluded games counted) and **ideal projectile range** (the 45° optimum falls to arctan(v/√(v²+2gh)) from a height). Other sources get an explicit "not supported".

## Tech stack
Next.js 16 (App Router), React 19, TypeScript, Zod 4, `@openuidev/react-lang` + `@openuidev/lang-core` 1.3.0, OpenUI Gateway (free model `google/gemini-4-hydrogen-free`) via the AI SDK, Monid `sft` free YouTube tools, Vitest, Playwright for manual e2e checks.

## Sponsor evidence
- **OpenUI:** custom component library (`src/lab/library.tsx`), spec from `openui generate`, Cloud system prompt, streamed OpenUI Lang rendered by `<Renderer>`. The program is visible in-app under "View the generated OpenUI Lang".
- **Monid:** `POST /v1/run` with `sft /free/youtube/video | transcript | comments`. The in-app retrieval log shows each call with live/cached status, HTTP status and time.

## ~60 s demo script
1. **0–6 s.** "A chat can explain why switching doors works. CounterLab lets you test when it stops working."
2. **6–16 s.** Click the *Monty Hall · Numberphile* sample. Show the three stages, then open the **Monid** retrieval log (3 of 3 live calls) and the claim card with its caption excerpt and timestamp link.
3. **16–29 s.** The generated workspace: exact 1/3 vs 2/3 next to the seeded simulation (339/1,000 vs 661/1,000). Step a game on the door stage.
4. **29–42 s.** Click **Random host**: the table becomes 1/2 vs 1/2 with 695 counted and 305 excluded. Point at "no new model call". Strike-through on the changed assumption.
5. **42–52 s.** Click the *Projectile range* sample, drag launch height to 30 m, and watch the best angle move from 45° to 32.5°. The layout is visibly different.
6. **52–60 s.** "Don't just ask whether a claim is right. Change the assumptions and see what happens." Show the live URL and repo URL.

## Known limitations
See README → Limitations. Nebius was not used.

## Checklist
- [x] Repo builds from a fresh install (`npm ci && npm run verify`)
- [x] No secrets committed (`.env*` ignored, `.env.example` has names only)
- [x] Monid retrieval genuinely made, with provenance shown
- [x] Real model output in OpenUI Lang, rendered by the official Renderer; reactive controls drive deterministic computations
- [x] Monty Hall exact and sampled results verified (unit tests + browser)
- [x] Second lab (projectile) with a different generated layout
- [x] Unsupported URL, unsupported claim, invalid input, reset, reload and mobile checked
- [ ] Record the ~1 min demo and upload it (YouTube unlisted or Loom, viewable)
- [x] Deployed to https://counterlab-psi.vercel.app and tested both labs there in a clean session
- [ ] Submit at burnthechat.com: name, one-liner, Application track, repo, video, optional live URL, **select Best Use of Monid**
- [ ] Publish an X or LinkedIn post tagging @openuidev with the entry link, then complete post verification in the event flow
- [ ] Confirm the entry shows as accepted

## Suggested social post (edit before posting)
> Built CounterLab for Burn the Chat: paste an educational video, and it turns the claim into an interactive experiment where you change the assumptions and watch the result. OpenUI generates the workspace; Monid retrieves the source. [entry link] @openuidev
