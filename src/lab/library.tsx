"use client";
import {
  action,
  createLibrary,
  defineComponent,
  reactive,
  useIsStreaming,
  useRenderNode,
  useStateField,
  useTriggerAction,
} from "@openuidev/react-lang";
import { z } from "zod";
import { ChoiceGroupView, SliderView } from "./views/controls";
import { CaseGridView } from "./views/cases";
import { ConvergenceView, DoorStageView, MontyExplainerView, MontyResultsView } from "./views/monty";
import { ProjectileExplainerView, ProjectileMetricsView, RangeCurveView, TrajectoryPlotView } from "./views/projectile";
import { AssumptionsView, ClaimCardView, LimitsView, SourceCardView, ViewerQuestionsView } from "./views/source";

void useRenderNode;

/* ---------- Trusted content (reads server-validated data, takes no free text) ---------- */

const SourceCard = defineComponent({
  name: "SourceCard",
  description:
    "Attribution for the retrieved source video: title, channel, link, Monid retrieval time and caption/comment status. Takes no arguments; data comes from the server. Include exactly once.",
  props: z.object({}),
  component: () => <SourceCardView />,
});

const ClaimCard = defineComponent({
  name: "ClaimCard",
  description:
    "The validated claim under test, with its origin (user-provided or paraphrased) and any verified transcript excerpt. Optional label overrides the small heading. Include exactly once.",
  props: z.object({ label: z.string().optional() }),
  component: ({ props }) => <ClaimCardView label={props.label} />,
});

const Assumptions = defineComponent({
  name: "Assumptions",
  description:
    "The exact assumptions of the experiment's model, highlighting the one the user can change. Pass the $variable that controls the changeable assumption: $protocol for monty_hall, $height for projectile.",
  props: z.object({ state: z.union([z.string(), z.number()]).optional() }),
  component: ({ props }) => <AssumptionsView state={props.state} />,
});

const ViewerQuestions = defineComponent({
  name: "ViewerQuestions",
  description:
    "Up to three paraphrased questions or misconceptions from retrieved YouTube comments, each linked to the original. Renders nothing when none were retrieved. Optional title.",
  props: z.object({ title: z.string().optional() }),
  component: ({ props }) => <ViewerQuestionsView title={props.title} />,
});

const Limits = defineComponent({
  name: "Limits",
  description: "The 'What this does not establish' statement for this experiment family. No arguments. Include exactly once, near the end.",
  props: z.object({}),
  component: () => <LimitsView />,
});

/* ---------- Text the model may write (no numbers about outcomes) ---------- */

const Question = defineComponent({
  name: "Question",
  description:
    "The bounded 'change an assumption' question this lab answers, as one sentence ending in '?'. Never state numeric results here.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => (
    <p className="cl-question">
      <span className="cl-eyebrow">Change an assumption</span>
      {props.text}
    </p>
  ),
});

const Note = defineComponent({
  name: "Note",
  description: "A short plain-language instruction or hint for the user (one or two sentences). Never state numeric results.",
  props: z.object({ text: z.string() }),
  component: ({ props }) => <p className="cl-note">{props.text}</p>,
});

/* ---------- Controls (two-way bound to $variables) ---------- */

const Choice = defineComponent({
  name: "Choice",
  description: "One option of a ChoiceGroup. value is the exact state value; label is short; hint is an optional one-line explanation.",
  props: z.object({ value: z.string(), label: z.string(), hint: z.string().optional() }),
  component: () => null,
});

const ChoiceGroup = defineComponent({
  name: "ChoiceGroup",
  description:
    "Segmented radio buttons bound to a string $variable. Use for the monty_hall host protocol with Choice values exactly \"knowing\" and \"random\".",
  props: z.object({
    label: z.string(),
    options: z.array(Choice.ref),
    value: reactive(z.string().optional()),
  }),
  component: function ChoiceGroupImpl({ props }) {
    const field = useStateField("choice", props.value);
    const streaming = useIsStreaming();
    const opts = (props.options ?? [])
      .map((o) => (o as unknown as { props?: { value?: string; label?: string; hint?: string } }).props ?? (o as { value?: string; label?: string; hint?: string }))
      .filter((o): o is { value: string; label: string; hint?: string } => typeof o?.value === "string" && typeof o?.label === "string");
    return (
      <ChoiceGroupView
        label={props.label}
        options={opts}
        value={String(field.value ?? opts[0]?.value ?? "")}
        onChange={(v) => field.setValue(v)}
        disabled={streaming}
      />
    );
  },
});

