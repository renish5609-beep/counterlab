"use client";
import { useMemo } from "react";
import { range as rangeAt, solveProjectile, trajectory, type ProjectileResult } from "@/kernels/projectile";
import { num } from "./format";

function useSolve(angle: unknown, speed: unknown, height: unknown) {
  return useMemo(() => solveProjectile(angle, speed, height), [angle, speed, height]);
}

export function TrajectoryPlotView(props: { angle: unknown; speed: unknown; height: unknown; compare?: string }) {
  const s = useSolve(props.angle, props.speed, props.height);
  const compare = props.compare ?? "both";
  const showOpt = compare === "optimal" || compare === "both";
  // The 45° reference is hidden only when it would sit exactly on the user's own path.
  const show45 = (compare === "45" || (compare === "both" && Math.abs(s.optimalAngle - 45) > 0.05)) && Math.abs(s.angleDeg - 45) > 0.05;
  const paths = useMemo(() => {
    const base = { speed: s.speed, height: s.height };
    return {
      cur: trajectory({ ...base, angleDeg: s.angleDeg }),
      opt: trajectory({ ...base, angleDeg: s.optimalAngle }),
      a45: trajectory({ ...base, angleDeg: 45 }),
    };
  }, [s]);
  const all = [...paths.cur, ...(showOpt ? paths.opt : []), ...(show45 ? paths.a45 : [])];
  const maxX = Math.max(1, ...all.map((p) => p.x)) * 1.08;
  const maxY = Math.max(1, ...all.map((p) => p.y)) * 1.15;
  // One metre is the same length on both axes, so path shapes are true to life, unless that would
  // make the plot unreadably flat or tall; then the vertical axis is stretched and the factor is shown.
  const W = 600, L = 48, R = 16, T = 14, B = 38;
  const PW = W - L - R;
  const trueH = (PW * maxY) / maxX;
  const PH = Math.min(340, Math.max(140, trueH));
  const exaggeration = PH / trueH;
  const H = PH + T + B;
  const x = (v: number) => L + (PW * v) / maxX;
  const y = (v: number) => T + PH * (1 - v / maxY);
  const d = (pts: Array<{ x: number; y: number }>) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(" ");
  const xt = niceTicks(maxX), yt = niceTicks(maxY);
  return (
    <figure className="cl-figure">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Trajectory at ${num(s.angleDeg, 1)} degrees: lands ${num(s.range, 1)} m away. Best angle for this height is ${num(s.optimalAngle, 1)} degrees, reaching ${num(s.optimalRange, 1)} m.`}
      >
        {yt.map((v) => (
          <g key={"y" + v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="cl-grid" />
            <text x={L - 6} y={y(v) + 4} className="cl-axis" textAnchor="end">{v}</text>
          </g>
        ))}
        {xt.map((v) => (
          <text key={"x" + v} x={x(v)} y={H - 20} className="cl-axis" textAnchor="middle">{v}</text>
        ))}
        <text x={(W + L) / 2} y={H - 4} className="cl-axis" textAnchor="middle">horizontal distance (m)</text>
        <text x={12} y={T + 8} className="cl-axis" transform={`rotate(-90 12 ${T + 8})`} textAnchor="end">height (m)</text>
        <text x={W - R} y={T + 10} className="cl-axis" textAnchor="end">
          {Math.abs(exaggeration - 1) < 0.05 ? "true scale: 1 m = 1 m on both axes" : exaggeration > 1 ? `height drawn ×${num(exaggeration, exaggeration < 10 ? 1 : 0)} taller than true scale` : `height drawn at ×${num(exaggeration, 2)} of true scale`}
        </text>
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="cl-groundline" />
        {s.height > 0 ? <rect x={L - 6} y={y(s.height)} width={8} height={y(0) - y(s.height)} className="cl-platform" /> : null}
        {show45 ? <path d={d(paths.a45)} className="cl-traj is-45" /> : null}
        {showOpt ? <path d={d(paths.opt)} className="cl-traj is-opt" /> : null}
        <path d={d(paths.cur)} className="cl-traj is-cur" />
        <circle cx={x(s.range)} cy={y(0)} r={5} className="cl-land is-cur" />
        {showOpt ? <circle cx={x(s.optimalRange)} cy={y(0)} r={4} className="cl-land is-opt" /> : null}
      </svg>
      <figcaption className="cl-legend-line">
        <span className="cl-line-key is-cur" /> your launch · {num(s.angleDeg, 1)}° → {num(s.range, 1)} m
        {showOpt ? (
          <>
            <span className="cl-line-key is-opt" /> best angle · {num(s.optimalAngle, 1)}° → {num(s.optimalRange, 1)} m
          </>
        ) : null}
        {show45 ? (
          <>
            <span className="cl-line-key is-45" /> 45° → {num(s.range45, 1)} m
          </>
        ) : null}
      </figcaption>
    </figure>
  );
}

function niceTicks(max: number): number[] {
  const raw = max / 5;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

export function RangeCurveView(props: { angle: unknown; speed: unknown; height: unknown }) {
  const s = useSolve(props.angle, props.speed, props.height);
  const pts = useMemo(() => {
    const out: Array<{ a: number; r: number }> = [];
    for (let a = 0; a <= 90; a += 1) out.push({ a, r: rangeAt({ angleDeg: a, speed: s.speed, height: s.height }) });
    return out;
  }, [s.speed, s.height]);
  const maxR = Math.max(1, ...pts.map((p) => p.r)) * 1.1;
  const W = 600, H = 220, L = 48, R = 16, T = 14, B = 38;
  const x = (a: number) => L + ((W - L - R) * a) / 90;
  const y = (r: number) => T + (H - T - B) * (1 - r / maxR);
  const yt = niceTicks(maxR);
  return (
    <figure className="cl-figure">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Range for every launch angle at ${num(s.speed, 0)} m/s from ${num(s.height, 1)} m. Peak at ${num(s.optimalAngle, 1)} degrees.`}>
        {yt.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="cl-grid" />
            <text x={L - 6} y={y(v) + 4} className="cl-axis" textAnchor="end">{v}</text>
          </g>
        ))}
        {[0, 15, 30, 45, 60, 75, 90].map((a) => (
          <text key={a} x={x(a)} y={H - 20} className="cl-axis" textAnchor="middle">{a}°</text>
        ))}
        <text x={(W + L) / 2} y={H - 4} className="cl-axis" textAnchor="middle">launch angle → range (m)</text>
        <line x1={x(45)} x2={x(45)} y1={T} y2={y(0)} className="cl-ref is-45" />
        <text x={x(45) + 4} y={T + 10} className="cl-axis">45°</text>
        <path d={pts.map((p, i) => `${i ? "L" : "M"}${x(p.a).toFixed(1)},${y(p.r).toFixed(1)}`).join(" ")} className="cl-line is-curve" />
        <line x1={x(s.optimalAngle)} x2={x(s.optimalAngle)} y1={y(s.optimalRange)} y2={y(0)} className="cl-ref is-opt" />
        <circle cx={x(s.optimalAngle)} cy={y(s.optimalRange)} r={5} className="cl-land is-opt" />
        <circle cx={x(s.angleDeg)} cy={y(s.range)} r={6} className="cl-land is-cur" />
      </svg>
      <figcaption className="cl-legend-line">
        <span className="cl-dot-key is-cur" /> your angle <span className="cl-dot-key is-opt" /> peak (best angle) · dashed line marks 45°
      </figcaption>
    </figure>
  );
}

