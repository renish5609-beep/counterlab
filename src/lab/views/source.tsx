"use client";
import { useLabData } from "../context";
import { FAMILY_INFO } from "../families";
import { fmtTime } from "./format";

export function SourceCardView() {
  const data = useLabData();
  if (!data) return null;
  const { source } = data;
  const retrieved = source.traces.find((t) => t.retrievedAt)?.retrievedAt;
  return (
    <aside className="cl-source" aria-label="Source">
      <div className="cl-source-main">
        {source.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="cl-thumb" src={source.thumbnailUrl} alt="" width={120} height={68} onError={(e) => (e.currentTarget.style.display = "none")} />
        ) : null}
        <div>
          <span className="cl-eyebrow">Source video</span>
          <a className="cl-source-title" href={source.url} target="_blank" rel="noopener noreferrer">
            {source.title}
          </a>
          <span className="cl-muted">
            {source.channel}
            {source.durationSeconds ? ` · ${fmtTime(source.durationSeconds * 1000)}` : ""}
          </span>
        </div>
      </div>
      <ul className="cl-prov">
        <li>
          <span className={"cl-pill " + (source.captions === "retrieved" ? "is-ok" : "is-off")}>
            Captions {source.captions === "retrieved" ? `retrieved${source.captionLanguage ? ` (${source.captionLanguage})` : ""}` : "unavailable"}
          </span>
        </li>
        <li>
          <span className={"cl-pill " + (source.comments === "retrieved" ? "is-ok" : "is-off")}>
            Comments {source.comments === "retrieved" ? `retrieved (top ${source.commentCount})` : "unavailable"}
          </span>
        </li>
        {retrieved ? (
          <li className="cl-muted">
            Retrieved via Monid ·{" "}
            <time dateTime={retrieved}>{new Date(retrieved).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</time>
          </li>
        ) : null}
      </ul>
    </aside>
  );
}

export function ClaimCardView({ label }: { label?: string }) {
  const data = useLabData();
  if (!data) return null;
  const { spec, source } = data;
  const ev = spec.evidence;
  const at = ev?.startMs !== undefined ? Math.floor(ev.startMs / 1000) : undefined;
  return (
    <section className="cl-claim" aria-label="Claim under test">
      <span className="cl-eyebrow">{label || "Claim under test"}</span>
      <p className="cl-claim-text">{spec.claim}</p>
      <p className="cl-claim-meta">
        {spec.claimOrigin === "user" ? (
          <span className="cl-pill is-user">Provided by you</span>
        ) : (
          spec.claimOrigin === "standard" ? (
            <span className="cl-pill is-default">Standard statement of the problem · not quoted from the video</span>
          ) : (
            <span className="cl-pill is-extracted">Paraphrased from the video by the model</span>
          )
        )}
        {ev ? (
          <>
            {" "}
            Transcript excerpt
            {at !== undefined ? (
              <>
                {" at "}
                <a href={`https://www.youtube.com/watch?v=${source.videoId}&t=${at}s`} target="_blank" rel="noopener noreferrer">
                  {fmtTime(ev.startMs!)}
                </a>
              </>
            ) : null}
            : <q className="cl-quote">{ev.quote}</q>
          </>
        ) : null}
      </p>
    </section>
  );
}

export function AssumptionsView({ state }: { state: unknown }) {
  const data = useLabData();
  if (!data) return null;
  const info = FAMILY_INFO[data.spec.family];
  const broken = data.spec.family === "monty_hall" ? state === "random" : Number(state) > 0;
  const srcs = data.spec.assumptionSources ?? [];
  const vid = data.source.videoId;
  return (
    <div className="cl-assume">
      <span className="cl-eyebrow">Assumptions</span>
      <ol>
        {info.assumptions.map((a) => {
          const off = Boolean(a.variable && broken);
          const src = srcs.find((x) => x.id === a.id);
          const at = src?.startMs !== undefined ? Math.floor(src.startMs / 1000) : undefined;
          return (
            <li key={a.id} className={(a.variable ? "is-variable" : "") + (off ? " is-off" : "")}>
              <span className="cl-assume-text">{a.text}</span>
              <span className="cl-assume-prov">
                {off ? (
                  <span className="cl-tagline is-user">Changed by you</span>
                ) : src?.origin === "source" ? (
                  <span className="cl-tagline is-source">
                    Stated in the video
                    {at !== undefined ? (
                      <>
                        {" at "}
                        <a href={`https://www.youtube.com/watch?v=${vid}&t=${at}s`} target="_blank" rel="noopener noreferrer">
                          {fmtTime(src.startMs!)}
                        </a>
                      </>
                    ) : null}
                  </span>
                ) : (
                  <span className="cl-tagline is-default">Standard model assumption · not stated in the video</span>
                )}
                {a.variable && !off ? <span className="cl-tagline is-hint">you can change this</span> : null}
              </span>
              {!off && src?.origin === "source" && src.quote ? <q className="cl-assume-quote">{src.quote.replace(/[.,;:!?…]+$/, "")}</q> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function ViewerQuestionsView({ title }: { title?: string }) {
  const data = useLabData();
  const qs = data?.spec.viewerQuestions ?? [];
  if (!qs.length) return null;
  return (
    <section className="cl-viewers" aria-label="Viewer questions">
      <span className="cl-eyebrow">{title || "What viewers asked"}</span>
      <ul>
        {qs.map((q, i) => (
          <li key={i}>
            <span>{q.paraphrase}</span>{" "}
            <a href={q.commentUrl} target="_blank" rel="noopener noreferrer" className="cl-muted">
              original comment ↗
            </a>
          </li>
        ))}
      </ul>
      <p className="cl-footnote">Paraphrased from the video&apos;s top comments. These are things people asked, and a pile of likes doesn&apos;t make one right.</p>
    </section>
  );
}

export function LimitsView() {
  const data = useLabData();
  if (!data) return null;
  return (
    <section className="cl-limits" aria-label="What this does not establish">
      <span className="cl-eyebrow">What this does not establish</span>
      <p>{FAMILY_INFO[data.spec.family].limits}</p>
    </section>
  );
}
