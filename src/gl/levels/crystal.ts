import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Points,
  Scene,
  Vector3,
} from 'three';
import { smooth } from '../../motion/curves';
import { makeShared, PLAIN_VERTEX, surface } from '../material';
import type { Level } from '../types';
import { arrange, type Atoms } from './atoms';

/** Computed beside the page. If the worker cannot start, here, at the price of one long frame. */
export const atoms = (rich: boolean): Promise<Atoms> =>
  new Promise<Atoms>((resolve, reject) => {
    const worker = new Worker(new URL('./atoms.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<Atoms>) => {
      resolve(event.data);
      worker.terminate();
    };
    worker.onerror = reject;
    worker.postMessage(rich);
  }).catch(() => arrange(rich));

/** 10^-9 m. The wall of the waveguide: crystal on one side, glass on the other. One unit is 1 nm. */
export function crystal(cut: Vector3, { position, kind, bonds: turns, reach }: Atoms): Level {
  const scene = new Scene();
  const shared = makeShared();

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('kind', new BufferAttribute(kind, 1));
  const shades = /* glsl */ `
vec3 matter(float k){ return k<0.5?vec3(0.56,0.58,0.62):k<1.5?vec3(0.50,0.36,0.10):k<2.5?vec3(0.62,0.17,0.05):vec3(0.72,0.30,0.02); }`;
  const uniforms = { uReach: { value: reach } };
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

  const bonds = new InstancedMesh(
    new CylinderGeometry(0.02, 0.02, 1, 10, 1, true),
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
    turns.length / 16,
  );
  bonds.instanceMatrix = new InstancedBufferAttribute(turns, 16);
  bonds.frustumCulled = false;
  scene.add(bonds);

  const origin = new Vector3();
  return {
    scene,
    shared,
    unit: 1e-9,
    origin,
    // a narrower crust has to wait until it covers an upright screen
    fade: ({ z, returning }) =>
      reach > 16
        ? smooth(-7.85, -8.3, z)
        : returning
          ? smooth(-8.4, -8.78, z)
          : smooth(-8.12, -8.55, z),
    update: () => {
      origin.copy(cut).add(WALL_POINT);
    },
  };
}

/** The point on the strip's wall the dive ends at, metres from the waveguide's own origin. */
export const WALL_POINT = new Vector3(0, 0.225e-6, 0.11e-6);
