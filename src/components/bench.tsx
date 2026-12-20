"use client";
import { Renderer } from "@openuidev/react-lang";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LabDataContext } from "@/lab/context";
import { library } from "@/lab/library";
import type { BuildEvent, ExperimentSpec, SourceInfo, ToolTrace } from "@/lab/types";
import { AssumptionsView, ClaimCardView } from "@/lab/views/source";

type StageKey = "retrieve" | "identify" | "build";
type StageState = { status: "idle" | "active" | "done" | "error"; detail?: string };
const STAGES: Array<{ key: StageKey; label: string; who: string }> = [
  { key: "retrieve", label: "Retrieve", who: "Monid" },
  { key: "identify", label: "Pin down the claim", who: "Model + checks" },
  { key: "build", label: "Compose the lab", who: "OpenUI" },
];

const secs = (ms?: number | null) => (ms === undefined || ms === null ? "" : `${(ms / 1000).toFixed(1)} s`);

const SAMPLES = [
  { label: "Monty Hall", sub: "Numberphile", url: "https://www.youtube.com/watch?v=4Lb-6rxZxx0" },
  { label: "Projectile range", sub: "Flipping Physics", url: "https://www.youtube.com/watch?v=kqSjeTZbiW0" },
];

const initialStages = (): Record<StageKey, StageState> => ({
  retrieve: { status: "idle" },
  identify: { status: "idle" },
  build: { status: "idle" },
});

