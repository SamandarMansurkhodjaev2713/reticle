export const $ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T | null => root.querySelector<T>(selector);
export const $$ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T[] => [...root.querySelectorAll<T>(selector)];

export const russian = document.documentElement.lang === 'ru';
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

export const decimal = (value: number): string => {
  const text = `${value < -0.004 ? '−' : ''}${Math.abs(value).toFixed(2)}`;
  return russian ? text.replace('.', ',') : text;
};
