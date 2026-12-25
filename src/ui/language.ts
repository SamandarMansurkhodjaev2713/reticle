import { kept } from '../state/store';
import { $, $$, calm, languageChanged, russian } from './dom';
import { sound } from './sound';

/** Both languages come out of one template, so their trees match node for node. */
const ATTRIBUTES = [
  'aria-label',
  'lang',
  'hreflang',
  'href',
  'src',
  'data-src',
  'alt',
  'data-on',
  'data-off',
  'data-busy',
  'data-errors',
  'data-done',
  'data-say',
  'data-mine',
];
const PARTS = ['.top', '.menu', '.tags', '.dims', '.reach', 'main', '.foot', '.say'];
const HEAD = [
  'meta[name=description]',
  'meta[property="og:title"]',
  'meta[property="og:description"]',
  'link[rel=alternate][hreflang=en]',
  'link[rel=alternate][hreflang=ru]',
];

/** The window is exposed field by field, each scanned the other way, as a stepper does it. */
const ROWS = 4;
const SCAN = 820;
const STAGGER = 0.16;
const PASS = 1 - STAGGER * (ROWS - 1);

const pages = new Map<string, Promise<Document>>();

function fetchPage(url: string): Promise<Document> {
  const key = url.split('#')[0] ?? url;
  let page = pages.get(key);
  if (!page) {
    page = fetch(key).then(async (answer) => {
      if (!answer.ok) throw new Error(String(answer.status));
      return new DOMParser().parseFromString(await answer.text(), 'text/html');
    });
    page.catch(() => pages.delete(key));
    pages.set(key, page);
  }
  return page;
}

function translate(from: Element, to: Element): void {
  for (const name of ATTRIBUTES) {
    const value = from.getAttribute(name);
    if (value !== null && to.getAttribute(name) !== value) to.setAttribute(name, value);
  }
  const [a, b] = [from.childNodes, to.childNodes];
  // a script has filled or emptied this one; whoever did it will write it again
  if (a.length !== b.length) return;
  a.forEach((node, i) => {
    const mine = b[i];
    if (node instanceof Element && mine instanceof Element) translate(node, mine);
    else if (node instanceof Text && mine instanceof Text && mine.data !== node.data)
      mine.data = node.data;
  });
}

function apply(page: Document, url: string | null): void {
  // first the address: relative links below are resolved against it
  // it is the same place on the page, so the new entry remembers it too
  if (url) history.pushState(history.state, '', url);
  document.documentElement.lang = page.documentElement.lang;
  document.title = page.title;
  for (const selector of HEAD) {
    const [from, to] = [page.head.querySelector(selector), document.head.querySelector(selector)];
    for (const name of ['content', 'href']) {
      const value = from?.getAttribute(name);
      if (value) to?.setAttribute(name, value);
    }
  }
  for (const selector of PARTS) {
    const [from, to] = [page.querySelector(selector), $(selector)];
    if (from && to) translate(from, to);
  }
  kept.set('lang', document.documentElement.lang);
  languageChanged();
  const say = $('.say');
  if (say) say.textContent = say.dataset['say'] ?? '';
}

/** How far field `row` is exposed at time t, 0 to 1. The stage moves at constant speed. */
const exposed = (row: number, t: number): number =>
  Math.min(1, Math.max(0, (t - row * STAGGER) / PASS));

/** Everything already exposed, as one outline. Each field is joined to the left edge by a line of no width. */
function outline(t: number): string {
  const points: string[] = [];
  for (let row = 0; row < ROWS; row++) {
    const p = exposed(row, t) * 100;
    const [left, right] = row % 2 ? [100 - p, 100] : [0, p];
    const [top, bottom] = [row, row + 1].map((r) => `${(r / ROWS) * 100}%`);
    points.push(
      `0% ${top}`,
      `${left}% ${top}`,
      `${right}% ${top}`,
      `${right}% ${bottom}`,
      `${left}% ${bottom}`,
      `${left}% ${top}`,
      `0% ${top}`,
    );
  }
  return `polygon(${points.join(',')})`;
}

