export const $ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T | null => root.querySelector<T>(selector);
export const $$ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T[] => [...root.querySelectorAll<T>(selector)];

/** Asked each time: the language can change without the page loading again. */
export const russian = (): boolean => document.documentElement.lang === 'ru';
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

export const decimal = (value: number): string => {
  // halves go up, as in arithmetic by hand, and not wherever the sixteenth digit points
  const text = (Math.round((Math.abs(value) + 1e-9) * 100) / 100).toFixed(2);
  const signed = value < 0 && text !== '0.00' ? `−${text}` : text;
  return russian() ? signed.replace('.', ',') : signed;
};

const LANGUAGE = 'reticle:language';
/** For text that scripts wrote: called after the page changed its language. */
export const onLanguage = (listener: () => void): void =>
  document.addEventListener(LANGUAGE, listener);
export const languageChanged = (): boolean => document.dispatchEvent(new Event(LANGUAGE));
