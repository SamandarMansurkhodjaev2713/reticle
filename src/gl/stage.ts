import type { Vector3 } from 'three';
import type { Inputs, Trace } from '../state/optics';
import { Engine, type Quality } from './engine';
import { chip } from './levels/chip';
import { crystal } from './levels/crystal';
import { guide } from './levels/guide';
import { kit, type KitLevel } from './levels/kit';
import { mesh, type MeshLevel } from './levels/mesh';
import { wafer } from './levels/wafer';
import { LightField } from './light';
import type { Shot } from './types';

/** Everything seen through the eyepiece, coarse to fine, so each scale is drawn over the one it grew from. */
export class Stage {
  readonly engine: Engine;
  readonly light: LightField;
  private readonly mesh: MeshLevel;
  private bench: KitLevel | null = null;

  constructor(context: WebGL2RenderingContext, quality: Quality, inputs: Inputs, rich: boolean) {
    this.engine = new Engine(context, quality);
    this.light = new LightField(inputs);
    this.mesh = mesh(this.light, this.engine.room, rich);
    this.engine.levels.push(
      wafer(),
      chip(this.light, this.engine.room),
      this.mesh,
      guide(this.light, this.mesh.cut),
      crystal(this.mesh.cut, rich),
    );
    this.mesh.follow(this.light.brightest());
  }

  get cut(): Vector3 {
    return this.mesh.cut;
  }

  /** `free` is false while the camera is already diving along a rail: the target must not jump. */
  setInputs(inputs: Inputs, free: boolean): Trace {
    const trace = this.light.set(inputs);
    if (free) this.mesh.follow(this.light.brightest());
    return trace;
  }

  async loadBench(base: string, detail: number): Promise<void> {
    if (this.bench) return;
    const bench = await kit(this.engine.room, base, detail);
    this.bench = bench;
    await this.engine.prepare(bench);
    this.engine.levels.unshift(bench);
    this.engine.bench = bench;
  }

  render(shot: Shot, passes: number): void {
    this.engine.render(shot, passes);
  }

  dispose(): void {
    this.light.dispose();
    for (const { scene } of this.engine.levels) {
      scene.traverse((o) => {
        if ('geometry' in o) (o.geometry as { dispose(): void }).dispose();
        if ('material' in o) (o.material as { dispose(): void }).dispose();
      });
    }
    this.engine.dispose();
  }
}
