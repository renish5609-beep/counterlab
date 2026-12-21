"use client";
import { useMemo, useState } from "react";
import { fractionValue, montyExact, simulateMonty, type HostProtocol, type MontyTrial } from "@/kernels/montyHall";
import { int, pct } from "./format";

const DOOR_NAMES = ["A", "B", "C"];

function useSim(protocol: unknown, trials: unknown, seed: unknown) {
  return useMemo(() => simulateMonty(protocol, trials, seed), [protocol, trials, seed]);
}

function Door({ i, t, phase }: { i: number; t: MontyTrial; phase: "pick" | "reveal" | "result" }) {
  const picked = t.pick === i;
  // The host has not acted during the pick step: nothing may hint at which door he opens.
  const opened = phase !== "pick" && t.opened === i;
  const showContents = phase === "result" || (phase === "reveal" && opened);
  const isCar = t.prize === i;
  const switchTarget = t.switchTo === i;
  const label = `Door ${DOOR_NAMES[i]}${picked ? ", first pick" : ""}${opened ? ", opened by host" : ""}${
    showContents ? (isCar ? ", car" : ", goat") : ""
  }${phase !== "pick" && switchTarget ? ", switch target" : ""}`;
  return (
    <div
      className={
        "cl-door" +
        (picked ? " is-picked" : "") +
        (opened ? " is-opened" : "") +
        (showContents && isCar ? " has-car" : "")
      }
      role="img"
      aria-label={label}
    >
      <div className="cl-door-frame">
        <div className="cl-door-panel">
          <span className="cl-door-name">{DOOR_NAMES[i]}</span>
        </div>
        <div className="cl-door-inside" aria-hidden>
          {showContents ? (isCar ? <CarGlyph /> : <GoatGlyph />) : null}
        </div>
      </div>
      <div className="cl-door-tags" aria-hidden>
        {picked ? <span className="cl-tag cl-tag-pick">first pick</span> : null}
        {opened ? <span className="cl-tag cl-tag-open">host opened</span> : null}
        {phase !== "pick" && switchTarget ? <span className="cl-tag cl-tag-switch">switch →</span> : null}
      </div>
    </div>
  );
}

function CarGlyph() {
  return (
    <svg viewBox="0 0 48 28" width="44" height="26" aria-hidden>
      <path d="M4 20 L8 11 Q10 7 15 7 L31 7 Q36 7 39 11 L44 16 L44 21 L4 21 Z" fill="currentColor" />
      <circle cx="13" cy="22" r="4" fill="var(--cl-ink)" />
      <circle cx="36" cy="22" r="4" fill="var(--cl-ink)" />
    </svg>
  );
}
function GoatGlyph() {
  return (
    <svg viewBox="0 0 48 32" width="40" height="28" aria-hidden>
      <path
        d="M10 14 Q8 6 14 5 L16 10 L30 10 Q38 10 40 16 L40 24 L37 24 L37 30 L34 30 L34 24 L18 24 L18 30 L15 30 L15 24 Q10 22 10 14 Z"
        fill="currentColor"
      />
      <path d="M14 5 Q12 1 17 2" stroke="currentColor" strokeWidth="2" fill="none" />
    </svg>
  );
}

