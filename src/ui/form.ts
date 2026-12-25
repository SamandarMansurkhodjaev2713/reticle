import { kept, visit } from '../state/store';
import { $, $$, calm, onLanguage } from './dom';
import { sound } from './sound';

interface Errors {
  readonly name: string;
  readonly email: string;
  readonly lab: string;
  readonly use: string;
  readonly send: string;
}
type Field = Exclude<keyof Errors, 'send'>;
const RULES: Record<Field, (v: string) => boolean> = {
  name: (v) => v.length > 0,
  email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v),
  lab: (v) => v.length > 0,
  use: (v) => v.length > 9,
};
const FIELDS = Object.keys(RULES) as Field[];
const DELAY = 900;
/** Tells the kit beside the form how many lines are in order. */
export const PROGRESS = 'reticle:progress';
/** A request was made, or taken back. */
export const REQUEST = 'reticle:request';

/** The answers of an earlier visit. Only this browser has them. */
type Answers = Partial<Record<Field, string>>;
function read(text: string | null): Answers | null {
  try {
    return JSON.parse(text ?? '') as Answers;
  } catch {
    return null;
  }
}
const filed = (): Answers | null => read(kept.get('request'));

/** Every page says whose chip it is; the page with the form also gives the answers back. */
function remember(): void {
  const mine = filed();
  document.documentElement.classList.toggle('asked', mine !== null);
  for (const line of $$('[data-mine]'))
    line.textContent = mine ? (line.dataset['mine'] ?? '').replace('{lab}', mine.lab ?? '') : '';
  document.dispatchEvent(new Event(REQUEST));
}

/** Demo form: it checks, pretends to send, can fail on purpose, and keeps every answer. */
export function request(): void {
  remember();
  onLanguage(remember);
  const form = $<HTMLFormElement>('.request form');
  const ask = $('.ask');
  const done = $('.done');
  const failed = $('.failed');
  const button = $<HTMLButtonElement>('button[type=submit]', form ?? document);
  if (!form || !ask || !done || !failed || !button) return;
  const texts = (): Errors => JSON.parse(form.dataset['errors'] ?? '{}') as Errors;
  let errors = texts();
  const control = (f: Field): HTMLInputElement | HTMLTextAreaElement | null =>
    $<HTMLInputElement>(`#${f}`, form);
  const value = (f: Field): string => control(f)?.value.trim() ?? '';
  const label = $('span', button);
  let idle = label?.textContent ?? '';

  const check = (f: Field): boolean => {
    const ok = RULES[f](value(f));
    const note = $(`#${f}-error`, form);
    if (note) note.textContent = ok ? '' : errors[f];
    if (ok) control(f)?.removeAttribute('aria-invalid');
    else control(f)?.setAttribute('aria-invalid', 'true');
    return ok;
  };
  const progress = (): void => {
    const ready = FIELDS.filter((f) => RULES[f](value(f))).length;
    document.dispatchEvent(new CustomEvent(PROGRESS, { detail: ready }));
  };
  const answers = (): string =>
    JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f, value(f)])));
  const fill = (from: Answers): void => {
    for (const f of FIELDS) {
      const box = control(f);
      if (box) box.value = from[f] ?? '';
    }
    // whoever listens starts after this script
    window.setTimeout(progress, 0);
  };
  for (const f of FIELDS) {
    control(f)?.addEventListener('input', progress);
    // half a request survives a look at another page
    control(f)?.addEventListener('input', () => visit.set('draft', answers()));
    control(f)?.addEventListener('input', () => {
      if (control(f)?.hasAttribute('aria-invalid')) check(f);
    });
  }

  const busy = (on: boolean): void => {
    button.setAttribute('aria-busy', String(on));
    if (label) label.textContent = on ? (button.dataset['busy'] ?? idle) : idle;
  };
  /** The marks on the button slip out of line: this exposure did not take. */
  const miss = (): void => {
    sound.play((s) => s.miss());
    button.classList.add('missed');
    window.setTimeout(() => button.classList.remove('missed'), 320);
  };
  const flip = (sent: boolean): void => {
    ask.hidden = sent;
    done.hidden = !sent;
    document.documentElement.classList.toggle('sent', sent);
  };

  const address = (): void => {
    const note = $('[data-for]', done);
    if (!note) return;
    note.textContent = (form.dataset['done'] ?? '')
      .replace('{name}', value('name'))
      .replace('{lab}', value('lab'));
  };
  onLanguage(() => {
    errors = texts();
    for (const f of FIELDS) if (control(f)?.hasAttribute('aria-invalid')) check(f);
    if (failed.textContent) failed.textContent = errors.send;
    if (!done.hidden) address();
    idle = label?.textContent ?? '';
    if (button.getAttribute('aria-busy') === 'true') busy(true);
  });

  const before = filed();
  const draft = read(visit.get('draft'));
  if (before) {
    fill(before);
    address();
    flip(true);
  } else if (draft) fill(draft);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (button.getAttribute('aria-busy') === 'true') return;
    failed.textContent = '';
    const wrong = FIELDS.filter((f) => !check(f));
    if (wrong[0]) {
      miss();
      control(wrong[0])?.focus();
      return;
    }
    busy(true);
    window.setTimeout(() => {
      busy(false);
      const fail = $<HTMLInputElement>('[name=fail]', form);
      if (fail?.checked) {
        fail.checked = false;
        miss();
        failed.textContent = errors.send;
        failed.focus();
        return;
      }
      kept.set('request', answers());
      visit.set('draft', '');
      remember();
      address();
      sound.play((s) => s.answer());
      flip(true);
      done.focus({ preventScroll: true });
      // the answer is shorter than the form, so without this it would land above the window
      done.scrollIntoView({ block: 'start', behavior: 'instant' });
    }, DELAY);
  });
  // it opens downwards, and at the end of the page that is below the window
  const demo = $<HTMLDetailsElement>('details', form);
  demo?.addEventListener('toggle', () => {
    if (demo.open)
      demo.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'instant' : 'smooth' });
  });
  for (const b of $$('[data-change]')) {
    b.addEventListener('click', () => {
      flip(false);
      control('name')?.focus();
    });
  }
  for (const b of $$('[data-again]')) {
    b.addEventListener('click', () => {
      form.reset();
      kept.set('request', '');
      visit.set('draft', '');
      remember();
      progress();
      flip(false);
      control('name')?.focus();
    });
  }
}