export function Bench() {
  const [url, setUrl] = useState("");
  const [claim, setClaim] = useState("");
  const [showClaim, setShowClaim] = useState(false);
  const [running, setRunning] = useState(false);
  const [stages, setStages] = useState(initialStages);
  const [source, setSource] = useState<SourceInfo | null>(null);
  const [spec, setSpec] = useState<ExperimentSpec | null>(null);
  const [program, setProgram] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [meta, setMeta] = useState<{ model: string; attempt: number; mode: "live" | "offline-fixture"; note?: string } | null>(null);
  const [unsupported, setUnsupported] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);
  const [recomputes, setRecomputes] = useState(0);
  const [runKey, setRunKey] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [timings, setTimings] = useState<Partial<Record<StageKey, number>>>({});
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef(0);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const startedAt = useRef(0);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - startedAt.current) / 1000)), 500);
    return () => clearInterval(t);
  }, [running]);

  const build = useCallback(
    async (targetUrl: string, targetClaim: string) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      const myRun = ++runRef.current;
      const stale = () => myRun !== runRef.current;
      // A stuck connection shouldn't spin forever: give up after the server's own limit.
      const timeout = setTimeout(() => ac.abort(new DOMException("timeout", "TimeoutError")), 125_000);
      setRunning(true);
      setTimings({});
      setTotalMs(null);
      setStages(initialStages());
      setSource(null);
      setSpec(null);
      setProgram("");
      setMeta(null);
      setUnsupported(null);
      setError(null);
      setRecomputes(0);
      setRunKey((k) => k + 1);
      startedAt.current = Date.now();
      setElapsed(0);
      requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      try {
        const res = await fetch("/api/build", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: targetUrl, claim: targetClaim.trim() || undefined }),
          signal: ac.signal,
        });
        if (stale()) return;
        if (!res.ok || !res.body) {
          const j = await res.json().catch(() => ({}));
          setError({ message: j.error ?? `Request failed (${res.status}).`, retryable: res.status >= 500 || res.status === 429 });
          return;
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (stale()) {
            void reader.cancel();
            return;
          }
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line) continue;
            const ev = JSON.parse(line) as BuildEvent;
            switch (ev.type) {
              case "stage":
                setStages((s) => ({ ...s, [ev.stage]: { status: ev.status, detail: ev.detail ?? s[ev.stage].detail } }));
                if (ev.stage === "build") setStreaming(ev.status === "active");
                break;
              case "source":
                setSource(ev.source);
                break;
              case "spec":
                setSpec(ev.spec);
                break;
              case "ui-meta":
                setMeta({ model: ev.model, attempt: ev.attempt, mode: ev.mode, note: ev.note });
                break;
              case "ui":
                setProgram((p) => p + ev.delta);
                break;
              case "ui-reset":
                setProgram("");
                setRunKey((k) => k + 1);
                break;
              case "unsupported":
                setUnsupported(ev.reason);
                if (ev.source) setSource(ev.source);
                break;
              case "error":
                setError({ message: ev.message, retryable: ev.retryable });
                break;
              case "timing":
                setTimings((t) => ({ ...t, [ev.stage]: ev.ms }));
                break;
              case "done":
                if (ev.totalMs) setTotalMs(ev.totalMs);
                break;
            }
          }
        }
      } catch (e) {
        if (stale()) return;
        const timedOut = ac.signal.reason instanceof DOMException && ac.signal.reason.name === "TimeoutError";
        if (timedOut) setError({ message: "The build took too long and was stopped. The providers may be busy; try again.", retryable: true });
        else if ((e as Error).name !== "AbortError") setError({ message: "Connection lost while building. Try again.", retryable: true });
      } finally {
        clearTimeout(timeout);
        if (!stale()) {
          setStreaming(false);
          setRunning(false);
        }
      }
    },
    [],
  );

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || running) return;
    void build(url, showClaim ? claim : "");
  };

  const cancel = () => {
    runRef.current++;
    abortRef.current?.abort();
    setRunning(false);
    setStreaming(false);
    setStages((st) => {
      const next = { ...st };
      for (const k of Object.keys(next) as StageKey[]) if (next[k].status === "active") next[k] = { status: "error", detail: "cancelled" };
      return next;
    });
    setError({ message: "Build cancelled.", retryable: true });
  };

  const reset = () => {
    runRef.current++;
    abortRef.current?.abort();
    setRunning(false);
    setStreaming(false);
    setStages(initialStages());
    setSource(null);
    setSpec(null);
    setProgram("");
    setMeta(null);
    setUnsupported(null);
    setError(null);
    setUrl("");
    setClaim("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const started = Object.values(stages).some((s) => s.status !== "idle") || error || unsupported;
  const payload = source && spec ? { source, spec } : null;
  const building = stages.build.status === "active";

  return (
    <div className="cl-app">
      <header className="cl-top">
        <Link href="/" className="cl-brand" aria-label="CounterLab home" onClick={reset}>
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden>
            <rect width="32" height="32" rx="7" fill="currentColor" />
            <path d="M11 7h10M13 7v7l-5 9a2 2 0 0 0 1.8 3h12.4a2 2 0 0 0 1.8-3l-5-9V7" fill="none" stroke="var(--cl-paper)" strokeWidth="2" strokeLinejoin="round" />
            <path d="M10.5 20h11" stroke="var(--cl-gold)" strokeWidth="2" />
          </svg>
          CounterLab
        </Link>
        <a className="cl-top-link" href="https://github.com/renish5609-beep/counterlab" target="_blank" rel="noopener noreferrer">
          Source
        </a>
      </header>

      <main>
        <section className={"cl-hero" + (started ? " is-compact" : "")}>
          <h1>
            Change one assumption.<br />
            <em>Watch the claim break.</em>
          </h1>
          <p className="cl-hero-sub">
            Paste an explainer video. CounterLab finds its claim and the assumptions it rests on, then builds a lab where you can
            change one of them.
          </p>

          <form className="cl-form" onSubmit={onSubmit}>
            <label htmlFor="cl-url" className="cl-sr">
              YouTube video link
            </label>
            <div className="cl-form-row">
              <input
                id="cl-url"
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="Paste a YouTube link"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
              {running ? (
                <button type="button" className="cl-btn cl-btn-ghost cl-btn-lg" onClick={cancel}>
                  Cancel
                </button>
              ) : (
                <button type="submit" className="cl-btn cl-btn-primary cl-btn-lg" disabled={!url.trim()}>
                  Build the lab
                </button>
              )}
            </div>
            <div className="cl-form-extra">
              <span className="cl-samples">
                <span className="cl-muted">Try</span>
                {SAMPLES.map((s) => (
                  <button
                    key={s.url}
                    type="button"
                    className="cl-sample"
                    disabled={running}
                    onClick={() => {
                      setUrl(s.url);
                      setShowClaim(false);
                      void build(s.url, "");
                    }}
                  >
                    {s.label} <span>· {s.sub}</span>
                  </button>
                ))}
              </span>
              <button
                type="button"
                className="cl-linkbtn"
                aria-expanded={showClaim}
                aria-controls="cl-claim-box"
                onClick={() => setShowClaim((v) => !v)}
              >
                {showClaim ? "Use the video's claim" : "Test your own claim"}
              </button>
            </div>
            {showClaim ? (
              <div id="cl-claim-box" className="cl-claimbox">
                <label htmlFor="cl-claim" className="cl-label">
                  Your claim <span className="cl-muted">(up to 280 characters)</span>
                </label>
                <textarea
                  id="cl-claim"
                  maxLength={280}
                  rows={2}
                  placeholder="e.g. Switching doors doubles your chance of winning the car."
                  value={claim}
                  onChange={(e) => setClaim(e.target.value)}
                />
              </div>
            ) : null}
          </form>
          {!started ? <p className="cl-scope">Works today for the Monty Hall problem and ideal projectile range.</p> : null}
        </section>

        <div ref={resultsRef} className="cl-results-anchor" />
        {started ? (
          <section className="cl-run" aria-label="Experiment build">
            <ol className="cl-stages" aria-label="Build progress">
              {STAGES.map((s, i) => {
                const st = stages[s.key];
                return (
                  <li key={s.key} className={`cl-stage-item is-${st.status}`} aria-current={st.status === "active" ? "step" : undefined}>
                    <span className="cl-stage-num" aria-hidden>
                      {st.status === "done" ? "✓" : st.status === "error" ? "!" : i + 1}
                    </span>
                    <span className="cl-stage-text">
                      <strong>{s.label}</strong>
                      <span className="cl-muted">
                        {s.who}
                        {timings[s.key] !== undefined ? ` · ${secs(timings[s.key])}` : st.status === "active" ? " · working" : ""}
                      </span>
                    </span>
                  </li>
                );
              })}
              <li className="cl-stage-time" aria-live="off">
                {running ? `${elapsed}s` : totalMs ? secs(totalMs) : null}
              </li>
            </ol>
            <p className="cl-sr" aria-live="polite">
              {STAGES.filter((s) => stages[s.key].status === "active").map((s) => `${s.label} in progress`).join(". ")}
            </p>

            {error ? (
              <div className="cl-alert is-error" role="alert">
                <strong>{error.message === "Build cancelled." ? "Cancelled." : "Couldn’t build this lab."}</strong>
                {error.message !== "Build cancelled." ? <p>{error.message}</p> : null}
                <div className="cl-alert-actions">
                  {error.retryable ? (
                    <button type="button" className="cl-btn cl-btn-primary" onClick={() => void build(url, showClaim ? claim : "")}>
                      Try again
                    </button>
                  ) : null}
                  <button type="button" className="cl-btn cl-btn-ghost" onClick={reset}>
                    Start over
                  </button>
                </div>
              </div>
            ) : null}

            {unsupported ? (
              <div className="cl-alert is-warn" role="status">
                <strong>CounterLab can’t test this one yet.</strong>
                <p>{unsupported}</p>
                <div className="cl-alert-actions">
                  <button
                    type="button"
                    className="cl-btn cl-btn-primary"
                    onClick={() => {
                      setShowClaim(true);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    Type a claim
                  </button>
                  <button type="button" className="cl-btn cl-btn-ghost" onClick={reset}>
                    Start over
                  </button>
                </div>
              </div>
            ) : null}

            {payload && (building || !program) && !error ? (
              <LabDataContext.Provider value={payload}>
                <div className="cl-preview" aria-label="Evidence found so far">
                  <ClaimCardView />
                  <AssumptionsView state={payload.spec.family === "monty_hall" ? "knowing" : 0} />
                </div>
              </LabDataContext.Provider>
            ) : null}

            {payload && program ? (
              <div className="cl-workspace">
                <div className="cl-genbar">
                  {meta?.mode === "offline-fixture" ? (
                    <span className="cl-genbar-main is-warn">Stored layout · live generation failed</span>
                  ) : (
                    <span className="cl-genbar-main">
                      <span className={"cl-live-dot" + (streaming ? " is-on" : "")} aria-hidden />
                      {streaming ? "OpenUI is composing this lab" : "Composed live by OpenUI"}
                    </span>
                  )}
                  {!streaming ? (
                    <span className="cl-muted" aria-live="polite">
                      Controls run in your browser{recomputes > 0 ? ` · ${recomputes} update${recomputes === 1 ? "" : "s"}, 0 model calls` : ""}
                    </span>
                  ) : null}
                </div>
                {meta?.note ? <p className="cl-note">{meta.note}</p> : null}
                <LabDataContext.Provider value={payload}>
                  <Renderer
                    key={runKey}
                    response={program}
                    library={library}
                    isStreaming={streaming}
                    onStateUpdate={() => {
                      if (!streaming) setRecomputes((n) => n + 1);
                    }}
                  />
                </LabDataContext.Provider>
                {!streaming ? <EvidenceTrail source={payload.source} spec={payload.spec} meta={meta} timings={timings} program={program} /> : null}
                <div className="cl-again">
                  <button type="button" className="cl-btn cl-btn-ghost" onClick={reset}>
                    New lab
                  </button>
                </div>
              </div>
            ) : running && !error && !unsupported && !payload ? (
              <div className="cl-skeleton" aria-hidden>
                <div />
                <div />
                <div />
              </div>
            ) : null}
            {!payload && source && !running ? <EvidenceTrail source={source} timings={timings} /> : null}
          </section>
        ) : (
          <HowItWorks />
        )}
      </main>
      <footer className="cl-foot">
        <span>CounterLab · Burn the Chat 2026</span>
        <span className="cl-muted">A lab tests a stated model. It is not a verdict on a video or its creator.</span>
      </footer>
    </div>
  );
}

function fmtWhen(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short" });
}

function money(m?: { value: number; currency: string }) {
  return m ? `${m.value === 0 ? "0" : m.value} ${m.currency}` : "not reported";
}

function TraceRow({ t }: { t: ToolTrace }) {
  return (
    <tr>
      <td>
        <code>POST /v1/run</code>
        <span className="cl-trace-ep">
          {t.provider} <code>{t.endpoint}</code>
        </span>
      </td>
      <td>
        <span className={"cl-tagline " + (t.status === "ok" ? "is-source" : t.status === "unavailable" ? "is-default" : "is-user")}>
          {t.status === "ok" ? "retrieved" : t.status === "unavailable" ? "not available" : "failed"}
        </span>
        {t.httpStatus ? <span className="cl-muted"> HTTP {t.httpStatus}</span> : null}
        {t.note && t.status !== "ok" ? <span className="cl-trace-note">{t.note}</span> : null}
      </td>
      <td>
        {t.mode === "live" ? "Live call" : "Cached"}
        <span className="cl-trace-note">
          {t.mode === "live"
            ? `round trip ${secs(t.latencyMs)}${t.runMs !== undefined ? ` · Monid run ${secs(t.runMs)}` : ""}`
            : `served ${fmtWhen(t.servedAt)}; no new call`}
        </span>
      </td>
      <td>
        {t.runId ? <code className="cl-runid">{t.runId}</code> : "—"}
        <span className="cl-trace-note">completed {fmtWhen(t.retrievedAt)}</span>
      </td>
      <td>
        {money(t.cost)}
        <span className="cl-trace-note">cap {t.maxCost ?? "—"} USD · price {money(t.price)}</span>
      </td>
    </tr>
  );
}

function EvidenceTrail({
  source,
  spec,
  meta,
  timings,
  program,
}: {
  source: SourceInfo;
  spec?: ExperimentSpec;
  meta?: { model: string; attempt: number; mode: "live" | "offline-fixture"; note?: string } | null;
  timings: Partial<Record<StageKey, number>>;
  program?: string;
}) {
  const live = source.traces.filter((t) => t.mode === "live").length;
  const cached = source.traces.filter((t) => t.mode === "cached").length;
  return (
    <details className="cl-trail">
      <summary>
        <span className="cl-trail-title">Evidence trail</span>
        <span className="cl-muted">
          {source.traces.filter((t) => t.status === "ok").length} of {source.traces.length} Monid calls retrieved
          {live ? ` · ${live} live` : ""}
          {cached ? ` · ${cached} cached` : ""} · cost {source.traces.every((t) => !t.cost || t.cost.value === 0) ? "0 USD" : "see table"}
        </span>
      </summary>
      <div className="cl-trail-body">
        <h4>1 · Source retrieval through Monid</h4>
        <div className="cl-scroll">
          <table className="cl-table cl-trace">
            <thead>
              <tr>
                <th scope="col">Endpoint</th>
                <th scope="col">Result</th>
                <th scope="col">Mode</th>
                <th scope="col">Run id</th>
                <th scope="col">Cost</th>
              </tr>
            </thead>
            <tbody>
              {source.traces.map((t) => (
                <TraceRow key={t.endpoint} t={t} />
              ))}
            </tbody>
          </table>
        </div>
        <p className="cl-footnote">
          Values are copied from Monid&apos;s run responses (runId, createdAt, completedAt, cost, price). A cached row repeats the
          original run&apos;s id and time. Video: <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>, {source.channel}
          {source.captions === "retrieved" ? `; captions${source.captionLanguage ? ` (${source.captionLanguage})` : ""}` : "; no captions"}
          {source.comments === "retrieved" ? `; top ${source.commentCount} comments` : "; no comments"}. Stage time {secs(timings.retrieve)}.
        </p>
        {spec ? (
          <>
            <h4>2 · Claim analysis</h4>
            <ul className="cl-trail-list">
              <li>
                {spec.analysis?.mode === "cached" ? "Reused this server’s earlier analysis from " : "Analysed live by the model at "}
                {fmtWhen(spec.analysis?.at)}
                {spec.analysis?.ms ? ` (${secs(spec.analysis.ms)})` : ""}.
              </li>
              <li>
                Claim {spec.claimOrigin === "user" ? "typed by you" : "paraphrased from the video by the model"}
                {spec.evidence ? "; its supporting excerpt was found verbatim in the captions" : "; no verbatim supporting excerpt was confirmed"}.
              </li>
              <li>
                {spec.assumptionSources.filter((a) => a.origin === "source").length} of {spec.assumptionSources.length} assumptions are stated in
                the captions (each excerpt checked word for word against Monid&apos;s transcript); the rest are standard model assumptions.
              </li>
              <li>{spec.viewerQuestions.length} viewer question{spec.viewerQuestions.length === 1 ? "" : "s"}, each linked to its retrieved comment.</li>
            </ul>
          </>
        ) : null}
        {meta ? (
          <>
            <h4>3 · Interface generation</h4>
            <ul className="cl-trail-list">
              <li>
                {meta.mode === "live" ? `Generated live through OpenUI Gateway, attempt ${meta.attempt}` : "Live generation failed; a stored program was used"} · model{" "}
                <code>{meta.model}</code>
                {timings.build !== undefined ? ` · ${secs(timings.build)}` : ""}.
              </li>
              <li>Every number in the lab is computed in your browser by deterministic kernels. Controls make no further requests.</li>
            </ul>
            {program ? (
              <details className="cl-inspector">
                <summary>Generated OpenUI Lang ({program.split("\n").filter(Boolean).length} statements)</summary>
                <pre>{program}</pre>
              </details>
            ) : null}
          </>
        ) : null}
      </div>
    </details>
  );
}

function HowItWorks() {
  return (
    <section className="cl-how" aria-label="How it works">
      <div>
        <span className="cl-how-num">01</span>
        <h2>Retrieve</h2>
        <p>Monid fetches the video&apos;s details, captions and top comments. Missing sources stay missing.</p>
      </div>
      <div>
        <span className="cl-how-num">02</span>
        <h2>Pin down</h2>
        <p>The claim and each assumption are tied to caption excerpts that are checked word for word, with timestamps.</p>
      </div>
      <div>
        <span className="cl-how-num">03</span>
        <h2>Experiment</h2>
        <p>OpenUI composes a lab for this claim. Every number is computed in your browser, so controls respond instantly.</p>
      </div>
    </section>
  );
}