const Slider = defineComponent({
  name: "Slider",
  description:
    "Labelled range slider with a number box, bound to a numeric $variable. min/max/step are numbers; unit is a short suffix such as \"°\", \"m/s\", \"m\" or \"games\". scale \"log\" suits counts spanning orders of magnitude (use it for $trials); default \"linear\". Stay within the variable's allowed range.",
  props: z.object({
    label: z.string(),
    min: z.number(),
    max: z.number(),
    step: z.number(),
    unit: z.string().optional(),
    value: reactive(z.number().optional()),
    scale: z.enum(["linear", "log"]).optional(),
  }),
  component: function SliderImpl({ props }) {
    const field = useStateField("slider", props.value);
    const streaming = useIsStreaming();
    const min = Number.isFinite(props.min) ? props.min : 0;
    const max = Number.isFinite(props.max) && props.max > min ? props.max : min + 1;
    const raw = Number(field.value);
    const value = Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : min;
    return (
      <SliderView
        label={props.label}
        min={min}
        max={max}
        step={props.step > 0 ? props.step : 1}
        unit={props.unit}
        value={value}
        onChange={(v) => field.setValue(v)}
        disabled={streaming}
        scale={props.scale}
      />
    );
  },
});

const SeedControl = defineComponent({
  name: "SeedControl",
  description: "Shows the random seed bound to $seed with a 'New sample' button that picks the next seed deterministically. Use for monty_hall.",
  props: z.object({ value: reactive(z.number().optional()) }),
  component: function SeedControlImpl({ props }) {
    const field = useStateField("seed", props.value);
    const streaming = useIsStreaming();
    const seed = Number.isFinite(Number(field.value)) ? Number(field.value) : 42;
    return (
      <div className="cl-seed">
        <span className="cl-label">Sample seed</span>
        <code className="cl-seed-val">{seed}</code>
        <button
          type="button"
          className="cl-btn cl-btn-ghost"
          disabled={streaming}
          onClick={() => field.setValue((seed * 7919 + 104729) % 1_000_000)}
        >
          New sample
        </button>
      </div>
    );
  },
});

const ActionButton = defineComponent({
  name: "ActionButton",
  description:
    "A button that runs an action, e.g. reset every $variable to its declared default with @Reset($a, $b, $c), or apply a preset with Action([@Set($a, v), ...]).",
  props: z.object({ label: z.string(), action: action().optional(), variant: z.enum(["primary", "ghost"]).optional() }),
  component: function ActionButtonImpl({ props }) {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    return (
      <button
        type="button"
        className={"cl-btn " + (props.variant === "primary" ? "cl-btn-primary" : "cl-btn-ghost")}
        disabled={streaming}
        onClick={() => trigger(props.label, undefined, props.action)}
      >
        {props.label}
      </button>
    );
  },
});

/* ---------- Experiment visuals (compute deterministically from bound values) ---------- */

const montyProps = () => z.object({ protocol: z.string(), trials: z.number(), seed: z.number() });

const DoorStage = defineComponent({
  name: "DoorStage",
  description: "monty_hall: three-door view of individual simulated games, steppable pick → host opens → outcome. Pass DoorStage($protocol, $trials, $seed).",
  props: montyProps(),
  component: ({ props }) => <DoorStageView {...props} />,
});

const CaseGrid = defineComponent({
  name: "CaseGrid",
  description:
    "monty_hall: the central insight. The six equally likely cases (car door x the host's coin), each inspectable, with a built-in Host knows / Host guesses switch bound to $protocol. Shows exactly which two switch-winning cases a guessing host removes (2/3 becomes 1/2). Pass CaseGrid($protocol). Always include it, prominently.",
  props: z.object({ protocol: reactive(z.string().optional()) }),
  component: function CaseGridImpl({ props }) {
    const field = useStateField("protocol", props.protocol);
    const streaming = useIsStreaming();
    return <CaseGridView protocol={field.value ?? "knowing"} onProtocol={(p) => field.setValue(p)} disabled={streaming} />;
  },
});

const MontyResults = defineComponent({
  name: "MontyResults",
  description:
    "monty_hall: exact vs simulated win rates for stay and switch, with raw counts, the counted denominator and excluded games. Pass MontyResults($protocol, $trials, $seed). This is the core result; always include it.",
  props: montyProps(),
  component: ({ props }) => <MontyResultsView {...props} />,
});

const Convergence = defineComponent({
  name: "Convergence",
  description: "monty_hall: line chart of running stay/switch win rates as games accumulate, against the exact values. Pass Convergence($protocol, $trials, $seed).",
  props: montyProps(),
  component: ({ props }) => <ConvergenceView {...props} />,
});

const MontyExplainer = defineComponent({
  name: "MontyExplainer",
  description: "monty_hall: computed plain-language explanation of why the current protocol gives its result. Pass MontyExplainer($protocol, $trials, $seed).",
  props: montyProps(),
  component: ({ props }) => <MontyExplainerView {...props} />,
});

const projProps = () => z.object({ angle: z.number(), speed: z.number(), height: z.number() });

const TrajectoryPlot = defineComponent({
  name: "TrajectoryPlot",
  description:
    "projectile: plots the flight path until impact, optionally against the best-angle and 45° paths. Pass TrajectoryPlot($angle, $speed, $height, compare) with compare \"both\" (default), \"optimal\", \"45\" or \"none\".",
  props: projProps().extend({ compare: z.enum(["both", "optimal", "45", "none"]).optional() }),
  component: ({ props }) => <TrajectoryPlotView {...props} />,
});

