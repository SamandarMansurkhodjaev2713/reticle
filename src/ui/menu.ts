import { gsap } from 'gsap';
import { clamp, mix, smooth } from '../motion/curves';
import { MENU_DECADE } from '../pages/ring';
import { STATIONS } from '../state/journey';
import { $, $$, calm } from './dom';
import { sound } from './sound';

export interface MenuHooks {
  /** Where the eyepiece is now, so the barrel can grow out of it. */
  from(): { x: number; y: number; r: number };
  station(): number;
  /** Returns false when the link should load a page instead. */
  go(station: number): boolean;
}

const OPEN = 0.72;
const CLOSE = 0.46;
/** The power of ten that sits level with the middle of the screen. */
const MIDDLE = -4.5;
const angle = (i: number): number => ((STATIONS[i]?.power ?? 0) - MIDDLE) * MENU_DECADE;
/** Top to bottom on the screen. */
const ORDER = [5, 0, 1, 2, 3, 4];

/**
 * The menu is the barrel: it grows past the screen, its scale spreads, and the sections stand on their marks.
 * Everything is a function of one number, `open`. Closing half way just turns that number round.
 */
export function menu(hooks: MenuHooks): void {
  const dialog = $<HTMLDialogElement>('.menu');
  const wheel = $('.wheel', dialog ?? document);
  const sheet = $('.sheet', dialog ?? document);
  const numbers = $<SVGElement>('.wheel .turn');
  const index = $<SVGElement>('.wheel .index');
  const opener = $<HTMLButtonElement>('[data-menu]');
  if (!dialog || !wheel || !sheet || !numbers || !index || !opener) return;
  const stops = $$<HTMLAnchorElement>('[data-stop]', dialog);
  const rest = $$('.aside a, .hint, .shut, .sound', dialog);
  const views = $$<HTMLImageElement>('.glass img', dialog);
  /** The eyepiece on the page. While the menu is open the barrel is here, and it cannot be in two places. */
  const live = $('.eye');
  const state = { open: 0, spin: 0, index: 0 };
  /** The wheel at full size, and what it grows out of. Measured once, when the menu opens. */
  let box = { x: 0, y: 0, r: 1 };
  let from = { x: 0, y: 0, r: 1 };
  let opening = false;
  let attempt = 0;
  let looked = -1;

  const measure = (): void => {
    wheel.style.transform = '';
    const { left, top, width } = wheel.getBoundingClientRect();
    box = { x: left + width / 2, y: top + width / 2, r: width / 2 };
    from = hooks.from();
  };

  const draw = (): void => {
    const { open } = state;
    const grown = smooth(0, 0.78, open);
    const scale = mix(1, (from.r * 1.135) / box.r, 1 - grown);
    const x = (from.x - box.x) * (1 - grown);
    const y = (from.y - box.y) * (1 - grown);
    const turned = state.spin + (1 - smooth(0.05, 1, open)) * 64;
    wheel.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(4)})`;
    sheet.style.opacity = smooth(0, 0.42, open).toFixed(3);
    // it is drawn, almost clear, a frame before it moves, so its first step does not wait for it
    wheel.style.opacity = Math.max(0.004, smooth(0, 0.07, open)).toFixed(3);
    if (live) live.style.opacity = open > 0 ? (1 - smooth(0.04, 0.12, open)).toFixed(3) : '';
    numbers.style.transform = `rotate(${(90 - MIDDLE * MENU_DECADE + turned).toFixed(2)}deg)`;
    index.style.transform = `rotate(${(90 + state.index + turned).toFixed(2)}deg)`;
    ORDER.forEach((i, place) => {
      const stop = stops[i];
      if (!stop) return;
      const a = ((angle(i) + turned) * Math.PI) / 180;
      // every name comes into focus as its mark swings into place
      const sharp = smooth(0.26 + place * 0.035, 0.54 + place * 0.045, open);
      stop.style.setProperty('--px', `${(x + Math.cos(a) * box.r * scale + 10).toFixed(1)}px`);
      stop.style.setProperty('--py', `${(y + Math.sin(a) * box.r * scale).toFixed(1)}px`);
      stop.style.opacity = sharp.toFixed(3);
      stop.style.filter = sharp < 1 ? `blur(${((1 - sharp) * 9).toFixed(1)}px)` : '';
    });
    for (const r of rest) r.style.opacity = smooth(0.5, 0.85, open).toFixed(3);
  };

  const fetchView = (i: number): Promise<void> => {
    const view = views[i];
    if (!view) return Promise.resolve();
    if (!view.src && view.dataset['src']) view.src = view.dataset['src'];
    return view.decode();
  };

  /** The index slides to a section, and the glass shows what is seen there. */
  const look = (i: number, quick = false): Promise<void> => {
    if (i < 0 || i === looked) return Promise.resolve();
    looked = i;
    // the picture is decoded before it appears, so turning to it never waits for it
    dialog.classList.toggle('instant', quick);
    const shown = fetchView(i).then(
      () => views.forEach((view, n) => view.classList.toggle('seen', n === looked)),
      () => undefined,
    );
    if (quick || calm.matches) {
      // the browser puts the focus on the first section by itself, and the index is already on its way there
      gsap.killTweensOf(state, 'index');
      state.index = angle(i);
      draw();
      return shown;
    }
    sound.play((s) => s.notch(0.6));
    gsap.to(state, {
      index: angle(i),
      duration: 0.42,
      ease: 'power3.out',
      overwrite: 'auto',
      onUpdate: draw,
    });
    return shown;
  };

  const run = (to: 0 | 1, then?: () => void): void => {
    opening = to === 1;
    sound.play((s) => s.barrel(opening));
    opener.setAttribute('aria-expanded', String(opening));
    const end = (): void => {
      draw();
      if (!opening) {
        dialog.close();
        // Safari does not focus a button it clicks, so it has nothing to give the focus back to
        opener.focus({ preventScroll: true });
      } else views.forEach((_, i) => void fetchView(i).catch(() => undefined));
      then?.();
    };
    if (calm.matches) {
      gsap.killTweensOf(state);
      state.open = to;
      end();
      return;
    }
    gsap.to(state, {
      open: to,
      duration: (to ? OPEN : CLOSE) * Math.abs(to - state.open),
      // a heavy ring in a hurry: most of the way in the first quarter of a second, then it coasts
      ease: to ? 'power2.out' : 'power1.in',
      overwrite: 'auto',
      onUpdate: draw,
      onComplete: end,
    });
  };

  const open = (): void => {
    if (!dialog.open) dialog.showModal();
    measure();
    state.spin = 0;
    looked = -1;
    const here = hooks.station();
    stops.forEach((s, i) => {
      if (i === here) s.setAttribute('aria-current', 'true');
      else s.removeAttribute('aria-current');
    });
    const seen = look(Math.max(0, here), true);
    draw();
    stops[Math.max(0, here)]?.focus({ preventScroll: true });
    // the glass keeps its picture: the menu waits for its own, but never long enough to be noticed
    const start = ++attempt;
    opening = true;
    opener.setAttribute('aria-expanded', 'true');
    void Promise.race([seen, new Promise((r) => setTimeout(r, 120))]).then(() =>
      requestAnimationFrame(() => {
        if (start === attempt && dialog.open && opening) run(1);
      }),
    );
  };
  const close = (then?: () => void): void => {
    from = hooks.from();
    run(0, then);
  };

  // a hand on its way to the button is time enough to fetch one picture
  const warm = (): void => void fetchView(Math.max(0, hooks.station())).catch(() => undefined);
  for (const type of ['pointerenter', 'pointerdown', 'focus'] as const)
    opener.addEventListener(type, warm);
  opener.addEventListener('click', open);
  // a press on the ring opens it out into the menu; a turn of the ring ends in a click too, and must not
  for (const grab of $$<SVGElement>('.eye .grab')) {
    let from = { x: 0, y: 0 };
    let moved = 0;
    grab.addEventListener('pointerdown', (event) => {
      from = { x: event.clientX, y: event.clientY };
      moved = 0;
    });
    grab.addEventListener('pointermove', (event) => {
      moved = Math.max(moved, Math.hypot(event.clientX - from.x, event.clientY - from.y));
    });
    grab.addEventListener('click', () => {
      if (moved < 6) open();
    });
  }
  $('[data-close]', dialog)?.addEventListener('click', () => (opening ? close() : run(1)));
  const turn = (event: Event): void => {
    event.preventDefault();
    if (opening) close();
    else run(1);
  };
  // A browser lets a page refuse `cancel` only once per click, so a second Escape would shut the
  // menu in one frame. The key is taken before that; `cancel` is left for the back gesture.
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') turn(event);
  });
  dialog.addEventListener('cancel', turn);
  dialog.addEventListener('close', () => {
    gsap.killTweensOf(state);
    state.open = 0;
    opening = false;
    attempt++;
    if (live) live.style.opacity = '';
    opener.setAttribute('aria-expanded', 'false');
  });
  stops.forEach((stop, i) => {
    stop.addEventListener('focus', () => void look(i));
    stop.addEventListener('pointerenter', () => void look(i));
    stop.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || !hooks.go(-1)) return;
      event.preventDefault();
      close(() => hooks.go(i));
    });
  });

  // Turning: drag, wheel or arrow keys. The nearest mark falls level with the middle.
  const limit = angle(4) - angle(5);
  const settle = (): void => {
    const nearest = stops.reduce(
      (best, _, i) =>
        Math.abs(angle(i) + state.spin) < Math.abs(angle(best) + state.spin) ? i : best,
      0,
    );
    void look(nearest);
    gsap.to(state, {
      spin: -angle(nearest),
      duration: 0.35,
      ease: 'power3.out',
      overwrite: 'auto',
      onUpdate: draw,
    });
  };
  const nudge = (degrees: number): void => {
    gsap.killTweensOf(state, 'spin');
    state.spin = clamp(state.spin + degrees, -limit / 2, limit / 2);
    draw();
  };
  let timer = 0;
  dialog.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      nudge(-event.deltaY * 0.06);
      clearTimeout(timer);
      timer = window.setTimeout(settle, 160);
    },
    { passive: false },
  );
  let held: number | null = null;
  wheel.addEventListener('pointerdown', (event) => {
    held = event.clientY;
    wheel.setPointerCapture(event.pointerId);
  });
  wheel.addEventListener('pointermove', (event) => {
    if (held === null) return;
    nudge(((event.clientY - held) / (box.r * 2)) * 115);
    held = event.clientY;
  });
  const release = (): void => {
    if (held !== null) settle();
    held = null;
  };
  wheel.addEventListener('pointerup', release);
  wheel.addEventListener('pointercancel', release);
  // A click on the bare page closes the menu, and so does a push towards the edge it came from.
  let push: { x: number; y: number } | null = null;
  dialog.addEventListener('pointerdown', (event) => {
    const inside = event.target instanceof Node && wheel.contains(event.target);
    push = inside ? null : { x: event.clientX, y: event.clientY };
  });
  dialog.addEventListener('pointerup', (event) => {
    if (!push || !opening) return;
    const [dx, dy] = [event.clientX - push.x, event.clientY - push.y];
    push = null;
    const bare = event.target === sheet && Math.hypot(dx, dy) < 8;
    if (bare || (dx < -64 && Math.abs(dx) > Math.abs(dy) * 1.6)) close();
  });
  dialog.addEventListener('keydown', (event) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const now = ORDER.findIndex((i) => stops[i] === document.activeElement);
    stops[ORDER[clamp(now + step, 0, 5)] ?? 0]?.focus();
  });
  window.addEventListener('resize', () => {
    if (!dialog.open) return;
    measure();
    draw();
  });
}
