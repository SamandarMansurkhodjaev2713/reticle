import { gsap } from 'gsap';
import type { Scene, Shot } from '../gl/scene';
import { approach, clamp, mix, smooth } from '../motion/curves';
import { DECADE, sup } from '../pages/ring';
import { inputs } from '../state/inputs';
import {
  type Band,
  journeyAt,
  journeyForScale,
  LAST,
  restAt,
  scaleAt,
  scrollAt,
  STATIONS,
} from '../state/journey';
import { INDEX, layouts, type View, viewNow } from '../state/layouts';
import { visit } from '../state/store';
import { $, $$, calm, onLanguage, russian } from './dom';
import { PROGRESS } from './form';
import { menu } from './menu';
import { sound } from './sound';

const UNITS = [
  [1, 'm', 'м'],
  [1e-3, 'mm', 'мм'],
  [1e-6, 'µm', 'мкм'],
  [1e-9, 'nm', 'нм'],
] as const;
/** Milliseconds between frames that mean the picture costs too much, and how long to watch before acting. */
const SLOW = 19.5;
const WATCH = 2000;
/** Pictures added up in one frame: moving, resting while light still travels, and fully at rest. */
const [MOVING, ALIVE, STILL] = [1, 2, 4];
/** The intro starts this many powers of ten closer, over one die. */
const CLOSE = -0.6;

/**
 * How long before and after its station, in journey positions, each text has its place to itself.
 * Read off the path of the barrel: before that it is still on its way there, after that it leaves.
 */
const WINDOWS = [
  [0, 0.17],
  [0.34, 0.17],
  [0.12, 0.09],
  [0.27, 0.13],
  [0.3, 0.06],
  [0.2, 0],
] as const;
/** Lines said between two scales: from and to. Upright, the first barrel clears its line for longer. */
const PASSES = [
  [0.24, 0.38, 0.48],
  [1.22, 1.5, 1.5],
  [2.44, 2.7, 2.7],
  [3.24, 3.64, 3.64],
  [4.26, 4.66, 4.66],
] as const;
/** Closer than this a text that is already shown stays, so the edge of a window never flickers. */
const SLACK = 0.03;
/** Seconds a line of text takes to come into focus, and to leave. Time, not scroll: it never hangs half way. */
const [ARRIVE, LEAVE] = [0.24, 0.14];

/** Share of a screen the camera takes to come round to the form. Upright, the form scrolls in as usual. */
const APPROACH = 0.6;

/** Sizes the overlay needs. Read together when something changed, never inside a frame. */
interface Sizes {
  readonly tags: readonly { w: number; h: number }[];
  /** Bottom of the table, middles of its columns, top of what stands under the block. */
  readonly table: number;
  readonly columns: readonly number[];
  readonly floor: number;
}

interface Eye {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** The dive: reads the scroll, moves the eyepiece, focuses the words. One frame loop, asleep when nothing moves. */
export class Home {
  private readonly root = document.documentElement;
  private readonly poster = $('.poster');
  private readonly ring = $('.eye .ring');
  private readonly numbers = $<SVGElement>('.eye .turn');
  private readonly index = $<SVGElement>('.eye .index');
  private readonly cross = $('.cross');
  private readonly bar = $('.bar');
  private readonly barLine = $('.bar i');
  private readonly hand = $('.hand');
  private readonly words = $$('.words');
  private readonly passes = $$('.pass');
  /** How much of every text is shown, the six scales first and then the lines between them. */
  private readonly shown = new Map<HTMLElement, { now: number; on: boolean }>();
  private fading = false;
  private bound = -1;
  private named = 0;
  private measured = 0;
  private shownPower = NaN;
  private readonly dims = $$('.dims span');
  private readonly dimLines = $('.dims path');
  private readonly tags = $$('.tags span');
  private readonly sections = $$('.station');
  private readonly last = $('.last');
  private readonly turntable = $('.turntable');
  private readonly power = $('[data-power]');
  private readonly dial = $('.dial');
  private readonly barText = $('.bar span');
  private scene: Scene | null = null;
  private view: View = viewNow();
  private bands: Band[] = [];
  private readonly form = $('.last .request');
  /** Scroll position where the form stands at rest, and how far before it the page leaves the kit. */
  private lastTop = 0;
  private approach = 1;
  private u = 0;
  private station = -1;
  private frame = 0;
  private before = 0;
  private drawn = 0;
  private pace = 16;
  private pacedAt = 0;
  private effort = 1;
  private effortGoal = 1;
  /** Full effort failed here once; do not climb back above it. */
  private ceiling = 1;
  private rested = false;
  private sizes: Sizes | null = null;
  private ringSize = 0;
  private readonly written = new Map<Element, Map<string, string>>();
  private clock = 0;
  private awakeUntil = 0;
  private benchAsked = false;
  private flat = false;
  private eye: Eye = { x: 0, y: 0, r: 1 };
  private readonly aim = { x: 0, y: 0 };
  private readonly pointer = { x: 0, y: 0 };
  private readonly turn = { x: 0, y: 0, vx: 0 };
  /** Fibres alight, 0 to 8: two for every line of the form that is in order. */
  private lit = 0;
  private litGoal = 0;
  private readonly intro = {
    defocus: 0,
    dolly: 0,
    exposure: 1,
    flash: 0,
    lamp: 0,
    cross: 0,
    cx: 0,
    cy: 0,
  };
  private opening: gsap.core.Timeline | null = null;
  private travel: gsap.core.Tween | null = null;

