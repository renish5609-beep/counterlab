/** Supported experiment families. Shared by the server (spec validation) and the browser (library). */
export type Family = "monty_hall" | "projectile";
export const FAMILIES: readonly Family[] = ["monty_hall", "projectile"] as const;

/** What the claim is mainly about; steers which instruments the generated lab leads with. */
export const FOCI = {
  monty_hall: {
    host_knowledge: "whether the host's knowledge matters (knowing vs guessing host)",
    long_run: "what happens over many games: win rates settling toward their exact values",
    single_game: "what happens in an individual game: why staying sometimes wins and how the cases add up",
  },
  projectile: {
    launch_height: "how launching above the landing ground moves the best angle below 45 degrees",
    angle_sweep: "how range changes across launch angles at fixed speed and height, and where the peak is",
    launch_speed: "how launch speed changes range and flight time, and whether the best angle depends on speed",
  },
} as const;
export type Focus<F extends Family = Family> = keyof (typeof FOCI)[F];

export function isFocus(family: Family, v: unknown): v is Focus {
  return typeof v === "string" && v in FOCI[family];
}

/** Keyword fallback when the model gives no usable focus. */
export function guessFocus(family: Family, text: string): string {
  if (family === "monty_hall") {
    if (/\b(random|guess|doesn'?t know|does not know|ignorant|accident)/i.test(text)) return "host_knowledge";
    if (/\b(many|long run|simulat|repeat|trials|converge|settles|over time)/i.test(text)) return "long_run";
    if (/\b(single|one game|any game|each game|every game|always win)/i.test(text)) return "single_game";
    return "host_knowledge";
  }
  if (/\b(height|cliff|above|elevat|tower|table|roof|platform)/i.test(text)) return "launch_height";
  if (/\b(speed|faster|velocity|harder|m\/s)/i.test(text)) return "launch_speed";
  return /\b(45|angle|degree)/i.test(text) ? "angle_sweep" : "launch_height";
}

export interface FamilyInfo {
  id: Family;
  label: string;
  /** The exact model the kernel computes. Shown verbatim so the UI never misstates assumptions. */
  assumptions: Array<{ id: string; text: string; variable?: boolean; /** Transcript wording that states this assumption. */ evidence?: RegExp }>;
  /** The `$variables` the generated program must declare, with safe defaults. */
  bindings: Record<string, { default: string | number; describe: string }>;
  limits: string;
  /** Terms one of which must appear in the source text or the user's claim. */
  evidenceTerms: RegExp;
}

export const FAMILY_INFO: Record<Family, FamilyInfo> = {
  monty_hall: {
    id: "monty_hall",
    label: "Monty Hall: host protocol",
    assumptions: [
      { id: "doors", text: "Three doors; the car is behind one, placed uniformly at random.", evidence: /\b(three|3) doors\b/i },
      { id: "pick", text: "The contestant picks one door uniformly at random.", evidence: /\b(you|they|contestant)\b[^.]{0,30}\b(pick|picks|choose|chooses|chose|picked)\b[^.]{0,20}\bdoor/i },
      {
        id: "host",
        text: "The host knows where the car is and always opens an unpicked goat door.",
        variable: true,
        evidence: /\b(host|monty|he|she)\b[^.]{0,25}\bknows?\b|knows where the (car|prize)|\b(always|never|will)\b[^.]{0,25}\b(open|opens|show|shows|reveal|reveals)\b[^.]{0,20}\bgoat/i,
      },
      { id: "offer", text: "Whenever the host shows a goat, the contestant is offered the switch, whatever the first pick was.", evidence: /\b(want|like|chance|offer\w*|option)\b[^.]{0,20}\b(to )?(switch|change)\b/i },
    ],
    bindings: {
      $protocol: { default: "knowing", describe: '"knowing" (host knows, always reveals a goat) or "random" (host opens an unpicked door at random)' },
      $trials: { default: 1000, describe: "number of simulated games, integer 1-100000" },
      $seed: { default: 42, describe: "random seed, integer 0-999999" },
    },
    limits:
      "This simulates a stated probability model. It shows what follows from these host rules; it does not judge the video or say how any real game show was run.",
    evidenceTerms: /monty|three doors|3 doors|let'?s make a deal|switch(ing)? doors?/i,
  },
  projectile: {
    id: "projectile",
    label: "Projectile range: launch height",
    assumptions: [
      { id: "drag", text: "No air resistance; the projectile is a point mass.", evidence: /\b(air resistance|air friction|drag)\b/i },
      { id: "gravity", text: "Constant gravity, g = 9.81 m/s², pointing straight down.", evidence: /\b9\.8\d?\b|acceleration due to gravity|free[- ]fall acceleration/i },
      { id: "ground", text: "The landing ground is flat and horizontal.", evidence: /\b(level|flat|horizontal) (ground|surface|floor)\b/i },
      {
        id: "height",
        text: "Launch and landing are at the same height (h = 0).",
        variable: true,
        evidence: /\bsame (height|level|vertical position|elevation)\b|initial and final (height|vertical position)|lands? at the (same|starting) (height|level)|displacement in the y[- ]direction is zero|delta y (is|equals) zero/i,
      },
    ],
    bindings: {
      $angle: { default: 45, describe: "launch angle in degrees, 0-90" },
      $speed: { default: 20, describe: "launch speed in m/s, 1-100" },
      $height: { default: 0, describe: "launch height above the landing ground in metres, 0-100" },
    },
    limits:
      "This solves the ideal no-drag model. Real balls, arrows and shells feel drag, spin and wind, so their best angle differs; this does not predict a specific real throw.",
    evidenceTerms: /projectile|launch angle|range equation|trajector|45 ?(°|degrees)/i,
  },
};

export function isFamily(v: unknown): v is Family {
  return v === "monty_hall" || v === "projectile";
}
