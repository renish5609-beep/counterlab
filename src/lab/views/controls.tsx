"use client";
import { useId } from "react";

export function ChoiceGroupView(props: {
  label: string;
  options: Array<{ value: string; label: string; hint?: string }>;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <fieldset className="cl-choice" disabled={props.disabled}>
      <legend className="cl-label">{props.label}</legend>
      <div className="cl-choice-row" role="radiogroup" aria-label={props.label}>
        {props.options.map((o) => {
          const checked = o.value === props.value;
          return (
            <label key={o.value} className={"cl-choice-opt" + (checked ? " is-on" : "")}>
              <input
                type="radio"
                name={id}
                value={o.value}
                checked={checked}
                onChange={() => props.onChange(o.value)}
              />
              <span className="cl-choice-title">
                <span aria-hidden className="cl-choice-dot" />
                {o.label}
              </span>
              {o.hint ? <span className="cl-choice-hint">{o.hint}</span> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function SliderView(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  scale?: "linear" | "log";
}) {
  const id = useId();
  const log = props.scale === "log" && props.min > 0;
  const lmin = Math.log10(Math.max(props.min, 1e-9));
  const lmax = Math.log10(Math.max(props.max, props.min + 1e-9));
  const toPos = (v: number) => (log ? ((Math.log10(Math.max(v, props.min)) - lmin) / (lmax - lmin)) * 1000 : v);
  const fromPos = (p: number) => {
    if (!log) return p;
    const raw = 10 ** (lmin + (p / 1000) * (lmax - lmin));
    const step = props.step > 0 ? props.step : 1;
    const mag = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
    return Math.round(raw / Math.max(step, mag)) * Math.max(step, mag);
  };
  const clamp = (v: number) => Math.min(props.max, Math.max(props.min, v));
  return (
    <div className="cl-slider">
      <div className="cl-slider-head">
        <label className="cl-label" htmlFor={id}>
          {props.label}
        </label>
        <span className="cl-slider-num">
          <input
            type="number"
            aria-label={`${props.label} value`}
            min={props.min}
            max={props.max}
            step={props.step}
            value={props.value}
            disabled={props.disabled}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) props.onChange(clamp(v));
            }}
          />
          {props.unit ? <span className="cl-unit">{props.unit}</span> : null}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={log ? 0 : props.min}
        max={log ? 1000 : props.max}
        step={log ? 1 : props.step}
        value={toPos(props.value)}
        aria-valuetext={`${props.value}${props.unit ? " " + props.unit : ""}`}
        disabled={props.disabled}
        onChange={(e) => props.onChange(clamp(fromPos(Number(e.target.value))))}
      />
      <div className="cl-slider-scale" aria-hidden>
        <span>{props.min.toLocaleString("en-US")}</span>
        {log ? <span>log scale</span> : null}
        <span>{props.max.toLocaleString("en-US")}</span>
      </div>
    </div>
  );
}
