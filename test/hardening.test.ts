import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { checkProgram, FIXTURES } from "../src/server/compose";

const M = FIXTURES.monty_hall;
const P = FIXTURES.projectile;

describe("Program validation walks the parsed, reachable tree (audit #1)", () => {
  it("accepts both stored programs and the recorded live compositions", () => {
    expect(checkProgram(M, "monty_hall")).toEqual({ ok: true, problems: [] });
    expect(checkProgram(P, "projectile")).toEqual({ ok: true, problems: [] });
    const dir = path.join(__dirname, "../docs/compositions");
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".openui"))) {
      const r = checkProgram(fs.readFileSync(path.join(dir, f), "utf8"), "monty_hall");
      expect(r.problems, f).toEqual([]);
    }
  });

  it("rejects an empty Lab whose components are orphans", () => {
    const prog = M.replace(/\[question, mainCols, groundingCols, viewerQs, limits\]/, "[]");
    const r = checkProgram(prog, "monty_hall");
    expect(r.ok).toBe(false);
    expect(r.problems).toContain("missing MontyResults");
  });

  it("rejects a truncated stream", () => {
    const r = checkProgram(P.slice(0, Math.floor(P.length * 0.6)), "projectile");
    expect(r.ok).toBe(false);
  });

  it("rejects metrics bound to constants instead of state", () => {
    const r = checkProgram(P.replace("ProjectileMetrics($angle, $speed, $height)", "ProjectileMetrics(45, 20, 0)"), "projectile");
    expect(r.problems).toContain("ProjectileMetrics.angle is not bound to $angle");
  });

  it("rejects swapped speed and height", () => {
    const r = checkProgram(P.replace("ProjectileMetrics($angle, $speed, $height)", "ProjectileMetrics($angle, $height, $speed)"), "projectile");
    expect(r.problems).toContain("ProjectileMetrics.speed is not bound to $speed");
  });

  it("rejects a lab with no host control", () => {
    const r = checkProgram(M.replace("[protocolChoice, presetRandom,", "[presetRandom,"), "monty_hall");
    expect(r.problems).toContain("no control for $protocol");
  });

  it("rejects a missing or partial reset", () => {
    expect(checkProgram(M.replace("@Reset($protocol, $trials, $seed)", "@Reset($protocol)"), "monty_hall").problems).toContain(
      "no reset covering every variable",
    );
  });

  it("rejects out-of-range defaults, sliders and presets", () => {
    expect(checkProgram(P.replace("$height = 0", "$height = 300"), "projectile").problems).toContain("default for $height out of range");
    expect(checkProgram(P.replace('Slider("Launch height", 0, 100', 'Slider("Launch height", 0, 300'), "projectile").problems).toContain(
      "slider for $height out of range",
    );
    expect(checkProgram(P.replace("@Set($height, 30)", "@Set($height, 300)"), "projectile").problems).toContain("preset for $height out of range");
    expect(checkProgram(M.replace('$protocol = "knowing"', '$protocol = "evil"'), "monty_hall").problems).toContain(
      "default for $protocol out of range",
    );
  });

  it("rejects unresolved references and unknown components", () => {
    expect(checkProgram(P.replace("limits = Limits()", "limits = Nope()"), "projectile").ok).toBe(false);
    expect(checkProgram(P.replace("limits = Limits()", ""), "projectile").ok).toBe(false);
  });

  it("rejects the other family's visuals and missing grounding", () => {
    expect(checkProgram(M.replace("limits = Limits()", "limits = RangeCurve($protocol, $trials, $seed)"), "monty_hall").ok).toBe(false);
    expect(checkProgram(P.replace("[SourceCard(), ClaimCard()]", "[SourceCard()]"), "projectile").problems).toContain("missing ClaimCard");
  });
});

import { verifyQuote, assumptionSources } from "../src/server/extract";
import { outputProblem } from "../src/server/monid";
import { gatewayErrorMessage } from "../src/server/gateway";
import { trajectory } from "../src/kernels/projectile";
import { FAMILY_INFO } from "../src/lab/families";

const tr = (texts: string[]) => ({
  videoId: "abcdefghijk",
  language: "en",
  text: texts.join(" "),
  segments: texts.map((text, i) => ({ startMs: i * 4000, durationMs: 4000, text })),
});

