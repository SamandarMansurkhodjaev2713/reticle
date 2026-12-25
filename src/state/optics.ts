/**
 * The 4 x 4 interferometer mesh, computed twice on purpose.
 * `propagate` follows complex light through couplers and phase shifters.
 * `MATRIX` and `multiply` are plain arithmetic. The page shows both, so they must not share code.
 */
export type Inputs = readonly [number, number];
export type Vec4 = [number, number, number, number];

interface Interferometer {
  /** Upper rail of the pair; the lower one is the next rail down. */
  readonly rail: 0 | 1 | 2;
  /** Rotation angle set by the heater, radians. */
  readonly angle: number;
}

/**
 * The angles are solved so that every number a visitor sees in the table is a whole number of hundredths:
 * whoever takes a calculator to the page gets the same answer.
 */
export const COLUMNS: readonly (readonly Interferometer[])[] = [
  [
    { rail: 0, angle: 0.321750554397 },
    { rail: 2, angle: 1.05 },
  ],
  [{ rail: 1, angle: 0.544863915452 }],
  [
    { rail: 0, angle: -0.509909602246 },
    { rail: 2, angle: 0.509909602246 },
  ],
  [{ rail: 1, angle: 1.025932411343 }],
];

/** Where things happen along one cell, as a share of its length. Geometry and shaders use the same numbers. */
export const CELL = {
  bend: [0, 0.215],
  coupler1: [0.215, 0.285],
  spread: [0.285, 0.425],
  arm: [0.425, 0.575],
  gather: [0.575, 0.715],
  coupler2: [0.715, 0.785],
  release: [0.785, 1],
} as const;

const RAILS = [0, 1, 2, 3] as const;
const part = (t: number, [a, b]: readonly [number, number]): number =>
  Math.min(1, Math.max(0, (t - a) / (b - a)));

interface Wave {
  re: number;
  im: number;
}
const turn = (w: Wave, phase: number): Wave => ({
  re: w.re * Math.cos(phase) - w.im * Math.sin(phase),
  im: w.re * Math.sin(phase) + w.im * Math.cos(phase),
});
/** A directional coupler: light leaks across with a quarter-wave lag. `k` = pi / 4 splits it in half. */
const couple = (a: Wave, b: Wave, k: number): [Wave, Wave] => {
  const c = Math.cos(k);
  const s = Math.sin(k);
  return [
    { re: a.re * c - b.im * s, im: a.im * c + b.re * s },
    { re: b.re * c - a.im * s, im: b.im * c + a.re * s },
  ];
};

/** Both arms of one interferometer at position `t`. */
function interfere(a: Wave, b: Wave, angle: number, t: number): [Wave, Wave] {
  let [p, q] = couple(a, b, (Math.PI / 4) * part(t, CELL.coupler1));
  const shift = (angle + Math.PI / 2) * part(t, CELL.arm);
  p = turn(p, shift);
  q = turn(q, -shift);
  [p, q] = couple(p, q, (Math.PI / 4) * part(t, CELL.coupler2));
  // A fixed half-wave trim on the lower exit, and the delay every rail shares is taken out.
  q = turn(q, Math.PI * part(t, CELL.release));
  return [turn(p, (-Math.PI / 2) * t), turn(q, (-Math.PI / 2) * t)];
}

export interface Trace {
  /** What the four detectors read. */
  readonly outputs: Vec4;
  /** re, im for every rail and sample: rails x samples x 2. */
  readonly field: Float32Array;
  readonly samples: number;
}

export function propagate([a, b]: Inputs, samples = 128): Trace {
  const field = new Float32Array(4 * samples * 2);
  const perColumn = samples / COLUMNS.length;
  let state: Wave[] = [a, b, 0, 0].map((re) => ({ re, im: 0 }));
  COLUMNS.forEach((column, k) => {
    const at = (t: number): Wave[] => {
      const out = state.slice();
      for (const { rail, angle } of column) {
        const upper = state[rail];
        const lower = state[rail + 1];
        if (upper && lower) [out[rail], out[rail + 1]] = interfere(upper, lower, angle, t);
      }
      return out;
    };
    for (let n = 0; n < perColumn; n++) {
      const waves = at((n + 0.5) / perColumn);
      for (const r of RAILS) {
        const w = waves[r];
        const i = (r * samples + k * perColumn + n) * 2;
        field[i] = w?.re ?? 0;
        field[i + 1] = w?.im ?? 0;
      }
    }
    state = at(1);
  });
  return { outputs: state.map((w) => w.re) as Vec4, field, samples };
}

/** The matrix those six angles add up to, worked out once by multiplying rotations. */
export const MATRIX: readonly Vec4[] = (() => {
  let m = RAILS.map((r) => RAILS.map((c) => Number(r === c)) as Vec4);
  for (const column of COLUMNS) {
    const next = m.map((row) => row.slice() as Vec4);
    for (const { rail, angle } of column) {
      for (const c of RAILS) {
        const upper = m[rail]?.[c] ?? 0;
        const lower = m[rail + 1]?.[c] ?? 0;
        const [p, q] = [next[rail], next[rail + 1]];
        if (p) p[c] = Math.cos(angle) * upper - Math.sin(angle) * lower;
        if (q) q[c] = Math.sin(angle) * upper + Math.cos(angle) * lower;
      }
    }
    m = next;
  }
  return m;
})();

export const multiply = ([a, b]: Inputs): Vec4 =>
  MATRIX.map((row) => row[0] * a + row[1] * b) as Vec4;

/** The input pair that leaves the first detector dark, as bright as the modulators allow. */
export const cancelFirst = (): Inputs => {
  const row = MATRIX[0] ?? [1, 1, 0, 0];
  const ratio = -row[0] / row[1];
  return Math.abs(ratio) <= 1 ? [0.8, 0.8 * ratio] : [0.8 / ratio, 0.8];
};
