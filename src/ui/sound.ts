import { RoomSound } from '../audio/room';
import { inputs } from '../state/inputs';
import { $$, onLanguage } from './dom';

export const sound = new RoomSound();

/** Off until asked for. Every sound button on the page shows the same state. */
export function soundButtons(): void {
  const buttons = $$<HTMLButtonElement>('[data-sound]');
  const show = (on: boolean): void => {
    for (const b of buttons) {
      b.setAttribute('aria-pressed', String(on));
      const text = on ? b.dataset['on'] : b.dataset['off'];
      if (text) b.textContent = text;
    }
  };
  for (const b of buttons) {
    b.addEventListener('click', () => {
      void sound.toggle().then(show, () => show(false));
    });
  }
  onLanguage(() => show(sound.on));
  inputs.listen((now) => sound.set(now));
}

/** Pressing an alignment mark exposes it: one white flash, 80 ms, and a shutter click. */
export function exposure(): void {
  document.addEventListener('click', (event) => {
    const mark = event.target instanceof Element ? event.target.closest('.mark') : null;
    if (!mark) return;
    sound.click(0.3);
    mark.classList.remove('exposed');
    requestAnimationFrame(() => mark.classList.add('exposed'));
    window.setTimeout(() => mark.classList.remove('exposed'), 160);
  });
}