describe("Quote verification keeps operators and number boundaries (audit #2)", () => {
  const t = tr(["for any angle > 45 degrees the range drops", "and at 45.5 degrees it is 98% of the max", "the host don't know where the car is"]);
  it("accepts an exact quote and returns the caption text and segment time", () => {
    expect(verifyQuote("for any angle > 45 degrees", t)).toEqual({ quote: "for any angle > 45 degrees", startMs: 0 });
    expect(verifyQuote("and at 45.5 degrees it is 98% of", t)?.startMs).toBe(4000);
  });
  it("rejects a flipped comparison operator", () => {
    expect(verifyQuote("for any angle < 45 degrees", t)).toBeUndefined();
  });
  it("rejects a number that only prefixes the caption's number", () => {
    expect(verifyQuote("for any angle > 4 degrees", t)).toBeUndefined();
    expect(verifyQuote("and at 45 degrees it is 98% of", t)).toBeUndefined();
    expect(verifyQuote("at 45.5 degrees it is 98 of the max", t)).toBeUndefined();
  });
  it("keeps apostrophes in the returned caption slice and spans segments", () => {
    const ev = verifyQuote("of the max the host dont know", t);
    expect(ev?.quote).toBe("of the max the host don't know");
    expect(ev?.startMs).toBe(4000);
  });
  it("needs at least four words", () => {
    expect(verifyQuote("> 45 degrees", t)).toBeUndefined();
  });
  it("assumption excerpts are caption slices, never model text", () => {
    const src = assumptionSources("monty_hall", tr(["there are three doors and behind one is a car"]), []);
    const doors = src.find((s) => s.id === "doors");
    expect(doors?.origin).toBe("source");
    expect(tr(["there are three doors and behind one is a car"]).text).toContain(doors!.quote!);
  });
});

describe("Monid output identity and content (audit #4)", () => {
  const id = "abcdefghijk";
  it("accepts matching, non-empty output", () => {
    expect(outputProblem("video", id, { id, title: "Monty Hall" })).toBeNull();
    expect(outputProblem("transcript", id, tr(["hello there"]))).toBeNull();
    expect(outputProblem("comments", id, { videoId: id, comments: [{ id: "c1", text: "nice" }] })).toBeNull();
  });
  it("rejects output for a different video", () => {
    expect(outputProblem("video", id, { id: "zzzzzzzzzzz", title: "Other" })).toMatch(/different video/);
    expect(outputProblem("transcript", id, { ...tr(["x y"]), videoId: "zzzzzzzzzzz" })).toMatch(/different video/);
    expect(outputProblem("comments", id, { videoId: "zzzzzzzzzzz", comments: [{ id: "c", text: "t" }] })).toMatch(/different video/);
  });
  it("rejects empty transcripts, blank titles, bad timestamps and empty comments", () => {
    expect(outputProblem("video", id, { id, title: "  " })).toBeTruthy();
    expect(outputProblem("transcript", id, { videoId: id, text: "  ", segments: [] })).toBeTruthy();
    expect(outputProblem("transcript", id, { videoId: id, text: "a", segments: [{ startMs: -5, text: "a" }] })).toBeTruthy();
    expect(outputProblem("transcript", id, { videoId: id, text: "a", segments: [{ startMs: Infinity, text: "a" }] })).toBeTruthy();
    expect(outputProblem("comments", id, { videoId: id, comments: [] })).toBe("no comments");
  });
});

describe("Public errors are sanitized (audit #10)", () => {
  it("passes Gateway's message only for typed quota refusals", () => {
    expect(gatewayErrorMessage({ data: { error: { type: "promotion_blocked", message: "Free model allowance used; resets at 00:00 UTC." } } })).toMatch(/resets/);
    expect(gatewayErrorMessage({ data: { error: { type: "server_error", message: "upstream https://internal.host/x failed at line 3" } } })).toBe(
      "The model request failed. Try again.",
    );
    expect(gatewayErrorMessage(new Error("ECONNRESET at 10.0.0.1:443"))).toBe("The model request failed. Try again.");
    expect(gatewayErrorMessage({ statusCode: 401 })).toMatch(/credentials/);
  });
});

describe("Scientific UI states (audit #5, #11)", () => {
  it("the offer assumption is conditional on a goat being shown", () => {
    expect(FAMILY_INFO.monty_hall.assumptions.find((a) => a.id === "offer")?.text).toMatch(/whenever the host shows a goat/i);
  });
  it("trajectory is finite for degenerate sample counts", () => {
    for (const n of [0, -3, NaN, 2.5]) {
      const pts = trajectory({ angleDeg: 45, speed: 20, height: 0 }, n);
      expect(pts.length).toBeGreaterThan(1);
      expect(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    }
  });
});

describe("Recorded samples are real, validated programs", () => {
  it("both saved runs pass the validator and carry Monid run ids", async () => {
    for (const fam of ["monty_hall", "projectile"] as const) {
      const r = JSON.parse(fs.readFileSync(path.join(__dirname, `../src/samples/${fam}.json`), "utf8"));
      expect(checkProgram(r.program, fam).problems).toEqual([]);
      expect(r.mode).toBe("live");
      expect(r.source.traces.filter((t: { runId?: string }) => t.runId).length).toBe(3);
    }
  });
  it("checks presets wrapped in Action([...])", () => {
    const r = JSON.parse(fs.readFileSync(path.join(__dirname, "../src/samples/monty_hall.json"), "utf8"));
    expect(checkProgram(r.program.replace('@Set($protocol, "random")', '@Set($protocol, "evil")'), "monty_hall").problems).toContain(
      "preset for $protocol out of range",
    );
  });
});
