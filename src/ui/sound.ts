import { RoomSound } from '../audio/room';
import { inputs } from '../state/inputs';
import { multiply } from '../state/optics';
import { kept } from '../state/store';
import { $$, onLanguage } from './dom';

export const sound = new RoomSound();

/**
 * Off until asked for, and the choice is kept. Every sound button on the page shows the same state.
 * The one in the header is a meter: four bars, as high as the light on the four outputs.
 */
export function soundButtons(): void {
  const buttons = $$<HTMLButtonElement>('[data-sound]');
  const show = (): void => {
    for (const b of buttons) {
      b.setAttribute('aria-pressed', String(sound.on));
      const text = sound.on ? b.dataset['on'] : b.dataset['off'];
      if (text) b.textContent = text;
    }
  };
  for (const b of buttons) {
    b.addEventListener('click', () => {
      const on = !sound.on;
      kept.set('sound', on ? '1' : '0');
      sound.turn(on).then(
        () => sound.play((s) => s.turret()),
        // no sound card: the button goes back to what is true
        () => void sound.turn(false).finally(show),
      );
      show();
    });
  }
  if (kept.get('sound') === '1') {
    sound.remember();
    show();
    const start = (event: Event): void => {
      if (event.target instanceof Element && event.target.closest('[data-sound]')) return;
      for (const type of ['pointerup', 'keydown'] as const) window.removeEventListener(type, start);
      if (sound.on) sound.turn(true).catch(() => undefined);
    };
    for (const type of ['pointerup', 'keydown'] as const) window.addEventListener(type, start);
  }
  document.addEventListener('visibilitychange', () => void sound.follow());
  onLanguage(show);
  inputs.listen((now) => {
    sound.set(now);
    const heights = multiply(now);
    for (const b of buttons)
      heights.forEach((y, i) =>
        b.style.setProperty(`--y${i}`, Math.min(1, Math.abs(y)).toFixed(3)),
      );
  });
}

/** Pressing an alignment mark exposes it: one white flash, 80 ms, and a shutter click. */
export function exposure(): void {
  document.addEventListener('click', (event) => {
    const mark = event.target instanceof Element ? event.target.closest('.mark') : null;
    if (!mark) return;
    sound.play((s) => s.shutter());
    mark.classList.remove('exposed');
    requestAnimationFrame(() => mark.classList.add('exposed'));
    window.setTimeout(() => mark.classList.remove('exposed'), 160);
  });
}