export function DoorStageView({ protocol, trials, seed }: { protocol: unknown; trials: unknown; seed: unknown }) {
  const sim = useSim(protocol, trials, seed);
  const [cursor, setCursor] = useState<number | null>(null);
  // Start on step 1 so the first thing shown is an unplayed game, never an outcome.
  const [phase, setPhase] = useState<"pick" | "reveal" | "result">("pick");
  const idx = cursor === null || cursor >= sim.recent.length ? sim.recent.length - 1 : cursor;
  const t = sim.recent[idx];
  if (!t) return null;
  const gameNo = sim.trials - (sim.recent.length - 1 - idx);
  let verdict: string;
  if (t.carRevealed) verdict = "The host revealed the car. No real choice is left, so this game is excluded from the stay-vs-switch comparison.";
  else if (t.pick === t.prize) verdict = "Staying wins this game; switching loses.";
  else verdict = "Switching wins this game; staying loses.";
  return (
    <div className="cl-stage">
      <div className="cl-stage-head">
        <span className="cl-eyebrow">
          Game {int(gameNo)} of {int(sim.trials)} · {sim.protocol === "knowing" ? "knowing host" : "random host"}
        </span>
        <div className="cl-stage-phases" role="group" aria-label="Show game step">
          {(["pick", "reveal", "result"] as const).map((p, k) => (
            <button
              key={p}
              type="button"
              className={"cl-chip" + (phase === p ? " is-on" : "")}
              aria-pressed={phase === p}
              onClick={() => setPhase(p)}
            >
              {k + 1}. {p === "pick" ? "Pick" : p === "reveal" ? "Host opens" : "Outcome"}
            </button>
          ))}
        </div>
      </div>
      <div className="cl-doors">
        {[0, 1, 2].map((i) => (
          <Door key={i} i={i} t={t} phase={phase} />
        ))}
      </div>
      <p className="cl-stage-verdict" aria-live="polite">
        {phase === "pick"
          ? `The contestant picks door ${DOOR_NAMES[t.pick]}.`
          : phase === "reveal"
            ? `The host opens door ${DOOR_NAMES[t.opened]}${t.carRevealed ? " and it hides the car." : " and it hides a goat."}`
            : verdict}
      </p>
      <div className="cl-strip" role="group" aria-label="Last simulated games">
        <span className="cl-strip-label">Last {sim.recent.length} games</span>
        {sim.recent.map((r, k) => {
          const kind = r.carRevealed ? "x" : r.pick === r.prize ? "stay" : "switch";
          return (
            <button
              key={k}
              type="button"
              className={`cl-strip-cell is-${kind}` + (k === idx ? " is-current" : "")}
              aria-label={`Game ${int(sim.trials - (sim.recent.length - 1 - k))}: ${
                kind === "x" ? "car revealed, excluded" : kind === "stay" ? "stay wins" : "switch wins"
              }`}
              aria-pressed={k === idx}
              onClick={() => {
                setCursor(k);
                setPhase("result");
              }}
            >
              {kind === "x" ? "×" : kind === "stay" ? "S" : "W"}
            </button>
          );
        })}
      </div>
      <p className="cl-legend-line">
        <span className="cl-key is-stay">S</span> stay wins <span className="cl-key is-switch">W</span> switch wins
        <span className="cl-key is-x">×</span> car revealed (excluded)
      </p>
    </div>
  );
}

function FractionText({ num, den }: { num: number; den: number }) {
  return (
    <span className="cl-frac">
      <sup>{num}</sup>⁄<sub>{den}</sub>
    </span>
  );
}

