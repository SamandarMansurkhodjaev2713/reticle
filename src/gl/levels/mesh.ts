import {
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Scene,
  Vector3,
} from 'three';
import { CELL } from '../../state/optics';
import { smooth } from '../../motion/curves';
import { RAIL } from '../glsl';
import { engraving } from '../engraving';
import type { LightField } from '../light';
import { makeShared, physical, PLAIN_VERTEX, surface, tapered } from '../material';
import type { Level } from '../types';

export const CX = 1.25;
export const GY = 0.62;
const JOKE = 'If you can read this, you are too close';
const DC = 0.275;
const DA = 0.1;
const ease = (a: number, b: number, t: number): number => smooth(a, b, t);

/** The bends of one rail, identical to the GLSL version in glsl.ts. */
function bend(t: number, comes: boolean, goes: boolean): number {
  // Between two couplers a middle rail crosses its own row in one sweep: no flat step at the joint.
  const [r0, r1] = CELL.release;
  if (goes && t > r0) return DC * (1 - 2 * smooth(0, 1, ((t - r0) / (r1 - r0)) * 0.5));
  if (comes && t < CELL.bend[1]) {
    return DC * (2 * smooth(0, 1, 0.5 + (t / CELL.bend[1]) * 0.5) - 1);
  }
  let a = ease(...CELL.bend, t) * DC;
  a += (DA - a) * ease(...CELL.spread, t);
  a += (DC - a) * ease(...CELL.gather, t);
  return a * (1 - ease(...CELL.release, t));
}
const partner = (k: number, i: number): number => {
  if (k % 2 === 0) return i % 2 === 0 ? -1 : 1;
  return i === 1 ? -1 : i === 2 ? 1 : 0;
};
export const railY = (x: number, i: number): number => {
  const base = (1.5 - i) * GY;
  const s = x / CX + 2;
  if (s < 0 || s > 4) return base;
  const k = Math.min(3, Math.floor(s));
  const middle = i === 1 || i === 2;
  return base + partner(k, i) * bend(s - k, middle && k > 0, middle && k < 3);
};

/** Sweeps the strip along four rails. Width and height stay in the shader, so they can follow the zoom. */
function sweep(from: number, to: number, step: number, tail: number): BufferGeometry {
  const xs: number[] = [];
  if (tail) xs.push(from - tail);
  for (let x = from; x <= to + 1e-6; x += step) xs.push(Math.min(x, to));
  if (tail) xs.push(to + tail);
  const centre: number[] = [];
  const frame: number[] = [];
  const face: number[] = [];
  const index: number[] = [];
  // left wall, top, right wall: side, lift, normal towards the side, normal up
  const ring = [
    [-1, 0, -1, 0],
    [-1, 1, -1, 0],
    [-1, 1, 0, 1],
    [1, 1, 0, 1],
    [1, 1, 1, 0],
    [1, 0, 1, 0],
  ] as const;
  for (let rail = 0; rail < 4; rail++) {
    xs.forEach((x, n) => {
      const slope = (railY(x + 0.004, rail) - railY(x - 0.004, rail)) / 0.008;
      const l = Math.hypot(1, slope);
      for (const [side, lift, across, up] of ring) {
        centre.push(x, railY(x, rail), rail);
        frame.push(-slope / l, 1 / l, side, lift);
        face.push(across, up);
      }
      if (n === 0) return;
      const b = centre.length / 3 - 6;
      const a = b - 6;
      for (const q of [0, 2, 4]) index.push(a + q, b + q, a + q + 1, a + q + 1, b + q, b + q + 1);
    });
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(centre), 3));
  g.setAttribute('frame', new BufferAttribute(new Float32Array(frame), 4));
  g.setAttribute('face', new BufferAttribute(new Float32Array(face), 2));
  g.setIndex(index);
  return g;
}

const STRIP_VERTEX = /* glsl */ `
attribute vec4 frame; attribute vec2 face;
#ifdef TILED
attribute vec2 shift;
#endif
uniform float uWidth; varying vec2 vAlong; varying float vLift;
void main(){
  vec3 p=vec3(position.xy+frame.xy*frame.z*uWidth*0.5,frame.w*uWidth*0.489+0.0005);
  vAlong=vec2(position.x,position.z); vLift=frame.w;
  #ifdef TILED
  p.xy+=shift;
  #endif
  vN=vec3(frame.xy*face.x,face.y); vP=p;
  vec4 v=viewMatrix*vec4(p,1.0); vDepth=-v.z; gl_Position=projectionMatrix*v;
}`;

/** Where the dive into rail `rail` starts, metres from the die centre. */
export const cutOn = (rail: number, target: Vector3): Vector3 =>
  target.set(2 * CX * 1e-4 + 30e-6, (1.5 - rail) * GY * 1e-4, 0);

