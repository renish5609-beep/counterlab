import { describe, expect, it } from "vitest";
import { montyExact, simulateMonty, fractionValue, TRIALS_MAX } from "../src/kernels/montyHall";
import { flightTime, optimalAngle, range, solveProjectile, trajectory, G } from "../src/kernels/projectile";
import { mulberry32 } from "../src/kernels/prng";

describe("Monty Hall exact enumeration", () => {
  it("knowing host: stay 1/3, switch 2/3, always a goat", () => {
    const e = montyExact("knowing");
    expect(e.stay).toEqual({ num: 1, den: 3 });
    expect(e.switch).toEqual({ num: 2, den: 3 });
    expect(e.goatReveal).toEqual({ num: 1, den: 1 });
    expect(e.carReveal).toEqual({ num: 0, den: 1 });
  });
  it("random host: goat revealed 2/3, car 1/3, conditional 1/2 vs 1/2", () => {
    const e = montyExact("random");
    expect(e.goatReveal).toEqual({ num: 2, den: 3 });
    expect(e.carReveal).toEqual({ num: 1, den: 3 });
    expect(e.stay).toEqual({ num: 1, den: 2 });
    expect(e.switch).toEqual({ num: 1, den: 2 });
  });
  it("stay + switch partitions the goat-revealed subset", () => {
    for (const p of ["knowing", "random"] as const) {
      const e = montyExact(p);
      expect(fractionValue(e.stay)! + fractionValue(e.switch)!).toBeCloseTo(1, 12);
    }
  });
});

