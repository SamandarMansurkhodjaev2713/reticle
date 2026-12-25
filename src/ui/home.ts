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
  scrollForSpot,
  spotAt,
  STATIONS,
} from '../state/journey';
import { INDEX, type Layout, layouts, type View, viewNow } from '../state/layouts';
import { kept, visit } from '../state/store';
import { $, $$, calm, onLanguage, russian } from './dom';
import { PROGRESS, REQUEST } from './form';
import { menu } from './menu';
import { sound } from './sound';

const UNITS = [
  [1, 'm', 'м'],
  [1e-3, 'mm', 'мм'],
  [1e-6, 'µm', 'мкм'],
  [1e-9, 'nm', 'нм'],
] as const;
/** Milliseconds between frames that mean the picture costs too much, and how long to watch before acting. */
const SLOW = 18;
const WATCH = 2000;
/** A frame that takes this long with the picture at its coarsest means photographs: at the start, and on the way. */
const [HOPELESS, CRAWL] = [40, 110];
/** The long opening is for a scene that is there at once, milliseconds since the page was asked for. */
const PATIENCE = 2600;
/** After this long without a scene the page stays with photographs for good, milliseconds. */
const [NO_FILE, NO_SCENE] = [10_000, 25_000];
/** Seconds of rest on the first screen after which the ring gives a small turn by itself, and how far. */
const [INVITES, INVITE, NUDGE] = [[2.4, 10], 2.2, 0.19] as const;
/** What is typed into. */
const LINE = '.field :is(input, textarea)';
/** One small turn there and back. */
const rock = (t: number): number =>
  t > 0 && t < 1 ? smooth(0, 0.42, t) * (1 - smooth(0.5, 1, t)) : 0;
/** Pictures added up in one frame: moving, resting while light still travels, and fully at rest. */
const [MOVING, ALIVE, STILL] = [1, 2, 4];
/** The intro starts this many powers of ten closer, over one die. */
const CLOSE = -0.6;

/**
 * How long before and after its station, in journey positions, each text has its place to itself.
 * Read off the path of the barrel: before that it is still on its way there, after that it leaves.
 */
const WINDOWS = [
  [0, 0.19],
  // coming back up the glass crosses this column, so the words go before it gets there
  [0.2, 0.2],
  // words, buttons, handles and numbers together: only here do the strips lie where a hand can use them
  [0.11, 0.05],
  [0.29, 0.21],
  [0.32, 0.06],
  [0.05, 0],
] as const;
/** Upright the glass only moves up and down over the words, so theirs is one window for all. */
const UPRIGHT = [0.18, 0.22] as const;
/**
 * Lines said between two scales: from, to, and the same upright. Each begins exactly where the words
 * before it end and lasts until the next ones begin, so nobody can stop at a place without words.
 */
const PASSES = [
  // the glass crosses the page here: the line begins on one side of it and ends on the other
  [0.19, 0.52, 0.22, 0.52],
  [0.52, 0.8, 0.52, 0.82],
  [1.2, 1.89, 1.22, 1.89],
  [2.05, 2.71, 2.05, 2.82],
  [3.21, 3.68, 3.22, 3.82],
  [4, 4, 4, 4],
] as const;
/** Closer than this a text that is already shown stays, so the edge of a window never flickers. */
const SLACK = 0.03;
/** Seconds a line of text takes to come into focus, and to leave. Time, not scroll: it never hangs half way. */
const [ARRIVE, LEAVE] = [0.24, 0.14];

/** The flight home, a hundred million times out, the dive back, and the same on the way further up: seconds. */
const [HOME, DIVE, REWIND] = [2.1, 1.2, 0.8];
/** How far the scroll pulls past the last scale before the ring slips out of the hand, journey positions. */
const RELEASE = 0.4;
/** Fastest the journey may run, scales a second, so a long jump is still a flight. */
const TOP_SPEED = 4.5;
/** Seconds light takes across the picture: three and a half billion times longer than across the chip. */
const CROSSING = 1.15;

/** Left alone for this long, the lamp starts to drift in the hand that holds it: milliseconds, and how far. */
const [IDLE, SWAY] = [1600, 0.15];

/** Share of a screen the camera takes to come round to the form. Upright, the form scrolls in as usual. */
const APPROACH = 0.6;

/** Sizes the overlay needs. Read together when something changed, never inside a frame. */
interface Sizes {
  readonly tags: readonly { w: number; h: number }[];
  /** Bottom of the table, middles of its columns, top of what stands under the block. */
  readonly table: number;
  readonly columns: readonly number[];
  readonly floor: number;
  /** Heights of the lines said between two scales. */
  readonly lines: readonly number[];
  /** Width of the label an input carries. */
  readonly label: number;
  /** Upright, where the middle of the fibre ends goes once a request is filed: under its last line. */
  readonly ports: number;
}

