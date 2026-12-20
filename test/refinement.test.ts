import { describe, expect, it } from "vitest";
import { montyCases, montyExact, simulateMonty } from "@/kernels/montyHall";
import { G, optimalAngle, range, solveProjectile } from "@/kernels/projectile";
import { assumptionSources } from "@/server/extract";
import { sameOrigin } from "@/server/ratelimit";

describe("six-case Monty Hall enumeration", () => {
  it("knowing host: 6 cases counted, 4 switch wins (2/3)", () => {
    const m = montyCases("knowing");
    expect(m.cases).toHaveLength(6);
    expect([m.counted, m.stay, m.switch, m.voided]).toEqual([6, 2, 4, 0]);
    // the host never opens the picked door (A) or the car door
    for (const c of m.cases) {
      expect(c.opened).not.toBe(0);
      expect(c.opened).not.toBe(c.car);
    }
  });
  it("random host: the same two pivotal cases void, leaving 2 of 4 (1/2)", () => {
    const k = montyCases("knowing");
    const r = montyCases("random");
    expect([r.counted, r.stay, r.switch, r.voided]).toEqual([4, 2, 2, 2]);
    const pivotal = r.cases.filter((c) => c.pivotal).map((c) => c.n);
    expect(pivotal).toEqual(k.cases.filter((c) => c.pivotal).map((c) => c.n));
    expect(r.cases.filter((c) => c.outcome === "void").map((c) => c.n)).toEqual(pivotal);
    // exactly the removed cases were switch wins under the knowing host
    for (const n of pivotal) expect(k.cases.find((c) => c.n === n)!.outcome).toBe("switch");
    // non-pivotal cases are identical under both protocols
    for (const c of r.cases.filter((c) => !c.pivotal)) expect(k.cases.find((x) => x.n === c.n)!.outcome).toBe(c.outcome);
  });
  it("agrees with the full 18-branch enumeration and the simulation", () => {
    for (const p of ["knowing", "random"] as const) {
      const m = montyCases(p);
      const e = montyExact(p);
      expect(m.switch / m.counted).toBeCloseTo(e.switch.num / e.switch.den, 12);
      const sim = simulateMonty(p, 100000, 7);
      expect(sim.switchRate!).toBeCloseTo(m.switch / m.counted, 2);
    }
  });
});

/** Independent reference: explicit time stepping (semi-implicit Euler, tiny dt) with no closed form. */
function integrateRange(angleDeg: number, v: number, h: number, dt = 1e-5) {
  const a = (angleDeg * Math.PI) / 180;
  const vx = v * Math.cos(a);
  let x = 0, y = h, vy = v * Math.sin(a), t = 0;
  for (;;) {
    const nvy = vy - G * dt;
    const ny = y + nvy * dt;
    if (ny < 0) {
      const f = y / (y - ny); // interpolate the crossing of y = 0
      return { range: x + vx * dt * f, time: t + dt * f };
    }
    x += vx * dt; y = ny; vy = nvy; t += dt;
  }
}

describe("projectile kernel vs independent references", () => {
  it("matches textbook values", () => {
    // R = v^2 sin(2θ)/g = 400/9.81 at 45°, 20 m/s, h = 0
    expect(range({ angleDeg: 45, speed: 20, height: 0 })).toBeCloseTo(400 / 9.81, 9);
    expect(optimalAngle(20, 0)).toBeCloseTo(45, 12);
    // θ* = atan(v / sqrt(v^2 + 2gh)); v=20, h=30 -> atan(20/sqrt(988.6)) = 32.4648...°
    expect(optimalAngle(20, 30)).toBeCloseTo((Math.atan(20 / Math.sqrt(400 + 2 * 9.81 * 30)) * 180) / Math.PI, 12);
    expect(optimalAngle(20, 30)).toBeCloseTo(32.4601, 3);
    // R_max = (v/g) sqrt(v^2 + 2gh)
    expect(solveProjectile(0, 20, 30).optimalRange).toBeCloseTo((20 / 9.81) * Math.sqrt(400 + 2 * 9.81 * 30), 9);
  });
  it("matches numerical integration within 1 mm across a grid", () => {
    for (const [a, v, h] of [[45, 20, 0], [30, 20, 30], [60, 35, 10], [10, 5, 50], [80, 50, 0]] as const) {
      const ref = integrateRange(a, v, h);
      const s = solveProjectile(a, v, h);
      expect(Math.abs(s.range - ref.range)).toBeLessThan(1e-3);
      expect(Math.abs(s.time - ref.time)).toBeLessThan(1e-4);
    }
  });
  it("best angle matches a brute-force angle sweep", () => {
    for (const [v, h] of [[20, 0], [20, 30], [10, 100], [60, 5]] as const) {
      let best = 0, bestR = -1;
      for (let a = 0; a <= 90; a += 0.001) {
        const r = range({ angleDeg: a, speed: v, height: h });
        if (r > bestR) { bestR = r; best = a; }
      }
      expect(Math.abs(optimalAngle(v, h) - best)).toBeLessThan(0.002);
    }
  });
  it("compares paths at the same speed and height", () => {
    const s = solveProjectile(45, 20, 30);
    expect(s.range45).toBeCloseTo(range({ angleDeg: 45, speed: 20, height: 30 }), 12);
    expect(s.optimalRange).toBeGreaterThan(s.range45);
  });
});

describe("assumption evidence", () => {
  const transcript = {
    videoId: "x",
    language: "en",
    text: "",
    segments: [
      { startMs: 0, text: "Imagine a game show with three doors." },
      { startMs: 4000, text: "Behind one is a car." },
      { startMs: 9000, text: "The host knows where the car is" },
      { startMs: 12000, text: "and he will always open a door with a goat." },
    ],
  };
  it("marks stated assumptions with a verbatim excerpt and its timestamp", () => {
    const out = assumptionSources("monty_hall", transcript);
    const host = out.find((a) => a.id === "host")!;
    expect(host.origin).toBe("source");
    expect(host.startMs).toBe(9000);
    expect(transcript.segments.map((s) => s.text).join(" ").toLowerCase()).toContain(host.quote!.toLowerCase().replace(/[.]/g, "").split(" ").slice(0, 3).join(" "));
    expect(out.find((a) => a.id === "doors")!.origin).toBe("source");
  });
  it("never accepts a model quote that isn't in the captions", () => {
    const out = assumptionSources("monty_hall", transcript, [{ id: "offer", quote: "the host always offers you the chance to switch doors" }]);
    expect(out.find((a) => a.id === "offer")!.origin).toBe("default");
  });
  it("marks everything default without a transcript", () => {
    expect(assumptionSources("projectile", null).every((a) => a.origin === "default")).toBe(true);
  });
});

describe("origin check", () => {
  const req = (origin?: string) =>
    new Request("https://counterlab.example/api/build", { method: "POST", headers: { host: "counterlab.example", ...(origin ? { origin } : {}) } });
  it("allows same origin and no origin, rejects other sites", () => {
    expect(sameOrigin(req("https://counterlab.example"))).toBe(true);
    expect(sameOrigin(req())).toBe(true);
    expect(sameOrigin(req("https://evil.example"))).toBe(false);
    expect(sameOrigin(req("null"))).toBe(false);
  });
});
