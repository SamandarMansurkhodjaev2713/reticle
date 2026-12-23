import { gsap } from 'gsap';
import { clamp } from '../motion/curves';
import { MENU_DECADE } from '../pages/ring';
import { STATIONS } from '../state/journey';
import { $, $$, calm } from './dom';

export interface MenuHooks {
  /** Where the eyepiece is now, so the barrel can grow out of it. */
  from(): { x: number; y: number; r: number };
  station(): number;
  /** Returns false when the link should load a page instead. */
  go(station: number): boolean;
}

/** The menu is the barrel: it grows past the screen, turns, and its marks are the sections. */
export function menu(hooks: MenuHooks): void {
  const dialog = $<HTMLDialogElement>('.menu');
  const wheel = $('.wheel');
  const turn = $('.wheel .ring');
  const opener = $<HTMLButtonElement>('[data-menu]');
  if (!dialog || !wheel || !turn || !opener) return;
  const stops = $$<HTMLAnchorElement>('[data-stop]', dialog);
  const rest = $$('.aside, .hint, .shut, .sound', dialog);
  const middle = -4.5;
  const state = { spin: 0, grow: 1 };
  const angle = (i: number): number => ((STATIONS[i]?.power ?? 0) - middle) * MENU_DECADE;

  const draw = (): void => {
    const radius = wheel.offsetWidth / 2;
    turn.style.setProperty('--turn', `${90 - middle * MENU_DECADE + state.spin}deg`);
    turn.style.setProperty('--index', '90deg');
    stops.forEach((stop, i) => {
      const a = ((angle(i) + state.spin) * Math.PI) / 180;
      stop.style.setProperty('--px', `${Math.cos(a) * radius + 10}px`);
      stop.style.setProperty('--py', `${Math.sin(a) * radius}px`);
    });
  };

  const place = (): gsap.TweenVars => {
    const { x, y, r } = hooks.from();
    const box = wheel.getBoundingClientRect();
    return {
      x: x - box.left - box.width / 2,
      y: y - box.top - box.height / 2,
      scale: (r * 2.27) / box.width,
    };
  };

  const open = (): void => {
    dialog.showModal();
    gsap.set(wheel, { clearProps: 'transform' });
    stops.forEach((s, i) => {
      if (i === hooks.station()) s.setAttribute('aria-current', 'true');
      else s.removeAttribute('aria-current');
    });
    state.spin = 0;
    draw();
    stops[Math.max(0, hooks.station())]?.focus({ preventScroll: true });
    if (calm.matches) return;
    gsap.from(wheel, { ...place(), duration: 0.55, ease: 'power3.inOut' });
    gsap.fromTo(
      state,
      { spin: 70 },
      { spin: 0, duration: 0.8, ease: 'power3.out', onUpdate: draw },
    );
    gsap.fromTo([...stops, ...rest], { opacity: 0 }, { opacity: 1, duration: 0.2, delay: 0.3 });
  };
  const close = (then?: () => void): void => {
    const end = (): void => {
      dialog.close();
      gsap.set([wheel, ...stops, ...rest], { clearProps: 'transform,opacity' });
      then?.();
    };
    if (calm.matches) {
      end();
      return;
    }
    gsap.killTweensOf([wheel, state, ...stops, ...rest]);
    gsap.to([...stops, ...rest], { opacity: 0, duration: 0.12 });
    gsap.to(wheel, { ...place(), duration: 0.4, ease: 'power3.inOut', onComplete: end });
  };

  opener.addEventListener('click', open);
  for (const grab of $$<SVGElement>('.eye .grab')) grab.addEventListener('click', open);
  $('[data-close]', dialog)?.addEventListener('click', () => close());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  stops.forEach((stop, i) => {
    stop.addEventListener('click', (event) => {
      if (!hooks.go(-1)) return;
      event.preventDefault();
      close(() => hooks.go(i));
    });
  });

  // Turning: drag, wheel or arrow keys. The nearest mark falls into the index.
  const limit = angle(4) - angle(5);
  const settle = (): void => {
    const nearest = stops.reduce(
      (best, _, i) =>
        Math.abs(angle(i) + state.spin) < Math.abs(angle(best) + state.spin) ? i : best,
      0,
    );
    gsap.to(state, { spin: -angle(nearest), duration: 0.35, ease: 'power3.out', onUpdate: draw });
  };
  const nudge = (degrees: number): void => {
    gsap.killTweensOf(state);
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
    nudge(((event.clientY - held) / wheel.offsetWidth) * 115);
    held = event.clientY;
  });
  const release = (): void => {
    if (held !== null) settle();
    held = null;
  };
  wheel.addEventListener('pointerup', release);
  wheel.addEventListener('pointercancel', release);
  dialog.addEventListener('keydown', (event) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const order = [5, 0, 1, 2, 3, 4];
    const now = order.findIndex((i) => stops[i] === document.activeElement);
    stops[order[clamp(now + step, 0, 5)] ?? 0]?.focus();
  });
  window.addEventListener('resize', () => {
    if (dialog.open) draw();
  });
}
