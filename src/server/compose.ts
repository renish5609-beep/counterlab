import "server-only";
import { createParser, generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import { streamText } from "ai";
import librarySpec from "@/generated/spec.json";
import { FAMILY_INFO, FOCI, type Family } from "@/lab/families";
import { promptOptions } from "@/lab/prompt-options";
import type { ExperimentSpec } from "@/lab/types";
import { COMPOSE_EFFORT, gateway, gatewayErrorMessage, gatewayModelId } from "./gateway";

const library = librarySpec as unknown as LibrarySpec;
// Gateway assembles the full prompt from the library spec (cloud: true) and repairs
// OpenUI Lang while it streams (Autofix).
const SYSTEM = generateSystemPrompt({ cloud: true, library, promptOptions });

const CORE: Record<Family, string[]> = {
  monty_hall: ["CaseGrid", "MontyResults"],
  projectile: ["ProjectileMetrics"],
};

export function briefFor(spec: ExperimentSpec) {
  const info = FAMILY_INFO[spec.family];
  const variables = Object.fromEntries(
    Object.entries(info.bindings).map(([k, v]) => [k, `${v.describe}; default ${JSON.stringify(v.default)}`]),
  );
  return `<brief>${JSON.stringify({
    family: spec.family,
    claim: spec.claim,
    question: spec.question,
    focus: spec.focus,
    focusMeans: (FOCI[spec.family] as Record<string, string>)[spec.focus] ?? "",
    variables,
    viewerQuestionsAvailable: spec.viewerQuestions.length > 0,
    claimOrigin: spec.claimOrigin,
    assumptions: info.assumptions.map((a) => ({
      text: a.text,
      changeable: Boolean(a.variable),
      statedInSource: spec.assumptionSources?.find((s) => s.id === a.id)?.origin === "source",
    })),
  })}</brief>`;
}

/** Strip Cloud's stored-message markers and code fences, leaving bare OpenUI Lang. */
export function stripProgram(text: string) {
  const lines = text.split("\n").filter((l) => !l.startsWith("]]>openui:"));
  const joined = lines.join("\n");
  const fence = joined.match(/```(?:openui-lang|openui)?\s*\n([\s\S]*?)(?:```|$)/);
  return (fence ? fence[1] : joined).trim();
}

export interface ProgramCheck {
  ok: boolean;
  problems: string[];
}

/** Allowed values for each binding; also bounds every control and preset that writes it. */
const RANGES: Record<string, { min: number; max: number; int?: boolean } | { oneOf: string[] }> = {
  $protocol: { oneOf: ["knowing", "random"] },
  $trials: { min: 1, max: 100000, int: true },
  $seed: { min: 0, max: 999999, int: true },
  $angle: { min: 0, max: 90 },
  $speed: { min: 1, max: 100 },
  $height: { min: 0, max: 100 },
};

/** Each family visual and the exact, ordered state references its props must be bound to. */
const VISUAL_ARGS: Record<Family, Record<string, [string, string][]>> = {
  monty_hall: {
    CaseGrid: [["protocol", "$protocol"]],
    MontyResults: [["protocol", "$protocol"], ["trials", "$trials"], ["seed", "$seed"]],
    DoorStage: [["protocol", "$protocol"], ["trials", "$trials"], ["seed", "$seed"]],
    Convergence: [["protocol", "$protocol"], ["trials", "$trials"], ["seed", "$seed"]],
    MontyExplainer: [["protocol", "$protocol"], ["trials", "$trials"], ["seed", "$seed"]],
  },
  projectile: {
    TrajectoryPlot: [["angle", "$angle"], ["speed", "$speed"], ["height", "$height"]],
    RangeCurve: [["angle", "$angle"], ["speed", "$speed"], ["height", "$height"]],
    ProjectileMetrics: [["angle", "$angle"], ["speed", "$speed"], ["height", "$height"]],
    ProjectileExplainer: [["angle", "$angle"], ["speed", "$speed"], ["height", "$height"]],
  },
};
const GROUNDING = ["SourceCard", "ClaimCard", "Assumptions", "Limits"];
const CONTROLS = new Set(["ChoiceGroup", "Slider", "SeedControl"]);

type Node = { type?: string; typeName?: string; props?: Record<string, unknown>; partial?: boolean };
type Expr = { k?: string; n?: string; v?: unknown; name?: string; args?: Expr[] };

function inRange(name: string, value: unknown): boolean {
  const r = RANGES[name];
  if (!r) return false;
  if ("oneOf" in r) return typeof value === "string" && r.oneOf.includes(value);
  return typeof value === "number" && Number.isFinite(value) && value >= r.min && value <= r.max && (!r.int || Number.isInteger(value));
}

const isRef = (x: unknown, name?: string): x is Expr =>
  !!x && typeof x === "object" && (x as Expr).k === "StateRef" && (name === undefined || (x as Expr).n === name);
const literal = (x: unknown) => {
  if (x === null || typeof x !== "object") return x;
  const e = x as Expr;
  return e.k === "Num" || e.k === "Str" ? e.v : undefined;
};

