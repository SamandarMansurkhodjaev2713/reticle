import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  Points,
  Quaternion,
  Scene,
  Vector3,
} from 'three';
import { smooth } from '../../motion/curves';
import { wall } from '../glsl';
import { makeShared, PLAIN_VERTEX, surface } from '../material';
import type { Level } from '../types';

/** Silicon lattice constant, nm. */
const A = 0.543;
/** Where a dopant replaced one atom of the lattice. */
const STRAY = new Vector3(0, -1.35, 0.9);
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

interface Atom {
  readonly p: Vector3;
  /** Silicon, silicon in glass, oxygen, and a single phosphorus atom that has no business here. */
  readonly kind: 0 | 1 | 2 | 3;
}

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
          const p = new Vector3((X + Y) / Math.SQRT2, (Y - X) / Math.SQRT2, l * A + (c * A) / 4);
          if (p.x > 0.01 || p.x < -depth || Math.abs(p.z) > high || p.y < -wide) continue;
          if (p.y > wall(p.x, p.z)) continue;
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
): { atoms: Atom[]; pairs: [Vector3, Vector3][] } {
  const step = 0.36;
  const next = random(9);
  const net = new Map<string, Vector3>();
  const [nx, ny, nz] = [depth, wide, high].map((v) => Math.ceil(v / step)) as [
    number,
    number,
    number,
  ];
  for (let i = -nx; i <= 0; i++) {
    for (let j = -8; j <= ny; j++) {
      for (let k = -nz; k <= nz; k++) {
        const p = new Vector3(i, j, k).multiplyScalar(step);
        p.x += (next() - 0.5) * 0.2 - 0.06;
        p.y += (next() - 0.5) * 0.2;
        p.z += (next() - 0.5) * 0.2;
        if (p.y > wall(p.x, p.z) + 0.16 && p.x < 0.02) net.set(`${i},${j},${k}`, p);
      }
    }
  }
  const atoms: Atom[] = [];
  const pairs: [Vector3, Vector3][] = [];
  for (const [key, p] of net) {
    atoms.push({ p, kind: 1 });
    const [i = 0, j = 0, k = 0] = key.split(',').map(Number);
    for (const other of [`${i + 1},${j},${k}`, `${i},${j + 1},${k}`, `${i},${j},${k + 1}`]) {
      const q = net.get(other);
      if (!q || next() < 0.33) continue;
      const o = p.clone().add(q).multiplyScalar(0.5);
      o.x += (next() - 0.5) * 0.12;
      o.y += (next() - 0.5) * 0.12;
      o.z += (next() - 0.5) * 0.12;
      atoms.push({ p: o, kind: 2 });
      pairs.push([p, o], [o, q]);
    }
  }
  return { atoms, pairs };
}

