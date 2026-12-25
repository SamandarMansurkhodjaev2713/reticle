import { Vector2, Vector3 } from 'three';
import { clamp, mix, smooth } from '../motion/curves';
import { LAST, scaleAt } from '../state/journey';
import { type Layout, layouts, LOWER, round, type View } from '../state/layouts';
import { WALL_POINT } from './levels/crystal';
import type { EyeLayout, Lens, Pose, Shot } from './types';

type Key = readonly [z: number, azimuth: number, elevation: number];

/** Where the camera stands at each scale, radians. It swings low beside the cut to look into the waveguide. */
const DIVE: readonly Key[] = [
  [-1.03, 0.16, 0.98],
  [-2.02, -0.36, 0.8],
  [-3.1, -0.1, 0.9],
  [-4, 0, 0.74],
  [-4.7, 0.42, 0.72],
  [-5.5, 0.98, 0.44],
  [-6.22, 1.04, 0.36],
  [-7.6, 1.26, 0.26],
  [-8.93, 1.4, 0.17],
];
export const BENCH_POSE = { azimuth: 0.62, elevation: 0.66 } as const;
/** Upright, the board stands on its long side and its fibres leave through the top of the screen. */
const UPRIGHT_POSE = { azimuth: 1.18, elevation: 0.86 } as const;

/** The eight fibre ends, metres from the die. */
const PORTS = {
  target: new Vector3(-0.236, 0.004, -0.026),
  azimuth: -1.02,
  elevation: 0.36,
  z: -1.06,
} as const;

/** The same upright, under the answer to a request: all eight across the window, their light towards the reader. */
const UPRIGHT_PORTS = { target: PORTS.target, azimuth: -1.2, elevation: 0.32, z: -0.97 } as const;

function dive(z: number): readonly [number, number] {
  const n = DIVE.length;
  let i = DIVE.findIndex((k) => z >= k[0]);
  if (i < 0) i = n - 1;
  i = Math.max(1, i);
  const at = (k: number): Key => DIVE[clamp(k, 0, n - 1)] ?? [0, 0, 0];
  const [p0, p1, p2, p3] = [at(i - 2), at(i - 1), at(i), at(i + 1)];
  const t = clamp((z - p1[0]) / (p2[0] - p1[0]));
  // cubic Hermite with slopes taken in scale, so uneven keys do not make the camera lurch
  const value = (c: 1 | 2): number => {
    const slope = (a: Key, b: Key): number => (a[0] === b[0] ? 0 : (b[c] - a[c]) / (b[0] - a[0]));
    const h = p2[0] - p1[0];
    const m1 = slope(p0, p2) * h;
    const m2 = slope(p1, p3) * h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * p1[c] +
      (t3 - 2 * t2 + t) * m1 +
      (3 * t2 - 2 * t3) * p2[c] +
      (t3 - t2) * m2
    );
  };
  return [value(1), value(2)];
}

const target = new Vector3();
const FULL = 10 ** -4;
/** The camera drifts from the middle of the mesh to the cut, and from the strip's core to its wall. */
function lookAt(z: number, cut: Vector3): Vector3 {
  const far = Math.min(1, 10 ** z / FULL) * (1 - smooth(-4.05, -5.1, z));
  target.copy(cut).multiplyScalar(1 - far);
  const core = WALL_POINT.z;
  target.z += core * smooth(-4.6, -5.6, z);
  const wallward = 1 - Math.min(1, 10 ** z / 10 ** -6.22) * (1 - smooth(-6.3, -7.4, z));
  target.y += WALL_POINT.y * wallward;
  return target.clone();
}

