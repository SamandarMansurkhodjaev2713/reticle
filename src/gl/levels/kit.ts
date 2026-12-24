import {
  type BufferGeometry,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  PlaneGeometry,
  Scene,
  type Texture,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { smooth } from '../../motion/curves';
import { DIE, PRINTED } from '../glsl';
import { type Finish, makeShared, physical, PLAIN_VERTEX, surface } from '../material';
import { print } from '../prints';
import type { Level } from '../types';

/** The bake is stored as sRGB and divided by this so it fits in eight bits (printed by art/kit.py). */
const LIGHT_SCALE = 1.0152900218963623;
/** The die's face stands this far above the table, in units of 100 mm. */
const DIE_TOP = 0.3069;

export interface KitLevel extends Level {
  /** On the page the table is the page: draw only its shadow. In the eyepiece it is a real table. */
  onPage(value: boolean): void;
  /** Red test light in the first `count` fibres. */
  lightUp(count: number): void;
}

/** The board is 242 x 162 mm. Its copper and lettering are drawn in art/print.mjs from art/board.json. */
const INK = /* glsl */ `
uniform sampler2D uBoard;
vec2 ink(vec2 p){ return texture2D(uBoard,p/vec2(2.42,1.62)+0.5).rg; }
vec3 lean(vec2 slope){ return normalize((viewMatrix*vec4(normalize(vec3(-slope,1.0)),0.0)).xyz); }
// hands and packing foam leave broad, faint patches where a surface shines differently
float handled(vec2 p){ return noise(p*2.3+4.0)*0.6+noise(p*7.1)*0.4; }
`;

const finishes = (board: Texture, lit: { value: number }): Record<string, Finish> => {
  const uniforms = { uBoard: { value: board }, uLit: lit };
  const lettered = (ink: string): string => /* glsl */ `
if(vNormalWorld.z>0.9){ float k=ink(vSpot.xy).g; ${ink} }`;
  return {
    board: {
      uniforms,
      head: INK,
      body: /* glsl */ `
if(vNormalWorld.z>0.5){
  vec2 p=vSpot.xy, k=ink(p); const float E=0.0011;
  float gold=smoothstep(0.80,0.95,k.r), hole=smoothstep(0.5,0.8,min(gold,k.g)), silk=k.g*(1.0-gold), copper=smoothstep(0.05,0.28,k.r);
  // 35 um of copper lifts the mask over every trace, and that step is what the lamp finds
  vec2 slope=vec2(ink(p+vec2(E,0.0)).r-ink(p-vec2(E,0.0)).r,ink(p+vec2(0.0,E)).r-ink(p-vec2(0.0,E)).r)*0.20;
  // glass cloth shows through the mask as a weave
  vec2 w=p*230.0; float fade=smoothstep(0.0030,0.0012,uPixel);
  slope+=vec2(sin(w.x)*step(0.0,sin(w.y*0.5)),sin(w.y)*step(0.0,-sin(w.y*0.5)))*0.006*fade*(1.0-copper*0.7);
  normal=lean(slope);
  vec3 mask=mix(vec3(0.0070,0.0085,0.0080),vec3(0.0165,0.0150,0.0125),copper);
  diffuseColor.rgb=mix(mix(mix(mask,vec3(0.74,0.74,0.70),silk),vec3(0.86,0.60,0.24),gold),vec3(0.004),hole);
  metalnessFactor=gold*(1.0-hole);
  roughnessFactor=mix(mix(mix(0.33+0.10*handled(p),0.62,silk),0.30,gold),0.9,hole);
}`,
    },
    plastic: {
      uniforms,
      head: INK,
      body:
        lettered(
          'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.30,0.30,0.285),k*step(-0.075,vSpot.z)); roughnessFactor=mix(roughnessFactor,0.75,k);',
        ) +
        // moulded epoxy is full of glass beads: matt, with a grain
        'roughnessFactor+=0.12*handled(vSpot.xy*3.0)-0.04; diffuseColor.rgb*=0.85+0.3*noise(vSpot.xy*520.0);',
    },
    nickel: {
      uniforms,
      head: INK,
      body: lettered(
        'diffuseColor.rgb*=1.0-0.62*k; roughnessFactor=mix(roughnessFactor+0.10*handled(vSpot.xy*4.0)-0.05,0.7,k);',
      ),
    },
    ferrite: {
      uniforms,
      head: INK,
      body: lettered('diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.34),k);'),
    },
    alu: {
      uniforms,
      head: INK,
      // the black half moon on a capacitor marks its minus
      body: `if(vNormalWorld.z>0.95&&vSpot.z>-0.03&&vSpot.z<-0.02&&vSpot.x>0.7){ float k=ink(vSpot.xy).g; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.012),k); metalnessFactor*=1.0-k; }
roughnessFactor+=0.10*handled(vSpot.xy*5.0)-0.04;`,
    },
    anodised: {
      uniforms,
      head: INK,
      // blasted before it was anodised: a fine grain, and the marks of whoever carried it here
      body: `roughnessFactor+=0.16*handled(vSpot.xy+vSpot.z)-0.07;
diffuseColor.rgb*=0.86+0.28*noise((vSpot.xy+vSpot.zz)*430.0);`,
    },
    fibre: {
      uniforms,
      head: INK,
      body: `roughnessFactor=0.30+0.12*noise(vSpot.xy*40.0);
// the jacket is translucent and glows a little where it turns away
diffuseColor.rgb*=1.0+0.25*pow(1.0-min(abs(normalize(vViewPosition).z*normal.z),1.0),2.0);`,
    },
    lamp: {
      uniforms,
      head: `${INK}uniform float uLit;`,
      // power is on; the second lamp says that all eight fibres carry light
      body: `totalEmissiveRadiance+=vSpot.x<0.47?vec3(0.10,1.9,0.35):vSpot.x<0.53?vec3(0.2,0.75,2.6)*step(7.9,uLit):vec3(0.0);`,
    },
  };
};

/** 10^0 m. The dev kit on a bench. One unit is 100 mm, zero is the face of the die. */
export async function kit(base: string, rich: boolean, face: Texture): Promise<KitLevel> {
  // geometry is unpacked in a worker
  MeshoptDecoder.useWorkers(1);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [baked, wide] = rich ? [1536, 2560] : [1024, 1280];
  const size = rich ? '' : '-small';
  const [model, light, shade, board] = await Promise.all([
    loader.loadAsync(`${base}models/kit.glb`),
    print(`${base}models/kit-light${size}.webp`, { width: baked, height: baked, channels: 4 }),
    print(`${base}models/kit-shade.webp`, {
      width: baked * 0.75,
      height: baked * 0.75,
      channels: 1,
    }),
    print(`${base}models/board${size}.webp`, {
      width: wide,
      height: Math.round((wide * 1.62) / 2.42),
      channels: 2,
      mips: true,
    }),
  ]);

  const scene = new Scene();
  const shared = makeShared();
  const body = new Scene();
  body.position.z = -DIE_TOP;
  scene.add(body);

  const uniforms = {
    uShade: { value: shade },
    uPage: { value: 0 },
    uLit: { value: 0 },
    uDie: { value: face },
  };
  const finish = finishes(board, uniforms.uLit);
  const meshes: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
  model.scene.traverse((o) => {
    if (o instanceof Mesh) meshes.push(o as Mesh<BufferGeometry, MeshStandardMaterial>);
  });
  for (const m of meshes) {
    const from = m.material;
    m.material = physical(
      shared,
      {
        color: from.color,
        roughness: from.roughness,
        metalness: from.metalness,
        lightMap: light,
        lightMapIntensity: LIGHT_SCALE * 2.4,
      },
      finish[from.name],
    );
    from.dispose();
    m.frustumCulled = false;
  }
  // Kept whole: the exporter puts the dequantising transform on the parent node.
  body.add(model.scene);

  // The real check for a broken fibre: red light in one end, a red ferrule at the other.
  const glow = /* glsl */ `
uniform float uLit;
float power(float i){ return clamp(uLit-i,0.0,1.0); }
`;
  const ferrules = new InstancedMesh(
    new CylinderGeometry(0.0135, 0.0135, 0.095, 20),
    surface({
      shared,
      uniforms,
      vertex: PLAIN_VERTEX,
      chunks: [glow],
      fragment: /* glsl */ `
void main(){
  float i=floor(vP.y/0.175+4.0), p=power(i);
  if(p<0.004) discard;
  vec3 N=normalize(vN);
  // zirconia is translucent: the core shines at the end and bleeds back along the ferrule
  float along=clamp((-2.4815-vP.x)/0.095,0.0,1.0), r=length(vP.yz-vec2((i-3.5)*0.175,-0.2369));
  float core=N.x<-0.5?smoothstep(0.0060,0.0035,r)*30.0:0.0;
  gl_FragColor=vec4(vec3(1.0,0.045,0.012)*p*(0.55+1.9*along*along+core)+vec3(1.0,0.5,0.35)*core*0.3*p,coc(vDepth));
}`,
    }),
    8,
  );
  const at = new Matrix4().makeRotationZ(Math.PI / 2);
  for (let i = 0; i < 8; i++) {
    ferrules.setMatrixAt(i, at.setPosition(-2.5295, (i - 3.5) * 0.175, 0.07 - DIE_TOP));
  }
  ferrules.frustumCulled = false;
  scene.add(ferrules);
  const table = new Mesh(
    new PlaneGeometry(26, 26),
    surface({
      shared,
      uniforms,
      vertex: PLAIN_VERTEX,
      chunks: [glow],
      fragment: /* glsl */ `
uniform sampler2D uShade; uniform float uPage;
// the film curve of the last pass, and back through it: which light shows as this colour
vec3 shown(vec3 x){ x*=0.92; vec3 y=clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); return 1.055*pow(max(y,vec3(0.0032)),vec3(1.0/2.4))-0.055; }
vec3 exposed(vec3 s){
  vec3 y=min(pow((s+0.055)/1.055,vec3(2.4)),vec3(0.985))*step(0.003,s), a=2.43*y-2.51, b=0.59*y-0.03;
  return max((-b-sqrt(max(b*b-0.56*a*y,0.0)))/(2.0*a),0.0)/0.92;
}
// light leaving a fibre spreads in a narrow cone; this is where the cone meets the table
float spill(vec2 p){
  float s=0.0;
  for(float i=0.0;i<8.0;i++){
    vec3 d=vec3(p,0.0)-vec3(-2.577,(i-3.5)*0.175,0.070);
    float a=acos(clamp(-d.x/length(d),-1.0,1.0))/0.20;
    s+=power(i)*exp(-2.0*a*a)*0.21/pow(length(d),3.0);
  }
  return s;
}
void main(){
  vec2 uv=(vP.xy-vec2(-0.55,-0.05))/vec2(5.0,3.0)+0.5;
  float s=texture2D(uShade,uv).r;
  vec2 e=smoothstep(0.0,0.12,uv)*smoothstep(1.0,0.88,uv);
  float dark=(1.0-smoothstep(0.10,0.95,s))*e.x*e.y;
  float red=1.0-exp(-spill(vP.xy)*0.55);
  if(uPage>0.5){
    float a=max(dark*0.86,red*0.85);
    gl_FragColor=vec4(mix(vec3(0.10,0.052,0.0)*dark,vec3(3.2,0.055,0.0)*a,red),a); return; }
  // Seen through the glass the table is the same sheet of paper as the page, so the one can turn into the other.
  float a=dark*0.86;
  vec3 c=exposed(mix(vec3(1.0,0.8314,0.0),shown(vec3(0.10,0.052,0.0)*dark),a));
  gl_FragColor=vec4(c,coc(vDepth));
}`,
    }),
  );
  table.position.set(-0.4, 0, -DIE_TOP);
  scene.add(table);

  // The die wears the same printed face as the one on the wafer.
  const die = new Mesh(
    new PlaneGeometry(0.26, 0.2),
    surface({
      shared,
      uniforms,
      vertex: PLAIN_VERTEX,
      chunks: [DIE, PRINTED],
      fragment: /* glsl */ `
void main(){
  vec2 p=vP.xy*100.0; vec3 V=normalize(cameraPosition-vP), L=normalize(uLamp*6.0-vP), g=block(p);
  vec2 k=printed(p);
  vec3 seen=studio(reflect(-V,vec3(0,0,1)),0.10);
  vec3 c=seen*mix(film(k.g,V.z)*vec3(0.50,0.42,0.50)+0.04,vec3(0.90,0.84,0.72),k.r*0.6)*0.7;
  c+=muted(diffraction(V,L,g,2.0)+diffraction(V,normalize(vec3(-0.45,0.49,0.74)),g,1.4))*(0.10+0.8*k.r)*(0.4+0.6*g.z);
  gl_FragColor=vec4(c,coc(vDepth));
}`,
    }),
  );
  die.position.z = 0.0006;
  scene.add(die);

  return {
    scene,
    shared,
    unit: 0.1,
    origin: new Vector3(),
    onPage: (value) => {
      uniforms.uPage.value = value ? 1 : 0;
    },
    lightUp: (count) => {
      uniforms.uLit.value = count;
    },
    fade: ({ z, returning }) => (returning ? smooth(-2.5, -2.1, z) : 0),
  };
}
