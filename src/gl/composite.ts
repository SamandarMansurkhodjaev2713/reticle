export const COMPOSITE_VERTEX = /* glsl */ `
in vec3 position;
void main(){ gl_Position=vec4(position.xy,0.0,1.0); }`;

/**
 * Depth of field. The blur gathers along a golden-angle spiral; a sample only counts if its own
 * circle of confusion reaches this pixel, so sharp edges do not bleed into the blur.
 * There is no bloom here: if something looks bright, a level computed it that bright.
 */
export const FOCUS_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uEye;
uniform vec2 uSize; uniform float uBlur;
out vec4 o;
float grain(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }

void main(){
  vec2 at=gl_FragCoord.xy;
  vec4 c=texture(uEye,at/uSize);
  float own=(c.a*2.0-1.0)*uBlur;
  vec3 sum=c.rgb; float total=1.0, spread=abs(own)/uBlur;
  float a=grain(at)*6.2832;
  for(int i=1;i<TAPS;i++){
    float r=sqrt(float(i)/float(TAPS))*uBlur;
    a+=2.39996323;
    vec4 s=texture(uEye,(at+vec2(cos(a),sin(a))*r)/uSize);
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

/** The kit on the page: drawn before the eyepiece, so both can share one large render target. */
export const BENCH_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uEye;
uniform vec2 uSize; uniform float uBenchFade;
out vec4 o;
${DEVELOP}
void main(){
  vec4 b=texture(uEye,gl_FragCoord.xy/uSize);
  o=vec4(develop(b.rgb/max(b.a,1e-3))*b.a,b.a)*uBenchFade;
}`;

/** Second pass: smooths the grain the spiral leaves, then puts the eyepiece on the page. */
export const COMPOSITE_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uSoft;
uniform vec2 uSize; uniform vec4 uCircle;
uniform float uOpen,uBlur,uBarrel;
out vec4 o;
float grain(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }

vec3 picture(vec2 at){
  vec4 c=texture(uSoft,at/uSize);
  // the wider the blur, the wider the smoothing; sharp pixels are left alone
  float r=clamp(c.a*uBlur*0.30,0.0,3.2);
  if(r<0.35) return c.rgb;
  vec3 sum=c.rgb*2.0; float total=2.0;
  for(int i=0;i<12;i++){
    float a=float(i)*2.39996323, k=r*sqrt((float(i)+0.5)/12.0)*1.35;
    vec4 s=texture(uSoft,(at+vec2(cos(a),sin(a))*k)/uSize);
    float w=smoothstep(0.0,0.5,s.a/max(c.a,1e-3)); sum+=s.rgb*w; total+=w;
  }
  return sum/total;
}

${DEVELOP}

void main(){
  vec2 at=gl_FragCoord.xy, d=at-uCircle.xy;
  float r=length(d), R=uCircle.z+uOpen*length(uSize)*1.05;
  float ring=uCircle.z*0.135*(1.0-uOpen), outer=R+ring;

  // the eyepiece stands on the page and drops a shadow away from the ceiling light
  float lift=uCircle.z*0.10*(1.0-uOpen);
  float s=length(d-vec2(lift*0.7,-lift*1.3))-outer;
  float shade=(1.0-smoothstep(-lift*0.9,lift*1.7,s))*0.42*uBarrel*(1.0-uOpen);
  o=vec4(vec3(0.20,0.11,0.0)*shade,shade);

  float body=clamp(outer-r+0.5,0.0,1.0)*uBarrel;
  if(body<=0.0) return;
  vec3 c;
  if(r>R-1.0){
    // black anodised barrel: a flat engraved face, a rounded outer edge with knurling, a chamfer at the glass
    float t=clamp((r-R)/max(ring,1.0),0.0,1.0);
    vec2 n=d/max(r,1.0);
    float a=atan(d.y,d.x);
    float turned=0.5+0.5*sin(r*2.1);
    c=vec3(0.0105,0.0095,0.0085)+0.003*turned;
    float edge=smoothstep(0.86,1.0,t);
    float knurl=smoothstep(-0.2,0.6,sin(a*260.0));
    float light=max(dot(n,normalize(vec2(-0.45,0.9))),0.0);
    c=mix(c,vec3(0.03,0.026,0.018)+vec3(0.95,0.68,0.10)*pow(light,3.0)*(0.22+0.5*knurl)*(1.0-pow(abs(t*14.0-13.2),2.0)*0.6),edge);
    float lip=smoothstep(0.055,0.0,t);
    c+=vec3(0.85,0.62,0.12)*lip*pow(max(dot(-n,normalize(vec2(-0.45,0.9))),0.0),2.0)*0.55;
    c+=vec3(0.050,0.031,0.005)*pow(max(0.0,cos(a*2.0-0.9)),8.0)*(1.0-edge);
    c=develop(max(c,0.0));
    c=mix(c,vec3(0.0),smoothstep(1.5,0.0,r-R)*0.7);
  } else {
    c=picture(at);
    float v=r/R;
    c*=mix(1.0-0.62*smoothstep(0.80,1.0,v)*(1.0-uOpen),1.0,uOpen);
    c=develop(c);
    c+=(grain(at+17.0)-0.5)/255.0*1.6;
  }
  o=vec4(mix(o.rgb,c,body),mix(o.a,1.0,body));
}`;
