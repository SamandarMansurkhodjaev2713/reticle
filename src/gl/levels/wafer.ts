import {
  LatheGeometry,
  Mesh,
  PlaneGeometry,
  Scene,
  type Texture,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { DIE, PRINTED } from '../glsl';
import { makeShared, PLAIN_VERTEX, surface } from '../material';
import { smooth } from '../../motion/curves';
import type { Level } from '../types';

/** 150 mm in units of 100 mm. */
const RADIUS = 1.5;

/** 10^-1 m. A 300 mm wafer on its chuck. One unit is 100 mm, the surface is at z = 0. */
export function wafer(die: Texture): Level {
  const scene = new Scene();
  const shared = makeShared();
  const uMine = { value: 0 };

  // The outline itself is cut, notch and all, so the edge is smoothed like any other edge.
  const outline = new Shape();
  const NOTCH = 0.0135;
  for (let i = 0; i <= 480; i++) {
    const a = -Math.PI / 2 + NOTCH + ((Math.PI * 2 - NOTCH * 2) * i) / 480;
    const [x, y] = [Math.cos(a) * RADIUS, Math.sin(a) * RADIUS];
    if (i) outline.lineTo(x, y);
    else outline.moveTo(x, y);
  }
  outline.lineTo(0.004, -RADIUS + 0.017);
  outline.lineTo(-0.004, -RADIUS + 0.017);
  outline.closePath();
  const face = new Mesh(
    new ShapeGeometry(outline),
    surface({
      shared,
      uniforms: { uDie: { value: die }, uMine },
      vertex: PLAIN_VERTEX,
      chunks: [DIE, PRINTED],
      fragment: /* glsl */ `
// where the dust lies and how big it is, millimetres
const vec3 GRAIN[7]=vec3[7](vec3(-61.0,38.0,0.62),vec3(83.0,-31.0,0.44),vec3(-28.0,-88.0,0.54),vec3(19.0,96.0,0.40),vec3(-104.0,-22.0,0.46),vec3(58.0,-93.0,0.34),vec3(-39.0,71.0,0.36));
uniform float uMine;
void main(){
  vec2 m=vP.xy*100.0; float r=length(m), aa=1.0/(uPixel*100.0);
  vec3 V=normalize(cameraPosition-vP), L=normalize(uLamp*6.0-vP);
  vec2 pitch=vec2(27.0,21.0), id=floor(m/pitch+0.5), p=m-id*pitch;
  float whole=step(length(abs(id*pitch)+pitch*0.5),147.0);
  vec2 e=vec2(13.0,10.0)-abs(p); float die=clamp(min(e.x,e.y)*aa+0.5,0.0,1.0);
  vec3 g=block(p);
  float lines=0.92+0.08*step(0.5,fract(p.y*1.9));
  vec3 R=reflect(-V,vec3(0,0,1));
  vec3 silicon=vec3(0.40,0.41,0.43);
  // bare streets mirror the room, printed blocks split the lamp and scatter a little of the ceiling
  vec3 seen=room(R,0.10), mirror=mix(cold(seen),seen,0.35)*silicon;
  vec3 colour=diffraction(V,L,g,3.3)+diffraction(V,normalize(vec3(0.62,-0.25,0.74)),g,0.7)*vec3(1.0,0.72,0.30);
  vec2 k=printed(p);
  // oxide tints the reflection of the ceiling, metal sends it back white, and fine lines split the lamp
  vec3 inked=mirror*mix(film(k.g,V.z)*vec3(0.52,0.44,0.50)+0.05,vec3(0.92,0.86,0.74),k.r*0.62)*0.80;
  inked+=muted(colour)*uDim*lines*(0.16+0.95*k.r)*(0.35+0.75*g.z);
  // half dies at the edge are exposed too, only fainter: the scanner runs off the wafer
  vec3 c=mix(mirror*0.66,inked,die*mix(0.70,1.0,whole));
  // an ink dot on one die that failed its test, put there by the prober
  float ink=length((p-vec2(3.0,1.5))/vec2(1.0,0.94));
  if(id.x==3.0&&id.y==-2.0) c=mix(c,vec3(0.004,0.004,0.005)+room(R,0.16)*0.012,smoothstep(2.6+1.0/aa,2.6,ink));
  // What an inspection lamp is for: dust. A few grains and one thread from a sleeve, brighter than any print.
  float px=1.0/aa, glint=0.0;
  for(int i=0;i<7;i++){ vec3 g=GRAIN[i]; float s=max(g.z,px*0.85); glint+=exp(-dot(m-g.xy,m-g.xy)/(s*s))*min(1.0,g.z/s*1.6); }
  vec2 f=mat2(0.82,0.57,-0.57,0.82)*(m-vec2(52.0,57.0))*0.62; float curl=f.y-0.055*f.x*f.x+0.011*f.x*f.x*f.x*0.4, wide=max(0.11,px*0.6);
  float ends=smoothstep(6.4,5.8,abs(f.x));
  c*=1.0-0.55*ends*smoothstep(wide*3.4,0.0,abs(curl+0.42));
  glint+=ends*smoothstep(wide+px*0.7,wide*0.4,abs(curl))*0.55*(0.6+0.4*sin(f.x*2.6));
  c+=vec3(1.0,0.95,0.84)*glint*1.5*uDim;
  // the visitor's own die, between the same four corners as every button on the page
  if(uMine>0.0){
    vec2 q=abs(m)-vec2(14.3,11.3); float d=max(q.x,q.y), w=max(1.7,px*2.4), soft=px*0.7;
    float frame=smoothstep(-soft,soft,d)*smoothstep(w+soft,w-soft,d)*step(-6.2,q.x)*step(-6.2,q.y);
    c=mix(c,vec3(1.35,0.86,0.0),frame*uMine);
  }
  // the last millimetre and a half carries no print, then the edge rolls over
  float bare=smoothstep(147.6-0.6/aa,147.6+0.6/aa,r), roll=clamp((r-148.5)/1.5,0.0,1.0);
  vec3 N=normalize(vec3(m/max(r,1.0)*roll*1.5,1.0));
  vec3 edge=room(reflect(-V,N),0.16)*vec3(0.60,0.61,0.64);
  c=mix(c,mix(mirror,edge,smoothstep(0.0,0.25,roll)),bare);
  gl_FragColor=vec4(c,coc(vDepth));
}`,
    }),
  );
  scene.add(face);

  // SEMI edge profile: the rim is rounded, not cut square
  const T = 0.00775;
  const profile = [
    [1.5, -0.0004],
    [1.501, -0.0036],
    [1.4945, -0.0064],
    [1.486, -T],
  ].map(([x, y]) => new Vector2(x, y));
  const rim = new Mesh(
    new LatheGeometry(profile, 360),
    surface({
      shared,
      vertex: PLAIN_VERTEX,
      bothSides: true,
      fragment: /* glsl */ `
void main(){
  vec3 V=normalize(cameraPosition-vP), N=normalize(vN); if(dot(N,V)<0.0) N=-N;
  if(abs(vP.x)<0.019&&vP.y<-1.4) discard;
  gl_FragColor=vec4(room(reflect(-V,N),0.22)*vec3(0.62,0.63,0.66),coc(vDepth));
}`,
    }),
  );
  rim.rotation.x = Math.PI / 2;
  scene.add(rim);

  const chuck = new Mesh(
    new PlaneGeometry(9, 9),
    surface({
      shared,
      vertex: PLAIN_VERTEX,
      fragment: /* glsl */ `
void main(){
  vec3 V=normalize(cameraPosition-vP); float r=length(vP.xy);
  float ring=fract(r*7.0), groove=smoothstep(0.10,0.06,abs(ring-0.5));
  float tilt=(ring<0.5?1.0:-1.0)*groove*0.5;
  vec3 N=normalize(vec3(vP.xy/max(r,0.01)*(tilt+0.05*sin(r*420.0)),1.0));
  vec3 c=room(reflect(-V,N),0.42)*vec3(0.105,0.10,0.095);
  // the wafer stands 6 mm proud on lift pins, so its shadow falls away from the ceiling
  float shadow=smoothstep(1.35,1.72,length(vP.xy-vec2(0.10,-0.12)));
  c*=mix(0.16,1.0,shadow)*(1.0-0.6*groove);
  c*=smoothstep(4.4,2.2,r);
  gl_FragColor=vec4(c,coc(vDepth));
}`,
    }),
  );
  chuck.position.z = -0.066;
  scene.add(chuck);

  // four edge grips
  const grip = new LatheGeometry(
    [
      [0, 0.05],
      [0.026, 0.05],
      [0.034, 0.042],
      [0.034, 0.026],
      [0.027, 0.02],
      [0.027, 0.004],
      [0.036, -0.004],
      [0.044, -0.05],
    ]
      .map(([x, y]) => new Vector2(x, y))
      .reverse(),
    40,
  );
  const steel = surface({
    shared,
    vertex: PLAIN_VERTEX,
    fragment: /* glsl */ `
void main(){ vec3 V=normalize(cameraPosition-vP);
  gl_FragColor=vec4(room(reflect(-V,normalize(vN)),0.3)*vec3(0.5,0.48,0.44)*smoothstep(-0.07,0.0,vP.z),coc(vDepth)); }`,
  });
  for (const a of [0.5, 2.3, 3.9, 5.5]) {
    const pin = new Mesh(grip, steel);
    pin.rotation.x = Math.PI / 2;
    pin.position.set(Math.cos(a) * 1.538, Math.sin(a) * 1.538, -0.022);
    scene.add(pin);
  }

  return {
    scene,
    shared,
    unit: 0.1,
    origin: new Vector3(),
    update: ({ mine }) => {
      uMine.value = mine;
    },
    fade: ({ z, returning }) => (returning ? 0 : smooth(-2.65, -2.3, z)),
  };
}