/**
 * Validate a finished program against what the browser will actually render: the parsed tree
 * reachable from root, not the raw text. Rejects truncated or unresolved programs, family visuals
 * bound to constants or the wrong variables, missing or out-of-range controls, presets and resets,
 * and missing grounding components.
 */
export function checkProgram(program: string, family: Family): ProgramCheck {
  const problems: string[] = [];
  const parsed = createParser(library.schema as never, library.root).parse(program) as unknown as {
    root?: Node;
    meta: { incomplete?: boolean; unresolved?: string[]; errors: { code: string; message?: string }[] };
    stateDeclarations?: Record<string, unknown>;
  };
  if (parsed.root?.typeName !== "Lab") problems.push("root is not Lab");
  if (parsed.meta.incomplete) problems.push("program is incomplete");
  if (parsed.meta.unresolved?.length) problems.push(`unresolved references: ${parsed.meta.unresolved.join(", ")}`);
  for (const e of parsed.meta.errors) problems.push(`parse error: ${e.code}`);

  // Walk only what is reachable from root: orphan statements never render.
  const reached: Node[] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== "object") return;
    const n = x as Node;
    if (n.type === "element") {
      reached.push(n);
      if (n.partial) problems.push(`partial ${n.typeName}`);
      Object.values(n.props ?? {}).forEach(walk);
    }
  };
  walk(parsed.root);
  const used = (name: string) => reached.filter((n) => n.typeName === name);

  const visuals = VISUAL_ARGS[family];
  const other = VISUAL_ARGS[family === "monty_hall" ? "projectile" : "monty_hall"];
  for (const c of CORE[family]) if (!used(c).length) problems.push(`missing ${c}`);
  for (const c of GROUNDING) if (!used(c).length) problems.push(`missing ${c}`);
  for (const n of reached) {
    if (n.typeName && n.typeName in other) problems.push(`uses the other family's ${n.typeName}`);
    const spec = n.typeName ? visuals[n.typeName] : undefined;
    if (!spec) continue;
    for (const [prop, ref] of spec) {
      if (!isRef(n.props?.[prop], ref)) problems.push(`${n.typeName}.${prop} is not bound to ${ref}`);
    }
  }

  const vars = Object.keys(FAMILY_INFO[family].bindings);
  const decl = parsed.stateDeclarations ?? {};
  for (const v of vars) {
    if (decl[v] === undefined || decl[v] === null) problems.push(`missing declaration ${v}`);
    else if (!inRange(v, decl[v])) problems.push(`default for ${v} out of range`);
  }

  // Every variable needs a reachable control, and controls may not exceed the kernel's range.
  for (const v of vars) {
    const ctl = reached.filter((n) => n.typeName && CONTROLS.has(n.typeName) && isRef(n.props?.value, v));
    if (!ctl.length) problems.push(`no control for ${v}`);
    for (const c of ctl) {
      if (c.typeName === "Slider") {
        const min = n2(c.props?.min), max = n2(c.props?.max);
        if (!inRange(v, min) || !inRange(v, max) || min >= max) problems.push(`slider for ${v} out of range`);
      }
      if (c.typeName === "ChoiceGroup") {
        const opts = (c.props?.options ?? c.props?.children ?? []) as Node[];
        for (const o of Array.isArray(opts) ? opts : []) {
          const val = o?.props?.value;
          if (val !== undefined && !inRange(v, val)) problems.push(`choice ${String(val)} for ${v} out of range`);
        }
      }
    }
  }

  // Presets write only known variables with in-range values; one reset restores every variable.
  let fullReset = false;
  for (const b of used("ActionButton")) {
    // Collect every Set/Reset inside the action, however it is wrapped (Action([...]), arrays).
    const steps: Expr[] = [];
    const collect = (x: unknown) => {
      if (Array.isArray(x)) return x.forEach(collect);
      if (!x || typeof x !== "object") return;
      const e = x as Expr & { els?: unknown; items?: unknown };
      if (e.k === "Comp" && (e.name === "Set" || e.name === "Reset")) steps.push(e);
      else Object.values(e).forEach(collect);
    };
    collect(b.props?.action);
    for (const s of steps) {
      if (s?.k !== "Comp") continue;
      if (s.name === "Set") {
        const [ref, val] = s.args ?? [];
        if (!isRef(ref) || !vars.includes(ref.n!)) problems.push("preset writes an unknown variable");
        else if (!inRange(ref.n!, literal(val))) problems.push(`preset for ${ref.n} out of range`);
      }
      if (s.name === "Reset") {
        const names = (s.args ?? []).filter((x) => isRef(x)).map((x) => x.n);
        if (vars.every((v) => names.includes(v))) fullReset = true;
      }
    }
  }
  if (!fullReset) problems.push("no reset covering every variable");

  return { ok: problems.length === 0, problems: [...new Set(problems)] };
}

function n2(x: unknown) {
  const v = literal(x);
  return typeof v === "number" ? v : NaN;
}

export interface ComposeCallbacks {
  onMeta: (m: { model: string; attempt: number; mode: "live" | "offline-fixture"; note?: string }) => void;
  onDelta: (delta: string) => void;
  onReset: () => void;
}

