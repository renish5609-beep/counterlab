/** Supported experiment families. Shared by the server (spec validation) and the browser (library). */
export type Family = "monty_hall" | "projectile";
export const FAMILIES: readonly Family[] = ["monty_hall", "projectile"] as const;

export interface FamilyInfo {
  id: Family;
  label: string;
  /** The exact model the kernel computes. Shown verbatim so the UI never misstates assumptions. */
  assumptions: Array<{ id: string; text: string; variable?: boolean }>;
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
      { id: "doors", text: "Three doors; the car is behind one, placed uniformly at random." },
      { id: "pick", text: "The contestant picks one door uniformly at random." },
      {
        id: "host",
        text: "The host knows where the car is and always opens an unpicked goat door.",
        variable: true,
      },
      { id: "offer", text: "The host always offers the switch, whatever the first pick was." },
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
      { id: "drag", text: "No air resistance; the projectile is a point mass." },
      { id: "gravity", text: "Constant gravity, g = 9.81 m/s², pointing straight down." },
      { id: "ground", text: "The landing ground is flat and horizontal." },
      {
        id: "height",
        text: "Launch and landing are at the same height (h = 0).",
        variable: true,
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