const RangeCurve = defineComponent({
  name: "RangeCurve",
  description: "projectile: range as a function of launch angle (0-90°) for the current speed and height, marking the peak, 45° and the current angle. Pass RangeCurve($angle, $speed, $height).",
  props: projProps(),
  component: ({ props }) => <RangeCurveView {...props} />,
});

const ProjectileMetrics = defineComponent({
  name: "ProjectileMetrics",
  description: "projectile: computed range, flight time, peak height, best angle, angle gap and share of best range. Pass ProjectileMetrics($angle, $speed, $height). Always include it.",
  props: projProps(),
  component: ({ props }) => <ProjectileMetricsView {...props} />,
});

const ProjectileExplainer = defineComponent({
  name: "ProjectileExplainer",
  description: "projectile: computed plain-language explanation of why the best angle is what it is. Pass ProjectileExplainer($angle, $speed, $height).",
  props: projProps(),
  component: ({ props }) => <ProjectileExplainerView {...props} />,
});

/* ---------- Layout ---------- */

const contentRefs = () =>
  z.union([
    SourceCard.ref,
    ClaimCard.ref,
    Assumptions.ref,
    ViewerQuestions.ref,
    Limits.ref,
    Question.ref,
    Note.ref,
    ChoiceGroup.ref,
    Slider.ref,
    SeedControl.ref,
    ActionButton.ref,
    DoorStage.ref,
    CaseGrid.ref,
    MontyResults.ref,
    Convergence.ref,
    MontyExplainer.ref,
    TrajectoryPlot.ref,
    RangeCurve.ref,
    ProjectileMetrics.ref,
    ProjectileExplainer.ref,
  ]);

const Panel = defineComponent({
  name: "Panel",
  description:
    "A titled card grouping related content, e.g. 'Controls', 'Results', 'Why'. tone \"controls\" gives the control-deck styling, \"result\" emphasises outcomes, \"plain\" is neutral.",
  props: z.object({
    title: z.string(),
    children: z.array(contentRefs()),
    tone: z.enum(["plain", "controls", "result"]).optional(),
  }),
  component: ({ props, renderNode }) => (
    <section className={`cl-panel is-${props.tone ?? "plain"}`}>
      <h3 className="cl-panel-title">{props.title}</h3>
      <div className="cl-panel-body">{renderNode(props.children)}</div>
    </section>
  ),
});

const Columns = defineComponent({
  name: "Columns",
  description:
    "Two-column layout on wide screens (stacks on phones). ratio \"even\" or \"wide-left\"/\"wide-right\" (2:1). Children are Panels or content.",
  props: z.object({
    children: z.array(z.union([Panel.ref, contentRefs()])),
    ratio: z.enum(["even", "wide-left", "wide-right"]).optional(),
  }),
  component: ({ props, renderNode }) => (
    <div className={`cl-columns is-${props.ratio ?? "even"}`}>{renderNode(props.children)}</div>
  ),
});

const Lab = defineComponent({
  name: "Lab",
  description:
    "Root of every experiment workspace. title: short lab name (max ~8 words). lede: one sentence saying what the user can test. children: the workspace sections in reading order.",
  props: z.object({
    title: z.string(),
    lede: z.string(),
    children: z.array(z.union([Columns.ref, Panel.ref, contentRefs()])),
  }),
  component: ({ props, renderNode }) => (
    <article className="cl-lab">
      <header className="cl-lab-head">
        <h2 className="cl-lab-title">{props.title}</h2>
        <p className="cl-lab-lede">{props.lede}</p>
      </header>
      <div className="cl-lab-body">{renderNode(props.children)}</div>
    </article>
  ),
});

export const library = createLibrary({
  id: "counterlab",
  root: "Lab",
  components: [
    Lab,
    Columns,
    Panel,
    SourceCard,
    ClaimCard,
    Assumptions,
    ViewerQuestions,
    Limits,
    Question,
    Note,
    Choice,
    ChoiceGroup,
    Slider,
    SeedControl,
    ActionButton,
    DoorStage,
    CaseGrid,
    MontyResults,
    Convergence,
    MontyExplainer,
    TrajectoryPlot,
    RangeCurve,
    ProjectileMetrics,
    ProjectileExplainer,
  ],
  componentGroups: [
    { name: "Layout", components: ["Lab", "Columns", "Panel"] },
    { name: "Grounding (server data, no free text)", components: ["SourceCard", "ClaimCard", "Assumptions", "ViewerQuestions", "Limits"] },
    { name: "Text", components: ["Question", "Note"] },
    { name: "Controls", components: ["ChoiceGroup", "Choice", "Slider", "SeedControl", "ActionButton"] },
    { name: "Monty Hall visuals", components: ["CaseGrid", "MontyResults", "DoorStage", "Convergence", "MontyExplainer"] },
    { name: "Projectile visuals", components: ["TrajectoryPlot", "RangeCurve", "ProjectileMetrics", "ProjectileExplainer"] },
  ],
});