describe("Monty Hall seeded simulation", () => {
  it("is reproducible for the same seed and differs for another", () => {
    const a = simulateMonty("knowing", 5000, 7);
    const b = simulateMonty("knowing", 5000, 7);
    const c = simulateMonty("knowing", 5000, 8);
    expect(a).toEqual(b);
    expect(a.stayWins).not.toBe(c.stayWins);
  });
  it("knowing host: every trial counts; stay + switch wins = trials", () => {
    const s = simulateMonty("knowing", 10_000, 1);
    expect(s.excluded).toBe(0);
    expect(s.goatRevealed).toBe(10_000);
    expect(s.stayWins + s.switchWins).toBe(10_000);
  });
  it("random host: excluded + goat-revealed = trials; stay + switch wins = goat-revealed", () => {
    const s = simulateMonty("random", 10_000, 1);
    expect(s.excluded + s.goatRevealed).toBe(10_000);
    expect(s.stayWins + s.switchWins).toBe(s.goatRevealed);
  });
  it("large N is within tolerance of theory", () => {
    const k = simulateMonty("knowing", 100_000, 2024);
    expect(k.switchRate!).toBeGreaterThan(2 / 3 - 0.01);
    expect(k.switchRate!).toBeLessThan(2 / 3 + 0.01);
    const r = simulateMonty("random", 100_000, 2024);
    expect(r.switchRate!).toBeGreaterThan(0.49);
    expect(r.switchRate!).toBeLessThan(0.51);
    expect(r.excluded / r.trials).toBeGreaterThan(1 / 3 - 0.01);
    expect(r.excluded / r.trials).toBeLessThan(1 / 3 + 0.01);
  });
  it("clamps unsafe inputs and never divides by zero", () => {
    expect(simulateMonty("knowing", 10 ** 9, 1).trials).toBe(TRIALS_MAX);
    expect(simulateMonty("knowing", -5, 1).trials).toBe(1);
    expect(simulateMonty("knowing", "abc", "x").trials).toBe(1000);
    expect(simulateMonty("bogus", 10, 1).protocol).toBe("knowing");
    // Find a seed where a single random-host trial reveals the car: rates must be null, not NaN.
    let found = false;
    for (let seed = 0; seed < 50 && !found; seed++) {
      const s = simulateMonty("random", 1, seed);
      if (s.goatRevealed === 0) {
        expect(s.stayRate).toBeNull();
        expect(s.switchRate).toBeNull();
        expect(s.excluded).toBe(1);
        found = true;
      }
    }
    expect(found).toBe(true);
  });
  it("recent trials are consistent", () => {
    const s = simulateMonty("random", 50, 3);
    expect(s.recent.length).toBe(12);
    for (const t of s.recent) {
      expect(t.opened).not.toBe(t.pick);
      expect(t.carRevealed).toBe(t.opened === t.prize);
      if (!t.carRevealed) expect([t.pick, t.opened]).not.toContain(t.switchTo);
    }
  });
  it("prng is deterministic and in [0,1)", () => {
    const a = mulberry32(99), b = mulberry32(99);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe("Projectile kernel", () => {
  it("h = 0: optimum is 45 degrees and range matches v^2 sin(2θ)/g", () => {
    expect(optimalAngle(20, 0)).toBeCloseTo(45, 10);
    for (const a of [15, 30, 45, 60, 75]) {
      const v = 20;
      expect(range({ angleDeg: a, speed: v, height: 0 })).toBeCloseTo((v * v * Math.sin((2 * a * Math.PI) / 180)) / G, 9);
    }
  });
  it("h > 0: optimum drops below 45 and beats neighbours", () => {
    const v = 15, h = 20;
    const opt = optimalAngle(v, h);
    expect(opt).toBeLessThan(45);
    const best = range({ angleDeg: opt, speed: v, height: h });
    for (const d of [-2, -0.5, 0.5, 2]) expect(range({ angleDeg: opt + d, speed: v, height: h })).toBeLessThan(best);
    // brute-force check
    let bruteBest = 0, bruteAngle = 0;
    for (let a = 0; a <= 90; a += 0.01) {
      const r = range({ angleDeg: a, speed: v, height: h });
      if (r > bruteBest) { bruteBest = r; bruteAngle = a; }
    }
    expect(bruteAngle).toBeCloseTo(opt, 1);
  });
  it("endpoints: θ = 0, h = 0 gives t = 0; θ = 90 gives zero range", () => {
    expect(flightTime({ angleDeg: 0, speed: 10, height: 0 })).toBe(0);
    expect(range({ angleDeg: 0, speed: 10, height: 0 })).toBe(0);
    expect(range({ angleDeg: 90, speed: 10, height: 0 })).toBe(0);
    expect(flightTime({ angleDeg: 90, speed: 9.81, height: 0 })).toBeCloseTo(2, 10);
    // θ = 0 from a height: t = sqrt(2h/g)
    expect(flightTime({ angleDeg: 0, speed: 10, height: 4.905 })).toBeCloseTo(1, 10);
  });
  it("clamps invalid inputs", () => {
    const r = solveProjectile(-30, 0, -5);
    expect(r.angleDeg).toBe(0);
    expect(r.speed).toBe(1);
    expect(r.height).toBe(0);
    const n = solveProjectile("nope", NaN, Infinity);
    expect(n.angleDeg).toBe(45);
    expect(n.speed).toBe(20);
    expect(n.height).toBe(0);
    expect(solveProjectile(200, 1e6, 1e6).angleDeg).toBe(90);
  });
  it("trajectory ends at the landing plane at the computed range", () => {
    const input = { angleDeg: 35, speed: 18, height: 10 };
    const pts = trajectory(input, 100);
    expect(pts[0]).toEqual({ x: 0, y: 10 });
    expect(pts.at(-1)!.x).toBeCloseTo(range(input), 9);
    expect(pts.at(-1)!.y).toBeCloseTo(0, 6);
    expect(pts.every((p) => p.y >= 0)).toBe(true);
  });
  it("solve reports consistent delta and efficiency", () => {
    const s = solveProjectile(45, 20, 10);
    expect(s.angleDelta).toBeCloseTo(45 - s.optimalAngle, 12);
    expect(s.efficiency).toBeLessThanOrEqual(1);
    expect(s.range45).toBeCloseTo(s.range, 12);
  });
});