interface Eye {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** Some browsers draw WebGL on the processor and say so only in the name of the card. */
const drawnByProcessor = (gl: WebGL2RenderingContext): boolean => {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|basic render|software/i.test(name);
};

/** The dive: reads the scroll, moves the eyepiece, focuses the words. One frame loop, asleep when nothing moves. */
export class Home {
  private readonly root = document.documentElement;
  private readonly poster = $('.poster');
  private readonly picture = $<HTMLImageElement>('.poster img');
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
  private readonly inputs = $$('#mesh .in');
  private readonly sections = $$('.station');
  private readonly last = $('.last');
  private readonly foot = $('.foot');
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
  /** The ring has slipped: the journey between the atoms and the table runs by the clock, not by the scroll. */
  private released = false;
  /** Whether the glass opens for the flight, 1, or stays on for the dive back, 0. */
  private wide = 1;
  /** Where the journey is heading. */
  private goal = 0;
  /** Where the reader is, see `spotAt`, and where they were before they asked for the kit. */
  private spot = 0;
  private asked = 0;
  private marked = 0;
  /** A hand has been on the page since it opened. */
  private touched = false;
  private resting = false;
  private hitch = 0;
  private crawl = 0;
  private readyAt = 0;
  /** Seconds the first screen has been looked at without a turn of the ring. */
  private waited = 0;
  private nudge = 0;
  /** Seconds since somebody asked for the scale they are at. The ring answers with the same small turn. */
  private rocked: number = INVITE;
  /** Down here the picture is counted out of electrons: 1 while it moves, 0 once it has been counted long enough. */
  private hush = 1;
  /** The ring pressed against its stop, 0 to 1, by the scroll or by the hand. */
  private strain = 0;
  private wound = 0;
  private pull = 0;
  private pastNow = 0;
  private lastZ = NaN;
  /** Seconds since light was let in, and how much of the chip was lit before that. */
  private readonly beam = { t: -1, was: 0 };
  private readonly reach = $('.reach');
  private readonly reachText = $('.reach b');
  private reachShown = '';
  private readonly aim = { x: 0, y: 0 };
  private readonly handle = $<SVGElement>('.eye .grab');
  private sway = 0;
  private pointedAt = 0;
  /** One die on the wafer is the visitor's own, 0 to 1. */
  private mine = Number(this.root.classList.contains('asked'));
  /** 1 while the answer to a request stands in place of the form. */
  private sent = Number(this.root.classList.contains('sent'));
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
    if (kept.get('turned')) this.root.classList.add('turned');
    this.measure();
    // The address names a scale, which is enough for a link. Whoever comes back wants the exact place.
    history.scrollRestoration = 'manual';
    // It is written on the page's own entry in the history, so a reload and Back both find it.
    const { spot } = (history.state ?? {}) as { spot?: number };
    const named = STATIONS.findIndex((s) => `#${s.id}` === location.hash);
    if (spot !== undefined) this.restore(spot);
    else if (named >= 0) this.jump(named);
    this.spot = spotAt(window.scrollY, this.view.height, this.bands);
    this.u = this.where();
    this.released = this.u > LAST - 1 + RELEASE;
    this.u = this.released ? LAST : Math.min(this.u, LAST - 1);
    if (this.u > 1.4) this.beam.t = 9;
    this.place();
    this.root.classList.add('placed');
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
      // drawn by the processor a frame takes seconds and the page stops answering; photographs do not
      failIfMajorPerformanceCaveat: true,
    });
    if (!context || drawnByProcessor(context)) {
      this.plain();
      return;
    }
    let [lost, built, waited] = [false, false, 0];
    const watch = window.setInterval(() => {
      // a page in the background is given no time at all
      if (!document.hidden) waited += 500;
      if (this.scene || this.flat) window.clearInterval(watch);
      else if (waited > (built ? NO_SCENE : NO_FILE)) {
        window.clearInterval(watch);
        lost = true;
        this.plain();
      }
    }, 500);
    let scene: Scene;
    try {
      const { Scene } = await import('../gl/scene');
      const base = new URL(russian() ? '../' : './', document.baseURI).href;
      if (this.flat) return;
      scene = new Scene(context, this.view, inputs.get(), base);
    } catch {
      this.plain();
      return;
    }
    inputs.listen((now) => {
      this.scene?.setInputs(now, this.u < 2.1 || this.u > 4.4);
      this.wake(300);
    });
    built = true;
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      lost = true;
      this.plain();
    });
    // building the renderer and the first scale are two pieces of work, with a frame between them
    await new Promise(requestAnimationFrame);
    // nothing is drawn until the first scale is ready, so the page itself never waits for a shader
    await scene.prepare(Math.min(4, Math.round(this.u)));
    if (this.first() && !lost) await scene.prepare(1);
    if (lost) return;
    scene.resize(this.view);
    scene.setInputs(inputs.get(), true);
    this.scene = scene;
    if (!(await this.bearable(scene))) {
      this.plain();
      return;
    }
    if (lost) return;
    this.readyAt = performance.now();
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
      // the page may have gone over to photographs in the meantime, and then there is nothing to prepare
      if (this.flat) return;
      await scene.prepare(i);
    }
    await idle();
    this.askBench();
  }

  /** Three frames behind the dark glass. The best of them says whether this machine can show the scene at all. */
  private async bearable(scene: Scene): Promise<boolean> {
    const best = async (): Promise<number> => {
      let least = Infinity;
      for (let i = 0; i < 3 && least > 34; i++) {
        const start = performance.now();
        this.place();
        await scene.finished();
        least = Math.min(least, performance.now() - start);
        // a page in the background is given no time, and that says nothing about the machine
        if (document.hidden) return 0;
      }
      return least;
    };
    const full = await best();
    performance.mark('first frames', { detail: Math.round(full) });
    if (full <= 34) return true;
    this.effort = this.effortGoal = scene.effort = full > 90 ? 0.35 : 0.6;
    if (full <= 90) return true;
    const coarse = await best();
    performance.mark('coarse frames', { detail: Math.round(coarse) });
    return coarse < HOPELESS;
  }

  /** No WebGL after all, or the driver gave up: the same story as photographs and plain sections. */
  private plain(): void {
    const { bound } = this;
    const i = Math.max(0, bound >= 0 ? bound : this.station);
    this.settle();
    cancelAnimationFrame(this.frame);
    this.scene?.dispose();
    this.scene = null;
    this.flat = true;
    this.root.classList.remove('live', 'ready', 'early', 'offer', 'filling');
    if (this.turntable) this.turntable.hidden = true;
    // from here on it is an ordinary page, and the browser knows how to come back to a place on it
    history.scrollRestoration = 'auto';
    const { top } = (history.state ?? {}) as { top?: number };
    window.addEventListener('scroll', () => this.follow(), { passive: true });
    if (location.hash === '#request') {
      this.last?.scrollIntoView({ behavior: 'instant' });
      return;
    }
    // whoever was on the way somewhere still gets there
    if (bound >= 0) {
      this.go(bound);
      return;
    }
    if (top !== undefined && !this.touched) window.scrollTo({ top, behavior: 'instant' });
    else if (i > 0) this.jump(i);
    this.mark(i > 0 ? `#${STATIONS[i]?.id ?? ''}` : '');
  }

  /** Among photographs the header and the menu still name the scale that is being read. */
  private follow(): void {
    const middle = window.innerHeight / 2;
    const i = this.sections.findLastIndex((s) => s.getBoundingClientRect().top < middle);
    if (i < 0 || i === this.station) return;
    this.station = i;
    if (this.power) this.power.textContent = sup(STATIONS[i]?.power ?? 0);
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
    // whoever has been reading for a while keeps the picture and is not shown the search from its start
    if (!this.first() || performance.now() > PATIENCE) {
      opening.fromTo(s, { defocus: 0.8 }, { defocus: 0, duration: 0.42, ease: 'power2.out' });
      return;
    }
    visit.set('seen', '1');
    const r = this.eye.r;
    opening
      .set(s, { defocus: 1.7, dolly: CLOSE, exposure: 0.3, lamp: -1.5, cross: 1 })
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
    sound.play((s) => s.shutter());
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
    this.put(this.root, '--foot', `${this.foot?.offsetHeight ?? 0}px`);
    const all = layouts(this.view);
    const [first, second] = [all[0], all[1]];
    if (first && second) {
      this.root.style.setProperty('--col-1', `${first.x - first.r * 1.135 - 26}px`);
      this.root.style.setProperty('--col-2', `${second.x + second.r * 1.135 + 40}px`);
      this.root.style.setProperty('--under-1', `${first.y + first.r * 1.135 + 18}px`);
    }
    // upright, words stand below the rim of the glass
    if (this.view.phone) {
      // large letters have more air built in above them and need more below the rim
      const air = this.view.width < 600 ? 6 : 18;
      const under = all.map((l) => l.y + l.r * 1.135 + air);
      this.words.forEach((w, i) => this.put(w, '--under', `${(under[i] ?? 0).toFixed(1)}px`));
      for (const p of this.passes) this.put(p, 'transform', 'none');
    }
    this.sizes = null;
  }

  /** Puts the page where the journey was, whatever size everything has now. */
  private hold(spot: number): void {
    const top = scrollForSpot(spot, this.view.height, this.bands);
    if (!this.flat && Math.abs(top - window.scrollY) > 1)
      window.scrollTo({ top, behavior: 'instant' });
  }

  /**
   * Back to the exact place. Safari goes to the section named in the address on its own, and does it after this
   * script has run. So the address has no name in it until the page is loaded.
   */
  private restore(spot: number): void {
    const { hash, pathname, search } = location;
    history.replaceState(history.state, '', pathname + search);
    this.hold(spot);
    const named = (): void => {
      if (!this.touched) this.hold(spot);
      if (!location.hash) this.mark(hash);
    };
    window.addEventListener('load', () => window.setTimeout(named, 60), { once: true });
  }

  /** Notes the place on this entry of the history. */
  private mark(hash = location.hash): void {
    const place = this.flat ? { top: window.scrollY } : { spot: this.spot };
    history.replaceState(place, '', hash || undefined);
  }

  /** Something may have changed size. If a scale moved on the page, the reader moves with it. */
  private remeasure(): void {
    const { spot, bands, view } = this;
    this.measure();
    const same = this.bands.every((b, i) => Math.abs(b.top - (bands[i]?.top ?? 0)) < 1);
    if (!same || view.height !== this.view.height) this.hold(spot);
    if (view.width !== this.view.width || view.tall !== this.view.tall)
      this.scene?.resize(this.view);
  }

  private read(): Sizes {
    if (this.sizes) return this.sizes;
    const mesh = this.words[2];
    const table = mesh && $('.outs', mesh);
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
      floor: (layouts(this.view)[2]?.y ?? 0) + (layouts(this.view)[2]?.r ?? 0),
      lines: this.passes.map((p) => p.offsetHeight),
      label: Math.max(0, ...$$('.in .name', mesh).map((n) => n.offsetWidth)),
      ports: mix(
        (this.form?.offsetTop ?? 0) + (this.form?.offsetHeight ?? 0),
        this.view.height - (this.foot?.offsetHeight ?? 0),
        0.62,
      ),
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
      this.travel = null;
      // other lines stay silent until the picture has caught up with the scroll
      this.bound = this.flat || calm.matches ? -1 : i;
      this.jump(i);
      if (this.flat) this.mark(`#${STATIONS[i]?.id ?? ''}`);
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
    // already there: a press is still answered
    if (Math.abs(from - i) < 0.01 && i < LAST) {
      this.rocked = 0;
      this.wake();
    }
    // the way to the kit does not lead through the atoms: it starts at the scale that is in the glass now
    if (i === LAST && from < LAST - 1.02) this.leave();
    if (calm.matches || Math.abs(from - i) < 0.01 || i === LAST) {
      arrive();
      return;
    }
    const decades = Math.abs(scaleAt(Math.min(from, LAST - 1)) - scaleAt(i));
    const s = { u: Math.min(from, LAST - 1) };
    this.bound = i;
    this.travel = gsap.to(s, {
      u: i,
      duration: clamp(decades * 0.28, 0.7, 1.5),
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
    this.next();
  }

  /** One loop, whoever asks. Something inside a frame may wake the page too, and that must not start a second. */
  private next(): void {
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    if (document.hidden) return;
    const gap = now - this.before;
    this.before = now;
    const target = this.where();
    this.spot = spotAt(window.scrollY, this.view.height, this.bands);
    const goal = calm.matches ? Math.round(target) : this.steer(target);
    this.goal = goal;
    const { turn, pointer, aim } = this;
    const idle = !calm.matches && now - this.pointedAt > IDLE;
    // a ring held wound is as still as a ring let go
    this.wound = this.released ? 0 : Math.max(this.pull, clamp((target - LAST + 1) / RELEASE));
    const winding = !calm.matches && Math.abs(this.strain - this.wound) > 0.002;
    const stirred = Math.abs(goal - this.u) > 0.0004 || winding;
    const moving =
      stirred ||
      now < this.awakeUntil ||
      this.opening !== null ||
      this.fading ||
      (this.hush > 0.03 && this.u > 2.6 && this.u < LAST - 0.6) ||
      this.pull > 0 ||
      this.nudge > 0 ||
      (this.beam.t >= 0 && this.beam.t < CROSSING + 1.6) ||
      turn.vx !== 0 ||
      Math.abs(this.lit - this.litGoal) > 0.004 ||
      Math.hypot(pointer.x - aim.x, pointer.y - aim.y) > 0.004 + this.sway * 1.3;
    // At rest colours still drift over the wafer and light travels along the strips. Thirty frames a second
    // are enough to see that.
    const alive = !calm.matches && this.u < 3.4;
    if (!moving && (alive ? now - this.drawn < 30 : this.rested)) {
      if (alive) this.next();
      return;
    }
    // One late frame is a pause, not a leap. On a machine where every frame is late the clock keeps up.
    const dt = Math.min(clamp(this.pace * 0.0016, 0.05, 0.2), (now - this.drawn) / 1000);
    this.drawn = now;
    if (!calm.matches) this.clock += dt;
    if (calm.matches) this.released = goal === LAST;
    if (calm.matches && goal !== this.u) this.dissolve(goal);
    else if (!calm.matches) this.advance(goal, target, dt);
    this.shine(dt);
    if (Math.abs(goal - this.u) < 0.0004) this.u = goal;

    this.invite(dt);
    this.sway = approach(this.sway, idle ? SWAY : 0, dt, idle ? 1.4 : 0.3);
    const [dx, dy] = [Math.sin(this.clock * 0.62), Math.sin(this.clock * 0.43 + 1)];
    pointer.x = approach(pointer.x, aim.x + dx * this.sway, dt, 0.16);
    pointer.y = approach(pointer.y, aim.y + dy * this.sway * 0.7, dt, 0.16);
    this.mine = approach(this.mine, Number(this.root.classList.contains('asked')), dt, 0.3);
    this.sent = approach(this.sent, Number(this.root.classList.contains('sent')), dt, 0.3);
    turn.x += turn.vx * dt;
    turn.vx = Math.abs(turn.vx) < 0.01 ? 0 : turn.vx * Math.exp(-dt / 0.35);
    this.lit = approach(this.lit, this.litGoal, dt, 0.25);
    this.hush = calm.matches ? 0 : approach(this.hush, stirred ? 1 : 0, dt, stirred ? 0.06 : 0.42);

    this.effort = approach(this.effort, this.effortGoal, dt, 0.4);
    if (this.scene) this.scene.effort = this.effort;
    this.place(
      moving
        ? MOVING
        : alive
          ? this.effort < 0.95
            ? MOVING
            : this.view.phone || this.u < 0.4
              ? ALIVE
              : STILL
          : STILL,
      !moving,
      dt,
    );
    this.budget(gap, now, moving);
    if (this.flat) return;
    if (!moving && this.marked !== this.spot) {
      this.marked = this.spot;
      this.mark();
    }
    this.rested = !moving && !this.fading;
    this.calmDown(this.rested);
    if (!this.rested || alive) this.next();
  };

  /**
   * Nobody has turned the ring yet, so it turns a little by itself and comes back, and the wafer comes closer
   * with it. Twice, and never again once the scale has been changed by a scroll, a key or a hand.
   */
  private invite(dt: number): void {
    this.rocked += dt;
    this.nudge = rock(this.rocked / INVITE);
    const offer = !!this.scene && !this.opening && this.u < 0.01;
    this.root.classList.toggle('offer', offer && this.nudge === 0);
    if (this.root.classList.contains('turned') || !this.scene || this.opening) return;
    if (window.scrollY > this.view.height * 0.3 || this.u > 0.5) {
      this.turned();
      return;
    }
    if (calm.matches || this.u > 0.01 || document.querySelector('dialog[open]')) return;
    this.waited += dt;
    for (const from of INVITES)
      this.nudge = Math.max(this.nudge, rock((this.waited - from) / INVITE));
    if (this.nudge > 0) this.root.classList.remove('offer');
  }

  /** The hint has done its work. */
  private turned(): void {
    this.root.classList.add('turned');
    kept.set('turned', '1');
  }

  /** Says on the page that nothing moves by its own will any more: for tests, and for whoever records it. */
  private calmDown(rest: boolean): void {
    if (rest === this.resting) return;
    this.resting = rest;
    this.root.dataset['rest'] = String(rest);
  }

  /** Where the journey should be for this scroll position. Past the atoms the scroll only winds the ring. */
  private steer(target: number): number {
    const over = target - (LAST - 1);
    if (this.released) {
      if (over < RELEASE * 0.6) this.released = false;
    } else if (over > RELEASE && this.u > LAST - 1.01 && (!this.scene || this.scene.landing)) {
      this.released = true;
      this.pull = 0;
      sound.play((s) => s.flight(HOME));
    }
    return this.released ? LAST : Math.min(target, LAST - 1);
  }

  private advance(goal: number, target: number, dt: number): void {
    const { wound } = this;
    this.strain = approach(this.strain, wound, dt, this.released ? 0.03 : 0.1);
    if (this.strain < 0.003 && !wound) this.strain = 0;
    const flying = this.released ? this.u >= LAST - 1.01 : this.u > LAST - 1;
    if (this.released) this.wide = this.u < LAST - 0.94 ? 1 : approach(this.wide, 1, dt, 0.1);
    else this.wide = this.u > LAST - 0.02 ? 0 : approach(this.wide, 0, dt, 0.1);
    if (flying) {
      const step = this.released ? dt / HOME : -dt / (target < LAST - 1.3 ? REWIND : DIVE);
      const next = this.u + step;
      if (this.released && this.u < LAST && next >= LAST) sound.play((s) => s.land());
      this.u = clamp(next, LAST - 1, LAST);
      if (this.u === LAST) this.bound = -1;
      return;
    }
    const next = approach(this.u, goal, dt, 0.09);
    this.u += clamp(next - this.u, -TOP_SPEED * dt, TOP_SPEED * dt);
    if (this.bound >= 0 && !this.travel && Math.abs(this.u - goal) < 0.02) this.bound = -1;
  }

  /**
   * Straight to the form from anywhere. Nobody who asks for the kit should wait for the whole dive, so
   * the shutter fires and the way out goes on from the scale that is in the glass now.
   */
  private leave(): void {
    if (this.flat || calm.matches || this.u >= LAST - 0.01 || this.released) return;
    const z = scaleAt(this.u);
    let [near, far] = [LAST - 1, LAST];
    for (let n = 0; n < 16; n++) {
      const middle = (near + far) / 2;
      if (scaleAt(middle) < z) near = middle;
      else far = middle;
    }
    this.askBench();
    this.expose();
    this.released = true;
    sound.play((s) => s.flight(HOME * (LAST - near)));
    this.strain = 0;
    this.wide = 1;
    this.lastZ = NaN;
    this.u = near;
    this.bound = LAST;
  }

  /** Lets the light in. It leaves the laser, crosses the picture and is answered at the far end. */
  private fire(): void {
    const { beam } = this;
    beam.was = beam.t < 0 ? 0 : 1;
    beam.t = 0;
    sound.play((s) => s.light(CROSSING));
    this.wake(400);
  }

  private shine(dt: number): void {
    const { beam, u } = this;
    // nobody touched it on the way down: the mesh still has to be lit when you get there
    if (beam.t < 0 && u > 1.24) this.fire();
    if (beam.t > CROSSING && u < 0.4) beam.t = -1;
    if (beam.t >= 0 && beam.t < 60) beam.t += dt;
    if (calm.matches && beam.t >= 0) beam.t = 9;
    this.words[1]?.classList.toggle('answered', beam.t > CROSSING);
    const rows = this.words[2];
    if (rows)
      rows.classList.toggle('hit', beam.t > CROSSING * 0.6 && beam.t < CROSSING * 0.6 + 0.42);
  }

  /** The front on the chip and on the mesh, in units of 100 um from the middle, and what they leave behind. */
  private fronts(): readonly [number, number, number, number] {
    const { t, was } = this.beam;
    if (t < 0) return [-1e4, -1e4, 0, 0];
    if (t > CROSSING + 1.6) return [1e4, 1e4, 1, 0];
    const k = t / CROSSING;
    const answer = t > CROSSING * 0.93 ? Math.exp(-(t - CROSSING * 0.93) / 0.45) : 0;
    return [mix(-124, 106, k), mix(-7, 11, k), was * Math.exp(-t / 0.09), answer];
  }

  /** The room goes out as light comes in, and comes back most of the way once the detectors have answered. */
  private dimmed(): number {
    const { u, beam } = this;
    if (beam.t < 0) return 1;
    const dark = 1 - 0.9 * smooth(0, 0.16, beam.t);
    const after = mix(dark, 0.68, smooth(CROSSING, CROSSING + 0.8, beam.t));
    return mix(1, after, smooth(0.35, 0.8, u) * (1 - smooth(2.2, 2.8, u)));
  }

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
    // one long gap is a hitch or a rest; two in a row are how fast this machine is
    const alone = gap > 90 && this.hitch < 60;
    this.hitch = gap;
    if (!moving || !this.scene || alone) return;
    this.pace += (Math.min(gap, 250) - this.pace) * (gap > 90 ? 0.25 : 0.06);
    // below thirty frames a second nobody misses sharpness, so the picture gives up more of it, and sooner
    const crawling = this.pace > 33;
    // the first seconds decide what a stranger's machine can do, so they are watched closer
    const early = now - this.readyAt < 4000;
    if (now - this.pacedAt < (crawling || early ? WATCH / 4 : WATCH)) return;
    const least = crawling ? 0.35 : 0.6;
    // coarse as it can be and still a slide show, for seconds on end: photographs are kinder
    this.crawl = this.pace > CRAWL && this.effort < 0.4 ? this.crawl + 1 : 0;
    if (this.crawl > 8) {
      this.plain();
      return;
    }
    if (this.pace > SLOW && this.effortGoal > least) {
      this.ceiling = Math.max(least, this.effortGoal * 0.95);
      this.effortGoal = Math.max(least, this.effortGoal * (crawling ? 0.7 : 0.84));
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
    // pressed against its stop the ring gives a little, and the picture with it
    const dolly = intro.dolly - this.strain * 0.17 - this.nudge * NUDGE;
    const z = scaleAt(u) + dolly;
    const spin = at - z * DECADE;
    const beyond = clamp((window.scrollY - (this.lastTop - this.approach)) / this.approach);
    // the form waits until the board has landed
    const asked = u < LAST ? 0 : beyond;
    // whatever is still on its way in this frame says so below, and nothing is carried over from the last one
    this.fading = false;
    this.pastNow = calm.matches || !dt ? asked : approach(this.pastNow, asked, dt, 0.09);
    if (Math.abs(this.pastNow - asked) < 0.002) this.pastNow = asked;
    else this.fading = true;
    const past = view.phone ? beyond : this.pastNow;
    // half of a sixtieth of a second is how long this camera's shutter stays open
    const rush = dt && !this.opening ? (Math.abs(z - this.lastZ) / dt) * Math.LN10 * (0.5 / 60) : 0;
    this.lastZ = z;
    if (u > 2.6) this.askBench();
    let shot: Shot | null = null;
    if (this.scene) {
      shot = this.scene.draw(
        {
          u,
          time: this.clock,
          pointer: [this.pointer.x + intro.lamp, this.pointer.y],
          dolly,
          wide: this.wide,
          rush: Math.min(rush, 0.22) || 0,
          dim: this.dimmed(),
          beam: this.fronts(),
          exposure: intro.exposure,
          flash: intro.flash,
          spin: (spin * Math.PI) / 180,
          defocus: intro.defocus,
          turn: [this.turn.x, this.turn.y],
          past,
          lit: this.lit,
          hush: this.hush,
          mine: this.mine,
          sent: this.sent,
          ports: this.read().ports,
        },
        passes,
      );
      this.eye = shot.eye;
    } else {
      this.eye = this.photograph();
    }
    this.barrel(shot, at, spin, still);
    this.focusWords(past, dt);
    if (shot) this.overlay(shot);
    sound.move(scaleAt(u), u, 1 - smooth(0.25, 0.7, Math.abs(u - 2)));
    this.arrive(Math.round(u));
  }

  /**
   * No scene yet: the dive already works, with a photograph from every scale in the glass. The barrel moves
   * between its places as it always does, and the picture in it changes half way.
   */
  private photograph(): Eye {
    const { u, view, picture } = this;
    const all = layouts(view);
    const i = Math.min(LAST - 1, Math.floor(u));
    const [a, b] = [all[i], all[i + 1]];
    const near = STATIONS[Math.round(u)];
    if (!a || !b || !near) return this.eye;
    const glass = (l: Layout, n: number): number =>
      n === LAST ? Math.min(view.height, view.width) * 0.3 : l.r;
    const t = smooth(0.1, 0.9, u - i);
    const x = mix(a.x, b.x, t);
    const y = mix(a.y, b.y, t);
    const r = mix(glass(a, i), glass(b, i + 1), t);
    if (picture) {
      const name = `${near.id}.webp`;
      const src = picture.getAttribute('src') ?? '';
      if (!src.endsWith(name)) picture.src = src.replace(/[^/]*$/, name);
    }
    // the wafer stands exactly where the scene will draw it, and upright so do the others
    const own = view.phone || u < 0.5;
    const [dx, dy, size] = own
      ? [mix(a.sx, b.sx, t) - x, mix(a.sy, b.sy, t) - y, mix(a.sr, b.sr, t) / r]
      : [0, 0, 1];
    this.put(
      picture,
      'transform',
      `translate(${((dx / r) * 100).toFixed(2)}px, ${((dy / r) * 100).toFixed(2)}px) scale(${size.toFixed(4)})`,
    );
    return { x, y, r };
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
      // a finger needs more than a thin ring: what is missing is taken from the page outside, not from the glass
      const unit = 454 / size;
      const wide = Math.max(27, 48 * unit);
      this.put(this.handle, 'stroke-width', wide.toFixed(1));
      this.put(this.handle, 'r', `${(199 + wide / 2).toFixed(1)}px`);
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
    const { u, bound, words, passes, goal } = this;
    const lines = [...words, ...passes];
    const wanted = lines.map((_, i): readonly [boolean, boolean] => {
      if (i >= words.length) {
        const [a, b, c, d] = PASSES[i - words.length] ?? [0, 0, 0, 0];
        const [from, to] = this.view.phone ? [c, d] : [a, b];
        const inside =
          i === lines.length - 1
            ? this.strain > 0.07 && !this.released && u < LAST - 1 + 0.01
            : u > from && u < to && goal > from && goal < to && bound < 0;
        return [inside, !inside];
      }
      const upright = this.view.phone && i < LAST - 1;
      const [before, after] = (upright && i !== 2 ? UPRIGHT : WINDOWS[i]) ?? [0, 0];
      const outside = Math.max(i - before - u, u - i - after);
      // on a long flight only the place it goes to speaks, and the form pushes the last words out
      const barred =
        (bound >= 0 && bound !== i) ||
        (i === LAST && past > (this.view.phone ? 0.12 : 0.45)) ||
        (i === LAST - 1 && this.strain > 0.06);
      // nothing is said about a place the journey only rushes through
      const stays = goal > i - before - 0.12 && goal < i + after + 0.12;
      return [outside <= 0 && !barred && stays, outside > SLACK || barred];
    });
    let waiting = false;
    // beside the board the form is one more text in the same column
    const texts = this.form && !this.view.phone ? [...lines, this.form] : lines;
    lines.forEach((line, i) => {
      const [near, far] = wanted[i] ?? [false, true];
      // one text at a time: the next begins when the last one has gone
      const others = texts.filter((other) => other !== line && this.shown.get(other)?.now);
      const free = others.length === 0;
      // waiting for a line on its way out is a reason to draw the next frame too, or the page would fall
      // asleep the moment the last word has gone
      if (near && !free && others.every((other) => !this.shown.get(other)?.on)) waiting = true;
      const show = this.reveal(line, near && free, far, dt);
      if (i >= words.length) {
        this.put(line, '--show', show.toFixed(3));
        // upright the line hangs from the rim and rides with it
        if (this.view.phone && show > 0) {
          const { y, r } = this.eye;
          const lowest = this.view.height - (this.read().lines[i - words.length] ?? 0) - 16;
          const at = Math.min(y + r * 1.135 + (this.view.width < 600 ? 16 : 30), lowest);
          this.put(line, 'transform', `translateY(${at.toFixed(1)}px)`);
        }
        return;
      }
      const between = show > 0 && show < 1;
      // The lens focuses words as they arrive. While the opening looks for focus they stay sharp: that is
      // exactly when they are being read. On the mesh they stand on plates, exposed by a mask, see stations.css.
      const soft = i === 2 || !between ? 0 : (1 - show) * (this.view.phone ? 9 : 14);
      line.classList.toggle('on', show > 0.5);
      if (i === 2) line.classList.toggle('near', show > 0);
      this.put(line, '--show', show.toFixed(3));
      this.put(line, 'will-change', between || soft > 0 ? 'opacity, filter' : 'auto');
      this.put(line, 'filter', soft > 0.05 ? `blur(${soft.toFixed(1)}px)` : 'none');
    });
    if (waiting) this.fading = true;

    if (this.form && !this.view.phone) {
      // the words about the kit and the form share one column, and one follows the other without a pause
      const said = this.shown.get(words[LAST] ?? this.form)?.now;
      if (past > 0.45 && said) this.fading = true;
      const show = this.reveal(this.form, past > 0.45 && !said, past < 0.42, dt);
      this.form.classList.toggle('on', show > 0.5);
      this.put(this.form, '--show', show.toFixed(3));
      this.put(this.foot, '--show', show.toFixed(3));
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
    const widest = view.phone ? view.width * 0.24 : Math.min(150, shot.eye.r * 0.7);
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
    const crowded = view.height < 480 && shot.eye.open > 0.2;
    // with the frame open the middle belongs to the buttons, so the bar moves to a gap between strips
    const aside = smooth(0.3, 1, shot.eye.open);
    const low = Math.min(
      shot.eye.y + Math.min(shot.eye.r * 0.7, shot.eye.r - 64),
      view.height - 62,
    );
    const bx = view.phone ? view.width * 0.8 : mix(shot.eye.x, view.width * 0.63, aside);
    // upright it hangs over the rim, and the rim is an arc
    const off = Math.abs(bx - shot.eye.x) + Math.max(36, (length * perMetre) / 2);
    const by = view.phone
      ? shot.eye.y + Math.sqrt(Math.max(0, shot.eye.r ** 2 - off ** 2)) - 52
      : mix(low, view.height * 0.73, aside);
    this.put(this.barLine, 'width', `${(length * perMetre).toFixed(1)}px`);
    this.put(
      this.bar,
      'transform',
      `translate(${bx.toFixed(1)}px, ${by.toFixed(1)}px) translateX(-50%)`,
    );
    const on = crowded || this.intro.dolly !== 0 ? 0 : 1 - smooth(LAST - 1, LAST - 0.95, u);
    this.put(this.bar, 'opacity', on.toFixed(3));
    this.count(shot);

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
          `translate(${left.toFixed(1)}px, ${Math.max(view.phone ? 72 : 0, y - stem - h).toFixed(1)}px)`,
        );
        this.put(tag, '--stem', `${stem}px`);
        // upright a name can only stand on the glass
        const off = view.phone && y > shot.eye.y + shot.eye.r;
        this.put(tag, 'opacity', off ? '0' : this.named.toFixed(3));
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
  private leads(mesh: HTMLElement, shot: Shot, { table: top, columns, floor, label }: Sizes): void {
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
    // The two inputs are their own strips: each slider lies along its rail, from the rim up to the first coupler.
    const { enter: ends } = scene.rails(shot);
    const names = scene.crossing(shot, floor - 66, -1);
    const starts = scene.crossing(shot, floor - 92, -1);
    // on a narrow screen the strips run closer than two labels are wide, so the labels step aside
    const apart = Math.max(0, label + 10 - ((names[1]?.x ?? 0) - (names[0]?.x ?? 0))) / 2;
    this.inputs.forEach((input, i) => {
      const [name, from, to] = [names[i], starts[i], ends[i]];
      if (!name || !from || !to) return;
      const [dx, dy] = [to.x - from.x, to.y - from.y];
      this.put(
        input,
        '--name',
        `${(name.x + (i ? apart : -apart)).toFixed(1)}px, ${name.y.toFixed(1)}px`,
      );
      this.put(input, '--from', `${from.x.toFixed(1)}px, ${from.y.toFixed(1)}px`);
      this.put(input, '--lean', `${Math.atan2(dy, dx).toFixed(4)}rad`);
      this.put(input, '--long', `${Math.hypot(dx, dy).toFixed(1)}px`);
    });
  }

  /** On the way out one number says what is happening: how much of the world fits in the window. */
  private count({ eye, frame }: Shot): void {
    const { u, view } = this;
    // on the way back it clears the place before the words about the atoms come
    const out = u > LAST - 1 + (this.released ? 0.04 : 0.3) && u < LAST - 0.12;
    this.reach?.classList.toggle('on', out);
    if (!out) return;
    const metres = (view.width / (2 * eye.sr)) * 4 * 10 ** frame.z;
    const round10 = 10 ** Math.round(Math.log10(metres));
    const unit = UNITS.find(([size]) => round10 >= size * 0.999) ?? UNITS[3];
    const label = `${Math.round(round10 / unit[0])} ${russian() ? unit[2] : unit[1]}`;
    if (label === this.reachShown || !this.reachText) return;
    this.reachShown = label;
    this.reachText.textContent = label;
  }

  private arrive(i: number): void {
    if (this.turntable) this.turntable.hidden = this.u < LAST - 0.03;
    if (i === this.station) return;
    const first = this.station < 0;
    this.station = i;
    // what a press on the glass does here: lets the light in, goes closer, or from the atoms all the way out
    if (this.hand)
      this.hand.style.cursor =
        i === 1 || i === 2 ? 'pointer' : i === LAST - 1 ? 'zoom-out' : 'zoom-in';
    const station = STATIONS[i];
    if (!station) return;
    if (!first) this.mark(`#${station.id}`);
  }

  private listen(): void {
    window.addEventListener('scroll', () => this.wake(), { passive: true });
    this.clear();
    window.addEventListener('resize', () => {
      this.remeasure();
      this.wake(200);
    });
    window.addEventListener('pagehide', () => this.mark());
    // the keyboard may reach a form that is not on show yet: bring the page to it
    this.form?.addEventListener('focusin', () => {
      if (this.flat || this.view.phone || this.form?.classList.contains('on')) return;
      this.settle();
      this.leave();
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
      // the header was written anew, with the power of the first scale in it
      this.shownPower = Number.NaN;
      this.remeasure();
      this.wake(100);
    });
    document.fonts.ready.then(
      () => this.remeasure(),
      () => undefined,
    );
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const) {
      window.addEventListener(
        type,
        () => {
          this.touched = true;
          this.settle();
        },
        { passive: true, capture: true },
      );
    }
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return;
      this.pointedAt = performance.now();
      this.aim.x = (event.clientX / this.view.width) * 2 - 1;
      this.aim.y = (event.clientY / this.view.height) * 2 - 1;
      this.wake();
    });
    document.addEventListener(PROGRESS, (event) => {
      this.litGoal = (event as CustomEvent<number>).detail * 2;
      this.wake(1600);
    });
    document.addEventListener(REQUEST, () => this.wake(1200));
    this.keys();
    this.grip();
    this.touch();
    this.pinch();
    this.table();
    this.tilt();
    for (const link of $$<HTMLAnchorElement>('a[href^="#"]')) {
      if (link.hash === '#request')
        link.addEventListener('click', () => {
          this.asked = this.spot;
          this.leave();
        });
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
      // a new entry in the history has no place on it yet
      this.marked = -1;
      this.wake();
      // the address may already name a scale we flew past, so ask the event where the visitor was going
      const { hash } = new URL(event.newURL);
      const i = STATIONS.findIndex((s) => `#${s.id}` === hash);
      if (i < 0) return;
      // Back from the form goes to where the request was made, not to the top of that scale
      if (new URL(event.oldURL).hash === '#request') this.hold(this.asked);
      else this.jump(i);
    });
  }

  /** On a phone the form gets the whole window: the header steps aside on the way down and is back on the way up. */
  private clear(): void {
    let from = window.scrollY;
    window.addEventListener(
      'scroll',
      () => {
        const y = window.scrollY;
        if (Math.abs(y - from) < 6) return;
        const inside = this.view.phone && (this.last?.getBoundingClientRect().top ?? 1) < 0;
        const typing = document.activeElement?.matches(LINE) ?? false;
        this.root.classList.toggle('filling', inside && (y > from || typing));
        from = y;
      },
      { passive: true },
    );
    // whoever comes to a line of the form by a jump or by its label sees the whole line
    this.form?.addEventListener('focusin', (event) => {
      if (this.view.phone && (event.target as Element).matches(LINE))
        this.root.classList.add('filling');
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

  /**
   * The ring is the zoom, and it turns under the hand one to one: the number you hold stays under the finger.
   * It keeps some of a flick, and settles on a scale if it stops close to one. At the last scale it meets
   * a stop. Pull past it, let go, and it runs all the way home.
   */
  private grip(): void {
    const ring = $<SVGElement>('.eye .grab');
    if (!ring) return;
    let held: { angle: number; z: number; speed: number; at: number; turning: boolean } | null =
      null;
    let from = { x: 0, y: 0 };
    const [top, bottom] = [STATIONS[0].z, STATIONS[LAST - 1]?.z ?? 0];
    const angle = (e: PointerEvent): number =>
      (Math.atan2(e.clientY - this.eye.y, e.clientX - this.eye.x) * 180) / Math.PI;
    const turnTo = (z: number): void => {
      const u = z <= bottom + 0.002 ? LAST - 1 : journeyForScale(z);
      window.scrollTo({ top: scrollAt(u, this.view.height, this.bands), behavior: 'instant' });
    };
    ring.addEventListener('pointerdown', (event) => {
      if (this.flat || this.released || calm.matches || event.button > 0) return;
      event.preventDefault();
      const turning = event.pointerType !== 'touch';
      const z = scaleAt(this.where());
      held = { angle: angle(event), z, speed: 0, at: event.timeStamp, turning };
      from = { x: event.clientX, y: event.clientY };
      ring.setPointerCapture(event.pointerId);
      this.root.classList.toggle('held', turning);
    });
    ring.addEventListener('pointermove', (event) => {
      if (!held) return;
      const now = angle(event);
      if (!held.turning) {
        // On a phone the ring lies right under the thumb. Up and down the thumb scrolls the page, and the ring
        // keeps out of it; only a finger that goes along the ring turns it.
        const [dx, dy] = [Math.abs(event.clientX - from.x), Math.abs(event.clientY - from.y)];
        if (Math.hypot(dx, dy) < 6) return;
        if (dy > dx) {
          held = null;
          return;
        }
        held.turning = true;
        held.angle = now;
        held.at = event.timeStamp;
        this.root.classList.add('held');
        return;
      }
      const step = ((((now - held.angle + 180) % 360) + 360) % 360) - 180;
      const dz = -step / DECADE;
      const dt = Math.max(0.004, (event.timeStamp - held.at) / 1000);
      held.angle = now;
      held.at = event.timeStamp;
      held.speed += (dz / dt - held.speed) * 0.35;
      held.z = clamp(held.z + dz, bottom - 1.2, top);
      this.pull = clamp((bottom - held.z) / 0.8);
      turnTo(Math.max(bottom, held.z));
      this.wake(200);
    });
    const drop = (event: PointerEvent): void => {
      if (!held) return;
      const { z, speed, at, turning } = held;
      held = null;
      if (!turning) return;
      this.root.classList.remove('held');
      const pulled = this.pull;
      this.pull = 0;
      this.turned();
      // the browser took the finger for a scroll: two hands on one page would pull it apart
      if (event.type !== 'pointerup') return;
      if (pulled > 0.3) {
        this.go(LAST, false);
        return;
      }
      const flick = event.timeStamp - at > 80 ? 0 : speed;
      let end = clamp(z + flick * 0.22, bottom, top);
      const near = STATIONS.slice(0, LAST).find((s) => Math.abs(s.z - end) < 0.42);
      if (near) end = near.z;
      const s = { z: Math.max(bottom, z) };
      if (Math.abs(s.z - end) < 0.01) return;
      this.travel = gsap.to(s, {
        z: end,
        duration: clamp(0.35 + Math.abs(s.z - end) * 0.3, 0.35, 0.9),
        ease: 'power3.out',
        onUpdate: () => turnTo(s.z),
        onComplete: () => (this.travel = null),
      });
    };
    ring.addEventListener('pointerup', drop);
    ring.addEventListener('pointercancel', drop);
  }

  /** A tap on the chip or on the mesh lets light in, and so does every button that says so. */
  private touch(): void {
    let from = { x: 0, y: 0 };
    this.hand?.addEventListener('pointerdown', (event) => {
      from = { x: event.clientX, y: event.clientY };
    });
    this.hand?.addEventListener('click', (event) => {
      // whoever was moving the lamp with a pressed button did not mean to press
      if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > 8) return;
      const i = Math.round(this.u);
      if (Math.abs(this.u - i) > 0.35 || this.released) return;
      // light on the chip and in the mesh; anywhere else a press on the picture goes on to the next scale
      if (i === 1 || i === 2) this.fire();
      else this.go(i + 1, false);
    });
    for (const b of $$('[data-beam], [data-cancel], [data-ones]'))
      b.addEventListener('click', () => this.fire());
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
      this.pointedAt = performance.now();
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