/** 10^-4 m. Six interferometers on four rails, with their idle neighbours around. One unit is 100 um. */
export function mesh(light: LightField, cut: Vector3, rich: boolean): Level {
  const scene = new Scene();
  const shared = makeShared();
  const uniforms = {
    ...light.uniforms,
    uWidth: { value: 0.045 },
    uCut: { value: 100 },
    uCutY: { value: 0 },
  };
  const clip = 'uniform float uCut,uCutY; bool gone(vec3 p){ return p.x>uCut; }\n';

  const strip = (lit: boolean) => {
    const material = surface({
      shared,
      uniforms,
      vertex: STRIP_VERTEX,
      chunks: [light.chunk, clip],
      fragment: /* glsl */ `
varying vec2 vAlong; varying float vLift; uniform float uWidth;
void main(){
  if(gone(vP)) discard;
  vec3 V=normalize(cameraPosition-vP), N=normalize(vN);
  vec3 R=reflect(-V,N); R.z=abs(R.z);
  float f=0.30+0.7*pow(1.0-clamp(dot(N,V),0.0,1.0),5.0);
  // silicon is a cold blue-grey metal to look at; only its brightest highlight keeps the room's yellow
  vec3 seen=room(R,0.22);
  vec3 c=(cold(seen)*vec3(0.40,0.47,0.56)+max(seen-1.1,0.0)*0.30)*f*mix(0.30,1.0,vLift);
  ${
    lit
      ? /* glsl */ `
  vec2 e=waveAt(vAlong.y,vAlong.x);
  float q=dot(e,e)*beam(vAlong.x,uBeam.y,1.5);
  // crests travel with the light; a rail whose sign has flipped runs half a step behind
  float turn=vAlong.x*14.0-uTime*3.2;
  float field=e.x*cos(turn)-e.y*sin(turn);
  // the beam is unbroken: brightness is |E|^2, and the phase shows as its colour sliding from ember to white
  float phase=0.5+0.5*field/max(length(e),1e-3);
  float swell=0.86+0.14*sin(vAlong.x*2.4-uTime*2.6);
  c*=1.0-0.8*min(1.0,q);
  c+=mix(vec3(1.0,0.31,0.075)*3.4,vec3(1.0,0.56,0.24)*3.9,smoothstep(0.0,1.0,phase))*q*swell*mix(0.55,1.0,vLift);`
      : ''
  }
  gl_FragColor=vec4(c,coc(vDepth));
}`,
    });
    if (!lit) material.defines = { TILED: '' };
    return material;
  };

  const demo = new Mesh(sweep(-2 * CX, 2 * CX, CX / 72, 40), strip(true));
  demo.frustumCulled = false;
  scene.add(demo);

  // Neighbours: the same block repeated. Those on the demo's own rows are left out; its rails run through.
  const tile = sweep(-2 * CX, 2 * CX, CX / (rich ? 40 : 26), 0);
  const tiles = new InstancedBufferGeometry();
  tiles.index = tile.index;
  tiles.attributes = { ...tile.attributes };
  const shifts: number[] = [];
  const [nx, ny] = rich ? [4, 8] : [2, 4];
  for (let j = -ny; j <= ny; j++) {
    for (let i = -nx; i <= nx; i++) if (j !== 0) shifts.push(i * 4 * CX, j * 4 * GY);
  }
  tiles.setAttribute('shift', new InstancedBufferAttribute(new Float32Array(shifts), 2));
  tiles.instanceCount = shifts.length / 2;
  const idle = new Mesh(tiles, strip(false));
  idle.frustumCulled = false;
  scene.add(idle);

  // Chip designers have always hidden a line in the spare corners of a die. This one is 4 um tall.
  const text = { value: engraving([JOKE], 1024, 64) };
  const floor = new Mesh(
    new PlaneGeometry(160, 160),
    surface({
      shared,
      uniforms: { ...uniforms, uText: text },
      vertex: PLAIN_VERTEX,
      chunks: [RAIL, light.chunk, clip],
      fragment: /* glsl */ `
uniform float uWidth; uniform sampler2D uText;
void main(){
  if(gone(vP)) discard;
  vec3 V=normalize(cameraPosition-vP), R=reflect(-V,vec3(0,0,1)); vec2 p=vP.xy;
  // oxide over silicon: colour comes from the delay between its two faces
  float t=2.02+0.13*noise(p*0.22)+0.03*noise(p*0.9);
  vec3 film=0.5+0.5*cos(6.2832*2.0*1.45*t*sqrt(1.0-(1.0-V.z*V.z)/2.1)/vec3(0.610,0.550,0.465));
  vec3 seen=room(R,0.42);
  // cold silicon under clear glass: the film decides the tint, the room only its brightness
  vec3 c=cold(seen)*mix(vec3(0.058,0.074,0.098),film*film*vec3(0.085,0.090,0.125),0.40);
  // the ceiling itself, mirrored in the glass towards the far edge
  c+=seen*(0.016+0.16*pow(1.0-clamp(V.z,0.0,1.0),3.0));
  // shade beside each strip, and light the walls really scatter: |E|^2 falling with distance
  float row=floor(p.y/(4.0*GY)+0.5); vec2 q=vec2(row==0.0?p.x:mod(p.x+2.0*CX,4.0*CX)-2.0*CX,p.y-row*4.0*GY);
  float near=9.0, here=beam(p.x,uBeam.y,1.5); vec3 glow=vec3(0.0);
  for(float i=0.0;i<4.0;i++){
    float d=abs(q.y-railY(q.x,i)); near=min(near,d);
    if(row==0.0){ vec2 e=waveAt(i,p.x); float h=uWidth*0.9; glow+=vec3(1.0,0.20,0.035)*here*dot(e,e)*h*h/(d*d+h*h); }
  }
  c*=mix(0.45,1.0,smoothstep(uWidth*0.4,uWidth*2.2,near));
  // Polishing wants every spot of the wafer equally dense, so empty glass is filled with idle squares.
  float fine=smoothstep(0.034,0.014,uPixel);
  if(near>0.13&&fine>0.0){
    vec2 cell=(floor(q/0.105)+0.5)*0.105, e=abs(q-cell); float free=9.0;
    for(float i=0.0;i<4.0;i++) free=min(free,abs(cell.y-railY(cell.x,i)));
    float aa=max(uPixel*0.9,0.0015), s=max(e.x,e.y);
    float keep=fine*step(0.225,free)*step(1.5,length((cell-vec2(-1.72,-1.26))/vec2(0.62,0.10)));
    float square=smoothstep(0.031+aa,0.031-aa,s);
    c*=1.0-0.42*keep*smoothstep(0.031+aa,0.031-aa,max(e.x,abs(q.y-cell.y+0.010)))*(1.0-square);
    c=mix(c,c*1.34+cold(seen)*0.022,keep*square);
  }
  vec2 at=(p-vec2(-2.38,-1.30))/vec2(1.32,0.0825);
  if(at.x>0.0&&at.x<1.0&&at.y>0.0&&at.y<1.0)
    c=mix(c,room(R,0.3)*vec3(0.62,0.46,0.20)+vec3(0.10,0.07,0.02),texture2D(uText,at).a);
  c+=glow*0.9;
  gl_FragColor=vec4(c,coc(vDepth));
}`,
    }),
  );
  scene.add(floor);

  // Heaters: titanium nitride over one arm of each interferometer, wired to pads between the rails
  const metal = physical(shared, { color: 0xd8a040, metalness: 1, roughness: 0.3 });
  const heater = physical(shared, { color: 0xb98a3c, metalness: 1, roughness: 0.4 });
  const spots: [number, number, number][] = [];
  const bar: [number, number][] = [];
  for (let j = -ny; j <= ny; j++) {
    for (let i = -nx; i <= nx; i++) {
      if (j === 0 && i !== 0) continue;
      for (const [k, rail] of [
        [0, 0],
        [0, 2],
        [1, 1],
        [2, 0],
        [2, 2],
        [3, 1],
      ] as const) {
        const x = (k - 1.5) * CX + i * 4 * CX;
        const y = (1.5 - rail) * GY - GY / 2 + j * 4 * GY;
        bar.push([x, y]);
        spots.push([x - 0.13, y, 0], [x + 0.13, y, 0]);
      }
    }
  }
  // Sorted along the light, so the saw cut can drop everything past it by shortening the count.
  bar.sort((a, b) => a[0] - b[0]);
  spots.sort((a, b) => a[0] - b[0]);
  const at = new Matrix4();
  const heaters = new InstancedMesh(tapered(0.22, 0.045, 0.012, 0.004), heater, bar.length);
  bar.forEach(([x, y], i) => heaters.setMatrixAt(i, at.makeTranslation(x, y, 0.03)));
  const posts = new InstancedMesh(tapered(0.055, 0.1, 0.036, 0.007), metal, spots.length);
  spots.forEach(([x, y, z], i) => posts.setMatrixAt(i, at.makeTranslation(x, y, z + 0.018)));
  for (const m of [heaters, posts]) {
    m.frustumCulled = false;
    scene.add(m);
  }
  return {
    scene,
    shared,
    unit: 1e-4,
    origin: new Vector3(),
    fade: ({ z }) => smooth(-2.85, -3.25, z) * smooth(-5.75, -5.35, z),
    update: ({ z }) => {
      // The strip is 450 nm wide. Far out that is under a pixel, so it is drawn wider until the zoom catches up.
      uniforms.uWidth.value = Math.max(0.0045, 0.011 * 4 * 10 ** (z + 4));
      // The die is sawn through at the cut so the end of the waveguide can be seen.
      const open = smooth(-4.35, -4.95, z);
      uniforms.uCut.value = open > 0 ? cut.x * 1e4 + (1 - open) * 9 : 100;
      const edge = uniforms.uCut.value - 0.2;
      heaters.count = bar.filter(([x]) => x < edge).length;
      posts.count = spots.filter(([x]) => x < edge).length;
    },
  };
}
