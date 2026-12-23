import {
  BoxGeometry,
  type BufferGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  type Texture,
  Vector3,
} from 'three';
import { DIE, RAIL } from '../glsl';
import { makeShared, physical, PLAIN_VERTEX, surface } from '../material';
import { smooth } from '../../motion/curves';
import type { Level, Shared } from '../types';
import type { LightField } from '../light';

const mm = 0.1;

/** The printed face of the die: blocks, the fan-in from 250 um to 62 um, and the mesh itself. */
const face = (shared: Shared, light: LightField) =>
  surface({
    shared,
    uniforms: light.uniforms,
    vertex: PLAIN_VERTEX,
    chunks: [DIE, RAIL, light.chunk],
    fragment: /* glsl */ `
const float PITCH=0.25;
void main(){
  vec2 p=vP.xy*10.0; float px=uPixel*10.0*1.4;
  vec3 V=normalize(cameraPosition-vP), L=normalize(uLamp*30.0-vP);
  vec3 g=block(p), R=reflect(-V,vec3(0,0,1));
  vec3 seen=room(R,0.16), mirror=mix(cold(seen),seen,0.4);
  // oxide over silicon: interference between its two faces tints the ceiling's reflection
  float path=0.86+0.10*hash(floor(p/vec2(1.8,2.65)))*step(3.0,abs(p.y));
  vec3 film=0.5+0.5*cos(6.2832*(path*2.9*V.z/vec3(0.62,0.545,0.45))+vec3(0.0,0.35,0.9));
  vec3 c=mirror*mix(vec3(0.10,0.09,0.08),film*vec3(0.36,0.27,0.24),0.55)*mix(0.45,0.9,g.z);
  c+=diffraction(V,L,g,1.0)*(0.35+0.5*g.z)*smoothstep(0.012,0.05,uPixel*10.0);
  // finer structure inside the electronics
  if(abs(p.x)<5.4&&abs(p.y)>3.0&&abs(p.y)<8.3){
    vec2 q=fract(p*vec2(5.0,3.7)); vec2 id=floor(p*vec2(5.0,3.7));
    float cell=step(0.12,q.x)*step(0.12,q.y);
    c*=mix(0.55,0.8+0.6*hash(id),cell);
  }
  // 64 rails: laser pitch at the edges, mesh pitch in the middle
  float ax=abs(p.x), pitch=mix(0.062,PITCH,smoothstep(4.2,9.2,ax));
  float n=31.5-p.y/pitch, i=floor(n+0.5), lit=0.0;
  if(ax<9.6&&i>=0.0&&i<=63.0){
    float d=abs(n-i)*pitch, w=max(0.004,px*0.55);
    float line=smoothstep(w+px,w,d)*min(1.0,0.004/px*3.0+0.25);
    if(ax<4.0){
      vec2 u=p*10.0; float col=floor(u.x/CX+2.0)+64.0, k=mod(col,4.0);
      float row=mod(i,4.0), lx=(fract(u.x/CX)+k-2.0)*CX, best=9.0;
      float ly=(1.5-row)*GY-(n-i)*GY;
      for(float j=0.0;j<4.0;j++) best=min(best,abs(ly-railY(lx,j)));
      float s=uPixel*100.0*1.2;
      line=smoothstep(0.035+s,0.02,best)*min(1.0,0.10/s+0.2);
    }
    c=mix(c,mirror*vec3(0.60,0.56,0.46)+0.02,line*0.75);
    // only four rails carry light: the two inputs you set and what they turn into
    float rail=i-30.0;
    if(rail>-0.5&&rail<3.5&&ax>0.25){
      float q=dot(waveAt(rail,p.x*10.0),waveAt(rail,p.x*10.0));
      lit=q*smoothstep(0.004+px*1.2,0.002,d)*min(1.0,0.012/px+0.35);
    }
  }
  c+=infrared(lit)*1.3;
  // seal ring and scribe edge
  vec2 e=vec2(13.0,10.0)-abs(p); float edge=min(e.x,e.y);
  c=mix(c,mirror*vec3(0.75,0.62,0.30),smoothstep(0.05+px,0.05,abs(edge-0.38))*0.8);
  gl_FragColor=vec4(c,coc(vDepth));
}`,
  });

