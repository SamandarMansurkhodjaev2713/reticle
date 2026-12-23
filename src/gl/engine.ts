import {
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  RawShaderMaterial,
  GLSL3,
  BackSide,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { ROOM } from './glsl';
import { BENCH_FRAGMENT, COMPOSITE_FRAGMENT, COMPOSITE_VERTEX, FOCUS_FRAGMENT } from './composite';
import type { KitLevel } from './levels/kit';
import type { EyeLayout, Lens, Level, Pose, Shot } from './types';

/** Half the eyepiece over the distance to the target: a 28 degree lens. */
const TAN = 0.25;

/** A lens setting that packs alpha to 1 everywhere, for the kit drawn straight onto the page. */
const OPAQUE: Lens = { focus: -1e4, aperture: 1 };

export interface Quality {
  readonly pixelRatio: number;
  /** Most pixels a render target may hold. Each one costs 44 bytes of video memory at two samples. */
  readonly pixels: number;
  readonly samples: number;
  readonly taps: number;
}

export class Engine {
  readonly renderer: WebGLRenderer;
  readonly room: Texture;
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
  private readonly size = new Vector2(1, 1);
  private ratio = 1;
  private readonly scratch = new Vector3();
  private readonly up = new Vector3();
  private readonly rect = new Vector4();

  constructor(
    context: WebGL2RenderingContext,
    private quality: Quality,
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
        uBlur: { value: 20 },
      },
    });
    this.composite = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: COMPOSITE_VERTEX,
      fragmentShader: COMPOSITE_FRAGMENT,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      uniforms: {
        uSoft: { value: this.softTarget.texture },
        uSize: { value: this.size },
        uCircle: { value: new Vector4() },
        uOpen: { value: 0 },
        uBlur: { value: 20 },
        uBarrel: { value: 1 },
      },
    });
    this.onPage = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: COMPOSITE_VERTEX,
      fragmentShader: BENCH_FRAGMENT,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      uniforms: {
        uEye: { value: this.eyeTarget.texture },
        uSize: { value: this.size },
        uBenchFade: { value: 0 },
      },
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.composite);
    this.quad.frustumCulled = false;
    this.screen.add(this.quad);
    this.room = this.bakeRoom();
  }

  /** Build the shaders for scales the visitor has not reached yet, so arriving there drops no frames. */
  async warm(): Promise<void> {
    this.renderer.setRenderTarget(this.eyeTarget);
    const jobs = this.levels.map((l) => this.renderer.compileAsync(l.scene, this.camera));
    this.renderer.setRenderTarget(null);
    await Promise.all(jobs);
  }

  private bakeRoom(): Texture {
    const scene = new Scene();
    const walls = new Mesh(
      new SphereGeometry(5, 48, 24),
      new ShaderMaterial({
        side: BackSide,
        uniforms: { uLamp: { value: new Vector3(-0.55, 0.55, 0.62).normalize() } },
        vertexShader:
          'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: `${ROOM} varying vec3 d; void main(){ gl_FragColor=vec4(room(normalize(d),0.08),1.0); }`,
      }),
    );
    scene.add(walls);
    const generator = new PMREMGenerator(this.renderer);
    const target = generator.fromScene(scene, 0, 0.1, 20);
    generator.dispose();
    walls.geometry.dispose();
    walls.material.dispose();
    return target.texture;
  }

  resize(width: number, height: number): void {
    this.ratio = Math.min(
      window.devicePixelRatio || 1,
      this.quality.pixelRatio,
      Math.sqrt(this.quality.pixels / (width * height)),
    );
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height, false);
    this.renderer.getDrawingBufferSize(this.size);
    this.eyeTarget.setSize(this.size.x, this.size.y);
    this.softTarget.setSize(this.size.x, this.size.y);
  }

  /** Called when frames get expensive. Resolution goes first, then the number of blur samples. */
  lower(): boolean {
    if (this.quality.pixelRatio <= 0.8) return false;
    this.quality = {
      ...this.quality,
      pixelRatio: Math.max(0.8, Math.min(this.ratio, this.quality.pixelRatio) * 0.8),
      taps: Math.max(18, Math.round(this.quality.taps * 0.75)),
    };
    this.focus.defines['TAPS'] = this.quality.taps;
    this.focus.needsUpdate = true;
    return true;
  }

  /** Point the shared camera. Every level looks along the same ray, so nested scenes line up exactly. */
  private aim(
    level: Level,
    pose: Pose,
    eye: EyeLayout,
    z: number,
    lens: Lens,
    area: Vector4,
  ): void {
    const distance = (2 * 10 ** z) / TAN / level.unit;
    const { azimuth: a, elevation: e, roll } = pose;
    const camera = this.camera;
    const target = this.scratch.copy(pose.target).sub(level.origin).divideScalar(level.unit);
    camera.position
      .set(Math.cos(e) * Math.sin(a), -Math.cos(e) * Math.cos(a), Math.sin(e))
      .multiplyScalar(distance)
      .add(target);
    this.up.set(-Math.sin(e) * Math.sin(a), Math.sin(e) * Math.cos(a), Math.cos(e));
    camera.up.copy(this.up);
    camera.lookAt(target);
    camera.rotateZ(roll);
    camera.updateMatrixWorld();
    const near = distance * 0.04;
    const far = distance * 40;
    const k = (TAN * near) / (eye.sr * this.ratio);
    const cx = eye.sx * this.ratio;
    const cy = this.size.y - eye.sy * this.ratio;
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
    level.shared.uPixel.value = (distance * TAN) / (eye.sr * this.ratio);
  }

  /** Where a point (metres from the die centre) lands on the page, CSS pixels. */
  project(point: Vector3, pose: Pose, eye: EyeLayout, z: number): { x: number; y: number } {
    const distance = (2 * 10 ** z) / TAN;
    const { azimuth: a, elevation: e, roll } = pose;
    const p = point.clone().sub(pose.target);
    const right = p.x * Math.cos(a) + p.y * Math.sin(a);
    const up =
      -p.x * Math.sin(e) * Math.sin(a) + p.y * Math.sin(e) * Math.cos(a) + p.z * Math.cos(e);
    const toward =
      p.x * Math.cos(e) * Math.sin(a) - p.y * Math.cos(e) * Math.cos(a) + p.z * Math.sin(e);
    const s = eye.sr / TAN / (distance - toward);
    return {
      x: eye.sx + (right * Math.cos(roll) + up * Math.sin(roll)) * s,
      y: eye.sy - (up * Math.cos(roll) - right * Math.sin(roll)) * s,
    };
  }

  private static lamp(level: Level, lamp: Vector2): void {
    level.shared.uLamp.value.set(-0.5 + lamp.x, 0.5 + lamp.y, 0.72).normalize();
  }

  render(shot: Shot): void {
    const { renderer, size } = this;
    const { eye, frame } = shot;
    const u = this.composite.uniforms;
    const blur = Math.min(26, Math.max(9, eye.sr * 0.045)) * this.ratio;

    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();

    const bench = this.bench;
    if (bench && shot.bench && shot.bench.fade > 0) {
      this.eyeTarget.viewport.set(0, 0, size.x, size.y);
      this.eyeTarget.scissorTest = false;
      renderer.setRenderTarget(this.eyeTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      bench.shared.uFade.value = 1;
      bench.shared.uTime.value = frame.time;
      Engine.lamp(bench, shot.lamp);
      bench.onPage(true);
      bench.lightUp(shot.bench.lit);
      const area = this.rect.set(0, 0, size.x, size.y);
      this.aim(bench, shot.bench.pose, shot.bench.eye, shot.bench.z, OPAQUE, area);
      renderer.render(bench.scene, this.camera);
      bench.onPage(false);
      const fade = this.onPage.uniforms['uBenchFade'];
      if (fade) fade.value = shot.bench.fade;
      this.paint(this.onPage, null);
    }
    if (bench && !frame.returning) bench.release();

    if (shot.barrel <= 0) return;
    const half = Math.hypot(size.x, size.y);
    const reach = eye.r * this.ratio + eye.open * half + blur;
    const cx = eye.x * this.ratio;
    const cy = size.y - eye.y * this.ratio;
    const x0 = Math.max(0, Math.floor(cx - reach));
    const y0 = Math.max(0, Math.floor(cy - reach));
    const x1 = Math.min(size.x, Math.ceil(cx + reach));
    const y1 = Math.min(size.y, Math.ceil(cy + reach));
    const area = this.rect.set(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
    this.eyeTarget.viewport.copy(area);
    this.eyeTarget.scissor.copy(area);
    this.eyeTarget.scissorTest = true;
    renderer.setRenderTarget(this.eyeTarget);
    renderer.setClearColor(0x0a0703, 1);
    renderer.clear();
    for (const level of this.levels) {
      const fade = level.fade(frame);
      if (fade <= 0.002) continue;
      level.shared.uFade.value = fade;
      level.shared.uTime.value = frame.time;
      Engine.lamp(level, shot.lamp);
      level.update?.(frame);
      this.aim(level, shot.pose, eye, frame.z, shot.lens, area);
      renderer.clearDepth();
      renderer.render(level.scene, this.camera);
    }
    this.softTarget.viewport.copy(area);
    this.softTarget.scissor.copy(area);
    this.softTarget.scissorTest = true;
    const blurring = this.focus.uniforms['uBlur'];
    if (blurring) blurring.value = blur;
    this.paint(this.focus, this.softTarget);

    u['uCircle']?.value.set(eye.x * this.ratio, size.y - eye.y * this.ratio, eye.r * this.ratio, 0);
    const set = (name: string, value: number): void => {
      const uniform = u[name];
      if (uniform) uniform.value = value;
    };
    set('uOpen', eye.open);
    set('uBlur', blur);
    set('uBarrel', shot.barrel);
    this.paint(this.composite, null);
  }

  /** One full-screen pass. */
  private paint(material: RawShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.screen, this.flat);
  }

  dispose(): void {
    this.eyeTarget.dispose();
    this.softTarget.dispose();
    this.focus.dispose();
    this.composite.dispose();
    this.onPage.dispose();
    this.quad.geometry.dispose();
    this.room.dispose();
    this.renderer.dispose();
  }
}
