import type { IUniform, Scene, Vector2, Vector3 } from 'three';
import type { Layout } from '../state/layouts';

/** Uniforms every material in a level shares; the engine writes them once per draw. */
export interface Shared {
  [name: string]: IUniform;
  uLens: { value: Vector3 };
  uLamp: { value: Vector3 };
  uTime: { value: number };
  uFade: { value: number };
  /** Level units covered by one device pixel at the target. */
  uPixel: { value: number };
  /** How bright the room is, 1 with every lamp on. */
  uDim: { value: number };
}

export interface Frame {
  readonly time: number;
  /** log10 of the scale: the eyepiece is 4 x 10^z metres across. */
  readonly z: number;
  /** Diving down through the wafer, or climbing out through the packaged chip. */
  readonly returning: boolean;
  /** 1 once the visitor has asked for a kit: one die on the wafer is theirs. */
  readonly mine: number;
}

export interface Level {
  readonly scene: Scene;
  readonly shared: Shared;
  /** Metres in one unit of this scene. Each level keeps numbers near 1, so depth stays precise. */
  readonly unit: number;
  /** Where this scene's zero sits, metres from the centre of the die. */
  readonly origin: Vector3;
  fade(frame: Frame): number;
  update?(frame: Frame): void;
}

export interface EyeLayout extends Layout {
  /** 0 is a round eyepiece, 1 is opened to the whole screen. */
  readonly open: number;
}

export interface Pose {
  readonly target: Vector3;
  readonly azimuth: number;
  readonly elevation: number;
}

export interface Lens {
  readonly focus: number;
  readonly aperture: number;
}

export interface Shot {
  readonly frame: Frame;
  readonly pose: Pose;
  readonly lens: Lens;
  readonly eye: EyeLayout;
  readonly lamp: Vector2;
  /** The kit standing on the page itself, outside the eyepiece. */
  readonly bench: {
    readonly pose: Pose;
    readonly eye: EyeLayout;
    readonly z: number;
    readonly fade: number;
    readonly lit: number;
  } | null;
  /** 1 while the eyepiece is there at all. */
  readonly barrel: number;
  /** How far the barrel is turned, radians. */
  readonly spin: number;
  /** Room light, 0 to 1. */
  readonly dim: number;
  /** Zoom during one exposure, as a share of the picture. */
  readonly rush: number;
  /** Electron noise, 0 to 1, and which pass of the beam this is. */
  readonly noise: number;
  readonly scan: number;
  /** Lamp brightness, 1 is normal, and the exposure flash on top of it. */
  readonly exposure: number;
  readonly flash: number;
}
