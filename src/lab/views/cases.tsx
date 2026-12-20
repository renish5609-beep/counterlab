"use client";
import { useMemo, useState } from "react";
import { montyCases, reduce, type MontyCase } from "@/kernels/montyHall";

const D = ["A", "B", "C"];

function MiniDoor({ i, c }: { i: number; c: MontyCase }) {
  const picked = i === 0;
  const opened = c.opened === i;
  const car = c.car === i;
  return (
    <span
      className={
        "cl-mdoor" + (picked ? " is-picked" : "") + (opened ? " is-opened" : "") + (opened && car ? " is-car" : "") + (!opened && car ? " is-hidden-car" : "")
      }
      aria-hidden
    >
      <span className="cl-mdoor-name">{D[i]}</span>
      {opened ? <span className="cl-mdoor-glyph">{car ? "car" : "goat"}</span> : null}
    </span>
  );
}

function describe(c: MontyCase, protocol: "knowing" | "random") {
  const coin = D[c.coin];
  const car = D[c.car];
  const parts: string[] = [`Car behind ${car}. You picked A. The host's coin points at ${coin}.`];
  if (c.pivotal && protocol === "knowing") parts.push(`${coin} hides the car, and the host knows it, so he opens ${D[c.opened]} instead.`);
  else parts.push(`He opens ${D[c.opened]}${c.opened === c.car ? " and reveals the car." : ", a goat."}`);
  if (c.outcome === "void") parts.push("The game is over before you choose, so it can't count toward stay or switch.");
  else if (c.outcome === "stay") parts.push("Staying on A wins.");
  else parts.push(`Switching to ${D[[1, 2].find((d) => d !== c.opened)!]} wins.`);
  return parts.join(" ");
}

export function CaseGridView({ protocol, onProtocol, disabled }: { protocol: unknown; onProtocol?: (p: "knowing" | "random") => void; disabled?: boolean }) {
  const m = useMemo(() => montyCases(protocol), [protocol]);
  const [sel, setSel] = useState<number | null>(null);
  const selected = sel ? m.cases.find((c) => c.n === sel) : undefined;
  const knowing = m.protocol === "knowing";
  return (
    <div className={"cl-cases is-" + m.protocol}>
      <div className="cl-cases-head">
        <div className="cl-cases-answer" aria-live="polite">
          <span className="cl-cases-frac">
            <span className="cl-cases-num">{m.switch}</span>
            <span className="cl-cases-of">of</span>
            <span className="cl-cases-den">{m.counted}</span>
          </span>
          <span className="cl-cases-say">
            counted cases are <strong className="is-switch">switch wins</strong>
            <span className="cl-cases-eq">
              {" "}
              = {reduce(m.switch, m.counted).num}/{reduce(m.switch, m.counted).den}
            </span>
          </span>
        </div>
        {onProtocol ? (
          <div className="cl-seg" role="radiogroup" aria-label="Host behaviour for the six cases">
            {(["knowing", "random"] as const).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={m.protocol === p}
                className={"cl-seg-btn" + (m.protocol === p ? " is-on" : "")}
                disabled={disabled}
                onClick={() => onProtocol(p)}
              >
                {p === "knowing" ? "Host knows" : "Host guesses"}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="cl-tally" aria-hidden>
        {m.cases.map((c) => (
          <span key={c.n} className={`cl-tally-cell is-${c.outcome}` + (c.pivotal ? " is-pivotal" : "")} />
        ))}
      </div>

      <div className="cl-cases-grid" role="group" aria-label="The six equally likely cases, first pick A">
        <span className="cl-cases-axis is-col" aria-hidden />
        <span className="cl-cases-axis is-col" aria-hidden>
          coin says B
        </span>
        <span className="cl-cases-axis is-col" aria-hidden>
          coin says C
        </span>
        {[0, 1, 2].map((car) => (
          <div key={car} className="cl-cases-row" role="presentation">
            <span className="cl-cases-axis is-row" aria-hidden>
              car behind {D[car]}
            </span>
            {m.cases
              .filter((c) => c.car === car)
              .map((c) => (
                <button
                  key={c.n}
                  type="button"
                  className={`cl-case is-${c.outcome}` + (c.pivotal ? " is-pivotal" : "") + (sel === c.n ? " is-sel" : "")}
                  aria-pressed={sel === c.n}
                  aria-label={`Case ${c.n} of 6: ${describe(c, m.protocol)}`}
                  onClick={() => setSel(sel === c.n ? null : c.n)}
                >
                  <span className="cl-case-doors">
                    {[0, 1, 2].map((i) => (
                      <MiniDoor key={i} i={i} c={c} />
                    ))}
                  </span>
                  <span className="cl-case-out">
                    {c.outcome === "void" ? "void · car shown" : c.outcome === "stay" ? "stay wins" : "switch wins"}
                  </span>
                  {c.pivotal ? <span className="cl-case-flag">{knowing ? "host steered" : "removed"}</span> : null}
                </button>
              ))}
          </div>
        ))}
      </div>

      <p className="cl-cases-note" aria-live="polite">
        {selected
          ? `Case ${selected.n}. ${describe(selected, m.protocol)}`
          : knowing
            ? "In the two outlined cases the coin points at the car. A host who knows opens the other door, so both become switch wins: 4 of 6."
            : "In the same two outlined cases a guessing host opens the car. Those games void, removing two switch wins: 2 of the 4 left."}
      </p>
    </div>
  );
}