export function ProjectileMetricsView(props: { angle: unknown; speed: unknown; height: unknown }) {
  const s = useSolve(props.angle, props.speed, props.height);
  const items: Array<[string, string, string?]> = [
    ["Range", `${num(s.range, 2)} m`],
    ["Flight time", `${num(s.time, 2)} s`],
    ["Peak height", `${num(s.maxHeight, 2)} m`],
    ["Best angle here", `${num(s.optimalAngle, 1)}°`, s.height === 0 ? "exactly 45° at h = 0" : `below 45° because h = ${num(s.height, 1)} m`],
    ["Your angle vs best", `${s.angleDelta >= 0 ? "+" : ""}${num(s.angleDelta, 1)}°`],
    ["Share of best range", `${num(s.efficiency * 100, 1)}%`],
  ];
  const gap = 45 - s.optimalAngle;
  return (
    <div className="cl-pinsight-wrap">
    <div className="cl-pinsight" aria-live="polite">
      <span className="cl-pinsight-big">{num(s.optimalAngle, 1)}°</span>
      <span className="cl-pinsight-say">
        is the best angle from <strong>{num(s.height, s.height % 1 ? 1 : 0)} m</strong> up at {num(s.speed, 0)} m/s
        <span className="cl-pinsight-sub">
          {gap < 0.05 ? "The 45° rule holds: launch and landing heights match." : `The 45° rule is off by ${num(gap, 1)}°; 45° reaches ${num(s.range45, 1)} m, the best angle ${num(s.optimalRange, 1)} m.`}
        </span>
      </span>
    </div>
    <dl className="cl-metrics">
      {items.map(([k, v, hint]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
          {hint ? <dd className="cl-muted cl-metric-hint">{hint}</dd> : null}
        </div>
      ))}
    </dl>
    </div>
  );
}

export function projectileExplanation(s: ProjectileResult) {
  if (s.height === 0) {
    return {
      headline: "At equal launch and landing height, 45° gives the longest range.",
      body: `Range is v²·sin(2θ)/g, and sin(2θ) peaks when 2θ = 90°. At ${num(s.speed, 0)} m/s that is ${num(s.optimalRange, 1)} m. Raise the launch height to see the claim's key assumption break.`,
    };
  }
  return {
    headline: `From ${num(s.height, 1)} m up, the best angle drops to ${num(s.optimalAngle, 1)}°.`,
    body: `A raised launch gives extra fall time no matter the angle, so it pays to put more speed into horizontal motion. The best angle is arctan(v / √(v² + 2gh)). Here 45° reaches ${num(s.range45, 1)} m, while ${num(s.optimalAngle, 1)}° reaches ${num(s.optimalRange, 1)} m. The 45° rule holds only when h = 0.`,
  };
}

export function ProjectileExplainerView(props: { angle: unknown; speed: unknown; height: unknown }) {
  const s = useSolve(props.angle, props.speed, props.height);
  const e = projectileExplanation(s);
  return (
    <div className="cl-explainer" aria-live="polite">
      <p className="cl-explainer-head">{e.headline}</p>
      <p>{e.body}</p>
    </div>
  );
}
