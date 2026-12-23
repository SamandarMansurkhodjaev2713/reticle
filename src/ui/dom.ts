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
  const text = `${value < -0.004 ? '−' : ''}${Math.abs(value).toFixed(2)}`;
  return russian() ? text.replace('.', ',') : text;
};

const LANGUAGE = 'reticle:language';
/** For text that scripts wrote: called after the page changed its language. */
export const onLanguage = (listener: () => void): void =>
  document.addEventListener(LANGUAGE, listener);
export const languageChanged = (): boolean => document.dispatchEvent(new Event(LANGUAGE));
