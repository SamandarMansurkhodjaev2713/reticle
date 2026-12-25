import { BufferGeometry, Float32BufferAttribute, Mesh, Scene, Vector3 } from 'three';
import { smooth } from '../../motion/curves';
import { WALL } from '../glsl';
import type { LightField } from '../light';
import { makeShared, PLAIN_VERTEX, surface } from '../material';
import type { Level } from '../types';

const TOP = 2.1;
const WIDE = 220;

/**
 * 10^-6 m. The die sawn across one waveguide. One unit is 1 um, the cut is the plane x = 0.
 * Only two faces of the block are geometry. Behind them the shader follows each ray through the glass
 * to the silicon strip and adds up the field it passes, so the haze round the strip is the mode itself.
 */
export function guide(light: LightField, cut: Vector3): Level {
  const scene = new Scene();
  const shared = makeShared();
  const uniforms = { uPower: { value: 1 }, uDeep: { value: 0 }, uGone: { value: 0 } };

  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(
      [
        [0, -WIDE, -WIDE],
        [0, WIDE, -WIDE],
        [0, WIDE, TOP],
        [0, -WIDE, TOP],
        [0, -WIDE, TOP],
        [0, WIDE, TOP],
        [-WIDE * 2, WIDE, TOP],
        [-WIDE * 2, -WIDE, TOP],
      ].flat(),
      3,
    ),
  );
  geometry.setAttribute(
    'normal',
    new Float32BufferAttribute(
      [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);

  const block = new Mesh(
    geometry,
    surface({
      shared,
      uniforms,
      vertex: PLAIN_VERTEX,
      chunks: [WALL],
      fragment: /* glsl */ `
uniform float uPower,uDeep,uGone;
const float HW=0.225, H=0.22, BETA=9.53; // half width, height, 2 pi x 2.35 / 1.55 um
float slab(float v,float h,float k,float g){ v=abs(v); return v<h?cos(k*v):cos(k*h)*exp(-g*(v-h)); }
// fundamental mode of a 450 x 220 nm strip in glass, effective index method
float mode(vec2 yz){ float e=slab(yz.x,HW,5.0,6.6)*slab(yz.y-0.11,0.11,5.6,9.2); return e*e; }
float wave(float x){ float c=cos(BETA*x-uTime*2.2); return 0.30+0.70*c*c; }
float side(vec3 p){ return HW+wall(vec2(p.x,p.z-0.11)*1000.0)*0.001; }

void main(){
  vec3 V=normalize(cameraPosition-vP), d=-V, o=vP, N=normalize(vN);
  bool front=vN.x>0.5;
  // glass: what its polished face reflects
  float fresnel=0.035+0.965*pow(1.0-clamp(dot(N,V),0.0,1.0),5.0);
  vec3 sheen=room(reflect(-V,N),front?0.10:0.05)*fresnel*(front?0.5:1.0);
  float t=1e4; vec3 c=vec3(0.0); float path=0.0;

  // silicon under the oxide
  float tb=d.z<0.0?(-2.0-o.z)/d.z:1e4;
  bool base=front&&o.z<-2.0; if(base) tb=0.0;
  if(tb<t&&tb>=0.0){ t=tb; vec3 p=o+d*t; vec3 n=base?N:vec3(0,0,1);
    vec3 seen=room(reflect(d,n),base?0.45:0.25), m=mix(cold(seen),seen,0.15);
    if(base) m+=vec3(0.085,0.092,0.105);
    float saw=base?0.75+0.25*noise(vec2(p.y*2.0,p.z*34.0)):1.0;
    c=m*(base?vec3(0.44,0.50,0.60)*saw:vec3(0.050,0.060,0.080)); path=t; }

  // the strip itself: a box with a rough pair of walls, open at the cut
  float w=front?side(vec3(0.0,0.0,o.z)):HW;
  vec3 inv=1.0/d, a=(vec3(-1e3,-w,0.0)-o)*inv, b=(vec3(0.0,w,H)-o)*inv;
  vec3 lo=min(a,b), hi=max(a,b); float t0=max(max(lo.x,lo.y),max(lo.z,0.0)), t1=min(hi.x,min(hi.y,hi.z));
  if(t1>t0&&t0<t){
    t=t0; vec3 p=o+d*t; path=t;
    bool face=front&&t0<=1e-5;
    vec3 n=face?vec3(1,0,0):(lo.z>lo.y&&lo.z>lo.x?vec3(0,0,1):vec3(0,-sign(d.y),0));
    if(!face&&n.z<0.5){ float e=0.004; n.x-=(wall(vec2(p.x+e,p.z*0.1)*1e3)-wall(vec2(p.x-e,p.z*0.1)*1e3))*0.0004/(2.0*e)*sign(n.y); n=normalize(n); }
    float q=mode(p.yz)*wave(p.x)*uPower;
    c=cold(room(reflect(d,n),face?0.5:0.3))*(face?vec3(0.20,0.20,0.21):vec3(0.34,0.35,0.37));
    // the etch leaves fine grooves down the side walls, as straight as the resist above them
    bool flank=!face&&n.z<0.5;
    float groove=flank?0.35*noise(vec2(p.x*150.0,p.z*0.5))+0.65*noise(vec2(p.x*430.0,p.z*0.8+4.0)):0.5;
    if(flank) c=c*(0.80+0.40*groove)+vec3(0.012,0.014,0.018);
    if(face){
      // A cleaved crystal is never flat: the crack climbs from plane to plane and leaves river lines,
      // terraces a few atoms high with one bright edge each. The closer you look, the finer the next set.
      float relief=0.0, near=smoothstep(0.0018,0.0006,uPixel);
      for(float k=0.0;k<4.0;k++){
        float s=0.021/pow(3.3,k), turn=0.62+0.17*k, thin=uPixel*1.6/s;
        float see=smoothstep(uPixel*3.0,uPixel*11.0,s)*(1.0-smoothstep(0.12,0.55,s/(uPixel*700.0))*0.7);
        float climb=(p.z*cos(turn)+p.y*sin(turn))/s+1.7*noise(p.yz/s*0.42+k*7.0)+0.25*noise(p.yz/s*1.9+k*3.0);
        float r=fract(climb), height=hash(vec2(floor(climb),k+1.0));
        float edge=smoothstep(thin,0.0,r)+smoothstep(1.0-thin,1.0,r);
        relief+=near*see*(0.95*edge*height-0.34*smoothstep(0.0,0.42,0.42-r)*height+0.30*(height-0.5));
      }
      c=(c+vec3(0.075,0.072,0.068)*smoothstep(0.02,0.004,uPixel))*clamp(1.0+relief*0.62,0.40,2.2);
      // (110) planes: the paired columns an electron microscope shows
      vec2 s=vec2(p.y-HW,p.z-0.11)*1000.0; float px=uPixel*1000.0, see=smoothstep(0.10,0.03,px);
      if(see>0.0){
        vec2 cell=vec2(0.384,0.543), u=mod(s,cell), v=mod(s+cell*0.5,cell);
        float r=1.0; u=min(u,cell-u);
        r=min(r,length(vec2(u.x,min(abs(mod(s.y,cell.y)-0.068),cell.y-abs(mod(s.y,cell.y)-0.068)))-vec2(0,0.068)));
        v=vec2(min(v.x,cell.x-v.x),abs(abs(v.y-cell.y*0.5)*0.0+min(abs(v.y-0.068),cell.y-abs(v.y-0.068))));
        r=min(r,length(v-vec2(0,0.068)));
        c*=mix(1.0,0.45+1.7*smoothstep(0.085,0.03,r),see);
      }
    }
    c*=1.0-0.75*min(1.0,q)*(1.0-uDeep);
    // this close the lamp is an electron beam: steel grey, every terrace with a lit edge
    c*=1.0+uDeep*1.15;
    // Light inside a strip cannot be seen from outside. What the camera gets is what the roughness throws out,
    // so a wall glows along its grooves, and the polished top hardly at all.
    float speck=noise(vec2(p.x*120.0,p.y*90.0));
    float thrown=face?0.62+0.36*noise(p.yz*64.0)+0.20*noise(p.yz*190.0):flank?0.10+0.11*groove:0.46+0.10*noise(p.xy*9.0)+0.7*pow(speck,7.0);
    c+=infrared(q)*thrown*(face?1.0-0.996*uDeep:0.95);
  }
  // The floor the strip stands on: grown glass below, deposited glass above, and a seam between them.
  if(d.z<0.0&&o.z>0.0){
    float tf=-o.z/d.z;
    if(tf<t){
      vec3 p=o+d*tf; float off=max(abs(p.y)-HW,0.0);
      float contact=smoothstep(0.0,0.16,off);
      vec3 ground=cold(room(reflect(d,vec3(0,0,1)),0.35))*(0.085+0.035*noise(p.xy*7.0));
      // the evanescent field reaches this far and is scattered by the seam
      c=c*0.80+ground*mix(0.18,1.0,contact)+infrared(exp(-off*9.0)*wave(p.x)*uPower*0.34)*(1.0-uDeep);
      c*=1.0-0.62*uDeep;
    }
  }
  if(front&&!base&&t>1e-5){
    float line=smoothstep(uPixel*1.8,0.0,abs(o.z));
    // The ion beam that cut this face came from above. Whatever it met on the way left a streak below:
    // broad ones everywhere, and a sheaf of sharp ones hanging from the edges of the strip.
    float below=max(-o.z,0.0), under=exp(-pow(max(abs(o.y)-HW,0.0)*7.0,2.0));
    float broad=noise(vec2(o.y*9.0,o.z*0.35)), sharp=noise(vec2(o.y*64.0,o.z*0.8)), hair=noise(vec2(o.y*210.0+3.0,o.z*1.6));
    float streak=(broad-0.5)*0.42+(sharp-0.5)*(0.26+0.50*under*exp(-below*0.9))+(hair-0.5)*0.16*smoothstep(0.006,0.002,uPixel);
    float curtain=1.0+streak*(o.z<0.0?1.0:0.45);
    // grown glass is a shade denser near the seam, and the deeper it goes the less of the lamp comes back
    curtain*=o.z<0.0?mix(1.16,0.70,smoothstep(0.0,1.5,below)):1.0;
    c=c*(o.z<0.0?0.82:1.0)*curtain+vec3(0.11,0.12,0.14)*line*0.9*(1.0-uDeep);
  }
  // Beer-Lambert: a whisper of grey in the oxide
  c*=exp(-path*vec3(0.020,0.022,0.030));

  // Under the electron beam glass is no longer clear. It has no steps and no grain to follow, only a fine
  // unevenness, and it gives back fewer electrons than silicon. The light that leaks through the wall
  // warms the first few nanometres of it.
  if(uDeep>0.0&&front&&!base&&t>1e-5){
    vec2 q=o.yz*1000.0, slope=vec2(0.0); float px=uPixel*1000.0, lump=0.0, off=max(abs(o.y)-HW,0.0);
    for(float k=0.0;k<3.0;k++){
      float s=13.0/pow(3.4,k), see=smoothstep(px*2.0,px*8.0,s); vec2 at=q/s+k*11.0;
      slope+=see*vec2(noise(at+vec2(0.3,0.0))-noise(at-vec2(0.3,0.0)),noise(at+vec2(0.0,0.3))-noise(at-vec2(0.0,0.3)));
      lump+=see*(noise(at)-0.5)/(k+1.0);
    }
    // broad and faint, so the eye does not read the fine part as a surface it could touch
    float slow=noise(q/71.0)*0.6+noise(q/29.0+5.0)*0.4-0.5;
    float lit=clamp(0.74+dot(slope,vec2(-0.55,0.75))*0.34+lump*0.42+slow*0.55,0.10,1.7);
    vec3 glass=vec3(0.066,0.055,0.041)*lit*mix(0.25,1.0,smoothstep(0.0,0.011,off));
    glass+=infrared(exp(-off*62.0)*0.075*uPower)*(0.35+0.9*lit);
    c=mix(c,glass,uDeep*0.94);
  }

  // walk the ray past the strip and collect the evanescent field
  vec2 oy=o.yz-vec2(0.0,0.11), dy=d.yz; float dl=max(dot(dy,dy),1e-5);
  float tc=clamp(-dot(oy,dy)/dl,0.0,60.0), span=1.1/sqrt(dl);
  float s0=max(0.0,tc-span), s1=min(t,tc+span), haze=0.0;
  if(s1>s0){ float st=(s1-s0)/26.0, j=hash(gl_FragCoord.xy);
    for(int i=0;i<26;i++){ vec3 p=o+d*(s0+(float(i)+j)*st); haze+=mode(p.yz)*wave(p.x)*st; } }
  float deep=1.0-uDeep*0.25;
  c+=infrared(min(haze*uPower*1.3,1.4))*0.8*mix(1.0,0.008,uDeep);
  if(front&&!base&&t>1e-5) c+=infrared(mode(o.yz)*wave(0.0)*uPower)*0.30*(1.0-0.8*uDeep);
  c=c*deep+sheen*(1.0-uDeep);
  if(front) c+=vec3(1.0,0.75,0.2)*smoothstep(uPixel*2.5,0.0,abs(o.z-${TOP.toFixed(1)}))*0.35*(1.0-uDeep);
  c*=smoothstep(120.0,20.0,length(vP));
  // behind the atoms this layer is only a backdrop, so it goes out of focus before they arrive
  gl_FragColor=vec4(c,mix(coc(vDepth+t*(1.0-uDeep)*max(dot(d,normalize(-vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]))),0.0)),1.0,uGone));
}`,
    }),
  );
  block.frustumCulled = false;
  scene.add(block);

  return {
    scene,
    shared,
    unit: 1e-6,
    origin: cut,
    fade: ({ z }) => (z < -8.4 ? 0 : smooth(-4.55, -5, z)),
    update: ({ z }) => {
      const y = light.trace.outputs[light.brightest()] ?? 0;
      uniforms.uPower.value = y * y;
      uniforms.uGone.value = smooth(-7.6, -8.25, z);
      uniforms.uDeep.value = smooth(-6.5, -7.35, z);
    },
  };
}