export interface Moment {
  readonly u: number;
  readonly time: number;
  /** Lamp and head position, -1 to 1. */
  readonly pointer: Vector2;
  /** Intro and section changes shift focus: 0 is sharp. */
  readonly defocus: number;
  /** On the way home the glass opens to the whole window: 1. On the way back it stays a glass: 0. */
  readonly wide: number;
  /** Extra powers of ten for the intro, which starts close and pulls back. */
  readonly dolly: number;
  readonly spin: number;
  readonly exposure: number;
  readonly flash: number;
  /** How far the visitor turned the kit, radians. */
  readonly turn: Vector2;
  /** How far the page has moved on past the kit, 0 to 1. */
  readonly past: number;
  /** Fibres carrying light, 0 to 8. */
  readonly lit: number;
  /** Where light has got to on the chip and on the mesh, what was lit before it, and the detectors' answer. */
  readonly beam: readonly [number, number, number, number];
  /** Light of the room, 0 to 1: it goes out while light crosses the chip. */
  readonly dim: number;
  /** 1 when one die on the wafer belongs to the visitor. */
  readonly mine: number;
  /** 1 while the answer to a request stands in place of the form, and where it leaves room upright, CSS pixels. */
  readonly sent: number;
  readonly ports: number;
  /** 1 while the picture moves and every electron counts, 0 once it has been counted for a while. */
  readonly hush: number;
  /** How much the picture grows or shrinks while the shutter is open, as a share of itself. */
  readonly rush: number;
}