/** The photomask: a chrome plate with a slot of light behind it, one for every field. */
function plates(): HTMLElement {
  const box = document.createElement('div');
  box.className = 'mask';
  box.setAttribute('aria-hidden', 'true');
  for (let row = 0; row < ROWS; row++) {
    const plate = document.createElement('i');
    plate.style.top = `${(row / ROWS) * 100}%`;
    plate.style.height = `${100 / ROWS}%`;
    const turned = row % 2 ? ' scaleX(-1)' : '';
    const [from, to] = row % 2 ? ['14px', '-100vw'] : ['-14px', '100vw'];
    plate.animate(
      [{ transform: `translateX(${from})${turned}` }, { transform: `translateX(${to})${turned}` }],
      { duration: SCAN * PASS, delay: SCAN * STAGGER * row, fill: 'both' },
    );
    plate.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 90,
      delay: SCAN * (STAGGER * row + PASS),
      fill: 'forwards',
    });
    box.append(plate);
    window.setTimeout(
      () => sound.play((s) => s.scan(row, (SCAN * PASS) / 1000)),
      SCAN * STAGGER * row,
    );
  }
  return box;
}

let running: ViewTransition | null = null;

const cyrillic = (): Promise<unknown> =>
  Promise.all(
    [
      '900 40px Dela',
      '500 19px Commissioner',
      '600 19px Commissioner',
      '800 19px Commissioner',
    ].map((font) => document.fonts.load(font, 'Ж')),
  ).catch(() => undefined);

async function change(url: string, push: boolean): Promise<void> {
  const page = await fetchPage(url);
  // otherwise the first Russian frame would be set in a spare font
  if (page.documentElement.lang === 'ru') await cyrillic();
  const target = push ? url : null;
  if (calm.matches) {
    apply(page, target);
    return;
  }
  running?.skipTransition();
  let mask: HTMLElement | null = null;
  const expose = (): void => {
    apply(page, target);
    mask = plates();
    // an open menu is above everything in the body, so the plates go inside it
    ($<HTMLDialogElement>('.menu[open]') ?? document.body).append(mask);
  };
  const clean = (): void => mask?.remove();
  if (!('startViewTransition' in document)) {
    expose();
    window.setTimeout(clean, SCAN + 120);
    return;
  }
  const transition = document.startViewTransition(expose);
  running = transition;
  const over = (): void => {
    clean();
    if (running === transition) running = null;
  };
  transition.finished.then(over, over);
  await transition.ready.then(
    () => {
      const turns = [...Array(ROWS).keys()].flatMap((r) => [r * STAGGER, r * STAGGER + PASS]);
      const times = [...new Set([0, ...turns, 1])].sort((a, b) => a - b);
      document.documentElement.animate(
        times.map((offset) => ({ offset, clipPath: outline(offset) })),
        { duration: SCAN, fill: 'both', pseudoElement: '::view-transition-new(root)' },
      );
    },
    () => undefined,
  );
}

/** The switch stays a real link. With a script the other language is exposed over this one, and nothing is lost. */
export function language(): void {
  const links = $$<HTMLAnchorElement>('[data-lang]');
  const warm = (): void => {
    const link = links[0];
    if (!link) return;
    fetchPage(link.href).catch(() => undefined);
    // by the time somebody presses, everything the other language needs is here
    if (!russian()) void cyrillic();
  };
  for (const link of links) {
    link.addEventListener('pointerenter', warm);
    link.addEventListener('focus', warm);
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      // Safari does not focus a link it clicks; a reader has to stay where the switch is
      link.focus({ preventScroll: true });
      const { href } = link;
      change(href + location.hash, true).catch(() => location.assign(href));
    });
  }
  window.addEventListener('popstate', () => {
    const wanted = /\/ru(\/|$)/.test(location.pathname);
    if (wanted === russian()) return;
    change(location.href, false).catch(() => location.reload());
  });
  window.setTimeout(warm, 3500);
}
