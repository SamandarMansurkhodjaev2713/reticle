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
import { DIE, PRINTED, RAIL } from '../glsl';
import { makeShared, physical, PLAIN_VERTEX, surface, tapered } from '../material';
import { smooth } from '../../motion/curves';
import { engraving } from '../engraving';
import type { Level, Shared } from '../types';
import type { LightField } from '../light';

const mm = 0.1;

/** The printed face of the die: blocks, one laser's splitter tree, the fan-in from 250 um to 62 um, and the mesh itself. */
const face = (shared: Shared, light: LightField, die: Texture) =>
  surface({
    shared,
    uniforms: { ...light.uniforms, uDie: { value: die } },
    vertex: PLAIN_VERTEX,
    chunks: [DIE, PRINTED, RAIL, light.chunk],
    fragment: /* glsl */ `
const float PITCH=0.25;
// where the splitter tree starts and ends, millimetres
const vec2 TREE=vec2(-11.2,-7.7);
void main(){
  vec2 p=vP.xy*10.0; float px=uPixel*10.0*1.4;
  vec3 V=normalize(cameraPosition-vP), L=normalize(uLamp*30.0-vP);
  vec3 g=block(p), R=reflect(-V,vec3(0,0,1));
  vec3 seen=room(R,0.16), mirror=mix(cold(seen),seen,0.4);
  vec2 k=printed(p);
  // two metals: aluminium pads and rails, and the darker copper of the logic
  vec3 metal=mix(vec3(0.62,0.44,0.27),vec3(0.95,0.88,0.74),smoothstep(0.55,0.95,k.r));
  vec3 c=mirror*mix(film(k.g,V.z)*vec3(0.50,0.40,0.46)+0.035,metal,k.r*0.72)*0.80;
  // The logic is several metals deep, every layer running across the last. The lower one lies in the glass,
  // so it slides under the upper one as the camera moves, and light catches the edges of what is on top.
  vec2 deep=p-V.xy/max(V.z,0.25)*0.07;
  float under=printed(vec2(deep.y,-deep.x)*0.93+vec2(1.7,-0.6)).r*(1.0-k.r)*step(abs(p.x),10.0);
  c=mix(c,mirror*vec3(0.66,0.37,0.20)*0.55,under*0.55);
  c*=1.0+clamp(dot(vec2(dFdx(k.r),dFdy(k.r)),vec2(0.7,-0.7)),-0.45,0.9)*smoothstep(0.085,0.03,uPixel*10.0);
  c+=muted(diffraction(V,L,g,1.0))*(0.10+0.75*k.r)*(0.35+0.5*g.z)*uDim*smoothstep(0.012,0.05,uPixel*10.0);
  // 64 rails: laser pitch at the edges, mesh pitch in the middle
  float ax=abs(p.x), pitch=mix(0.062,PITCH,p.x<0.0?smoothstep(4.4,6.9,ax):smoothstep(4.2,8.6,ax));
  float n=31.5-p.y/pitch, i=floor(n+0.5), lit=0.0, here=beam(p.x*10.0,uBeam.x,9.0);
  if(p.x>TREE.y&&p.x<9.6&&i>=0.0&&i<=63.0){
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
    // every channel carries the front as it goes by; only the four you set are followed to the end
    c+=infrared(line*0.30*max(here-1.0,0.0));
    // and the oxide between them scatters a little of it
    c+=vec3(1.0,0.20,0.035)*max(here-1.0,0.0)*0.16;
    // only four rails carry light: the two inputs you set and what they turn into
    float rail=i-30.0;
    if(rail>-0.5&&rail<3.5){
      float q=dot(waveAt(rail,p.x*10.0),waveAt(rail,p.x*10.0));
      lit=q*here*smoothstep(0.004+px*1.2,0.002,d)*min(1.0,0.012/px+0.35);
    }
  }
  // One laser, halved six times. Sixty-four separate lasers would have no common phase to interfere with.
  if(p.x<TREE.y&&p.x>TREE.x){
    // early branches part widest, so they get the longest run
    float run=(p.x-TREE.x)/(TREE.y-TREE.x), s=6.0*pow(run,1.5), n=floor(s), t=smoothstep(0.0,1.0,s-n);
    float many=exp2(n+1.0), wide=16.0/many, mid=(many-1.0)*0.5, j=floor(p.y/wide+mid+0.5), best=9.0;
    for(float k=-1.0;k<2.0;k++){
      float m=clamp(j+k,0.0,many-1.0), up=mod(m,2.0)<0.5?1.0:-1.0;
      best=min(best,abs(p.y-((m-mid)+up*0.5*(1.0-t))*wide));
    }
    float slope=wide*3.0*t*(1.0-t)*9.0*sqrt(run)/(TREE.y-TREE.x), w=0.014*min(sqrt(1.0+slope*slope),14.0);
    c=mix(c,mirror*vec3(0.60,0.56,0.46),smoothstep(w+px,w,best)*0.6);
    // every branch holds more than one channel's worth, so on this exposure the whole tree is at full scale
    lit=here*smoothstep(w+px,w*0.4,best)*min(1.0,0.012/px+0.35);
  }
  // the answer: four photodiodes at the far end take in what reached them
  if(uBeam.w>0.001&&p.x>8.6) for(float j=0.0;j<4.0;j++){
    vec2 e=waveAt(j,40.0), o=(p-vec2(9.75,(1.5-j)*0.25))/vec2(0.75,0.20);
    c+=infrared(uBeam.w*dot(e,e)*exp(-dot(o,o)));
  }
  c+=infrared(lit)*(2.6-1.3*uDim);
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
export function chip(light: LightField, die: Texture): Level {
  const scene = new Scene();
  const shared = makeShared();

  const top = new Mesh(new PlaneGeometry(2.6, 2), face(shared, light, die));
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

  // the laser: one III-V chiplet with a gold stripe, and a bond pad on either side of it
  rows(parts, tapered(1.3 * mm, 1.7 * mm, 0.22 * mm, 0.02 * mm), compound, [[-11.9, 0, 0.11]]);
  rows(parts, tapered(1.24 * mm, 0.22 * mm, 0.02 * mm, 0.01 * mm), gold, [[-11.9, 0, 0.23]]);
  rows(parts, tapered(0.8 * mm, 0.42 * mm, 0.02 * mm, 0.01 * mm), gold, [
    [-11.9, 0.52, 0.23],
    [-11.9, -0.52, 0.23],
  ]);
  // modulators: a pair of electrodes along every channel
  rows(
    parts,
    tapered(0.82 * mm, 0.05 * mm, 0.03 * mm, 0.015 * mm),
    gold,
    all.flatMap((i) => [
      [-7.25, rail(i) + 0.06, 0.015] as const,
      [-7.25, rail(i) - 0.06, 0.015] as const,
    ]),
  );
  // detectors: germanium on a gold frame
  rows(
    parts,
    tapered(1.1 * mm, 0.19 * mm, 0.03 * mm, 0.015 * mm),
    gold,
    all.map((i) => [10.4, rail(i), 0.015]),
  );
  rows(
    parts,
    tapered(0.62 * mm, 0.12 * mm, 0.05 * mm, 0.02 * mm),
    dark,
    all.map((i) => [10.28, rail(i), 0.03]),
  );
  // pads round the edge, each with its solder ball
  const pads: [number, number, number][] = [];
  for (let x = -11.7; x <= 11.71; x += 0.52) pads.push([x, 9.1, 0.008], [x, -9.1, 0.008]);
  for (let y = -8.32; y <= 8.33; y += 0.52) {
    pads.push([12.1, y, 0.008]);
    if (Math.abs(y) > 1.3) pads.push([-12.1, y, 0.008]);
  }
  rows(parts, tapered(0.34 * mm, 0.34 * mm, 0.016 * mm, 0.008 * mm), gold, pads);
  const ball = new SphereGeometry(0.13 * mm, 18, 10);
  rows(
    parts,
    ball,
    physical(shared, { color: 0xd9dadd, metalness: 1, roughness: 0.2 }),
    pads.map(([x, y]) => [x, y, 0.1]),
  );
  // four driver dies face down over the converters, with a bead of underfill
  const bead = physical(shared, { color: 0x2a2113, metalness: 0, roughness: 0.35 });
  // The back of a driver is ground silicon, with its type written by a laser.
  const ground = surface({
    shared,
    vertex: PLAIN_VERTEX,
    fragment: /* glsl */ `
void main(){
  vec3 V=normalize(cameraPosition-vP), N=normalize(vN);
  // the grinding wheel leaves long arcs
  float arcs=noise(vec2(length(vP.xy-vec2(1.6,-1.1))*240.0,1.0));
  vec3 seen=room(reflect(-V,N),0.30+0.12*arcs);
  gl_FragColor=vec4(mix(cold(seen),seen,0.22)*(0.20+0.05*arcs)*(N.z>0.5?1.0:0.55)+0.006,coc(vDepth));
}`,
  });
  const marked = physical(shared, { color: 0x8f9095, metalness: 0.4, roughness: 0.7 });
  marked.alphaMap = engraving(['RT-DRV16', '2541 A3'], 256, 128);
  marked.alphaTest = 0.4;
  for (const x of [-2.75, 2.75]) {
    for (const y of [-5.75, 5.75]) {
      const driver = new Mesh(tapered(4.5 * mm, 4.3 * mm, 0.36 * mm, 0.05 * mm), ground);
      driver.position.set(x * mm, y * mm, 0.27 * mm);
      const fill = new Mesh(tapered(4.86 * mm, 4.66 * mm, 0.12 * mm, 0.13 * mm), bead);
      fill.position.set(x * mm, y * mm, 0.045 * mm);
      const label = new Mesh(new PlaneGeometry(2.4 * mm, 1.2 * mm), marked);
      label.position.set((x - 0.75) * mm, (y + 1.1) * mm, 0.453 * mm);
      parts.add(driver, fill, label);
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