function rows(
  scene: Scene,
  geometry: BufferGeometry,
  material: Material,
  spots: readonly (readonly [number, number, number])[],
): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, spots.length);
  const at = new Matrix4();
  spots.forEach(([x, y, z], i) => mesh.setMatrixAt(i, at.makeTranslation(x * mm, y * mm, z * mm)));
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

/** 10^-2 m. One die, 26 x 20 mm. One unit is 10 mm. */
export function chip(light: LightField, room: Texture): Level {
  const scene = new Scene();
  const shared = makeShared();
  scene.environment = room;

  const top = new Mesh(new PlaneGeometry(2.6, 2), face(shared, light));
  scene.add(top);
  const silicon = physical(shared, { color: 0x5b5d63, metalness: 1, roughness: 0.34 });
  const slab = new Mesh(new BoxGeometry(2.6, 2, 0.0775), silicon);
  slab.position.z = -0.0777 / 2 - 0.0004;
  scene.add(slab);

  const parts = new Scene();
  scene.add(parts);
  const gold = physical(shared, { color: 0xe0a94c, metalness: 1, roughness: 0.27 });
  const dark = physical(shared, { color: 0x17171b, metalness: 0.35, roughness: 0.3 });
  const compound = physical(shared, { color: 0x8c8f99, metalness: 0.9, roughness: 0.24 });
  const rail = (i: number): number => (31.5 - i) * 0.25;
  const all = Array.from({ length: 64 }, (_, i) => i);

  // lasers: a III-V chiplet per rail with a gold stripe and a bond pad
  rows(
    parts,
    new BoxGeometry(1.36 * mm, 0.17 * mm, 0.1 * mm),
    compound,
    all.map((i) => [-10.4, rail(i), 0.05]),
  );
  rows(
    parts,
    new BoxGeometry(1.1 * mm, 0.05 * mm, 0.012 * mm),
    gold,
    all.map((i) => [-10.4, rail(i), 0.106]),
  );
  // detectors: germanium on a gold frame
  rows(
    parts,
    new BoxGeometry(1.1 * mm, 0.19 * mm, 0.03 * mm),
    gold,
    all.map((i) => [10.4, rail(i), 0.015]),
  );
  rows(
    parts,
    new BoxGeometry(0.62 * mm, 0.12 * mm, 0.05 * mm),
    dark,
    all.map((i) => [10.28, rail(i), 0.03]),
  );
  // pads round the edge, each with its solder ball
  const pads: [number, number, number][] = [];
  for (let x = -11.7; x <= 11.71; x += 0.52) pads.push([x, 9.1, 0.008], [x, -9.1, 0.008]);
  for (let y = -8.32; y <= 8.33; y += 0.52) pads.push([12.1, y, 0.008], [-12.1, y, 0.008]);
  rows(parts, new BoxGeometry(0.34 * mm, 0.34 * mm, 0.016 * mm), gold, pads);
  const ball = new SphereGeometry(0.13 * mm, 18, 10);
  rows(
    parts,
    ball,
    physical(shared, { color: 0xd9dadd, metalness: 1, roughness: 0.2 }),
    pads.map(([x, y]) => [x, y, 0.1]),
  );
  // four driver dies face down over the converters, with a bead of underfill
  const bead = physical(shared, { color: 0x2a2113, metalness: 0, roughness: 0.35 });
  for (const x of [-2.75, 2.75]) {
    for (const y of [-5.75, 5.75]) {
      const driver = new Mesh(new BoxGeometry(4.5 * mm, 4.3 * mm, 0.36 * mm), dark);
      driver.position.set(x * mm, y * mm, 0.27 * mm);
      const fill = new Mesh(new BoxGeometry(4.8 * mm, 4.6 * mm, 0.09 * mm), bead);
      fill.position.set(x * mm, y * mm, 0.045 * mm);
      parts.add(driver, fill);
    }
  }

  return {
    scene,
    shared,
    unit: 0.01,
    origin: new Vector3(),
    fade: ({ z }) => smooth(-1.3, -1.7, z) * smooth(-4.15, -3.7, z),
    update: ({ z, returning }) => {
      // On the wafer the dies are bare. Lasers and drivers arrive as you come close.
      parts.scale.z = returning ? 1 : Math.max(0.002, smooth(-1.45, -1.9, z));
      parts.visible = z > -3.6;
    },
  };
}
