import { Vector2, Vector3 } from 'three';
import type { Inputs } from '../state/optics';
import type { View } from '../state/layouts';
import { CX, GY } from './levels/mesh';
import { compose, type Moment } from './shot';
import { Stage } from './stage';
import type { Shot } from './types';

export type { Shot } from './types';
export type Now = Omit<Moment, 'pointer' | 'turn'> & {
  readonly pointer: readonly [number, number];
  readonly turn: readonly [number, number];
};
interface Point {
  readonly x: number;
  readonly y: number;
}

/** The only door between the page and WebGL. The page never touches Three.js itself. */
export class Scene {
  private readonly stage: Stage;
  private view: View;
  private warm: Promise<void> | null = null;
  private readonly small: boolean;

  /** `base` is where the site lives, as a full address: the page may change its own while we load. */
  constructor(context: WebGL2RenderingContext, view: View, inputs: Inputs, base: string) {
    this.small = view.phone || matchMedia('(pointer: coarse)').matches;
    this.stage = new Stage(
      context,
      this.small
        ? { pixelRatio: 2.5, page: 2e6, pixels: 1.01e6, samples: 2, taps: 18 }
        : { pixelRatio: 2, page: 4.2e6, pixels: 2.1e6, samples: 2, taps: 32 },
      inputs,
      !this.small,
      base,
    );
    this.view = view;
    this.stage.engine.resize(view.width, view.tall);
  }

  resize(view: View): void {
    this.view = view;
    this.stage.engine.resize(view.width, view.tall);
  }

  setInputs(inputs: Inputs, free: boolean): void {
    this.stage.setInputs(inputs, free);
  }

  /** The kit is on the card, so the way out can start without dropping a frame. */
  get landing(): boolean {
    return this.stage.engine.bench !== null;
  }

  loadBench(): Promise<void> {
    return this.stage.loadBench();
  }

  /** Get scale `i` ready to appear. Resolves once a first draw of it can no longer drop a frame. */
  async prepare(i: number): Promise<void> {
    this.warm ??= this.stage.engine.warm();
    await Promise.all([this.warm, this.stage.prepare(i)]);
  }

  finished(): Promise<void> {
    return this.stage.engine.finished();
  }

  /** Share of the full resolution a moving frame may use, 0.6 to 1. */
  set effort(value: number) {
    this.stage.engine.effort = value;
  }

  draw(now: Now, passes: number): Shot {
    const shot = compose(
      this.view,
      {
        ...now,
        pointer: new Vector2(...now.pointer),
        turn: new Vector2(...now.turn),
      },
      this.stage.cut,
    );
    this.stage.light.beam.set(...now.beam);
    this.stage.render(shot, passes);
    return shot;
  }

  private at(shot: Shot, x: number, y: number, z = 0): Point {
    return this.stage.engine.project(new Vector3(x, y, z), shot.pose, shot.eye, shot.frame.z);
  }

  /** Screen positions of the laser, the mesh and the detectors on the chip. */
  tags(shot: Shot): Point[] {
    return [
      this.at(shot, -11.9e-3, 0.85e-3, 2e-4),
      this.at(shot, 0, 1.9e-3),
      this.at(shot, 10.4e-3, 8.1e-3),
    ];
  }

  /** The two edges of the sawn strip that get measured: along the foot of its face, and up its far side. */
  dims(shot: Shot): readonly [Point, Point, Point, Point] {
    const { x, y } = this.stage.cut;
    const at = (side: number, up: number): Point => this.at(shot, x, y + side * 1e-9, up * 1e-9);
    return [at(-225, -48), at(225, -48), at(273, 0), at(273, 220)];
  }

  /** Screen positions of the four rails where light enters and leaves the block. */
  rails(shot: Shot): { enter: Point[]; leave: Point[] } {
    const rail = (x: number) =>
      [0, 1, 2, 3].map((i) => this.at(shot, x * 1e-4, (1.5 - i) * GY * 1e-4));
    return { enter: rail(-2 * CX), leave: rail(2 * CX) };
  }

  /** Where the four rails cross a horizontal line on the screen, past the block (1) or before it (-1). */
  crossing(shot: Shot, y: number, side: 1 | -1): Point[] {
    return [0, 1, 2, 3].map((i) => {
      const point = (x: number): Point =>
        this.at(shot, side * (2 * CX + x) * 1e-4, (1.5 - i) * GY * 1e-4);
      let near = 0;
      let far = 9;
      for (let n = 0; n < 12; n++) {
        const mid = (near + far) / 2;
        if ((point(mid).y - y) * side > 0) near = mid;
        else far = mid;
      }
      return point(near);
    });
  }

  dispose(): void {
    this.stage.dispose();
  }
}