/** 10^-9 m. The wall of the waveguide: crystal on one side, glass on the other. One unit is 1 nm. */
export function crystal(cut: Vector3, rich: boolean): Level {
  const scene = new Scene();
  const shared = makeShared();

  const REACH = rich ? ([24, 20] as const) : ([13, 13] as const);
  // Depth thins out away from the middle, so the detailed part has no visible border.
  const middle = (p: Vector3): number => 1 - smooth(2.6, 5, Math.hypot(p.y, p.z));
  const deep = rich ? 2 : 1.3;
  const skin = rich ? 0.62 : 0.4;
  const near = silicon(deep, 5, 4.6).filter(({ p }) => -p.x < skin + (deep - skin) * middle(p));
  const glass = oxide(rich ? 1.6 : 1, 4.4, 4.6);
  const kept = glass.atoms.filter(({ p }) => -p.x < 0.4 + middle(p) * 1.4);
  // Further out only the surface matters, so the crust is two layers deep.
  const crust = silicon(skin, REACH[0], REACH[1]).filter(
    ({ p }) => p.y < -5 || Math.abs(p.z) > 4.6,
  );
  const haze = oxide(0.4, REACH[0], REACH[1]).atoms.filter(
    ({ p }) => p.y > 4.4 || Math.abs(p.z) > 4.6,
  );
  const odd = near.reduce((best, a) =>
    a.p.distanceTo(STRAY) < best.p.distanceTo(STRAY) ? a : best,
  );
  const atoms = [...near.filter((a) => a !== odd), ...kept, ...crust, ...haze];
  atoms.push({ p: odd.p, kind: 3 });

  const position = new Float32Array(atoms.length * 3);
  const kind = new Float32Array(atoms.length);
  atoms.forEach(({ p, kind: k }, i) => {
    p.toArray(position, i * 3);
    kind[i] = k;
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('kind', new BufferAttribute(kind, 1));
  const shades = /* glsl */ `
vec3 matter(float k){ return k<0.5?vec3(0.56,0.58,0.62):k<1.5?vec3(0.50,0.36,0.10):k<2.5?vec3(0.62,0.17,0.05):vec3(0.72,0.30,0.02); }`;
  const uniforms = { uReach: { value: REACH[1] } };
  const spheres = new Points(
    geometry,
    surface({
      shared,
      uniforms,
      vertex: /* glsl */ `
attribute float kind; uniform float uReach; varying float vKind;
uniform float uPixel; uniform vec3 uLens;
void main(){
  vKind=kind; vP=position; vN=vec3(0.0);
  float r=kind<0.5?0.078:kind<1.5?0.070:kind<2.5?0.052:0.074;
  vec4 v=viewMatrix*vec4(position,1.0); vDepth=-v.z;
  gl_Position=projectionMatrix*v;
  // the crust ends in smaller and smaller atoms, not in a straight edge
  r*=smoothstep(uReach,uReach*0.55,length(position.yz));
  gl_PointSize=2.0*r/uPixel*uLens.x/vDepth;
}`,
      chunks: [shades],
      fragment: /* glsl */ `
varying float vKind;
void main(){
  vec2 q=gl_PointCoord*2.0-1.0; q.y=-q.y; float k=dot(q,q); if(k>1.0) discard;
  vec3 n=vec3(q,sqrt(1.0-k));
  vec3 X=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),Y=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]),Z=vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
  vec3 N=normalize(X*n.x+Y*n.y+Z*n.z), V=normalize(cameraPosition-vP);
  vec3 m=matter(vKind);
  // buried atoms see less of the room
  float open=exp(vP.x*1.15);
  float key=max(dot(N,normalize(vec3(0.55,-0.5,0.75))),0.0);
  vec3 c=m*(room(N,1.0)*0.42+vec3(1.0,0.92,0.72)*key*1.15);
  c+=room(reflect(-V,N),0.24)*(0.10+0.5*pow(1.0-max(dot(N,V),0.0),4.0));
  c*=mix(0.10,1.0,open)*mix(0.55,1.0,n.z);
  gl_FragColor=vec4(c,coc(vDepth));
}`,
    }),
  );
  spheres.frustumCulled = false;
  scene.add(spheres);

  // bonds: nearest neighbours sit 0.235 nm apart
  const grid = new Map<string, Vector3[]>();
  const cellOf = (p: Vector3): [number, number, number] => [
    Math.floor(p.x / 0.25),
    Math.floor(p.y / 0.25),
    Math.floor(p.z / 0.25),
  ];
  const pairs: [Vector3, Vector3][] = [...glass.pairs];
  for (const { p } of near) {
    const [i, j, k] = cellOf(p);
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (let c = -1; c <= 1; c++) {
          for (const q of grid.get(`${i + a},${j + b},${k + c}`) ?? []) {
            if (p.distanceTo(q) < 0.245) pairs.push([p, q]);
          }
        }
      }
    }
    const key = `${i},${j},${k}`;
    grid.set(key, [...(grid.get(key) ?? []), p]);
  }
  const bonds = new InstancedMesh(
    new CylinderGeometry(0.02, 0.02, 1, rich ? 10 : 7, 1, true),
    surface({
      shared,
      vertex: PLAIN_VERTEX,
      fragment: /* glsl */ `
void main(){ vec3 N=normalize(vN), V=normalize(cameraPosition-vP);
  float key=max(dot(N,normalize(vec3(0.55,-0.5,0.75))),0.0);
  vec3 c=vec3(0.42,0.40,0.36)*(room(N,1.0)*0.4+vec3(1.0,0.92,0.72)*key*0.9)+room(reflect(-V,N),0.4)*0.08;
  c*=mix(0.10,1.0,exp(vP.x*1.15));
  gl_FragColor=vec4(c,coc(vDepth)); }`,
    }),
    pairs.length,
  );
  const [m, q, up, along, mid, one] = [
    new Matrix4(),
    new Quaternion(),
    new Vector3(0, 1, 0),
    new Vector3(),
    new Vector3(),
    new Vector3(1, 1, 1),
  ];
  pairs.forEach(([a, b], i) => {
    along.copy(b).sub(a);
    const length = along.length();
    q.setFromUnitVectors(up, along.divideScalar(length));
    mid.copy(a).add(b).multiplyScalar(0.5);
    m.compose(mid, q, one.set(middle(mid), length, middle(mid)));
    bonds.setMatrixAt(i, m);
  });
  bonds.frustumCulled = false;
  scene.add(bonds);

  const origin = new Vector3();
  return {
    scene,
    shared,
    unit: 1e-9,
    origin,
    fade: ({ z }) => smooth(-7.85, -8.3, z),
    update: () => {
      origin.copy(cut).add(WALL_POINT);
    },
  };
}

/** The point on the strip's wall the dive ends at, metres from the waveguide's own origin. */
export const WALL_POINT = new Vector3(0, 0.225e-6, 0.11e-6);
