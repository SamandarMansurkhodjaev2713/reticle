import { smooth } from '../../motion/curves';
import { wall } from '../glsl';

/**
 * Where every atom and bond stands. Plain numbers, no Three.js: this runs in a worker,
 * because sorting out tens of thousands of neighbours takes longer than ten frames.
 */
type Point = readonly [x: number, y: number, z: number];
interface Atom {
  readonly p: Point;
  /** Silicon, silicon in glass, oxygen, and a single phosphorus atom that has no business here. */
  readonly kind: 0 | 1 | 2 | 3;
}
export interface Atoms {
  readonly position: Float32Array<ArrayBuffer>;
  readonly kind: Float32Array<ArrayBuffer>;
  /** One 4 x 4 matrix for every bond. */
  readonly bonds: Float32Array<ArrayBuffer>;
  readonly reach: number;
}

/** Silicon lattice constant, nm. */
const A = 0.543;
/** Where a dopant replaced one atom of the lattice. */
const STRAY: Point = [0, -1.35, 0.9];
const BASIS = [
  [0, 0, 0],
  [0, 2, 2],
  [2, 0, 2],
  [2, 2, 0],
  [1, 1, 1],
  [1, 3, 3],
  [3, 1, 3],
  [3, 3, 1],
] as const;
const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const random = (seed: number): (() => number) => {
  let a = seed;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
};

/** Diamond cubic silicon seen along [110], the way waveguides are printed on a (001) wafer. */
function silicon(depth: number, wide: number, high: number): Atom[] {
  const atoms: Atom[] = [];
  const n = Math.ceil((wide + depth) / A) + 2;
  const k = Math.ceil(high / A) + 1;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const x0 = ((i + j) * A) / Math.SQRT2;
      const y0 = ((j - i) * A) / Math.SQRT2;
      if (x0 > 0.6 || x0 < -depth - 0.8 || y0 > 4 || y0 < -wide - 1) continue;
      for (let l = -k; l <= k; l++) {
        for (const [a, b, c] of BASIS) {
          const X = i * A + (a * A) / 4;
          const Y = j * A + (b * A) / 4;
          const p: Point = [(X + Y) / Math.SQRT2, (Y - X) / Math.SQRT2, l * A + (c * A) / 4];
          if (p[0] > 0.01 || p[0] < -depth || Math.abs(p[2]) > high || p[1] < -wide) continue;
          if (p[1] > wall(p[0], p[2])) continue;
          atoms.push({ p, kind: 0 });
        }
      }
    }
  }
  return atoms;
}

/** Oxide has the same neighbours and no order: a jittered net of silicon with an oxygen between each pair. */
function oxide(
  depth: number,
  wide: number,
  high: number,
): { atoms: Atom[]; pairs: [Point, Point][] } {
  const step = 0.36;
  const next = random(9);
  const net = new Map<string, Point>();
  const [nx, ny, nz] = [depth, wide, high].map((v) => Math.ceil(v / step)) as [
    number,
    number,
    number,
  ];
  for (let i = -nx; i <= 0; i++) {
    for (let j = -8; j <= ny; j++) {
      for (let k = -nz; k <= nz; k++) {
        const p: Point = [
          i * step + (next() - 0.5) * 0.2 - 0.06,
          j * step + (next() - 0.5) * 0.2,
          k * step + (next() - 0.5) * 0.2,
        ];
        if (p[1] > wall(p[0], p[2]) + 0.16 && p[0] < 0.02) net.set(`${i},${j},${k}`, p);
      }
    }
  }
  const atoms: Atom[] = [];
  const pairs: [Point, Point][] = [];
  for (const [key, p] of net) {
    atoms.push({ p, kind: 1 });
    const [i = 0, j = 0, k = 0] = key.split(',').map(Number);
    for (const other of [`${i + 1},${j},${k}`, `${i},${j + 1},${k}`, `${i},${j},${k + 1}`]) {
      const q = net.get(other);
      if (!q || next() < 0.33) continue;
      const shake = (v: number, w: number): number => (v + w) / 2 + (next() - 0.5) * 0.12;
      const o: Point = [shake(p[0], q[0]), shake(p[1], q[1]), shake(p[2], q[2])];
      atoms.push({ p: o, kind: 2 });
      pairs.push([p, o], [o, q]);
    }
  }
  return { atoms, pairs };
}

/** `rich` is for computers: a wider crust and a deeper middle. */
export function arrange(rich: boolean): Atoms {
  const REACH = rich ? ([24, 20] as const) : ([13, 13] as const);
  // Depth thins out away from the middle, so the detailed part has no visible border.
  const middle = (p: Point): number => 1 - smooth(2.6, 5, Math.hypot(p[1], p[2]));
  const deep = rich ? 2 : 1.3;
  const skin = rich ? 0.62 : 0.4;
  const near = silicon(deep, 5, 4.6).filter(({ p }) => -p[0] < skin + (deep - skin) * middle(p));
  const glass = oxide(rich ? 1.6 : 1, 4.4, 4.6);
  const kept = glass.atoms.filter(({ p }) => -p[0] < 0.4 + middle(p) * 1.4);
  // Further out only the surface matters, so the crust is two layers deep.
  const crust = silicon(skin, REACH[0], REACH[1]).filter(
    ({ p }) => p[1] < -5 || Math.abs(p[2]) > 4.6,
  );
  const haze = oxide(0.4, REACH[0], REACH[1]).atoms.filter(
    ({ p }) => p[1] > 4.4 || Math.abs(p[2]) > 4.6,
  );
  const odd = near.reduce((best, a) => (distance(a.p, STRAY) < distance(best.p, STRAY) ? a : best));
  const atoms = [...near.filter((a) => a !== odd), ...kept, ...crust, ...haze];
  atoms.push({ p: odd.p, kind: 3 });
  const position = new Float32Array(atoms.length * 3);
  const kind = new Float32Array(atoms.length);
  atoms.forEach(({ p, kind: k }, i) => {
    position.set(p, i * 3);
    kind[i] = k;
  });

  // bonds: nearest neighbours sit 0.235 nm apart
  const pairs: [Point, Point][] = [...glass.pairs];
  const grid = new Map<string, Point[]>();
  for (const { p } of near) {
    const [i = 0, j = 0, k = 0] = p.map((v) => Math.floor(v / 0.25));
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (let c = -1; c <= 1; c++) {
          for (const q of grid.get(`${i + a},${j + b},${k + c}`) ?? []) {
            if (distance(p, q) < 0.245) pairs.push([p, q]);
          }
        }
      }
    }
    const key = `${i},${j},${k}`;
    const cell = grid.get(key);
    if (cell) cell.push(p);
    else grid.set(key, [p]);
  }
  const bonds = new Float32Array(pairs.length * 16);
  pairs.forEach(([a, b], i) => {
    const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    // two directions across the bond; which ones does not matter, a bond is round
    const flat = Math.hypot(x, y) || 1e-6;
    const long = Math.hypot(x, y, z);
    const thick = middle(mid);
    const side = [(-y / flat) * thick, (x / flat) * thick, 0];
    const other = [
      ((-z * x) / flat / long) * thick,
      ((-z * y) / flat / long) * thick,
      (flat / long) * thick,
    ];
    bonds.set([...other, 0, x, y, z, 0, ...side, 0, ...mid, 1], i * 16);
  });
  return { position, kind, bonds, reach: REACH[1] };
}
