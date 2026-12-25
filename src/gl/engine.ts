import {
  CustomBlending,
  HalfFloatType,
  OneFactor,
  OneMinusSrcAlphaFactor,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  RawShaderMaterial,
  GLSL3,
  Scene,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { BENCH_FRAGMENT, COMPOSITE_FRAGMENT, COMPOSITE_VERTEX, FOCUS_FRAGMENT } from './composite';
import { smooth } from '../motion/curves';
import type { KitLevel } from './levels/kit';
import type { EyeLayout, Lens, Level, Pose, Shot } from './types';

/** Half the eyepiece over the distance to the target: a 28 degree lens. */
const TAN = 0.25;

/** From this speed on the streaks are drawn small, in the focus pass, and hide that the scene is too. */
const STREAKS = 0.08;

/** A lens setting that packs alpha to 1 everywhere, for the kit drawn straight onto the page. */
const OPAQUE: Lens = { focus: -1e4, aperture: 1 };

export interface Quality {
  /** Most device pixels per CSS pixel, and most in all, for the canvas on the page. */
  readonly pixelRatio: number;
  readonly page: number;
  /** Most pixels in the shared render target. Each one costs 44 bytes of video memory at two samples. */
  readonly pixels: number;
  readonly samples: number;
  readonly taps: number;
}

/** Where the samples of a still frame sit inside a pixel: a turned grid, so no edge angle is missed. */
const JITTER = [
  [-0.125, -0.375],
  [0.375, -0.125],
  [0.125, 0.375],
  [-0.375, 0.125],
] as const;

export class Engine {
  readonly renderer: WebGLRenderer;
  readonly levels: Level[] = [];
  bench: KitLevel | null = null;
  private readonly eyeTarget: WebGLRenderTarget;
  private readonly camera = new PerspectiveCamera();
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly softTarget: WebGLRenderTarget;
  private readonly focus: RawShaderMaterial;
  private readonly composite: RawShaderMaterial;
  private readonly onPage: RawShaderMaterial;
  private readonly screen = new Scene();
  private readonly quad: Mesh<PlaneGeometry, RawShaderMaterial>;
  /** The canvas and the shared target, both in their own pixels. */
  private readonly page = new Vector2(1, 1);
  private readonly size = new Vector2(1, 1);
  /** The part of the target in use for this draw, from its corner. */
  private readonly fit = new Vector2(1, 1);
  private readonly css = new Vector2(1, 1);
  private ratio = 1;
  /** Share of the full resolution spent on a moving frame. A still frame always gets all of it. */
  effort = 1;
  private readonly scratch = new Vector3();
  private readonly up = new Vector3();
  private readonly rect = new Vector4();

  constructor(
    context: WebGL2RenderingContext,
    private readonly quality: Quality,
  ) {
    this.renderer = new WebGLRenderer({
      canvas: context.canvas,
      context,
      alpha: true,
    });
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 0);
    const options = {
      type: HalfFloatType,
      samples: quality.samples,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: false,
    };
    this.eyeTarget = new WebGLRenderTarget(4, 4, options);
    this.softTarget = new WebGLRenderTarget(4, 4, { ...options, samples: 0, depthBuffer: false });
    this.focus = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: COMPOSITE_VERTEX,
      fragmentShader: FOCUS_FRAGMENT,
      defines: { TAPS: quality.taps },
      depthTest: false,
      uniforms: {
        uEye: { value: this.eyeTarget.texture },
        uSize: { value: this.size },
        uFit: { value: this.fit },
        uTurn: { value: 0 },
        uBlur: { value: 20 },
        uRush: { value: 0 },
        uAxis: { value: new Vector2() },
      },
    });
    this.composite = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: COMPOSITE_VERTEX,
      fragmentShader: COMPOSITE_FRAGMENT,
      blending: CustomBlending,
      blendSrc: OneFactor,
      depthTest: false,
      uniforms: {
        uSoft: { value: this.softTarget.texture },
        uSize: { value: this.size },
        uFit: { value: this.fit },
        uPage: { value: this.page },
        uMap: { value: new Vector4() },
        uCircle: { value: new Vector4() },
        uLamp: { value: new Vector2() },
        uOpen: { value: 0 },
        uBlur: { value: 20 },
        uBarrel: { value: 1 },
        uSpin: { value: 0 },
        uExpose: { value: 1 },
        uFlash: { value: 0 },
        uShare: { value: 1 },
        uTurnOf: { value: new Vector2(0, 1) },
        uRush: { value: 0 },
        uNoise: { value: 0 },
        uScan: { value: 0 },
        uCell: { value: 1 },
        uAxis: { value: new Vector2() },
      },
    });
    this.onPage = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: COMPOSITE_VERTEX,
      fragmentShader: BENCH_FRAGMENT,
      blending: CustomBlending,
      blendSrc: OneFactor,
      depthTest: false,
      uniforms: {
        uEye: { value: this.eyeTarget.texture },
        uSize: { value: this.size },
        uMap: { value: new Vector4() },
        uShare: { value: 0 },
        uTurnOf: { value: new Vector2(0, 1) },
      },
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.composite);
    this.quad.frustumCulled = false;
    this.screen.add(this.quad);
  }

  /**
   * Builds one level's shaders in the driver's own threads, then draws it once into a corner of the target,
   * so its buffers and textures are on the card before the visitor gets there.
   */
  async prepare(level: Level): Promise<void> {
    const { renderer, eyeTarget } = this;
    renderer.setRenderTarget(eyeTarget);
    const built = renderer.compileAsync(level.scene, this.camera);
    renderer.setRenderTarget(null);
    await built;
    if (this.gone) return;
    eyeTarget.viewport.set(0, 0, 4, 4);
    eyeTarget.scissor.set(0, 0, 4, 4);
    eyeTarget.scissorTest = true;
    renderer.setRenderTarget(eyeTarget);
    renderer.render(level.scene, this.camera);
    renderer.setRenderTarget(null);
  }

  /** The passes after the scene are shaders too. Built here, beside the page, and not inside the first frame. */
  async warm(): Promise<void> {
    const { renderer, quad, screen, flat } = this;
    const passes = [this.focus, this.composite, this.onPage].map((material) => {
      quad.material = material;
      renderer.setRenderTarget(material === this.focus ? this.softTarget : null);
      return renderer.compileAsync(screen, flat);
    });
    renderer.setRenderTarget(null);
    await Promise.all(passes);
  }

  /** Resolves when the card has drawn what it was given. The page is not held up meanwhile. */
  async finished(): Promise<void> {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const start = performance.now();
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!fence) return;
    while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
      if (performance.now() - start > 3000) break;
      await new Promise((r) => setTimeout(r, 2));
    }
    gl.deleteSync(fence);
    // some browsers signal at once; a pixel asked back cannot come before the picture is drawn
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  resize(width: number, height: number): void {
    const area = width * height;
    const { pixelRatio, page, pixels } = this.quality;
    this.css.set(width, height);
    this.ratio = Math.min(window.devicePixelRatio || 1, pixelRatio, Math.sqrt(page / area));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.floor(width * this.ratio), Math.floor(height * this.ratio), false);
    this.renderer.getDrawingBufferSize(this.page);
    const inner = Math.min(this.ratio, Math.sqrt(pixels / area));
    this.size.set(Math.floor(width * inner), Math.floor(height * inner));
    this.eyeTarget.setSize(this.size.x, this.size.y);
    this.softTarget.setSize(this.size.x, this.size.y);
  }

  /** Point the shared camera. Every level looks along the same ray, so nested scenes line up exactly. */
  private aim(
    level: Level,
    pose: Pose,
    eye: EyeLayout,
    z: number,
    lens: Lens,
    /** Pixels per CSS pixel for this draw, and the part of the page it covers, in those pixels. */
    ratio: number,
    area: Vector4,
  ): void {
    const distance = (2 * 10 ** z) / TAN / level.unit;
    const { azimuth: a, elevation: e } = pose;
    const camera = this.camera;
    const target = this.scratch.copy(pose.target).sub(level.origin).divideScalar(level.unit);
    camera.position
      .set(Math.cos(e) * Math.sin(a), -Math.cos(e) * Math.cos(a), Math.sin(e))
      .multiplyScalar(distance)
      .add(target);
    this.up.set(-Math.sin(e) * Math.sin(a), Math.sin(e) * Math.cos(a), Math.cos(e));
    camera.up.copy(this.up);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const near = distance * 0.04;
    const far = distance * 40;
    const k = (TAN * near) / (eye.sr * ratio);
    const cx = eye.sx * ratio;
    const cy = (this.css.y - eye.sy) * ratio;
    camera.projectionMatrix.makePerspective(
      (area.x - cx) * k,
      (area.x + area.z - cx) * k,
      (area.y + area.w - cy) * k,
      (area.y - cy) * k,
      near,
      far,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    level.shared.uLens.value.set(distance, lens.focus, lens.aperture);
    level.shared.uPixel.value = (distance * TAN) / (eye.sr * ratio);
  }

  /** Where a point (metres from the die centre) lands on the page, CSS pixels. */
  project(point: Vector3, pose: Pose, eye: EyeLayout, z: number): { x: number; y: number } {
    const distance = (2 * 10 ** z) / TAN;
    const { azimuth: a, elevation: e } = pose;
    const p = point.clone().sub(pose.target);
    const right = p.x * Math.cos(a) + p.y * Math.sin(a);
    const up =
      -p.x * Math.sin(e) * Math.sin(a) + p.y * Math.sin(e) * Math.cos(a) + p.z * Math.cos(e);
    const toward =
      p.x * Math.cos(e) * Math.sin(a) - p.y * Math.cos(e) * Math.cos(a) + p.z * Math.sin(e);
    const s = eye.sr / TAN / (distance - toward);
    return {
      x: eye.sx + right * s,
      y: eye.sy - up * s,
    };
  }

  private static lamp(level: Level, lamp: Vector2): void {
    level.shared.uLamp.value.set(-0.5 + lamp.x, 0.5 + lamp.y, 0.72).normalize();
  }

  /**
   * `passes` is how many slightly shifted pictures go into one frame: one while things move,
   * more once they rest, when there is time to draw every edge properly.
   */
  render(shot: Shot, passes: number): void {
    const { renderer } = this;
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, this.page.x, this.page.y);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    const bench = this.bench;
    const both = bench !== null && shot.bench !== null && shot.barrel > 0;
    if (bench && shot.bench && shot.bench.fade > 0) {
      this.drawBench(bench, shot, shot.bench, both ? 1 : passes);
    }
    // a second layer cannot be added up in place, so it is drawn once
    if (shot.barrel > 0) this.drawEye(shot, both ? 1 : passes);
  }

  /**
   * The kit on the page, in tiles, because the canvas is larger than the target. Moving or resting,
   * its density is the same: only the number of samples per edge grows, so nothing pops when it stops.
   */
  private drawBench(
    bench: KitLevel,
    shot: Shot,
    { pose, eye, z, lit, fade }: NonNullable<Shot['bench']>,
    passes: number,
  ): void {
    const { size, page, css, onPage } = this;
    const ratio = this.ratio * (passes > 1 ? 1 : this.effort);
    const [wide, high] = [css.x * ratio, css.y * ratio];
    bench.shared.uFade.value = 1;
    bench.shared.uTime.value = shot.frame.time;
    Engine.lamp(bench, shot.lamp);
    bench.onPage(true);
    bench.lightUp(lit);
    const map = onPage.uniforms['uMap'];
    const share = onPage.uniforms['uShare'];
    if (share) share.value = fade / passes;
    onPage.blendDst = passes > 1 ? OneFactor : OneMinusSrcAlphaFactor;
    const area = this.rect;
    for (let y = 0; y < high; y += size.y) {
      for (let x = 0; x < wide; x += size.x) {
        const [w, h] = [Math.min(size.x, wide - x), Math.min(size.y, high - y)];
        for (let i = 0; i < passes; i++) {
          const [jx, jy] = passes > 1 ? (JITTER[i] ?? [0, 0]) : [0, 0];
          this.open(w, h, 0x000000, 0);
          this.aim(bench, pose, eye, z, OPAQUE, ratio, area.set(x + jx, y + jy, w, h));
          this.renderer.render(bench.scene, this.camera);
          // canvas pixels to target pixels
          const k = ratio / this.ratio;
          map?.value.set(k, k, -x, -y);
          onPage.uniforms['uTurnOf']?.value.set(i / passes, 1 / passes);
          this.paint(onPage, null, x / k, y / k, Math.min(page.x, w / k), Math.min(page.y, h / k));
        }
      }
    }
    bench.onPage(false);
  }

  private drawEye(shot: Shot, passes: number): void {
    const { css, size, page, composite } = this;
    const { eye, frame } = shot;
    const soft = Math.min(26, Math.max(9, eye.sr * 0.045));
    const reach = eye.r + eye.open * Math.hypot(css.x, css.y) + soft;
    const x0 = Math.max(0, eye.x - reach);
    const x1 = Math.min(css.x, eye.x + reach);
    const y0 = Math.max(0, css.y - eye.y - reach);
    const y1 = Math.min(css.y, css.y - eye.y + reach);
    // a small eyepiece gets the whole target to itself, so it is sharper than the full screen
    const [w, h] = [Math.max(1, x1 - x0), Math.max(1, y1 - y0)];
    const full = Math.min(this.ratio, size.x / w, size.y / h);
    const flying = shot.rush > STREAKS;
    const hidden = 1 - 0.3 * smooth(STREAKS, STREAKS * 2, shot.rush);
    const ratio = passes > 1 ? full : full * this.effort * hidden;
    const blur = soft * ratio;
    const area = this.rect;
    const u = composite.uniforms;
    const set = (name: string, value: number, of = u): void => {
      const uniform = of[name];
      if (uniform) uniform.value = value;
    };
    set('uBlur', blur, this.focus.uniforms);
    set('uBlur', blur);
    set('uOpen', eye.open);
    set('uBarrel', shot.barrel);
    set('uSpin', shot.spin);
    set('uExpose', shot.exposure);
    set('uFlash', shot.flash);
    set('uShare', 1 / passes);
    set('uRush', flying ? 0 : shot.rush);
    set('uNoise', shot.noise);
    set('uScan', shot.scan);
    set('uCell', Math.max(1, Math.round(this.ratio)));
    set('uRush', flying ? shot.rush : 0, this.focus.uniforms);
    this.focus.uniforms['uAxis']?.value.set((eye.sx - x0) * ratio, (css.y - eye.sy - y0) * ratio);
    u['uAxis']?.value.set(eye.sx * this.ratio, (css.y - eye.sy) * this.ratio);
    u['uLamp']?.value.copy(shot.lamp);
    u['uCircle']?.value.set(
      eye.x * this.ratio,
      (css.y - eye.y) * this.ratio,
      eye.r * this.ratio,
      0,
    );
    composite.blendDst = passes > 1 ? OneFactor : OneMinusSrcAlphaFactor;
    for (let i = 0; i < passes; i++) {
      const [jx, jy] = passes > 1 ? (JITTER[i] ?? [0, 0]) : [0, 0];
      this.open(w * ratio, h * ratio, 0x0a0703, 1);
      area.set(x0 * ratio + jx, y0 * ratio + jy, this.fit.x, this.fit.y);
      for (const level of this.levels) {
        const fade = level.fade(frame);
        if (fade <= 0.002) continue;
        level.shared.uFade.value = fade;
        level.shared.uTime.value = frame.time;
        level.shared.uDim.value = shot.dim;
        Engine.lamp(level, shot.lamp);
        level.update?.(frame);
        this.aim(level, shot.pose, eye, frame.z, shot.lens, ratio, area);
        this.renderer.clearDepth();
        this.renderer.render(level.scene, this.camera);
      }
      set('uTurn', i / passes, this.focus.uniforms);
      this.softTarget.viewport.set(0, 0, this.fit.x, this.fit.y);
      this.paint(this.focus, this.softTarget);
      const k = ratio / this.ratio;
      // stretched pictures are put back by their shift and add detail; one-to-one they simply average
      const back = k < 0.98 ? 1 : 0;
      u['uMap']?.value.set(k, k, jx * (1 - back) - area.x, jy * (1 - back) - area.y);
      u['uTurnOf']?.value.set(i / passes, 1 / passes);
      this.paint(composite, null, 0, 0, page.x, page.y);
    }
  }

  /** Clears the corner of the shared target this draw will use. */
  private open(width: number, height: number, colour: number, alpha: number): void {
    const { eyeTarget, renderer, size, fit } = this;
    fit.set(
      Math.max(1, Math.min(size.x, Math.ceil(width))),
      Math.max(1, Math.min(size.y, Math.ceil(height))),
    );
    eyeTarget.viewport.set(0, 0, fit.x, fit.y);
    eyeTarget.scissor.set(0, 0, fit.x, fit.y);
    eyeTarget.scissorTest = true;
    renderer.setRenderTarget(eyeTarget);
    renderer.setClearColor(colour, alpha);
    renderer.clear();
  }

  /** One full-screen pass. */
  private paint(
    material: RawShaderMaterial,
    target: WebGLRenderTarget | null,
    x = 0,
    y = 0,
    width = 0,
    height = 0,
  ): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    if (!target) this.renderer.setViewport(x, y, width, height);
    this.renderer.render(this.screen, this.flat);
  }

  private gone = false;

  dispose(): void {
    this.gone = true;
    this.eyeTarget.dispose();
    this.softTarget.dispose();
    this.focus.dispose();
    this.composite.dispose();
    this.onPage.dispose();
    this.quad.geometry.dispose();
    this.renderer.dispose();
  }
}
