"use client";
import { Renderer } from "@openuidev/react-lang";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LabDataContext } from "@/lab/context";
import { library } from "@/lab/library";
import type { BuildEvent, ExperimentSpec, SourceInfo } from "@/lab/types";

type StageKey = "retrieve" | "identify" | "build";
type StageState = { status: "idle" | "active" | "done" | "error"; detail?: string };
const STAGES: Array<{ key: StageKey; label: string; who: string }> = [
  { key: "retrieve", label: "Retrieve source", who: "Monid" },
  { key: "identify", label: "Identify claim", who: "Model + checks" },
  { key: "build", label: "Build experiment", who: "OpenUI" },
];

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
  const abortRef = useRef<AbortController | null>(null);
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
      setRunning(true);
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
              case "done":
                break;
            }
          }
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError({ message: "Connection lost while building. Try again.", retryable: true });
      } finally {
        setStreaming(false);
        setRunning(false);
      }
    },
    [],
  );

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || running) return;
    void build(url, showClaim ? claim : "");
  };

  const reset = () => {
    abortRef.current?.abort();
    setRunning(false);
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

  return (
    <div className="cl-app">
      <header className="cl-top">
        <Link href="/" className="cl-brand" aria-label="CounterLab home">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden>
            <rect width="32" height="32" rx="7" fill="currentColor" />
            <path d="M11 7h10M13 7v7l-5 9a2 2 0 0 0 1.8 3h12.4a2 2 0 0 0 1.8-3l-5-9V7" fill="none" stroke="var(--cl-paper)" strokeWidth="2" strokeLinejoin="round" />
            <path d="M10.5 20h11" stroke="var(--cl-gold)" strokeWidth="2" />
          </svg>
          CounterLab
        </Link>
        <span className="cl-top-note">Monid retrieves · OpenUI composes · your browser computes</span>
      </header>

      <main>
        <section className="cl-hero">
          <h1>
            Turn a claim into an <em>experiment</em>, not a chat answer.
          </h1>
          <p className="cl-hero-sub">
            Paste an educational video. CounterLab pins down the claim it makes and the assumptions underneath it, then builds a lab
            where you change one assumption and see exactly when the claim stops being true.
          </p>

          <form className="cl-form" onSubmit={onSubmit}>
            <label htmlFor="cl-url" className="cl-label">
              YouTube video
            </label>
            <div className="cl-form-row">
              <input
                id="cl-url"
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="https://www.youtube.com/watch?v=…"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
              <button type="submit" className="cl-btn cl-btn-primary cl-btn-lg" disabled={running || !url.trim()}>
                {running ? "Building…" : "Build experiment"}
              </button>
            </div>
            <div className="cl-form-extra">
              <button
                type="button"
                className="cl-linkbtn"
                aria-expanded={showClaim}
                aria-controls="cl-claim-box"
                onClick={() => setShowClaim((v) => !v)}
              >
                {showClaim ? "− Use the video's own claim" : "+ Test a specific claim instead"}
              </button>
              <span className="cl-samples">
                Try a sample:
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
                    <strong>{s.label}</strong> <span>{s.sub}</span>
                  </button>
                ))}
              </span>
            </div>
            {showClaim ? (
              <div id="cl-claim-box" className="cl-claimbox">
                <label htmlFor="cl-claim" className="cl-label">
                  Claim to test <span className="cl-muted">(optional, max 280 characters)</span>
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
          <p className="cl-scope">
            Supported experiment families today: <strong>Monty Hall host protocols</strong> and <strong>ideal projectile range</strong>.
            Other sources get an honest &ldquo;not supported&rdquo;.
          </p>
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
                        {st.status === "active" && st.detail ? ` · ${st.detail}` : ""}
                      </span>
                    </span>
                  </li>
                );
              })}
              <li className="cl-stage-time" aria-live="off">
                {running ? `${elapsed}s` : null}
              </li>
            </ol>
            <p className="cl-sr" aria-live="polite">
              {STAGES.filter((s) => stages[s.key].status === "active").map((s) => `${s.label} in progress`).join(". ")}
            </p>

            {source ? <RetrievalLog source={source} /> : null}

            {error ? (
              <div className="cl-alert is-error" role="alert">
                <strong>Couldn&apos;t build this experiment.</strong>
                <p>{error.message}</p>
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
                <strong>Not a supported experiment yet.</strong>
                <p>{unsupported}</p>
                <p className="cl-muted">
                  CounterLab only builds labs it can compute rigorously: the Monty Hall problem and ideal projectile range. You can add a
                  specific claim from one of those families and try again.
                </p>
                <div className="cl-alert-actions">
                  <button
                    type="button"
                    className="cl-btn cl-btn-primary"
                    onClick={() => {
                      setShowClaim(true);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    Add a claim
                  </button>
                  <button type="button" className="cl-btn cl-btn-ghost" onClick={reset}>
                    Start over
                  </button>
                </div>
              </div>
            ) : null}

            {payload && program ? (
              <div className="cl-workspace">
                <div className="cl-genbar">
                  {meta?.mode === "offline-fixture" ? (
                    <span className="cl-pill is-warn">Stored layout · live generation unavailable</span>
                  ) : (
                    <span className="cl-pill is-live">{streaming ? "OpenUI is generating…" : "Generated live by OpenUI"}</span>
                  )}
                  {meta ? <span className="cl-muted">model {meta.model}</span> : null}
                  {!streaming ? (
                    <span className="cl-muted" aria-live="polite">
                      Controls recompute in your browser · no new model call
                      {recomputes > 0 ? ` · ${recomputes} local update${recomputes === 1 ? "" : "s"}` : ""}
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
                <details className="cl-inspector">
                  <summary>View the generated OpenUI Lang</summary>
                  <p className="cl-muted">
                    This is the program the model streamed. The renderer turns it into the workspace above, using CounterLab&apos;s component
                    library; every number comes from the deterministic kernels, not the model.
                  </p>
                  <pre>{program}</pre>
                </details>
                <div className="cl-again">
                  <button type="button" className="cl-btn cl-btn-ghost" onClick={reset}>
                    New experiment
                  </button>
                </div>
              </div>
            ) : running && !error && !unsupported ? (
              <div className="cl-skeleton" aria-hidden>
                <div />
                <div />
                <div />
              </div>
            ) : null}
          </section>
        ) : (
          <HowItWorks />
        )}
      </main>
      <footer className="cl-foot">
        <span>
          CounterLab · built for Burn the Chat ·{" "}
          <a href="https://github.com/renish5609-beep/counterlab" target="_blank" rel="noopener noreferrer">
            source on GitHub
          </a>
        </span>
        <span className="cl-muted">Simulations test a stated model. They are not verdicts on a video or its creator.</span>
      </footer>
    </div>
  );
}