/**
 * Stream a generated workspace. Up to two live attempts; if both fail, a clearly labelled
 * stored program for the family is used so the deterministic lab still works.
 */
export async function composeLab(spec: ExperimentSpec, cb: ComposeCallbacks, signal?: AbortSignal) {
  const model = gatewayModelId();
  let lastProblem = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (signal?.aborted) return { mode: "aborted" as const };
    if (attempt > 1) cb.onReset();
    cb.onMeta({ model, attempt, mode: "live" });
    let text = "";
    try {
      const result = streamText({
        model: gateway(COMPOSE_EFFORT).chat(model),
        system: SYSTEM,
        prompt: briefFor(spec),
        maxRetries: 0,
        abortSignal: signal,
      });
      for await (const delta of result.textStream) {
        text += delta;
        cb.onDelta(delta);
      }
    } catch (e) {
      lastProblem = gatewayErrorMessage(e);
      if (signal?.aborted) return { mode: "aborted" as const };
      continue;
    }
    const program = stripProgram(text);
    const check = checkProgram(program, spec.family);
    if (check.ok) return { mode: "live" as const, program, model, attempt };
    lastProblem = `Generated program was incomplete (${check.problems.join(", ")}).`;
  }
  cb.onReset();
  const note = `Live generation failed: ${lastProblem} Showing a stored program for this lab instead.`;
  cb.onMeta({ model, attempt: 3, mode: "offline-fixture", note });
  const program = FIXTURES[spec.family];
  cb.onDelta(program);
  return { mode: "offline-fixture" as const, program, model, note };
}

/** Stored programs, previously generated by the model through Gateway, used only as a labelled fallback. */
export const FIXTURES: Record<Family, string> = {
  monty_hall: `root = Lab("Monty Hall: does the host's knowledge matter?", "Switch the host's behaviour and watch the advantage of switching change.", [question, mainCols, groundingCols, viewerQs, limits])
$protocol = "knowing"
$trials = 1000
$seed = 42
question = Question("What changes if the host opens a door at random?")
mainCols = Columns([controlsPanel, resultsPanel], "wide-right")
controlsPanel = Panel("Controls", [protocolChoice, presetRandom, trialsSlider, seedCtrl, resetBtn], "controls")
protocolChoice = ChoiceGroup("Host behaviour", [knowingChoice, randomChoice], $protocol)
knowingChoice = Choice("knowing", "Knowing host", "Always opens a goat door.")
randomChoice = Choice("random", "Random host", "Opens an unpicked door blindly.")
presetRandom = ActionButton("Try a random host", @Set($protocol, "random"), "primary")
trialsSlider = Slider("Games to simulate", 1, 100000, 1, "games", $trials, "log")
seedCtrl = SeedControl($seed)
resetBtn = ActionButton("Reset", @Reset($protocol, $trials, $seed), "ghost")
resultsPanel = Panel("Results", [caseGrid, montyResults, doorStage, montyExplainer], "result")
caseGrid = CaseGrid($protocol)
montyResults = MontyResults($protocol, $trials, $seed)
doorStage = DoorStage($protocol, $trials, $seed)
montyExplainer = MontyExplainer($protocol, $trials, $seed)
groundingCols = Columns([sourcePanel, assumptionsPanel], "even")
sourcePanel = Panel("Source and claim", [SourceCard(), ClaimCard()], "plain")
assumptionsPanel = Panel("Assumptions", [Assumptions($protocol), Convergence($protocol, $trials, $seed)], "plain")
viewerQs = ViewerQuestions()
limits = Limits()`,
  projectile: `root = Lab("Does launch height change the best angle?", "Raise the launch point and sweep the angle to find the new best range.", [question, mainCols, analysisCols, groundingPanel, limits])
$angle = 45
$speed = 20
$height = 0
question = Question("What happens to the best angle when you launch from a height?")
mainCols = Columns([controlsPanel, resultsPanel], "wide-right")
controlsPanel = Panel("Controls", [heightSlider, angleSlider, speedSlider, cliffBtn, resetBtn], "controls")
heightSlider = Slider("Launch height", 0, 100, 1, "m", $height)
angleSlider = Slider("Launch angle", 0, 90, 1, "°", $angle)
speedSlider = Slider("Launch speed", 1, 100, 1, "m/s", $speed)
cliffBtn = ActionButton("Launch from a cliff", @Set($height, 30), "primary")
resetBtn = ActionButton("Reset", @Reset($angle, $speed, $height), "ghost")
resultsPanel = Panel("Flight path", [TrajectoryPlot($angle, $speed, $height, "both"), ProjectileMetrics($angle, $speed, $height)], "result")
analysisCols = Columns([curvePanel, whyPanel], "even")
curvePanel = Panel("Range by angle", [RangeCurve($angle, $speed, $height)], "plain")
whyPanel = Panel("Why it shifts", [ProjectileExplainer($angle, $speed, $height), Assumptions($height)], "plain")
groundingPanel = Panel("Source and claim", [SourceCard(), ClaimCard()], "plain")
limits = Limits()`,
};
