import { clampInt, mulberry32, randInt } from "./prng";

/**
 * Host protocols.
 * - "knowing": the host knows where the car is, always opens a goat door among the two
 *   doors the contestant did not pick, and always offers the switch. (Standard problem.)
 * - "random": the host does not know where the car is and opens one of the two unpicked
 *   doors uniformly at random. If the car is revealed the trial is excluded from the
 *   goat-revealed (conditional) comparison.
 */
export type HostProtocol = "knowing" | "random";
export const HOST_PROTOCOLS: readonly HostProtocol[] = ["knowing", "random"] as const;

export const TRIALS_MIN = 1;
export const TRIALS_MAX = 100_000;
export const TRIALS_DEFAULT = 1_000;
export const SEED_MIN = 0;
export const SEED_MAX = 999_999;
export const SEED_DEFAULT = 42;

export function parseProtocol(value: unknown): HostProtocol {
  return value === "random" ? "random" : "knowing";
}

export interface Fraction {
  num: number;
  den: number;
}

export interface MontyExact {
  protocol: HostProtocol;
  /** P(stay wins | a goat was revealed). */
  stay: Fraction;
  /** P(switch wins | a goat was revealed). */
  switch: Fraction;
  /** P(the host reveals a goat) under this protocol. */
  goatReveal: Fraction;
  /** P(the host reveals the car). */
  carReveal: Fraction;
}

/**
 * Exact result by enumerating every equally likely (prize, pick, host choice) branch.
 * Uses integer weights so the result is an exact fraction, not a float.
 */
export function montyExact(protocol: HostProtocol): MontyExact {
  // weight unit: 1 / (3 prize * 3 pick * 2 host choices) = 1/18
  let goatStayWin = 0;
  let goatSwitchWin = 0;
  let goat = 0;
  let car = 0;
  for (let prize = 0; prize < 3; prize++) {
    for (let pick = 0; pick < 3; pick++) {
      const unpicked = [0, 1, 2].filter((d) => d !== pick);
      if (protocol === "knowing") {
        const goats = unpicked.filter((d) => d !== prize);
        // Each goat door the host may open gets an equal share of the 2 weight units.
        for (const opened of goats) {
          const w = 2 / goats.length;
          const remaining = unpicked.find((d) => d !== opened)!;
          goat += w;
          if (pick === prize) goatStayWin += w;
          if (remaining === prize) goatSwitchWin += w;
        }
      } else {
        for (const opened of unpicked) {
          const w = 1;
          if (opened === prize) {
            car += w;
            continue;
          }
          const remaining = unpicked.find((d) => d !== opened)!;
          goat += w;
          if (pick === prize) goatStayWin += w;
          if (remaining === prize) goatSwitchWin += w;
        }
      }
    }
  }
  return {
    protocol,
    stay: reduce(goatStayWin, goat),
    switch: reduce(goatSwitchWin, goat),
    goatReveal: reduce(goat, 18),
    carReveal: reduce(car, 18),
  };
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export function reduce(num: number, den: number): Fraction {
  if (den === 0) return { num: 0, den: 0 };
  const g = gcd(Math.round(num), Math.round(den)) || 1;
  return { num: Math.round(num) / g, den: Math.round(den) / g };
}

export function fractionValue(f: Fraction): number | null {
  return f.den === 0 ? null : f.num / f.den;
}

export interface MontyTrial {
  prize: number;
  pick: number;
  opened: number;
  /** Door the contestant would hold after switching; null when the car was revealed. */
  switchTo: number | null;
  carRevealed: boolean;
}

export interface MontySimulation {
  protocol: HostProtocol;
  trials: number;
  seed: number;
  /** Trials where a goat was revealed (the conditional denominator). */
  goatRevealed: number;
  /** Trials excluded because the random host revealed the car. */
  excluded: number;
  stayWins: number;
  switchWins: number;
  /** Win rates within the goat-revealed subset; null when the subset is empty. */
  stayRate: number | null;
  switchRate: number | null;
  /** The last few trials, newest last, for the door view. */
  recent: MontyTrial[];
  /** Running switch/stay win rates (within goat-revealed trials) at evenly spaced checkpoints. */
  series: Array<{ trial: number; stayRate: number | null; switchRate: number | null }>;
}

/** Deterministic seeded simulation. Inputs are clamped to safe bounds. */
export function simulateMonty(
  protocolInput: unknown,
  trialsInput: unknown,
  seedInput: unknown,
  keepRecent = 12,
  checkpoints = 60,
): MontySimulation {
  const protocol = parseProtocol(protocolInput);
  const trials = clampInt(trialsInput, TRIALS_MIN, TRIALS_MAX, TRIALS_DEFAULT);
  const seed = clampInt(seedInput, SEED_MIN, SEED_MAX, SEED_DEFAULT);
  const rng = mulberry32(seed);
  let goatRevealed = 0;
  let excluded = 0;
  let stayWins = 0;
  let switchWins = 0;
  const recent: MontyTrial[] = [];
  const series: MontySimulation["series"] = [];
  const every = Math.max(1, Math.floor(trials / Math.max(1, checkpoints)));
  for (let i = 0; i < trials; i++) {
    const prize = randInt(rng, 3);
    const pick = randInt(rng, 3);
    const unpicked = [0, 1, 2].filter((d) => d !== pick);
    let opened: number;
    if (protocol === "knowing") {
      const goats = unpicked.filter((d) => d !== prize);
      opened = goats.length === 1 ? goats[0] : goats[randInt(rng, 2)];
    } else {
      opened = unpicked[randInt(rng, 2)];
    }
    const carRevealed = opened === prize;
    const switchTo = carRevealed ? null : unpicked.find((d) => d !== opened)!;
    if (carRevealed) {
      excluded++;
    } else {
      goatRevealed++;
      if (pick === prize) stayWins++;
      if (switchTo === prize) switchWins++;
    }
    if (i >= trials - keepRecent) recent.push({ prize, pick, opened, switchTo, carRevealed });
    if ((i + 1) % every === 0 || i === trials - 1) {
      series.push({
        trial: i + 1,
        stayRate: goatRevealed ? stayWins / goatRevealed : null,
        switchRate: goatRevealed ? switchWins / goatRevealed : null,
      });
    }
  }
  return {
    protocol,
    trials,
    seed,
    goatRevealed,
    excluded,
    stayWins,
    switchWins,
    stayRate: goatRevealed ? stayWins / goatRevealed : null,
    switchRate: goatRevealed ? switchWins / goatRevealed : null,
    recent,
    series,
  };
}