function RetrievalLog({ source }: { source: SourceInfo }) {
  return (
    <details className="cl-log">
      <summary>
        <span className="cl-pill is-ok">Monid</span> {source.traces.filter((t) => t.status === "ok").length} of {source.traces.length} sources
        retrieved for <em>{source.title}</em>
      </summary>
      <table className="cl-table cl-log-table">
        <thead>
          <tr>
            <th scope="col">Monid tool</th>
            <th scope="col">Result</th>
            <th scope="col">Mode</th>
            <th scope="col">Time</th>
          </tr>
        </thead>
        <tbody>
          {source.traces.map((t) => (
            <tr key={t.tool}>
              <td>
                <code>{t.tool}</code>
              </td>
              <td>
                {t.status === "ok" ? "retrieved" : t.status === "unavailable" ? "not available" : "failed"}
                {t.httpStatus ? <span className="cl-muted"> · HTTP {t.httpStatus}</span> : null}
                {t.note && t.status !== "ok" ? <span className="cl-muted"> · {t.note}</span> : null}
              </td>
              <td>{t.mode === "live" ? "live call" : t.mode === "cached" ? "cached result" : "offline fixture"}</td>
              <td>{t.retrievedAt ? new Date(t.retrievedAt).toLocaleTimeString("en-US") : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function HowItWorks() {
  return (
    <section className="cl-how" aria-label="How it works">
      <div>
        <span className="cl-how-num">1</span>
        <h2>Retrieve</h2>
        <p>Monid fetches the video&apos;s metadata, captions and top comments. Nothing is invented if a source is missing.</p>
      </div>
      <div>
        <span className="cl-how-num">2</span>
        <h2>Pin down</h2>
        <p>A model names the testable claim; CounterLab checks the quoted excerpt really appears in the captions and lists the exact assumptions.</p>
      </div>
      <div>
        <span className="cl-how-num">3</span>
        <h2>Experiment</h2>
        <p>OpenUI generates a lab for this claim. Move a control and validated kernels recompute instantly, with no further AI call.</p>
      </div>
    </section>
  );
}
