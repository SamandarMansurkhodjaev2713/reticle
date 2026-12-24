import { CELL } from '../state/optics';

const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const pair = ([a, b]: readonly [number, number]): string => `${f(a)},${f(b)}`;

/** Lens: how far out of focus a surface is, signed, packed in alpha for the blur pass. */
export const LENS = /* glsl */ `
// Samples of one pixel are averaged before the exposure is applied, so a lamp glint would outvote
// every other sample and leave a staircase. Light is stored squeezed below 1 and stretched back later.
vec3 press(vec3 c){ c=max(c,0.0); return c/(1.0+max(c.r,max(c.g,c.b))); }
// One point without a value would grow into a black block under the blur, so none may leave a surface.
// The bits are compared because a compiler is free to throw isnan away.
vec4 sane(vec4 c){ return mix(c,vec4(0.0,0.0,0.0,0.5),equal(floatBitsToUint(c)&0x7f800000u,uvec4(0x7f800000u))); }
uniform vec3 uLens; // distance to the target, focus as a share of it, aperture
float coc(float depth){ return clamp(uLens.z*(1.0-uLens.y*uLens.x/max(depth,1e-5)),-1.0,1.0)*0.5+0.5; }
`;

/** Undoes `press` for the passes that read the shared target. */
export const RELEASE = /* glsl */ `
vec3 stretch(vec3 c){ return c/max(1.0-max(c.r,max(c.g,c.b)),0.004); }
`;

/**
 * The clean room as every surface sees it. Yellow ceiling panels, amber walls, dark floor.
 * uLamp is the white inspection lamp the visitor carries.
 */
export const ROOM = /* glsl */ `
uniform vec3 uLamp; uniform float uDim;
float panel(vec2 p, float soft){
  vec2 q = abs(fract(p*vec2(0.62,0.40)+vec2(0.35,0.2))-0.5);
  return smoothstep(0.36+soft,0.36-soft,q.x)*smoothstep(0.30+soft,0.30-soft,q.y);
}
vec3 room(vec3 d, float rough){
  float up = smoothstep(-0.12-rough*0.6,0.35+rough*0.7,d.z);
  vec3 c = mix(vec3(0.030,0.013,0.002),vec3(0.42,0.215,0.018),up);
  if(d.z>0.02){
    float s = 0.03+rough*0.45;
    c += vec3(2.7,1.72,0.20)*panel(d.xy/(d.z+0.06),s)*smoothstep(0.02,0.35,d.z)*(1.0-0.45*rough);
  }
  float l = max(dot(d,uLamp),0.0);
  float n = mix(900.0,10.0,sqrt(rough));
  return (c + vec3(1.0,0.97,0.92)*pow(l,n)*mix(7.0,0.35,sqrt(rough)))*uDim;
}
// Silicon and glass are cold materials in a yellow room: keep the brightness, give most of the hue back.
vec3 cold(vec3 seen){ return dot(seen,vec3(0.35,0.5,0.15))*vec3(0.80,0.90,1.06); }
`;

/** False colour for 1550 nm, which no eye can see. q is computed intensity, never decoration. */
export const INFRARED = /* glsl */ `
vec3 infrared(float q){ return vec3(1.0,0.15,0.02)*q*3.4 + vec3(1.0,0.55,0.24)*q*q*3.4; }
`;

/** One rail of the mesh: the same bends the swept geometry uses. Lengths in units of 100 um. */
export const RAIL = /* glsl */ `
const float CX=1.25, GY=0.62, DC=0.275, DA=0.10;
float bend(float t,bool comes,bool goes){
  t=clamp(t,0.0,1.0);
  // a middle rail crosses its row in one sweep between two couplers
  if(goes&&t>${f(CELL.release[0])}) return DC*(1.0-2.0*smoothstep(0.0,1.0,(t-${f(CELL.release[0])})/${f(1 - CELL.release[0])}*0.5));
  if(comes&&t<${f(CELL.bend[1])}) return DC*(2.0*smoothstep(0.0,1.0,0.5+t/${f(CELL.bend[1])}*0.5)-1.0);
  float a=smoothstep(${pair(CELL.bend)},t)*DC;
  a=mix(a,DA,smoothstep(${pair(CELL.spread)},t));
  a=mix(a,DC,smoothstep(${pair(CELL.gather)},t));
  return mix(a,0.0,smoothstep(${pair(CELL.release)},t));
}
float partner(float k,float i){
  if(mod(k,2.0)<0.5) return mod(i,2.0)<0.5?-1.0:1.0;
  return i<0.5||i>2.5?0.0:(i<1.5?-1.0:1.0);
}
float railY(float x,float i){
  float base=(1.5-i)*GY, s=x/CX+2.0;
  if(s<0.0||s>4.0) return base;
  float k=min(floor(s),3.0);
  bool middle=i>0.5&&i<2.5;
  return base+partner(k,i)*bend(s-k,middle&&k>0.5,middle&&k<2.5);
}
`;