  start(): void {
    this.measure();
    const named = STATIONS.findIndex((s) => `#${s.id}` === location.hash);
    if (named >= 0) this.jump(named);
    this.u = this.where();
    this.place();
    this.listen();
    menu({
      from: () => this.eye,
      station: () => this.station,
      go: (i) => {
        if (i >= 0) this.go(i);
        return true;
      },
    });
    // The words paint first; the scene comes as a separate chunk after that frame.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        this.load().catch(() => {
          // a picture that did not arrive before the first frame: tell the story without the scene
          if (!this.scene) this.plain();
        }),
      ),
    );
  }

  private async load(): Promise<void> {
    const canvas = $<HTMLCanvasElement>('.eye canvas');
    if (!canvas) return;
    // Ask for the context first: a machine that refuses should not download the scene to find out.
    const context = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      powerPreference: 'high-performance',
    });
    if (!context) {
      this.plain();
      return;
    }
    let scene: Scene;
    try {
      const { Scene } = await import('../gl/scene');
      const base = new URL(russian() ? '../' : './', document.baseURI).href;
      scene = new Scene(context, this.view, inputs.get(), base);
    } catch {
      this.plain();
      return;
    }
    inputs.listen((now) => {
      this.scene?.setInputs(now, this.u < 2.1 || this.u > 4.4);
      this.wake(300);
    });
    let lost = false;
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      lost = true;
      this.plain();
    });
    // building the renderer and the first scale are two pieces of work, with a frame between them
    await new Promise(requestAnimationFrame);
    // nothing is drawn until the first scale is ready, so the page itself never waits for a shader
    await scene.prepare(Math.min(4, Math.round(this.u)));
    if (this.first()) await scene.prepare(1);
    if (lost) return;
    scene.resize(this.view);
    scene.setInputs(inputs.get(), true);
    this.scene = scene;
    this.introduce();
    this.root.classList.add('ready');
    this.wake(400);
    // The scales below are made ready one at a time, in the pauses, so no frame ever waits for them.
    const idle = (): Promise<void> =>
      new Promise((resolve) => {
        const next = (): void => void (this.opening ? window.setTimeout(next, 200) : resolve());
        if (window.requestIdleCallback) window.requestIdleCallback(next, { timeout: 400 });
        else window.setTimeout(next, 120);
      });
    for (const i of [1, 2, 3, 4]) {
      await idle();
      await scene.prepare(i);
    }
    await idle();
    this.askBench();
  }

  /** No WebGL after all, or the driver gave up: the same story as photographs and plain sections. */
  private plain(): void {
    const i = Math.max(0, this.station);
    this.settle();
    cancelAnimationFrame(this.frame);
    this.scene?.dispose();
    this.scene = null;
    this.flat = true;
    this.root.classList.remove('live', 'ready');
    if (this.turntable) this.turntable.hidden = true;
    if (i > 0) this.jump(i);
  }

  /** The kit is a megabyte and a half and ten powers of ten away, so it loads when the page is quiet. */
  private askBench(): void {
    if (this.benchAsked || !this.scene) return;
    this.benchAsked = true;
    this.scene.loadBench().then(
      () => this.wake(400),
      () => {
        this.benchAsked = false;
      },
    );
  }

  private first(): boolean {
    return this.u < 0.02 && !calm.matches && !visit.get('seen');
  }

  /**
   * The opening is one search for focus. The shutter closes, the lamp warms up over a single die,
   * the head pulls back to the whole wafer while the knob runs past sharp and returns. Where it is
   * sharp the exposure fires, and the picture it leaves is the first frame of the page.
   */
  private introduce(): void {
    if (this.u > 0.02 || calm.matches) return;
    const s = this.intro;
    const opening = gsap.timeline({
      onUpdate: () => this.wake(80),
      onComplete: () => (this.opening = null),
    });
    this.opening = opening;
    if (!this.first()) {
      opening.fromTo(s, { defocus: 0.8 }, { defocus: 0, duration: 0.42, ease: 'power2.out' });
      return;
    }
    visit.set('seen', '1');
    const r = this.eye.r;
    opening
      .set(s, { defocus: 1.7, dolly: CLOSE, exposure: 0, lamp: -1.5, cross: 1 })
      .set(s, { cx: r * 0.4, cy: -r * 0.28 })
      .to(s, { exposure: 1, duration: 0.5, ease: 'power2.in' }, 0)
      .to(s, { lamp: 0, duration: 1.9, ease: 'power2.inOut' }, 0)
      .to(s, { dolly: 0, duration: 1.45, ease: 'power3.inOut' }, 0.12)
      .to(s, { cx: -r * 0.1, cy: r * 0.07, duration: 0.75, ease: 'power2.inOut' }, 0.25)
      .to(s, { cx: 0, cy: 0, duration: 0.45, ease: 'power2.out' }, 1.05)
      .to(s, { defocus: -0.75, duration: 0.85, ease: 'power1.inOut' }, 0.2)
      .to(s, { defocus: 0.26, duration: 0.36, ease: 'sine.inOut' }, 1.05)
      .to(s, { defocus: 0, duration: 0.24, ease: 'sine.out' }, 1.41)
      .set(s, { flash: 1, cross: 0 }, 1.66)
      .call(() => this.expose(), [], 1.66)
      .to(s, { flash: 0, duration: 0.5, ease: 'expo.out' }, 1.68);
  }

  /** The flash lights the room too: one white frame that decays, and a shutter if sound is on. */
  private expose(): void {
    sound.click(0.3);
    const light = document.createElement('div');
    light.className = 'flash';
    document.body.append(light);
    light
      .animate([{ opacity: 0.6 }, { opacity: 0 }], {
        duration: 420,
        easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)',
      })
      .finished.then(
        () => light.remove(),
        () => light.remove(),
      );
  }

  private settle(): void {
    // events stay silent: a visitor in a hurry gets the last frame, not the flash
    this.opening?.progress(1, true);
    this.opening = null;
    this.travel?.kill();
    this.travel = null;
    this.bound = -1;
  }

  private measure(): void {
    this.view = viewNow();
    const y = window.scrollY;
    this.bands = this.sections.map((s) => {
      const box = s.getBoundingClientRect();
      return { top: box.top + y, height: box.height };
    });
    this.approach = this.view.height * (this.view.phone ? 1 : APPROACH);
    const lead = this.view.phone ? 0 : this.approach;
    this.lastTop = (this.last?.getBoundingClientRect().top ?? 0) + y + lead;
    const all = layouts(this.view);
    const [first, second] = [all[0], all[1]];
    if (first && second) {
      this.root.style.setProperty('--col-1', `${first.x - first.r * 1.135 - 26}px`);
      this.root.style.setProperty('--col-2', `${second.x + second.r * 1.135 + 40}px`);
      this.root.style.setProperty('--under-1', `${first.y + first.r * 1.135 + 18}px`);
    }
    this.sizes = null;
  }

  private read(): Sizes {
    if (this.sizes) return this.sizes;
    const mesh = this.words[2];
    const table = mesh && $('.outs', mesh);
    const note = mesh && $('.note', mesh);
    const head = (mesh && $('.head', mesh)?.offsetHeight) ?? 0;
    // upright, the table hangs below the heading: put it there before asking where it ends
    this.put(mesh, '--otop', `${head.toFixed(1)}px`);
    // the form sticks where its heading is just below the header, however tall it is
    const top = this.last ? parseFloat(getComputedStyle(this.last).paddingTop) : 0;
    const low = this.view.height - top - (this.form?.offsetHeight ?? 0);
    this.put(this.form, '--low', `${low.toFixed(1)}px`);
    this.sizes = {
      tags: this.tags.map((t) => ({ w: t.offsetWidth, h: t.offsetHeight })),
      table: table ? table.offsetTop + table.offsetHeight : 0,
      columns: table ? $$('li', table).map((c) => c.offsetLeft + c.offsetWidth / 2) : [],
      floor: note?.offsetHeight ? note.offsetTop : ((mesh && $('.play', mesh)?.offsetTop) ?? 0),
    };
    return this.sizes;
  }

  /** Writes a style only when it changed, so a still page costs the browser nothing. */
  private put(element: HTMLElement | SVGElement | null | undefined, name: string, value: string) {
    if (!element) return;
    let known = this.written.get(element);
    if (!known) this.written.set(element, (known = new Map()));
    if (known.get(name) === value) return;
    known.set(name, value);
    element.style.setProperty(name, value);
  }

  private where(): number {
    return journeyAt(window.scrollY, this.view.height, this.bands);
  }

  private jump(i: number): void {
    if (this.flat) {
      this.sections[i]?.scrollIntoView({ behavior: 'instant' });
      return;
    }
    window.scrollTo({ top: restAt(i, this.view.height, this.bands), behavior: 'instant' });
  }

  /** Travel at a constant number of decades per second, so far places take longer to reach. */
  go(i: number, focus = true): void {
    this.settle();
    const arrive = (): void => {
      this.bound = -1;
      this.jump(i);
      const heading = $('h1, h2', this.sections[i]);
      if (!focus || !heading) return;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    };
    if (this.flat) {
      arrive();
      return;
    }
    const from = this.where();
    const decades = Math.abs(scaleAt(from) - scaleAt(i));
    if (calm.matches || Math.abs(from - i) < 0.01) {
      arrive();
      return;
    }
    const s = { u: from };
    this.bound = i;
    this.travel = gsap.to(s, {
      u: i,
      duration: clamp(decades * 0.6, 1.1, 3.4),
      ease: 'sine.inOut',
      onUpdate: () =>
        window.scrollTo({ top: scrollAt(s.u, this.view.height, this.bands), behavior: 'instant' }),
      onComplete: arrive,
    });
  }

  private zoom(factor: number): void {
    if (this.flat || this.u > LAST - 1 + 0.01) return;
    this.settle();
    const z = clamp(scaleAt(this.where()) - Math.log10(factor), STATIONS[4].z, STATIONS[0].z);
    const u = journeyForScale(z);
    window.scrollTo({ top: scrollAt(u, this.view.height, this.bands), behavior: 'instant' });
  }

  wake(ms = 0): void {
    if (this.flat) return;
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + ms);
    this.rested = false;
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    if (document.hidden) return;
    const gap = now - this.before;
    this.before = now;
    const target = this.where();
    const goal = calm.matches ? Math.round(target) : target;
    const { turn, pointer, aim } = this;
    const sway = calm.matches || !this.view.phone ? 0 : 0.12;
    const moving =
      Math.abs(goal - this.u) > 0.0004 ||
      now < this.awakeUntil ||
      this.opening !== null ||
      this.fading ||
      turn.vx !== 0 ||
      Math.abs(this.lit - this.litGoal) > 0.004 ||
      Math.hypot(pointer.x - aim.x, pointer.y - aim.y) > 0.004 + sway;
    // At rest light still travels along the strips, and thirty frames a second are enough to see it.
    const alive = !calm.matches && this.u > 0.4 && this.u < 3.4;
    if (!moving && (alive ? now - this.drawn < 30 : this.rested)) {
      if (alive) this.frame = requestAnimationFrame(this.tick);
      return;
    }
    const dt = Math.min(0.05, (now - this.drawn) / 1000);
    this.drawn = now;
    if (!calm.matches) this.clock += dt;
    if (calm.matches && goal !== this.u) this.dissolve(goal);
    else this.u = calm.matches ? goal : approach(this.u, goal, dt, 0.09);
    if (Math.abs(goal - this.u) < 0.0004) this.u = goal;

    pointer.x = approach(pointer.x, aim.x + Math.sin(this.clock * 0.5) * sway, dt, 0.16);
    pointer.y = approach(pointer.y, aim.y, dt, 0.16);
    turn.x += turn.vx * dt;
    turn.vx = Math.abs(turn.vx) < 0.01 ? 0 : turn.vx * Math.exp(-dt / 0.35);
    this.lit = approach(this.lit, this.litGoal, dt, 0.25);

    this.effort = approach(this.effort, this.effortGoal, dt, 0.4);
    if (this.scene) this.scene.effort = this.effort;
    this.place(
      moving
        ? MOVING
        : alive
          ? this.effort < 0.95
            ? MOVING
            : this.view.phone
              ? ALIVE
              : STILL
          : STILL,
      !moving,
      dt,
    );
    this.budget(gap, now, moving);
    this.rested = !moving;
    if (moving || alive) this.frame = requestAnimationFrame(this.tick);
  };

  /** Reduced motion: the order stays, the flight becomes a dissolve. */
  private dissolve(goal: number): void {
    this.u = goal;
    this.root.classList.add('swap');
    window.setTimeout(() => {
      this.root.classList.remove('swap');
      this.wake(50);
    }, 160);
  }

  /**
   * Resolution follows the machine. It is a number the shaders read, so changing it rebuilds nothing,
   * and it changes at most once in two seconds, sliding. A picture at rest is always complete.
   */
  private budget(gap: number, now: number, moving: boolean): void {
    if (!moving || !this.scene || gap > 90) return;
    this.pace += (gap - this.pace) * 0.06;
    if (now - this.pacedAt < WATCH) return;
    if (this.pace > SLOW && this.effortGoal > 0.6) {
      this.ceiling = Math.max(0.6, this.effortGoal * 0.95);
      this.effortGoal = Math.max(0.6, this.effortGoal * 0.84);
      this.pacedAt = now;
    } else if (
      this.pace < SLOW - 2 &&
      this.effortGoal < this.ceiling &&
      now - this.pacedAt > 8000
    ) {
      this.effortGoal = Math.min(this.ceiling, this.effortGoal * 1.08);
      this.pacedAt = now;
    }
  }

  private place(passes = MOVING, still = false, dt = 0): void {
    const { u, view, intro } = this;
    const i = Math.min(LAST - 1, Math.floor(u));
    const index = INDEX[view.phone ? 'phone' : 'desk'];
    const at = mix(index[i] ?? 0, index[i + 1] ?? 0, smooth(0.1, 0.9, u - i));
    const spin = at - (scaleAt(u) + intro.dolly) * DECADE;
    const past = clamp((window.scrollY - (this.lastTop - this.approach)) / this.approach);
    if (u > 2.6) this.askBench();
    let shot: Shot | null = null;
    if (this.scene) {
      shot = this.scene.draw(
        {
          u,
          time: this.clock,
          pointer: [this.pointer.x + intro.lamp, this.pointer.y],
          dolly: intro.dolly,
          exposure: intro.exposure,
          flash: intro.flash,
          spin: (spin * Math.PI) / 180,
          defocus: intro.defocus,
          turn: [this.turn.x, this.turn.y],
          past,
          lit: this.lit,
        },
        passes,
      );
      this.eye = shot.eye;
    } else {
      const first = layouts(view)[Math.round(u)];
      if (first) this.eye = first;
    }
    this.barrel(shot, at, spin, still);
    this.focusWords(past, dt);
    if (shot) this.overlay(shot);
    sound.move(scaleAt(u), 1 - smooth(0.25, 0.7, Math.abs(u - 2)));
    this.arrive(Math.round(u));
  }

  private barrel(shot: Shot | null, at: number, spin: number, still: boolean): void {
    const { u, eye, view, intro } = this;
    const open = shot?.eye.open ?? 0;
    const spot = `translate(${eye.x.toFixed(1)}px, ${eye.y.toFixed(1)}px)`;
    if (!shot) this.put(this.poster, 'transform', `${spot} scale(${(eye.r / 100).toFixed(4)})`);
    // The numbers are a layer of their own. While the barrel grows the layer is stretched;
    // once it stops, the layer is redrawn at its true size and is sharp again.
    const size = eye.r * 2.27;
    if (!this.ringSize || (still && Math.abs(size - this.ringSize) > 0.5)) {
      this.ringSize = size;
      this.put(this.ring, 'width', `${size.toFixed(1)}px`);
      this.put(this.ring, 'height', `${size.toFixed(1)}px`);
    }
    this.put(
      this.ring,
      'transform',
      `${spot} translate(-50%, -50%) scale(${(size / this.ringSize).toFixed(4)})`,
    );
    this.put(this.numbers, 'transform', `rotate(${spin.toFixed(2)}deg)`);
    this.put(this.index, 'transform', `rotate(${at.toFixed(2)}deg)`);
    const shown = (1 - smooth(0, 0.12, open)) * (shot?.barrel ?? 1) * smooth(60, 120, eye.r);
    this.put(this.ring, 'opacity', shown.toFixed(3));
    this.put(this.ring, 'visibility', shown > 0.002 ? 'visible' : 'hidden');
    this.put(this.cross, 'opacity', String(intro.cross));
    if (intro.cross) {
      const [x, y] = [eye.x + intro.cx, eye.y + intro.cy];
      this.put(
        this.cross,
        'transform',
        `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(eye.r / 100).toFixed(4)})`,
      );
    }
    this.put(this.dial, '--dial', `${(-scaleAt(u) * 36).toFixed(1)}deg`);
    const reach = u > 4.6 ? 0 : Math.max(eye.r, open * Math.hypot(view.width, view.height)) / 100;
    this.put(this.hand, 'transform', `${spot} scale(${reach.toFixed(3)})`);
  }

  /**
   * Text is there or it is not. The scroll only decides which; the change itself takes a fixed time,
   * so a page left standing anywhere is never half faded. The gap between `on` and `off` stops a flicker.
   */
  private reveal(element: HTMLElement, near: boolean, far: boolean, dt: number): number {
    const state = this.shown.get(element) ?? { now: near ? 1 : 0, on: near };
    this.shown.set(element, state);
    if (near) state.on = true;
    else if (far) state.on = false;
    const goal = state.on ? 1 : 0;
    if (calm.matches) state.now = goal;
    else if (state.on) state.now = Math.min(1, state.now + dt / ARRIVE);
    else state.now = Math.max(0, state.now - dt / LEAVE);
    if (state.now !== goal) this.fading = true;
    return smooth(0, 1, state.now);
  }

  private focusWords(past: number, dt: number): void {
    const { u, bound, words, passes } = this;
    this.fading = false;
    const lines = [...words, ...passes];
    const wanted = lines.map((_, i): readonly [boolean, boolean] => {
      if (i >= words.length) {
        const [from, wide, upright] = PASSES[i - words.length] ?? [0, 0, 0];
        const inside = u > from && u < (this.view.phone ? upright : wide) && bound < 0;
        return [inside, !inside];
      }
      const [before, after] = WINDOWS[i] ?? [0, 0];
      const outside = Math.max(i - before - u, u - i - after);
      // on a long flight only the place it goes to speaks, and the form pushes the last words out
      const barred = (bound >= 0 && bound !== i) || (i === LAST && past > 0.12);
      return [outside <= 0 && !barred, outside > SLACK || barred];
    });
    lines.forEach((line, i) => {
      const [near, far] = wanted[i] ?? [false, true];
      // one text at a time: the next begins when the last one has gone
      const free = lines.every((other) => other === line || !this.shown.get(other)?.now);
      const show = this.reveal(line, near && free, far, dt);
      if (i >= words.length) {
        this.put(line, '--show', show.toFixed(3));
        return;
      }
      const between = show > 0 && show < 1;
      // The lens focuses words, and in the intro the heading together with the wafer.
      // On the mesh they stand on plates, and plates are exposed by a mask, see stations.css.
      const hunting = i === 0 ? Math.abs(this.intro.defocus) * (this.view.phone ? 5 : 8) : 0;
      const soft = i === 2 ? 0 : between ? (1 - show) * (this.view.phone ? 9 : 14) : hunting;
      line.classList.toggle('on', show > 0.5);
      this.put(line, '--show', show.toFixed(3));
      this.put(line, 'will-change', between || soft > 0 ? 'opacity, filter' : 'auto');
      this.put(line, 'filter', soft > 0.05 ? `blur(${soft.toFixed(1)}px)` : 'none');
    });
    // waiting for the place to be free is a reason to draw the next frame too
    if (wanted.some(([near], i) => near && !this.shown.get(lines[i] ?? this.root)?.on))
      this.fading = true;

    if (this.form && !this.view.phone) {
      const show = this.reveal(this.form, past > 0.5, past < 0.42, dt);
      this.form.classList.toggle('on', show > 0.5);
      this.put(this.form, '--show', show.toFixed(3));
    }

    // names and dimensions belong to a picture that has arrived
    const close = (i: number): boolean => Math.abs(u - i) < 0.17 && (bound < 0 || bound === i);
    const [tag, dim] = [this.tags[0], this.dims[0]];
    this.named = tag ? this.reveal(tag, close(1), !close(1), dt) : 0;
    this.measured = dim ? this.reveal(dim, close(3), !close(3), dt) : 0;
  }

  private overlay(shot: Shot): void {
    const { u, view } = this;
    // the header names the power of ten the glass is at right now
    const stop = STATIONS[Math.round(u)];
    const power = stop && Math.abs(u - Math.round(u)) < 0.2 ? stop.power : Math.round(shot.frame.z);
    if (this.power && power !== this.shownPower) {
      this.shownPower = power;
      this.power.textContent = sup(power);
    }
    // scale bar
    const field = 4 * 10 ** shot.frame.z;
    const widest = Math.min(150, shot.eye.r * 0.7);
    const perMetre = (2 * shot.eye.sr) / field;
    let length = 10 ** Math.floor(Math.log10(widest / perMetre));
    for (const m of [5, 2]) {
      if (length * m * perMetre <= widest) {
        length *= m;
        break;
      }
    }
    const unit = UNITS.find(([size]) => length >= size * 0.999) ?? UNITS[3];
    const amount = String(Number((length / unit[0]).toPrecision(2)));
    const label = russian() ? `${amount.replace('.', ',')} ${unit[2]}` : `${amount} ${unit[1]}`;
    if (this.barText && this.barText.textContent !== label) this.barText.textContent = label;
    // small windows have no gap left for it on the mesh
    const crowded = (view.phone || view.height < 480) && shot.eye.open > 0.2;
    // with the frame open the middle belongs to the buttons, so the bar moves to a gap between strips
    const aside = smooth(0.3, 1, shot.eye.open);
    const low = Math.min(shot.eye.y + shot.eye.r * 0.7, view.height - 62);
    const bx = mix(shot.eye.sx, view.width * 0.63, aside);
    const by = mix(low, view.height * 0.73, aside);
    this.put(this.barLine, 'width', `${(length * perMetre).toFixed(1)}px`);
    this.put(
      this.bar,
      'transform',
      `translate(${bx.toFixed(1)}px, ${by.toFixed(1)}px) translateX(-50%)`,
    );
    const on = crowded || this.intro.dolly !== 0 ? 0 : 1 - smooth(LAST - 0.36, LAST - 0.28, u);
    this.put(this.bar, 'opacity', on.toFixed(3));

    // names on the chip
    const sizes = this.read();
    if (this.scene && this.named > 0) {
      const stem = view.phone ? 26 : 44;
      this.scene.tags(shot).forEach(({ x, y }, i) => {
        const tag = this.tags[i];
        if (!tag) return;
        const { w, h } = sizes.tags[i] ?? { w: 0, h: 0 };
        const left = clamp(x - w / 2, 10, view.width - w - 10);
        this.put(
          tag,
          'transform',
          `translate(${left.toFixed(1)}px, ${(y - stem - h).toFixed(1)}px)`,
        );
        this.put(tag, '--stem', `${stem}px`);
        this.put(tag, 'opacity', this.named.toFixed(3));
      });
    } else for (const tag of this.tags) this.put(tag, 'opacity', '0');

    // the sawn end of the strip carries its two dimensions
    const measured = this.scene ? this.measured : 0;
    this.put(this.dimLines, 'opacity', measured.toFixed(3));
    for (const d of this.dims) this.put(d, 'opacity', measured.toFixed(3));
    if (this.scene && measured > 0) {
      const [a, b, c, d] = this.scene.dims(shot);
      const line = (p: Eye | { x: number; y: number }, q: { x: number; y: number }): string => {
        const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const [nx, ny] = [((q.y - p.y) / l) * 7, ((p.x - q.x) / l) * 7];
        const f = (x: number, y: number): string => `${x.toFixed(1)} ${y.toFixed(1)}`;
        return `M${f(p.x, p.y)}L${f(q.x, q.y)}M${f(p.x - nx, p.y - ny)}L${f(p.x + nx, p.y + ny)}M${f(q.x - nx, q.y - ny)}L${f(q.x + nx, q.y + ny)}`;
      };
      this.dimLines?.setAttribute('d', line(a, b) + line(c, d));
      const middle = (p: { x: number; y: number }, q: { x: number; y: number }, to: string) =>
        `translate(${((p.x + q.x) / 2).toFixed(1)}px, ${((p.y + q.y) / 2).toFixed(1)}px) ${to}`;
      this.put(this.dims[0], 'transform', middle(a, b, 'translate(-50%, 14px)'));
      this.put(this.dims[1], 'transform', middle(c, d, 'translate(16px, -50%)'));
    }

    // inputs lie on their own waveguides, outputs at the ends of theirs
    const mesh = this.words[2];
    if (this.scene && mesh && Math.abs(u - 2) < 0.45) {
      const { enter, leave } = this.scene.rails(shot);
      const side = Math.min(44, Math.max(16, view.width * 0.025));
      const set = (name: string, value: number): void =>
        this.put(mesh, name, `${value.toFixed(1)}px`);
      set('--ix', side);
      set('--iw', Math.max(150, (enter[0]?.x ?? 0) - side - 6));
      set('--iy', enter[0]?.y ?? 0);
      set('--jy', enter[1]?.y ?? 0);
      leave.forEach((p, i) => set(`--o${i}`, p.y));
      if (view.phone) this.leads(mesh, shot, sizes);
    }
  }

  /** Upright, the table is wider than the block, so a thin line takes every column to its own rail. */
  private leads(mesh: HTMLElement, shot: Shot, { table: top, columns, floor }: Sizes): void {
    const { scene, view } = this;
    if (!scene || !top) return;
    const reach = Math.min(40, view.height * 0.045);
    const line = scene
      .crossing(shot, top + reach, 1)
      .map(
        ({ x, y }, i) =>
          `M${(columns[i] ?? 0).toFixed(1)} ${top - 1}V${top + 7}L${x.toFixed(1)} ${y.toFixed(1)}`,
      );
    $('.leads path', mesh)?.setAttribute('d', line.join(''));
    const enter = scene.crossing(shot, floor - 18, -1);
    $$('.end', mesh).forEach((end, i) => {
      const { x = 0, y = 0 } = enter[i] ?? {};
      this.put(
        end,
        'transform',
        `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`,
      );
    });
  }

  private arrive(i: number): void {
    if (this.turntable) this.turntable.hidden = this.u < LAST - 0.03;
    if (i === this.station) return;
    const first = this.station < 0;
    this.station = i;
    const station = STATIONS[i];
    if (!station) return;
    if (!first) history.replaceState(history.state, '', `#${station.id}`);
  }

  private listen(): void {
    window.addEventListener('scroll', () => this.wake(), { passive: true });
    window.addEventListener('resize', () => {
      const i = this.station;
      const { width } = this.view;
      this.measure();
      this.scene?.resize(this.view);
      if (this.view.width !== width && window.scrollY < this.lastTop - this.approach) this.jump(i);
      this.wake(200);
    });
    // the keyboard may reach a form that is not on show yet: bring the page to it
    this.form?.addEventListener('focusin', () => {
      if (this.flat || this.view.phone || window.scrollY > this.lastTop - 2) return;
      this.settle();
      window.scrollTo({ top: this.lastTop, behavior: 'instant' });
    });
    document.addEventListener('visibilitychange', () => {
      this.before = this.drawn = performance.now();
      this.wake(100);
    });
    // a table that grew or a longer word: measure again before the next frame needs it
    const watch = new ResizeObserver(() => {
      this.sizes = null;
      this.wake(50);
    });
    if (this.form) watch.observe(this.form);
    for (const part of [...this.tags, ...$$('.head, .outs, .play, .note', this.words[2])])
      watch.observe(part);
    onLanguage(() => {
      this.measure();
      this.wake(100);
    });
    document.fonts.ready.then(
      () => this.measure(),
      () => undefined,
    );
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const) {
      window.addEventListener(type, () => this.settle(), { passive: true, capture: true });
    }
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return;
      this.aim.x = (event.clientX / this.view.width) * 2 - 1;
      this.aim.y = (event.clientY / this.view.height) * 2 - 1;
      this.wake();
    });
    document.addEventListener(PROGRESS, (event) => {
      this.litGoal = (event as CustomEvent<number>).detail * 2;
      this.wake(1600);
    });
    this.keys();
    this.pinch();
    this.table();
    this.tilt();
    for (const link of $$<HTMLAnchorElement>('a[href^="#"]')) {
      const i = STATIONS.findIndex((s) => link.hash === `#${s.id}`);
      if (i < 0 || link.closest('.menu')) continue;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        this.go(i);
      });
    }
    this.sections.forEach((s, i) => {
      s.addEventListener('focusin', () => {
        if (this.flat) return;
        if (!this.words[i]?.classList.contains('on') && !this.travel && this.station !== i)
          this.jump(i);
      });
    });
    window.addEventListener('hashchange', (event) => {
      // the address may already name a scale we flew past, so ask the event where the visitor was going
      const { hash } = new URL(event.newURL);
      const i = STATIONS.findIndex((s) => `#${s.id}` === hash);
      if (i >= 0) this.jump(i);
    });
  }

  private keys(): void {
    window.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || $<HTMLDialogElement>('.menu')?.open)
        return;
      if (
        event.target instanceof Element &&
        event.target.closest('input:not([type=range]), textarea')
      )
        return;
      const now = Math.round(this.where());
      let to = -1;
      if (event.key === '+' || event.key === '=') to = Math.min(LAST, now + 1);
      else if (event.key === '-' || event.key === '_') to = Math.max(0, now - 1);
      else if (/^[1-6]$/.test(event.key)) to = Number(event.key) - 1;
      if (to < 0) return;
      event.preventDefault();
      this.go(to);
    });
  }

  /** Two fingers on the eyepiece zoom the dive. One finger still scrolls the page, everywhere. */
  private pinch(): void {
    const { hand } = this;
    if (!hand) return;
    let span = 0;
    const measure = (t: TouchList): number =>
      Math.hypot(
        (t[0]?.clientX ?? 0) - (t[1]?.clientX ?? 0),
        (t[0]?.clientY ?? 0) - (t[1]?.clientY ?? 0),
      );
    hand.addEventListener(
      'touchstart',
      (e) => (span = e.touches.length === 2 ? measure(e.touches) : 0),
      {
        passive: true,
      },
    );
    hand.addEventListener(
      'touchmove',
      (event) => {
        if (event.touches.length !== 2 || !event.cancelable) return;
        event.preventDefault();
        const next = measure(event.touches);
        if (span > 0 && next > 0) this.zoom((next / span) ** 1.6);
        span = next;
      },
      { passive: false },
    );
    // a trackpad pinch arrives as a wheel with the control key held
    window.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey || this.u > LAST - 0.5) return;
        event.preventDefault();
        this.zoom(Math.exp(-event.deltaY * 0.02));
      },
      { passive: false },
    );
    hand.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse') return;
      this.aim.x = clamp((event.clientX - this.eye.x) / this.eye.r, -1, 1);
      this.aim.y = clamp((event.clientY - this.eye.y) / this.eye.r, -1, 1);
      this.wake(200);
    });
  }

  private table(): void {
    const { turntable, turn } = this;
    if (!turntable) return;
    const show = (): void => {
      const degrees = ((((turn.x * 180) / Math.PI + 180) % 360) + 360) % 360;
      turntable.setAttribute('aria-valuenow', String(Math.round(degrees - 180)));
      turntable.setAttribute('aria-valuetext', `${Math.round(degrees - 180)}°`);
      this.wake(500);
    };
    let held: { x: number; y: number; t: number } | null = null;
    turntable.addEventListener('pointerdown', (event) => {
      held = { x: event.clientX, y: event.clientY, t: event.timeStamp };
      turn.vx = 0;
      turntable.setPointerCapture(event.pointerId);
    });
    turntable.addEventListener('pointermove', (event) => {
      if (!held) return;
      const dx = event.clientX - held.x;
      turn.x -= dx * 0.008;
      if (event.pointerType === 'mouse') {
        turn.y = clamp(turn.y + (event.clientY - held.y) * 0.005, -0.32, 0.55);
      }
      turn.vx = clamp((-dx * 0.008) / Math.max(0.008, (event.timeStamp - held.t) / 1000), -5, 5);
      held = { x: event.clientX, y: event.clientY, t: event.timeStamp };
      show();
    });
    const drop = (): void => {
      held = null;
      this.wake(1500);
    };
    turntable.addEventListener('pointerup', drop);
    turntable.addEventListener('pointercancel', drop);
    turntable.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      if (!step) return;
      event.preventDefault();
      turn.x += step * 0.2;
      show();
    });
  }

  /** Tilting needs permission on iPhones, so it is a button, and the finger always works without it. */
  private tilt(): void {
    const button = $<HTMLButtonElement>('[data-tilt]');
    if (!button || !('DeviceOrientationEvent' in window)) return;
    if (!matchMedia('(pointer: coarse)').matches) return;
    button.hidden = false;
    const source = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    button.addEventListener('click', () => {
      const allowed = source.requestPermission?.() ?? Promise.resolve('granted' as const);
      allowed.then(
        (answer) => {
          button.hidden = true;
          if (answer !== 'granted') return;
          window.addEventListener('deviceorientation', (event) => {
            this.aim.x = clamp((event.gamma ?? 0) / 28, -1, 1);
            this.aim.y = clamp(((event.beta ?? 45) - 45) / 28, -1, 1);
            this.wake();
          });
        },
        () => {
          button.hidden = true;
        },
      );
    });
  }
}
