import {
  type BufferGeometry,
  CylinderGeometry,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { smooth } from '../../motion/curves';
import { DIE } from '../glsl';
import { makeShared, physical, PLAIN_VERTEX, surface } from '../material';
import type { Level } from '../types';

/** The bake is stored as sRGB and divided by this so it fits in eight bits (printed by art/kit.py). */
const LIGHT_SCALE = 1.0539097785949707;
/** The die's face stands this far above the table, in units of 100 mm. */
const DIE_TOP = 0.3069;

export interface KitLevel extends Level {
  /** On the page the table is the page: draw only its shadow. In the eyepiece it is a real table. */
  onPage(value: boolean): void;
  /** Red test light in the first `count` fibres. */
  lightUp(count: number): void;
  /** Give the baked light back to the driver. It is sent again when the kit comes into view. */
  release(): void;
}

/** 10^0 m. The dev kit on a bench. One unit is 100 mm, zero is the face of the die. */
export async function kit(room: Texture, base: string, detail: number): Promise<KitLevel> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // the bake is stored at 2048; a phone shows the kit small enough for a quarter of that
  const image = async (name: string, size: number, flip: boolean): Promise<Texture> => {
    const file = await fetch(`${base}models/${name}.webp`);
    const bitmap = await createImageBitmap(await file.blob(), {
      resizeWidth: size,
      resizeHeight: size,
      resizeQuality: 'high',
      imageOrientation: flip ? 'flipY' : 'none',
      colorSpaceConversion: 'none',
    });
    const texture = new Texture(bitmap);
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
    texture.flipY = false;
    texture.needsUpdate = true;
    return texture;
  };
  const [model, light, shade] = await Promise.all([
    loader.loadAsync(`${base}models/kit.glb`),
    image('kit-light', detail, false),
    image('kit-shade', 768, true),
  ]);
  light.colorSpace = SRGBColorSpace;
  shade.colorSpace = NoColorSpace;

  const scene = new Scene();
  const shared = makeShared();
  scene.environment = room;
  const body = new Scene();
  body.position.z = -DIE_TOP;
  scene.add(body);

  const meshes: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
  model.scene.traverse((o) => {
    if (o instanceof Mesh) meshes.push(o as Mesh<BufferGeometry, MeshStandardMaterial>);
  });
  for (const m of meshes) {
    const from = m.material;
    m.material = physical(shared, {
      color: from.color,
      roughness: from.roughness,
      metalness: from.metalness,
      lightMap: light,
      lightMapIntensity: LIGHT_SCALE * 2.4,
    });
    from.dispose();
    m.frustumCulled = false;
  }
  // Kept whole: the exporter puts the dequantising transform on the parent node.
  body.add(model.scene);

  const uniforms = { uShade: { value: shade }, uPage: { value: 0 }, uLit: { value: 0 } };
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
  vec2 uv=(vP.xy-vec2(-0.4,0.0))/vec2(7.0,5.0)+0.5;
  float s=texture2D(uShade,uv).r;
  vec2 e=smoothstep(0.0,0.12,uv)*smoothstep(1.0,0.88,uv);
  float dark=(1.0-smoothstep(0.12,0.93,s))*e.x*e.y;
  float red=1.0-exp(-spill(vP.xy)*0.55);
  if(uPage>0.5){
    float a=max(dark*0.86,red*0.85);
    gl_FragColor=vec4(mix(vec3(0.10,0.052,0.0)*dark,vec3(3.2,0.055,0.0)*a,red),a); return; }
  vec3 c=mix(vec3(6.0,0.64,0.0),vec3(0.34,0.10,0.0),dark*0.86);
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
      vertex: PLAIN_VERTEX,
      chunks: [DIE],
      fragment: /* glsl */ `
void main(){
  vec2 p=vP.xy*100.0; vec3 V=normalize(cameraPosition-vP), L=normalize(uLamp*6.0-vP), g=block(p);
  vec3 c=room(reflect(-V,vec3(0,0,1)),0.12)*mix(0.10,0.24,g.z)+diffraction(V,L,g,2.4)*(0.4+0.6*g.z)+diffraction(V,normalize(vec3(0.62,-0.25,0.74)),g,1.2);
  gl_FragColor=vec4(c,coc(vDepth));
}`,
    }),
  );
  die.position.z = 0.0006;
  scene.add(die);

  let sent = false;
  return {
    scene,
    shared,
    unit: 0.1,
    origin: new Vector3(),
    onPage: (value) => {
      sent = true;
      uniforms.uPage.value = value ? 1 : 0;
    },
    lightUp: (count) => {
      uniforms.uLit.value = count;
    },
    release: () => {
      if (!sent) return;
      sent = false;
      light.dispose();
      shade.dispose();
    },
    fade: ({ z, returning }) => (returning ? smooth(-2.5, -2.1, z) : 0),
  };
}