/** Printed blocks on a die and what each does to light. Millimetres from the die centre. */
export const DIE = /* glsl */ `
vec3 spectrum(float w){
  float r=exp(-pow((w-602.)/38.,2.))*1.05+exp(-pow((w-446.)/19.,2.))*.36;
  float g=exp(-pow((w-556.)/42.,2.))*.98, b=exp(-pow((w-449.)/24.,2.))*1.75;
  return max(vec3(r*1.45-g*.38,g*1.22-r*.30-b*.05,b-g*.12),0.);
}
float inside(vec2 p,vec2 c,vec2 h,float a){ vec2 e=h-abs(p-c); return clamp(min(e.x,e.y)*a+.5,0.,1.); }
// pitch in nm, line direction (0 along x, 1 along y), reflectance
vec3 block(vec2 p){
  vec2 q=abs(p);
  if(q.x<4.0&&q.y<2.0) return vec3(1240.,1.,.62);
  if(p.x>-7.7&&p.x<-6.8&&q.y<8.2) return vec3(1680.,0.,.55);
  if(p.x<11.2&&p.x>9.6&&q.y<8.2) return vec3(1460.,0.,.72);
  if(q.x<5.4&&q.y>3.0&&q.y<8.3){
    float n=floor((p.x+5.4)/1.8)+(p.y>0.?0.:7.);
    float m=mod(n*5.0+floor((q.y-3.0)/2.65)*3.0,4.0);
    return vec3(m<1.?980.:m<2.?1120.:m<3.?1330.:890.,mod(n,2.0),.5);
  }
  return vec3(2300.,1.,.38);
}
// Grating equation: a line spacing d sends wavelength d*|T.(V+L)|/n to the eye. That is the only source of colour here.
vec3 diffraction(vec3 V,vec3 L,vec3 g,float power){
  vec3 T=g.y>.5?vec3(0,1,0):vec3(1,0,0), C=vec3(T.y,T.x,0);
  float d=abs(dot(V+L,T))*g.x, across=dot(V+L,C), w=exp(-across*across*5.);
  vec3 c=vec3(0);
  for(float n=1.;n<5.;n++) c+=spectrum(d/n)*w/sqrt(n);
  return c*power;
}
`;

/**
 * The die as it was drawn in art/print.mjs, shared by every scale that shows it: how much metal there is,
 * and how thick the oxide over it is. Millimetres from the die centre.
 */
export const PRINTED = /* glsl */ `
uniform sampler2D uDie;
vec2 printed(vec2 mm){ return texture2D(uDie,mm/vec2(26.0,20.0)+0.5).rg; }
// light reflected from the top of the glass and from the silicon under it arrives at different times
vec3 film(float thick,float c){
  float t=0.20+0.34*thick;
  return 0.5+0.5*cos(6.2832*2.0*1.45*t*sqrt(1.0-(1.0-c*c)/2.1)/vec3(0.605,0.545,0.460));
}
// no print is as pure as a prism: metal lines are rough, so some of every colour comes back grey
vec3 muted(vec3 c){ return mix(vec3(dot(c,vec3(0.3,0.55,0.15))),c,0.80); }
`;

/** Where the kit is photographed: a soft box overhead, a strip light behind, a yellow sheet below. */
export const STUDIO = /* glsl */ `
vec3 studio(vec3 d,float rough){
  const vec3 L=vec3(-0.4533,0.4946,0.7418), U=vec3(0.7373,0.6756,0.0), V=vec3(-0.5011,0.5469,-0.6709);
  float s=0.03+rough*0.50, k=dot(d,L);
  vec2 q=vec2(dot(d,U),dot(d,V))/max(k,0.06);
  float soft=k>0.0?smoothstep(0.42+s,0.42-s,abs(q.x))*smoothstep(0.27+s,0.27-s,abs(q.y)):0.0;
  vec3 c=mix(vec3(0.030,0.029,0.030),vec3(0.110,0.106,0.100),smoothstep(-0.1,0.9,d.z));
  c+=vec3(1.0,0.97,0.90)*soft*4.6/(1.0+rough*rough*9.0);
  // the strip light draws the long edges of the case
  vec2 e=vec2(dot(d,vec3(0.5812,0.8137,0.0)),d.z-0.30);
  float strip=smoothstep(0.80-s,0.92,e.x)*smoothstep(0.10+s,0.02,abs(e.y));
  c+=vec3(0.90,0.96,1.05)*strip*1.5/(1.0+rough*rough*5.0);
  vec3 sheet=vec3(0.95,0.50,0.0)*(0.55+0.45*smoothstep(-0.7,0.0,d.z));
  c=mix(sheet,c,smoothstep(-0.05-rough*0.5,0.04+rough*0.35,d.z));
  float l=max(dot(d,uLamp),0.0);
  return c+vec3(1.0,0.97,0.92)*pow(l,mix(900.0,10.0,sqrt(rough)))*mix(4.0,0.22,sqrt(rough));
}
`;

export const HASH = /* glsl */ `
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
`;

/**
 * Side-wall roughness of the etched silicon, nanometres. A sum of sines so the atoms,
 * placed on the CPU, stand on the wall the shader draws.
 */
const WAVES = [
  [0.105, 0.061, 0.3, 1.1],
  [0.043, 0.137, 1.9, 1.3],
  [0.231, -0.172, 4.1, 0.7],
  [0.39, 0.31, 2.2, 0.42],
  [-0.17, 0.52, 5.3, 0.36],
] as const;
export const wall = (x: number, z: number): number =>
  WAVES.reduce((s, [a, b, p, w]) => s + w * Math.sin(a * x + b * z + p), 0) * 0.75;
export const WALL = /* glsl */ `
float wall(vec2 p){ return 0.75*(${WAVES.map(([a, b, p, w]) => `${f(w)}*sin(${f(a)}*p.x+${f(b)}*p.y+${f(p)})`).join('+')}); }
`;
