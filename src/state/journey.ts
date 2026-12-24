import { clamp, mix } from '../motion/curves';

export const STATIONS = [
  { id: 'wafer', power: -1, z: -1.03 },
  { id: 'chip', power: -2, z: -2.02 },
  { id: 'mesh', power: -4, z: -4 },
  { id: 'waveguide', power: -6, z: -6.22 },
  { id: 'crystal', power: -9, z: -8.93 },
  { id: 'kit', power: 0, z: -0.8 },
] as const;
export type StationId = (typeof STATIONS)[number]['id'];
export const LAST = STATIONS.length - 1;

/**
 * Scale at journey position u. Between stations the zoom speed is constant in log scale,
 * with short ramps at both ends, so ten times closer always takes the same scroll.
 */
export function scaleAt(u: number): number {
  const i = Math.min(LAST - 1, Math.floor(u));
  const f = clamp(u - i);
  const from = STATIONS[i]?.z ?? 0;
  const to = STATIONS[i + 1]?.z ?? 0;
  if (i < LAST - 1) return mix(from, to, glide(f, 0.18));
  return mix(from, to, launch(f));
}

/** The way out: let go, so it starts at once, and lands softly once the board is in the frame. */
function launch(t: number): number {
  const [start, stop] = [0.14, 0.44];
  const v = 1 / (1 - (start + stop) / 2);
  if (t < start) return (v * t * t) / (2 * start);
  if (t > 1 - stop) return 1 - (v * (1 - t) ** 2) / (2 * stop);
  return v * (t - start / 2);
}

/** Constant speed with parabolic ramps of length r at each end. */
export function glide(t: number, r: number): number {
  const v = 1 / (1 - r);
  if (t < r) return (v * t * t) / (2 * r);
  if (t > 1 - r) return 1 - (v * (1 - t) ** 2) / (2 * r);
  return v * (t - r / 2);
}

/** Shares of a screen spent travelling past and ahead of the edge between two sections. */
const TRAVEL = [0.15, 1.35] as const;
/** The way out runs by the clock, so the scroll only has to wind the ring and let go. */
const OUT = [0.15, 0.75] as const;
const travel = (i: number): readonly [number, number] => (i === LAST - 1 ? OUT : TRAVEL);

export interface Band {
  readonly top: number;
  readonly height: number;
}

/** Scroll position to journey position. Each section holds its station, then travels to the next. */
export function journeyAt(y: number, view: number, bands: readonly Band[]): number {
  for (let i = 0; i < bands.length; i++) {
    const band = bands[i];
    const next = bands[i + 1];
    if (!band) break;
    if (!next) return i;
    const [after, before] = travel(i);
    const leave = next.top - view * before;
    const arrive = next.top + view * after;
    if (y < leave) return i;
    if (y < arrive) return i + (y - leave) / (arrive - leave);
  }
  return bands.length - 1;
}
/** Scroll position that shows station i at rest. */
export function restAt(i: number, view: number, bands: readonly Band[]): number {
  const band = bands[i];
  if (!band || i === 0) return 0;
  return band.top + view * (TRAVEL[0] + 0.12);
}

/** Inverse of journeyAt: the scroll offset where the journey is at u. */
export function scrollAt(u: number, view: number, bands: readonly Band[]): number {
  const i = Math.min(LAST - 1, Math.floor(u));
  const next = bands[i + 1];
  if (!next) return 0;
  const [after, before] = travel(i);
  const leave = next.top - view * before;
  const arrive = next.top + view * after;
  return mix(leave, arrive, clamp(u - i));
}

/** Journey position on the way down where the scale is z, for pinching. */
export function journeyForScale(z: number): number {
  let lo = 0;
  let hi = LAST - 1;
  for (let n = 0; n < 32; n++) {
    const mid = (lo + hi) / 2;
    if (scaleAt(mid) > z) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Where the reader is, without a single pixel in it: two steps for every scale, its rest and the way on.
 * After a resize, a reload or another language the page is put back to the same spot. Past the last
 * scale it counts screens.
 */
export function spotAt(y: number, view: number, bands: readonly Band[]): number {
  let from = 0;
  for (let i = 0; i < LAST; i++) {
    const [leave, arrive] = [scrollAt(i, view, bands), edge(i, view, bands)];
    if (y < leave) return 2 * i + clamp((y - from) / Math.max(1, leave - from));
    if (y < arrive) return 2 * i + 1 + (y - leave) / Math.max(1, arrive - leave);
    from = arrive;
  }
  return 2 * LAST + (y - from) / view;
}

/** Inverse of spotAt. */
export function scrollForSpot(spot: number, view: number, bands: readonly Band[]): number {
  const i = Math.min(LAST, Math.floor(spot / 2));
  const from = i ? edge(i - 1, view, bands) : 0;
  if (i === LAST) return from + (spot - 2 * LAST) * view;
  const leave = scrollAt(i, view, bands);
  const share = spot - 2 * i;
  if (share < 1) return mix(from, leave, share);
  return mix(leave, edge(i, view, bands), share - 1);
}

/** Where the way on from scale i ends. */
const edge = (i: number, view: number, bands: readonly Band[]): number =>
  (bands[i + 1]?.top ?? 0) + view * travel(i)[0];
