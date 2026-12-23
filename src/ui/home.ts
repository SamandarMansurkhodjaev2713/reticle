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
import { $, $$, calm, russian } from './dom';
import { PROGRESS } from './form';
import { menu } from './menu';
import { sound } from './sound';

const UNITS = [
  [1, russian ? 'м' : 'm'],
  [1e-3, russian ? 'мм' : 'mm'],
  [1e-6, russian ? 'мкм' : 'µm'],
  [1e-9, russian ? 'нм' : 'nm'],
] as const;
/** Frames slower than this, for this many in a row, mean the picture is too expensive. */
const SLOW = 24;
const PATIENCE = 30;

interface Eye {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** The dive: reads the scroll, moves the eyepiece, focuses the words. One frame loop, asleep when nothing moves. */
export class Home {
  private readonly root = document.documentElement;
  private readonly eyeBox = $('.eye');
  private readonly hand = $('.hand');
  private readonly words = $$('.words');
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
  private lastTop = 0;
  private u = 0;
  private station = -1;
  private frame = 0;
  private before = 0;
  private drawn = 0;
  private slow = 0;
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
  private readonly intro = { defocus: 0, x: 0, y: 0, cross: 0, cx: 0, cy: 0 };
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
    requestAnimationFrame(() => requestAnimationFrame(() => void this.load()));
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
    try {
      const { Scene } = await import('../gl/scene');
      this.scene = new Scene(context, this.view, inputs.get());
    } catch {
      this.plain();
      return;
    }
    inputs.listen((now) => {
      this.scene?.setInputs(now, this.u < 2.1 || this.u > 4.4);
      this.wake(300);
    });
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.plain();
    });
    this.wake(1500);
    this.introduce();
    this.root.classList.add('ready');
    const idle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 600));
    idle(() => this.askBench(), { timeout: 4000 });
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
    const base = this.root.lang === 'ru' ? '../' : './';
    this.scene.loadBench(base).then(
      () => this.wake(400),
      () => {
        this.benchAsked = false;
      },
    );
  }

  private introduce(): void {
    if (this.u > 0.02 || calm.matches || visit.get('seen')) return;
    visit.set('seen', '1');
    const r = this.eye.r;
    const s = this.intro;
    this.opening = gsap
      .timeline({ onUpdate: () => this.wake(80), onComplete: () => (this.opening = null) })
      .set(s, { defocus: 1.5, x: -r * 0.34, y: r * 0.26, cross: 1, cx: r * 0.42, cy: -r * 0.3 })
      .to(s, { cx: -r * 0.12, cy: r * 0.08, duration: 0.7, ease: 'power2.inOut' })
      .to(s, { x: r * 0.05, y: -r * 0.04, duration: 0.8, ease: 'power2.inOut' }, 0.15)
      .to(s, { cx: 0, cy: 0, x: 0, y: 0, duration: 0.5, ease: 'power2.out' }, 0.95)
      // past the focus, then back to it, as a hand on the knob would
      .to(s, { defocus: -0.7, duration: 0.95, ease: 'power1.inOut' }, 0.2)
      .to(s, { defocus: 0.22, duration: 0.4, ease: 'sine.inOut' })
      .to(s, { defocus: 0, duration: 0.35, ease: 'sine.out' })
      .to(s, { cross: 0, duration: 0.3 }, '-=0.2');
  }

  private settle(): void {
    this.opening?.progress(1);
    this.travel?.kill();
    this.travel = null;
  }

  private measure(): void {
    this.view = viewNow();
    const y = window.scrollY;
    this.bands = this.sections.map((s) => {
      const box = s.getBoundingClientRect();
      return { top: box.top + y, height: box.height };
    });
    this.lastTop = (this.last?.getBoundingClientRect().top ?? 0) + y;
    const all = layouts(this.view);
    const [first, second] = [all[0], all[1]];
    if (first && second) {
      this.root.style.setProperty('--col-1', `${first.x - first.r * 1.135 - 26}px`);
      this.root.style.setProperty('--col-2', `${second.x + second.r * 1.135 + 40}px`);
      this.root.style.setProperty('--under-1', `${first.y + first.r * 1.135 + 18}px`);
    }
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
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    if (document.hidden) return;
    const gap = Math.min(100, now - this.before);
    this.before = now;
    const target = this.where();
    const goal = calm.matches ? Math.round(target) : target;
    const moving =
      Math.abs(goal - this.u) > 0.0004 || now < this.awakeUntil || this.opening !== null;
    // At rest the light still travels, but thirty frames a second are enough to see it.
    const alive = !calm.matches && this.u < 3.4;
    if (!moving && now - this.drawn < 30) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    const dt = Math.min(0.1, (now - this.drawn) / 1000);
    this.drawn = now;
    if (!calm.matches) this.clock += dt;
    if (calm.matches && goal !== this.u) this.dissolve(goal);
    else this.u = calm.matches ? goal : approach(this.u, goal, dt, 0.09);
    if (Math.abs(goal - this.u) < 0.0004) this.u = goal;

    const sway = calm.matches || this.view.phone === false ? 0 : 0.12;
    this.pointer.x = approach(
      this.pointer.x,
      this.aim.x + Math.sin(this.clock * 0.5) * sway,
      dt,
      0.16,
    );
    this.pointer.y = approach(this.pointer.y, this.aim.y, dt, 0.16);
    this.turn.x += this.turn.vx * dt;
    this.turn.vx = Math.abs(this.turn.vx) < 0.01 ? 0 : this.turn.vx * Math.exp(-dt / 0.35);

    this.lit = approach(this.lit, this.litGoal, dt, 0.25);

    this.place();
    this.budget(gap, moving);
    const turning =
      this.turn.vx !== 0 ||
      Math.hypot(this.pointer.x - this.aim.x, this.pointer.y - this.aim.y) > 0.004 + sway;
    if (moving || alive || turning) this.frame = requestAnimationFrame(this.tick);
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

  private budget(gap: number, moving: boolean): void {
    if (!moving || !this.scene || gap > 90) return;
    this.slow = gap > SLOW ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow < PATIENCE) return;
    this.slow = 0;
    this.scene.lower();
  }

  private place(): void {
    const { u, view } = this;
    const past = clamp((window.scrollY - (this.lastTop - view.height)) / view.height);
    if (u > 2.6) this.askBench();
    let shot: Shot | null = null;
    if (this.scene) {
      shot = this.scene.draw({
        u,
        time: this.clock,
        pointer: [this.pointer.x, this.pointer.y],
        pan: [this.intro.x, this.intro.y],
        defocus: this.intro.defocus,
        turn: [this.turn.x, this.turn.y],
        past,
        lit: this.lit,
      });
      this.eye = shot.eye;
    } else {
      const first = layouts(view)[Math.round(u)];
      if (first) this.eye = first;
    }
    this.barrel(shot);
    this.focusWords(past);
    if (shot) this.overlay(shot);
    sound.move(scaleAt(u), 1 - smooth(0.25, 0.7, Math.abs(u - 2)));
    this.arrive(Math.round(u));
  }

  private barrel(shot: Shot | null): void {
    const { u, eye, view } = this;
    const box = this.eyeBox;
    if (!box) return;
    const open = shot?.eye.open ?? 0;
    const i = Math.min(LAST - 1, Math.floor(u));
    const index = INDEX[view.phone ? 'phone' : 'desk'];
    const at = mix(index[i] ?? 0, index[i + 1] ?? 0, smooth(0.1, 0.9, u - i));
    const z = scaleAt(u);
    const set = (name: string, value: string): void => box.style.setProperty(name, value);
    set('--ex', `${eye.x.toFixed(1)}px`);
    set('--ey', `${eye.y.toFixed(1)}px`);
    set('--er', (eye.r / 100).toFixed(4));
    set('--turn', `${(at - z * DECADE).toFixed(2)}deg`);
    set('--index', `${at.toFixed(2)}deg`);
    set(
      '--ring',
      String((1 - smooth(0, 0.12, open)) * (shot?.barrel ?? 1) * smooth(60, 120, eye.r)),
    );
    set('--cross', String(this.intro.cross));
    set('--cx', `${this.intro.cx}px`);
    set('--cy', `${this.intro.cy}px`);
    this.dial?.style.setProperty('--dial', `${(-z * 36).toFixed(1)}deg`);
    if (this.hand) {
      const reach = Math.max(eye.r, open * Math.hypot(view.width, view.height));
      this.hand.style.setProperty('--ex', `${eye.x}px`);
      this.hand.style.setProperty('--ey', `${eye.y}px`);
      this.hand.style.setProperty('--er', String(u > 4.6 ? 0 : reach / 100));
    }
  }

  private focusWords(past: number): void {
    this.words.forEach((w, i) => {
      const away = Math.abs(this.u - i);
      // words leave before the barrel starts to move; the mesh fills the window, so it clears first
      const show = i === 2 ? 1 - smooth(0.08, 0.17, away) : 1 - smooth(0.16, 0.28, away);
      const lit = show > 0.02;
      w.classList.toggle('on', show > 0.5 && !(i === LAST && past > 0.4));
      w.style.setProperty('--show', show.toFixed(3));
      w.style.setProperty(
        '--soft',
        lit && show < 0.99 ? `${((1 - show) * (this.view.phone ? 9 : 16)).toFixed(1)}px` : '0px',
      );
      if (i === LAST) w.style.setProperty('--past', past.toFixed(3));
    });
  }

  private overlay(shot: Shot): void {
    const { u, view } = this;
    // scale bar
    const bar = this.eyeBox;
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
    if (this.barText)
      this.barText.textContent = `${String(Number((length / unit[0]).toPrecision(2))).replace('.', russian ? ',' : '.')} ${unit[1]}`;
    // small windows have no gap left for it on the mesh
    const crowded = (view.phone || view.height < 480) && shot.eye.open > 0.2;
    bar?.style.setProperty('--bw', `${(length * perMetre).toFixed(1)}px`);
    // with the frame open the middle belongs to the buttons, so the bar moves to a gap between strips
    const aside = smooth(0.3, 1, shot.eye.open);
    const low = Math.min(shot.eye.y + shot.eye.r * 0.7, view.height - 62);
    bar?.style.setProperty('--bx', `${mix(shot.eye.sx, view.width * 0.63, aside).toFixed(1)}px`);
    bar?.style.setProperty('--by', `${mix(low, view.height * 0.73, aside).toFixed(1)}px`);
    bar?.style.setProperty(
      '--bar-on',
      crowded ? '0' : String(1 - smooth(LAST - 0.36, LAST - 0.28, u)),
    );

    // names on the chip
    const near = 1 - smooth(0.1, 0.24, Math.abs(u - 1));
    if (this.scene && near > 0) {
      const stem = view.phone ? 26 : 44;
      this.scene.tags(shot).forEach(({ x, y }, i) => {
        const tag = this.tags[i];
        if (!tag) return;
        const w = tag.offsetWidth;
        const left = clamp(x - w / 2, 10, view.width - w - 10);
        tag.style.transform = `translate(${left}px, ${y - stem - tag.offsetHeight}px)`;
        tag.style.setProperty('--stem', `${stem}px`);
        tag.style.opacity = String(near);
      });
    } else for (const tag of this.tags) tag.style.opacity = '0';

    // inputs lie on their own waveguides, outputs at the ends of theirs
    const mesh = this.words[2];
    if (this.scene && mesh && Math.abs(u - 2) < 0.45) {
      const { enter, leave } = this.scene.rails(shot);
      const side = Math.min(44, Math.max(16, view.width * 0.025));
      const set = (name: string, value: number): void =>
        mesh.style.setProperty(name, `${value.toFixed(1)}px`);
      set('--ix', side);
      set('--iw', Math.max(150, (enter[0]?.x ?? 0) - side - 6));
      set('--iy', enter[0]?.y ?? 0);
      set('--jy', enter[1]?.y ?? 0);
      leave.forEach((p, i) => set(`--o${i}`, p.y));
      set('--otop', $('.head', mesh)?.offsetHeight ?? 0);
      if (view.phone) this.leads(mesh, shot);
    }
  }

  /** Upright, the table is wider than the block, so a thin line takes every column to its own rail. */
  private leads(mesh: HTMLElement, shot: Shot): void {
    const { scene, view } = this;
    const table = $('.outs', mesh);
    const play = $('.play', mesh);
    if (!scene || !table || !play) return;
    const top = table.offsetTop + table.offsetHeight;
    const reach = Math.min(40, view.height * 0.045);
    const line = scene.crossing(shot, top + reach, 1).map(({ x, y }, i) => {
      const column = $$('li', table)[i];
      const from = (column?.offsetLeft ?? 0) + (column?.offsetWidth ?? 0) / 2;
      return `M${from.toFixed(1)} ${top - 1}V${top + 7}L${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    $('.leads path', mesh)?.setAttribute('d', line.join(''));
    const note = $('.note', mesh);
    const floor = note?.offsetHeight ? note.offsetTop : play.offsetTop;
    const enter = scene.crossing(shot, floor - 18, -1);
    $$('.end', mesh).forEach((end, i) => {
      const { x = 0, y = 0 } = enter[i] ?? {};
      end.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    });
  }

  private arrive(i: number): void {
    if (this.turntable) this.turntable.hidden = this.u < LAST - 0.03;
    if (i === this.station) return;
    const first = this.station < 0;
    this.station = i;
    const station = STATIONS[i];
    if (!station) return;
    if (this.power) this.power.textContent = sup(station.power);
    if (!first) history.replaceState(history.state, '', `#${station.id}`);
  }

  private listen(): void {
    window.addEventListener('scroll', () => this.wake(), { passive: true });
    window.addEventListener('resize', () => {
      const i = this.station;
      const { width } = this.view;
      this.measure();
      this.scene?.resize(this.view);
      if (this.view.width !== width && window.scrollY < this.lastTop - this.view.height)
        this.jump(i);
      this.wake(200);
    });
    document.addEventListener('visibilitychange', () => {
      this.before = this.drawn = performance.now();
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
