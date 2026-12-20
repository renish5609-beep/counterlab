export const pct = (x: number | null | undefined, digits = 1) =>
  x === null || x === undefined || !Number.isFinite(x) ? "—" : `${(x * 100).toFixed(digits)}%`;
export const num = (x: number, digits = 2) => (Number.isFinite(x) ? x.toFixed(digits) : "—");
export const int = (x: number) => x.toLocaleString("en-US");
export const fmtTime = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
