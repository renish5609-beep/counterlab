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

/** Validate a finished program: parses, roots at Lab, includes the core result and declares every binding. */
export function checkProgram(program: string, family: Family): ProgramCheck {
  const problems: string[] = [];
  const parsed = createParser(library.schema as never, library.root).parse(program);
  if (parsed.root?.typeName !== "Lab") problems.push("root is not Lab");
  const fatal = parsed.meta.errors.filter((e: { code: string }) => ["parse-failed", "parse-exception", "no-root"].includes(e.code));
  if (fatal.length) problems.push("parse failed");
  for (const c of CORE[family]) if (!new RegExp(`\\b${c}\\(`).test(program)) problems.push(`missing ${c}`);
  for (const v of Object.keys(FAMILY_INFO[family].bindings)) {
    const re = new RegExp(`^\\${v}\\s*=`, "m");
    if (!re.test(program)) problems.push(`missing declaration ${v}`);
  }
  const other = family === "monty_hall" ? /\b(TrajectoryPlot|RangeCurve|ProjectileMetrics|ProjectileExplainer)\(/ : /\b(DoorStage|CaseGrid|MontyResults|Convergence|MontyExplainer)\(/;
  if (other.test(program)) problems.push("uses the other family's components");
  return { ok: problems.length === 0, problems };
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
