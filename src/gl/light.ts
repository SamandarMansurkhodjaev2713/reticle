import {
  ClampToEdgeWrapping,
  DataTexture,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
  DataUtils,
  Vector4,
} from 'three';
import type { Inputs, Trace } from '../state/optics';
import { propagate } from '../state/optics';

const SAMPLES = 256;

/** The solved field of the 4 x 4 mesh, handed to every shader that shows light. */
export class LightField {
  private readonly data = new Uint16Array(SAMPLES * 4 * 4);
  private readonly texture = new DataTexture(this.data, SAMPLES, 4, RGBAFormat, HalfFloatType);
  readonly beam = new Vector4(1e4, 1e4, 1, 0);
  readonly uniforms = { uField: { value: this.texture }, uBeam: { value: this.beam } };
  readonly chunk = /* glsl */ `
uniform sampler2D uField;
// how far light has got on the chip and on the mesh, what was lit before it left, and the detectors' answer
uniform vec4 uBeam;
// dark ahead of the front, lit behind it, brightest at the edge itself
float beam(float x,float front,float w){
  float s=clamp((x-front)/w,-9.0,9.0);
  return mix(uBeam.z,1.0,smoothstep(0.5,-0.5,s))+1.5*exp(-s*s*(s>0.0?5.0:0.55));
}
// complex amplitude on a rail; x in units of 100 um from the middle of the 4 x 4 block
vec2 waveAt(float rail,float x){ return texture2D(uField,vec2(clamp(x/5.0+0.5,0.002,0.998),(rail+0.5)/4.0)).rg; }
`;
  trace: Trace;

  constructor(inputs: Inputs) {
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    this.texture.wrapS = this.texture.wrapT = ClampToEdgeWrapping;
    this.trace = this.set(inputs);
  }

  set(inputs: Inputs): Trace {
    this.trace = propagate(inputs, SAMPLES);
    const { field } = this.trace;
    for (let i = 0; i < SAMPLES * 4; i++) {
      this.data[i * 4] = DataUtils.toHalfFloat(field[i * 2] ?? 0);
      this.data[i * 4 + 1] = DataUtils.toHalfFloat(field[i * 2 + 1] ?? 0);
    }
    this.texture.needsUpdate = true;
    return this.trace;
  }

  /** The detector that receives the most light. The dive to the waveguide follows this rail. */
  brightest(): number {
    const power = this.trace.outputs.map((y) => y * y);
    return power.indexOf(Math.max(...power));
  }

  dispose(): void {
    this.texture.dispose();
  }
}