export function compose(view: View, m: Moment, cut: Vector3): Shot {
  const { u } = m;
  const i = Math.min(LAST - 1, Math.floor(u));
  const f = u - i;
  const returning = u > LAST - 1;
  const z = scaleAt(u) + m.dolly;
  const all = layouts(view);
  const from = all[i] ?? round(0, 0, 1);
  const to = all[i + 1] ?? from;
  const home = all[LAST] ?? to;

  const back = returning ? smooth(-3.2, -0.95, z) : 0;
  const bench0 = view.phone ? UPRIGHT_POSE : BENCH_POSE;
  const [down, el] = dive(returning ? Math.min(z, -1.9) : z);
  // On the way out the camera does not walk its path back. It keeps its bearing, so the eye reads one move.
  const az = returning ? mix(bench0.azimuth, 1.4, smooth(-1.2, -8.9, z)) : down;
  // On a phone the camera walks round behind the inputs: light climbs from the thumb to the top of
  // the screen, and looking along the strips leaves them the full width.
  const upright =
    view.phone && !returning ? smooth(-1.25, -1.95, z) * (1 - smooth(-4.4, -5.6, z)) : 0;
  const over = mix(0.96, 0.62, smooth(-2.4, -3.7, z));
  const sway = view.phone ? 0.05 : 0.09;
  // Beside the form the camera comes round to the fibre ends, close enough to see which are lit.
  // Upright the form covers the board, and only the answer leaves room for it again.
  const near = view.phone ? (m.sent > 0 ? smooth(0.08, 0.85, m.past) : 0) : smooth(0, 0.8, m.past);
  const ports = view.phone ? UPRIGHT_PORTS : PORTS;
  const benchPose: Pose = {
    target: ports.target.clone().multiplyScalar(near),
    azimuth: mix(bench0.azimuth, ports.azimuth, near) + m.turn.x + m.pointer.x * 0.04,
    elevation: mix(bench0.elevation, ports.elevation, near) + m.turn.y * (1 - near),
  };
  const pose: Pose = {
    target: lookAt(z, cut),
    azimuth: mix(mix(az, -Math.PI / 2, upright) + m.pointer.x * sway, benchPose.azimuth, back),
    elevation: mix(mix(el, over, upright) - m.pointer.y * sway * 0.7, benchPose.elevation, back),
  };

  let eye: EyeLayout;
  let barrel = 1;
  let bench: Shot['bench'] = null;
  if (returning) {
    // Let go: the glass opens past the edges of the window, and everything seen so far leaves through
    // it in one move. The last frame of the flight and the kit on the page are the same picture.
    // upright the form comes up from below; the board waits for it, so no empty page opens between them
    const lifted = view.phone && m.sent === 0 ? 0.88 * m.past ** 1.5 * view.height : 0;
    // under the answer it comes up from below, once
    const berth = view.phone
      ? [view.width * 0.465, m.ports + (1 - m.sent) * view.height * 0.4]
      : [Math.max(view.width * 0.72, 670 + view.height * 0.22), view.height * 0.66];
    const t = smooth(0.02, 0.9, f);
    const [sx, sy] = [
      mix(home.sx, berth[0] ?? 0, near),
      mix(home.sy, berth[1] ?? 0, near) - lifted,
    ];
    // Going back, the glass is put on the board again and the whole dive happens inside it.
    const put = view.phone ? 0 : (1 - m.wide) * smooth(0.35, 0.95, f);
    const cover =
      view.height < 480 ? view.height * 0.42 : Math.min(view.height, view.width * 0.62) * 0.47;
    eye = {
      x: mix(from.x, home.x, put),
      y: mix(from.y, view.height * 0.54, put) - lifted,
      r: mix(from.r, cover, put),
      sx: mix(from.sx, sx, t),
      sy: mix(from.sy, sy, t),
      sr: 10 ** mix(Math.log10(from.sr), Math.log10(home.sr), t),
      open: smooth(0.05, 0.2, f) * m.wide,
    };
    const off = mix(0.8, 0.93, m.wide);
    barrel = 1 - smooth(off, 1, f);
    if (f > off - 0.03) {
      bench = {
        pose: f > 0.9 ? benchPose : pose,
        z: mix(z, ports.z, near),
        lit: m.lit,
        fade: mix(smooth(off - 0.03, off + 0.1, f), 1, m.wide),
        eye: { ...home, sx: eye.sx, sy: eye.sy, sr: eye.sr, open: 0 },
      };
    }
  } else {
    // the barrel reaches its side early and makes room for what is said there
    // from the wafer it leaves later: a line is said beside it first
    const t = smooth(i === 0 && !view.phone ? 0.34 : 0.12, [0.72, 0.84, 0.52, 0.74][i] ?? 0.8, f);
    const k = (a: keyof Layout): number => mix(from[a], to[a], t);
    // upright the rim of the glass is the handle, so it stays where the thumb is
    const open = view.phone
      ? 0
      : i === 1
        ? smooth(0.55, 0.98, f)
        : i === 2
          ? 1 - smooth(0.04, 0.42, f)
          : 0;
    // upright, the glass comes further down between two scales, where there is only one line to say
    const lower =
      view.phone && (i === 0 || i === 3)
        ? view.height * LOWER * smooth(0.2, 0.36, f) * (1 - smooth(0.72, 0.86, f))
        : 0;
    eye = {
      x: k('x'),
      y: k('y') + lower,
      r: k('r'),
      sx: k('sx'),
      sy: k('sy') + lower * 0.5,
      sr: k('sr'),
      open,
    };
  }

  // Focus leads the camera: halfway between stations it already sits on the deeper layer.
  const travel = Math.sin(Math.PI * clamp(f));
  // and at full speed depth of field gives way to streaks
  const depth = (returning ? 1 - smooth(0.5, 0.86, f) : 1) * (1 - smooth(0.045, 0.08, m.rush));
  // a phone shows the lattice in a third of the size, where the same blur would eat whole atoms
  const strength = [2.1, 1.9, 1.5, 2.2, view.phone ? 2.3 : 4.6, 0.4];
  const lens: Lens = {
    focus: 1 - m.defocus * 0.34 + travel * 0.035,
    aperture: mix(strength[i] ?? 2, strength[i + 1] ?? 2, f) * depth + Math.abs(m.defocus) * 2,
  };
  return {
    frame: { time: m.time, z, returning, mine: m.mine },
    pose,
    lens,
    eye,
    lamp: new Vector2(m.pointer.x * 0.62, -m.pointer.y * 0.5),
    bench,
    barrel,
    spin: m.spin,
    rush: m.rush,
    dim: m.dim,
    // light microscopes end at a micrometre; below it a picture is made of electrons, one by one
    noise: smooth(-5.6, -7.4, z) * (0.4 + 0.6 * m.hush),
    scan: Math.floor(m.time * 15) % 256,
    exposure: m.exposure,
    flash: m.flash,
  };
}
