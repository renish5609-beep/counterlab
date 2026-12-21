import { clampNumber } from "./prng";

export const G = 9.81; // m/s^2, constant gravity
export const ANGLE_MIN = 0;
export const ANGLE_MAX = 90;
export const SPEED_MIN = 1;
export const SPEED_MAX = 100;
export const HEIGHT_MIN = 0;
export const HEIGHT_MAX = 100;
export const ANGLE_DEFAULT = 45;
export const SPEED_DEFAULT = 20;
export const HEIGHT_DEFAULT = 0;

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export interface ProjectileInput {
  angleDeg: number;
  speed: number;
  height: number;
}

export function normalizeProjectile(angle: unknown, speed: unknown, height: unknown): ProjectileInput {
  return {
    angleDeg: clampNumber(angle, ANGLE_MIN, ANGLE_MAX, ANGLE_DEFAULT),
    speed: clampNumber(speed, SPEED_MIN, SPEED_MAX, SPEED_DEFAULT),
    height: clampNumber(height, HEIGHT_MIN, HEIGHT_MAX, HEIGHT_DEFAULT),
  };
}

/** Time until the projectile reaches the landing plane (y = 0), ideal no-drag motion. */
export function flightTime({ angleDeg, speed, height }: ProjectileInput): number {
  const vy = speed * Math.sin(rad(angleDeg));
  return (vy + Math.sqrt(vy * vy + 2 * G * height)) / G;
}

export function range(input: ProjectileInput): number {
  return speed_x(input) * flightTime(input);
}

function speed_x({ angleDeg, speed }: ProjectileInput): number {
  // cos(90deg) is ~6e-17 in floating point; snap so a vertical launch has zero range.
  return angleDeg >= 90 ? 0 : speed * Math.cos(rad(angleDeg));
}

export function maxHeight({ angleDeg, speed, height }: ProjectileInput): number {
  const vy = speed * Math.sin(rad(angleDeg));
  return height + (vy * vy) / (2 * G);
}

/** Range-maximizing angle in degrees: arctan(v / sqrt(v^2 + 2gh)). Equals 45 when h = 0. */
export function optimalAngle(speed: number, height: number): number {
  return deg(Math.atan(speed / Math.sqrt(speed * speed + 2 * G * height)));
}

export interface ProjectileResult extends ProjectileInput {
  time: number;
  range: number;
  maxHeight: number;
  optimalAngle: number;
  optimalRange: number;
  /** Range at 45 degrees with the same speed and height. */
  range45: number;
  /** current angle - optimal angle, degrees. */
  angleDelta: number;
  /** Fraction of the best possible range this launch reaches. */
  efficiency: number;
}

export function solveProjectile(angle: unknown, speed: unknown, height: unknown): ProjectileResult {
  const input = normalizeProjectile(angle, speed, height);
  const opt = optimalAngle(input.speed, input.height);
  const optimalRange = range({ ...input, angleDeg: opt });
  const r = range(input);
  return {
    ...input,
    time: flightTime(input),
    range: r,
    maxHeight: maxHeight(input),
    optimalAngle: opt,
    optimalRange,
    range45: range({ ...input, angleDeg: 45 }),
    angleDelta: input.angleDeg - opt,
    efficiency: optimalRange > 0 ? r / optimalRange : 0,
  };
}

/** Points along the path from launch until impact (never below the landing plane). */
export function trajectory(input: ProjectileInput, samples = 80): Array<{ x: number; y: number }> {
  samples = Number.isFinite(samples) ? Math.max(1, Math.floor(samples)) : 80;
  const t = flightTime(input);
  const vx = speed_x(input);
  const vy = input.speed * Math.sin(rad(input.angleDeg));
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= samples; i++) {
    const ti = (t * i) / samples;
    pts.push({ x: vx * ti, y: Math.max(0, input.height + vy * ti - 0.5 * G * ti * ti) });
  }
  return pts;
}
