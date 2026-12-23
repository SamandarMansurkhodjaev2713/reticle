import { type Texture, Vector3 } from 'three';
import type { Inputs, Trace } from '../state/optics';
import { Engine, type Quality } from './engine';
import { chip } from './levels/chip';
import { atoms, crystal } from './levels/crystal';
import { guide } from './levels/guide';
import { kit, type KitLevel } from './levels/kit';
import { cutOn, mesh } from './levels/mesh';
import { wafer } from './levels/wafer';
import { LightField } from './light';
import { print } from './prints';
import type { Shot } from './types';

/** Everything seen through the eyepiece, coarse to fine, so each scale is drawn over the one it grew from. */
export class Stage {
  readonly engine: Engine;
  readonly light: LightField;
  /** One drawing of the die for the wafer, the chip and the kit. */
  private readonly die: Promise<Texture>;
  /** Where the die is sawn: on the rail that carries the most light. */
  readonly cut = new Vector3();
  private readonly ready = new Set<number>();
  private bench: KitLevel | null = null;

  constructor(
    context: WebGL2RenderingContext,
    quality: Quality,
    inputs: Inputs,
    private readonly rich: boolean,
    private readonly base: string,
  ) {
    this.engine = new Engine(context, quality);
    this.light = new LightField(inputs);
    this.die = print(`${base}models/die${rich ? '' : '-small'}.webp`, {
      width: rich ? 1664 : 1040,
      height: rich ? 1280 : 800,
      channels: 2,
      mips: true,
    });
    cutOn(this.light.brightest(), this.cut);
  }

  /**
   * Builds scale `i` and puts it on the card. A scale is drawn only once this is done, so arriving
   * there costs no frame. Coarse scales stay before fine ones, whatever order they were asked for.
   */
  async prepare(i: number): Promise<void> {
    if (this.ready.has(i)) return;
    this.ready.add(i);
    const { engine, light, cut, rich, die } = this;
    const level = await [
      async () => wafer(await die),
      async () => chip(light, await die),
      () => mesh(light, cut, rich),
      () => guide(light, cut),
      async () => crystal(cut, await atoms(rich)),
    ][i]?.();
    if (!level) return;
    await engine.prepare(level);
    engine.levels.push(level);
    engine.levels.sort((a, b) => b.unit - a.unit);
  }

  /** `free` is false while the camera is already diving along a rail: the target must not jump. */
  setInputs(inputs: Inputs, free: boolean): Trace {
    const trace = this.light.set(inputs);
    if (free) cutOn(this.light.brightest(), this.cut);
    return trace;
  }

  async loadBench(): Promise<void> {
    if (this.bench) return;
    const bench = await kit(this.base, this.rich, await this.die);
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
    this.die.then(
      (texture) => texture.dispose(),
      () => undefined,
    );
    for (const { scene } of this.engine.levels) {
      scene.traverse((o) => {
        if ('geometry' in o) (o.geometry as { dispose(): void }).dispose();
        if ('material' in o) (o.material as { dispose(): void }).dispose();
      });
    }
    this.engine.dispose();
  }
}
