import { gsap } from 'gsap';
import { $, $$ } from './ui/dom';
import { request } from './ui/form';
import { Home } from './ui/home';
import { language } from './ui/language';
import { menu } from './ui/menu';
import { product } from './ui/product';
import { exposure, soundButtons } from './ui/sound';

// After a stall of the machine an animation goes on a tenth of a second further, not a thirtieth: a menu
// that closes in a third of a second has to close on a slow computer too.
gsap.ticker.lagSmoothing(300, 100);

const root = document.documentElement;
// The outline of the focus belongs to people who move it with a key. Escape and arrows are pressed by everybody.
window.addEventListener('pointerdown', () => root.classList.remove('keys'), true);
window.addEventListener('keydown', (e) => e.key === 'Tab' && root.classList.add('keys'), true);
soundButtons();
exposure();
product();
request();
language();

if (root.classList.contains('live')) new Home().start();
else {
  const dial = $('[data-menu]');
  menu({
    from: () => {
      const box = dial?.getBoundingClientRect();
      return { x: (box?.left ?? 0) + 16, y: (box?.top ?? 0) + 24, r: 16 };
    },
    station: () => -1,
    // these pages leave through ordinary links
    go: () => false,
  });
}

/** 404: the visitor finds the focus by hand. */
for (const knob of $$<HTMLInputElement>('[data-focus]')) {
  const heading = $('.lost h1');
  const SHARP = 64;
  const set = (): void =>
    heading?.style.setProperty(
      '--soft',
      `${(Math.abs(Number(knob.value) - SHARP) * 0.42).toFixed(1)}px`,
    );
  knob.addEventListener('input', set);
  set();
}
