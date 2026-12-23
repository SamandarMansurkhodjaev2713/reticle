export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent approach; `tau` is the time constant in seconds. */
export const approach = (from: number, to: number, dt: number, tau: number): number =>
  from + (to - from) * (1 - Math.exp(-dt / tau));
