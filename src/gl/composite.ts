import { RELEASE } from './glsl';

export const COMPOSITE_VERTEX = /* glsl */ `
in vec3 position;
void main(){ gl_Position=vec4(position.xy,0.0,1.0); }`;

/**
 * Depth of field. The blur gathers along a golden-angle spiral; a sample only counts if its own
 * circle of confusion reaches this pixel, so sharp edges do not bleed into the blur.
 * There is no bloom here: if something looks bright, a level computed it that bright.
 *
 * On the flight home the whole pass draws streaks instead. At that speed nobody sees depth of field,
 * and here a streak costs a third of what it does on the full-size page.
 */
export const FOCUS_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uEye;
uniform vec2 uSize,uFit,uAxis; uniform float uBlur,uTurn,uRush;
out vec4 o;
${RELEASE}
// the picture fills only a corner of the target; past its edge lie leftovers of older frames
vec4 eye(vec2 at){ vec4 c=texture(uEye,clamp(at,vec2(0.5),uFit-0.5)/uSize); return vec4(stretch(c.rgb),c.a); }
float grain(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }

void main(){
  vec2 at=gl_FragCoord.xy;
  if(uRush>0.0){
    vec3 streak=vec3(0.0); float j=grain(at);
    for(int i=0;i<14;i++) streak+=eye(uAxis+(at-uAxis)*(1.0+uRush*((float(i)+j)/14.0-0.5))).rgb;
    o=vec4(streak/14.0,0.0);
    return;
  }
  vec4 c=eye(at);
  float own=(c.a*2.0-1.0)*uBlur;
  vec3 sum=c.rgb; float total=1.0, spread=abs(own)/uBlur;
  float a=(grain(at)+uTurn)*6.2832;
  for(int i=1;i<TAPS;i++){
    float r=sqrt(float(i)/float(TAPS))*uBlur;
    a+=2.39996323;
    vec4 s=eye(at+vec2(cos(a),sin(a))*r);
    float theirs=(s.a*2.0-1.0)*uBlur;
    float reach=theirs>own?min(abs(theirs),abs(own)*2.0):abs(theirs);
    float w=smoothstep(r-1.5,r+1.5,reach);
    sum+=mix(sum/total,s.rgb,w); spread+=mix(spread/total,abs(theirs)/uBlur,w); total+=1.0;
  }
  o=vec4(sum/total,spread/total);
}`;

/** Filmic curve with a soft shoulder; keeps the room yellow instead of bleaching it. */
const DEVELOP = /* glsl */ `
vec3 develop(vec3 x){
  x*=0.92;
  vec3 y=(x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14);
  y=clamp(y,0.0,1.0);
  return mix(12.92*y,1.055*pow(max(y,vec3(0.0)),vec3(1.0/2.4))-0.055,step(0.0031308,y));
}`;

/**
 * A still frame is many faint pictures added up in eight bits. Rounded one by one they would all round
 * the same way and leave steps like the rings of a tree. Each picture gets its own share of one step,
 * so the sum is exact, and the last fraction becomes grain too fine to see.
 */
const ROUNDED = /* glsl */ `
uniform vec2 uTurnOf;
float grain(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
vec4 rounded(vec4 c){
  vec4 n=fract(grain(gl_FragCoord.xy)+vec4(0.0,0.31,0.67,0.0));
  return max(c+(uTurnOf.x+n*uTurnOf.y-0.4995)/255.0,0.0);
}`;

/** The kit on the page: drawn before the eyepiece, so both can share one large render target. */
export const BENCH_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uEye;
uniform vec2 uSize; uniform vec4 uMap; uniform float uShare;
out vec4 o;
${ROUNDED}
${DEVELOP}
${RELEASE}
void main(){
  vec4 b=texture(uEye,(gl_FragCoord.xy*uMap.xy+uMap.zw)/uSize);
  o=rounded(vec4(develop(stretch(b.rgb/max(b.a,1e-3)))*b.a,b.a)*uShare);
}`;

/** Second pass: smooths the grain the spiral leaves, then puts the eyepiece on the page. */
export const COMPOSITE_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uSoft;
uniform vec2 uSize,uFit,uPage,uLamp; uniform vec4 uCircle,uMap;
uniform float uOpen,uBlur,uBarrel,uSpin,uExpose,uFlash,uShare,uRush,uNoise,uScan,uCell; uniform vec2 uAxis;
out vec4 o;
${ROUNDED}
float count(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
/** An electron microscope counts electrons. Where few come back the picture is grainy, and no two lines count alike. */
vec3 counted(vec3 p,vec2 at){
  vec2 cell=floor(at/uCell)+uScan*vec2(3.7,1.9);
  float n=count(cell)+count(cell+7.7)-1.0, line=count(vec2(cell.y,3.1))-0.5;
  return p*max(0.0,1.0+uNoise*(n*0.34+line*0.07)/sqrt(dot(p,vec3(0.3,0.55,0.15))*1.6+0.05));
}
vec4 soft(vec2 at){ return texture(uSoft,clamp(at,vec2(0.5),uFit-0.5)/uSize); }

vec3 picture(vec2 at){
  // The shutter is open for half a frame. When the scale runs, that is long enough to draw streaks.
  // A sample every two pixels is enough, and near the axis there is no streak to draw at all.
  float streak=uRush*distance(at,uAxis);
  if(streak>1.5){
    float n=clamp(ceil(streak*0.5),2.0,12.0), j=grain(at); vec3 sum=vec3(0.0);
    for(float i=0.0;i<n;i++){
      float k=1.0+uRush*((i+j)/n-0.5);
      sum+=soft((uAxis+(at-uAxis)*k)*uMap.xy+uMap.zw).rgb;
    }
    return sum/n;
  }
  at=at*uMap.xy+uMap.zw;
  vec4 c=soft(at);
  // the wider the blur, the wider the smoothing; sharp pixels are left alone
  float r=clamp(c.a*uBlur*0.30,0.0,3.2);
  if(r<0.35) return c.rgb;
  vec3 sum=c.rgb*2.0; float total=2.0;
  for(int i=0;i<8;i++){
    float a=float(i)*2.39996323, k=r*sqrt((float(i)+0.5)/8.0)*1.35;
    vec4 s=soft(at+vec2(cos(a),sin(a))*k);
    float w=smoothstep(0.0,0.5,s.a/max(c.a,1e-3)); sum+=s.rgb*w; total+=w;
  }
  return sum/total;
}

${DEVELOP}

/**
 * The barrel, black anodised aluminium. From the glass out: a polished chamfer, the engraved face as
 * it left the lathe, a groove with grease in it, and the knurled grip. It turns with the zoom.
 */
vec3 metal(vec2 d,float r,float R,float ring){
  float t=clamp((r-R)/max(ring,1.0),0.0,1.0), px=1.0/max(ring,1.0);
  vec2 n=d/max(r,1.0), side=vec2(-n.y,n.x);
  vec3 L=normalize(vec3(uLamp.x*0.8-0.45,uLamp.y*0.8+0.80,0.62));
  vec2 l=normalize(L.xy);
  // turned metal throws its highlight along the radius that faces the light, and along the opposite one
  float across=dot(side,l), sheen=pow(clamp(1.0-across*across,0.0,1.0),18.0)*(dot(n,l)>0.0?1.0:0.55);
  float turned=0.5+0.5*sin(r*2.1);
  vec3 c=vec3(0.0100,0.0091,0.0082)*(0.8+0.4*turned)+vec3(0.078,0.051,0.010)*sheen*(0.75+0.5*turned);

  float lip=smoothstep(0.052,0.030,t);
  c=mix(c,vec3(0.016,0.013,0.008)+vec3(0.95,0.69,0.15)*pow(max(dot(-n,l),0.0),3.0)*0.75+vec3(0.30,0.20,0.02)*pow(max(dot(n,l),0.0),6.0)*0.5,lip);

  float groove=smoothstep(0.835-px,0.845,t)*smoothstep(0.888+px,0.876,t);
  c=mix(c,vec3(0.0015),groove*0.92);
  c+=vec3(0.80,0.57,0.12)*groove*smoothstep(0.012,0.0,abs(t-0.853))*pow(max(dot(-n,l),0.0),5.0)*0.55;

  float grip=smoothstep(0.880-px,0.884+px,t);
  if(grip>0.0){
    const float TEETH=168.0;
    float s=clamp((t-0.882)/0.118,0.0,1.0), phase=(atan(d.y,d.x)+uSpin)*TEETH;
    float fine=smoothstep(2.5,6.0,6.2832*r/TEETH), high=0.5+0.5*cos(phase)*fine;
    // a tooth is a small roof, and the whole grip is rounded over towards the page
    float roof=clamp(sin(phase)*1.8,-1.0,1.0)*0.85*fine*smoothstep(0.0,0.14,s)*smoothstep(1.0,0.86,s);
    vec3 N=normalize(vec3(side*roof+n*(s*s*1.25-0.10),0.85));
    vec3 H=normalize(L+vec3(0.0,0.0,1.0));
    float diffuse=max(dot(N,L),0.0), spark=pow(max(dot(N,H),0.0),16.0);
    vec3 k=vec3(0.021,0.0175,0.011)*(0.25+0.75*high)+vec3(0.98,0.69,0.16)*(diffuse*diffuse*0.12+spark*0.55)*mix(0.22,1.0,high);
    // the yellow page, reflected in the lower edge
    k+=vec3(0.62,0.40,0.0)*pow(s,5.0)*0.20;
    c=mix(c,k*mix(0.35,1.0,smoothstep(0.0,0.10,s)),grip);
  }
  return c*mix(1.0,0.25,smoothstep(2.0,0.0,r-R));
}

void main(){
  vec2 at=gl_FragCoord.xy, d=at-uCircle.xy;
  float r=length(d), R=uCircle.z+uOpen*length(uPage)*1.05;
  float ring=uCircle.z*0.135*(1.0-uOpen), outer=R+ring;

  // the eyepiece stands on the page and drops a shadow away from the ceiling light
  float lift=uCircle.z*0.10*(1.0-uOpen);
  float s=length(d-vec2(lift*0.7,-lift*1.3))-outer;
  float shade=(1.0-smoothstep(-lift*0.9,lift*1.7,s))*0.42;
  // and a tight dark line where it touches
  shade=max(shade,(1.0-smoothstep(0.0,lift*0.55,length(d-vec2(lift*0.10,-lift*0.18))-outer))*0.40)*uBarrel*(1.0-uOpen);
  o=vec4(vec3(0.20,0.11,0.0)*shade,shade);

  float body=clamp(outer-r+0.5,0.0,1.0)*uBarrel;
  if(body>0.0){
    vec3 c;
    float glass=clamp(R-r+0.5,0.0,1.0);
    if(glass<1.0) c=develop(max(metal(d,r,R,ring),0.0));
    if(glass>0.0){
      vec3 p=picture(at)*uExpose*(1.0+uFlash*5.0)+uFlash*vec3(0.9,0.85,0.7);
      if(uNoise>0.0) p=counted(p,at);
      // the wall of the barrel shades the rim of the field
      p*=mix(1.0-0.66*smoothstep(0.80,1.0,r/R),1.0,uOpen);
      p=develop(p);
      c=mix(c,p,glass);
    }
    o=vec4(mix(o.rgb,c,body),mix(o.a,1.0,body));
  }
  o=rounded(o*uShare);
}`;