export function MontyResultsView({ protocol, trials, seed }: { protocol: unknown; trials: unknown; seed: unknown }) {
  const sim = useSim(protocol, trials, seed);
  const exact = montyExact(sim.protocol);
  const rows = [
    { key: "stay", label: "Stay with first pick", exact: exact.stay, wins: sim.stayWins, rate: sim.stayRate },
    { key: "switch", label: "Switch doors", exact: exact.switch, wins: sim.switchWins, rate: sim.switchRate },
  ] as const;
  const conditional = sim.protocol === "random";
  return (
    <div className="cl-results">
      <table className="cl-table">
        <caption className="cl-sr">
          Exact probability compared with seeded simulation for each strategy
        </caption>
        <thead>
          <tr>
            <th scope="col">Strategy</th>
            <th scope="col">
              Exact <span className="cl-th-sub">{conditional ? "given a goat is shown" : "theory"}</span>
            </th>
            <th scope="col">
              Simulated <span className="cl-th-sub">wins / games counted</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">
                <span className={`cl-swatch is-${r.key}`} aria-hidden />
                {r.label}
              </th>
              <td>
                <FractionText {...r.exact} /> <span className="cl-muted">= {pct(fractionValue(r.exact))}</span>
              </td>
              <td>
                {sim.goatRevealed > 0 ? (
                  <>
                    <strong className="cl-big">{pct(r.rate)}</strong>
                    <span className="cl-muted">
                      {" "}
                      {int(r.wins)} / {int(sim.goatRevealed)}
                    </span>
                  </>
                ) : (
                  <span className="cl-muted">No goat reveals in this sample</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="cl-bars" aria-hidden>
        {rows.map((r) => (
          <div key={r.key} className="cl-bar-row">
            <span className="cl-bar-label">{r.key === "stay" ? "Stay" : "Switch"}</span>
            <div className="cl-bar-track">
              <div className={`cl-bar is-${r.key}`} style={{ width: `${(r.rate ?? 0) * 100}%` }} />
              <div className="cl-bar-theory" style={{ left: `${(fractionValue(r.exact) ?? 0) * 100}%` }} />
            </div>
            <span className="cl-bar-val">{pct(r.rate)}</span>
          </div>
        ))}
        <p className="cl-legend-line">
          <span className="cl-theory-key" /> exact value marker
        </p>
      </div>
      <dl className="cl-counts">
        <div>
          <dt>Games simulated</dt>
          <dd>{int(sim.trials)}</dd>
        </div>
        <div>
          <dt>Goat shown (counted)</dt>
          <dd>{int(sim.goatRevealed)}</dd>
        </div>
        <div className={conditional ? "is-warn" : ""}>
          <dt>Car shown (excluded)</dt>
          <dd>
            {int(sim.excluded)}
            {conditional ? <span className="cl-muted"> · exact share <FractionText {...exact.carReveal} /></span> : null}
          </dd>
        </div>
        <div>
          <dt>Seed</dt>
          <dd>{sim.seed}</dd>
        </div>
      </dl>
      <p className="cl-footnote">
        Exact values come from enumerating every equally likely game. Simulated values are a seeded
        pseudo-random sample, so they wobble around the exact values and repeat exactly for the same seed.
      </p>
    </div>
  );
}

export function ConvergenceView({ protocol, trials, seed }: { protocol: unknown; trials: unknown; seed: unknown }) {
  const sim = useSim(protocol, trials, seed);
  const exact = montyExact(sim.protocol);
  const W = 560, H = 220, L = 44, R = 12, T = 14, B = 34;
  const n = sim.trials;
  const x = (t: number) => L + ((W - L - R) * (n <= 1 ? 1 : Math.log10(t) / Math.log10(n)));
  const y = (v: number) => T + (H - T - B) * (1 - v);
  const path = (k: "stayRate" | "switchRate") =>
    sim.series
      .filter((p) => p[k] !== null)
      .map((p, i) => `${i ? "L" : "M"}${x(p.trial).toFixed(1)},${y(p[k] as number).toFixed(1)}`)
      .join(" ");
  const sw = fractionValue(exact.switch)!;
  const st = fractionValue(exact.stay)!;
  const ticks = [1, 10, 100, 1000, 10000, 100000].filter((t) => t <= n);
  return (
    <figure className="cl-figure">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Running win rate as games accumulate. Switch ends at ${pct(sim.switchRate)}, stay at ${pct(sim.stayRate)}; exact values ${pct(sw)} and ${pct(st)}.`}>
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="cl-grid" />
            <text x={L - 6} y={y(v) + 4} className="cl-axis" textAnchor="end">
              {v * 100}%
            </text>
          </g>
        ))}
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 14} className="cl-axis" textAnchor="middle">
            {int(t)}
          </text>
        ))}
        <text x={(W + L) / 2} y={H - 1} className="cl-axis" textAnchor="middle">
          games played (log scale)
        </text>
        <line x1={L} x2={W - R} y1={y(sw)} y2={y(sw)} className="cl-ref is-switch" />
        {st !== sw ? <line x1={L} x2={W - R} y1={y(st)} y2={y(st)} className="cl-ref is-stay" /> : null}
        <path d={path("stayRate")} className="cl-line is-stay" />
        <path d={path("switchRate")} className="cl-line is-switch" />
      </svg>
      <figcaption className="cl-legend-line">
        <span className="cl-line-key is-switch" /> switch (running) <span className="cl-line-key is-stay" /> stay (running)
        <span className="cl-line-key is-ref" /> exact
      </figcaption>
    </figure>
  );
}

export function montyExplanation(protocol: HostProtocol, sim: ReturnType<typeof simulateMonty>) {
  if (protocol === "knowing") {
    return {
      headline: "Switching wins about two games in three.",
      body: `Your first pick is right 1 time in 3. The host's goat reveal never depends on luck: he always avoids the car. So the other 2 in 3 of the time, the car must be behind the one door he left closed. In this run switching won ${int(sim.switchWins)} of ${int(sim.goatRevealed)} games (${pct(sim.switchRate)}).`,
    };
  }
  return {
    headline: "With a random host, a goat reveal makes it a coin flip.",
    body: `A host who doesn't know opens the car 1 time in 3 (here ${int(sim.excluded)} of ${int(sim.trials)} games), and those games leave nothing to decide. The games where he happens to show a goat are disproportionately ones where your first pick was the car, which cancels switching's advantage: stay and switch each win 1/2. In the ${int(sim.goatRevealed)} counted games, switching won ${pct(sim.switchRate)}.`,
  };
}

export function MontyExplainerView({ protocol, trials, seed }: { protocol: unknown; trials: unknown; seed: unknown }) {
  const sim = useSim(protocol, trials, seed);
  const e = montyExplanation(sim.protocol, sim);
  return (
    <div className="cl-explainer" aria-live="polite">
      <p className="cl-explainer-head">{e.headline}</p>
      <p>{e.body}</p>
    </div>
  );
}
