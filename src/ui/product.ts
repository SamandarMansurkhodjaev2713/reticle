import { inputs } from '../state/inputs';
import { cancelFirst, type Inputs, multiply, propagate } from '../state/optics';
import { $$, decimal, onLanguage } from './dom';

/** The two inputs and the two independent answers. Works on the scale and in the document alike. */
export function product(): void {
  const sliders = $$<HTMLInputElement>('[data-input]');
  if (!sliders.length) return;
  const values = $$('[data-value]');
  const light = $$<HTMLOutputElement>('[data-light]');
  const sum = $$<HTMLOutputElement>('[data-sum]');

  const show = (now: Inputs): void => {
    const pick = (key: string | undefined): number => now[key === 'b' ? 1 : 0];
    for (const s of sliders) {
      const v = pick(s.dataset['input']);
      if (Number(s.value) !== v) s.value = String(v);
      s.setAttribute('aria-valuetext', decimal(v));
    }
    for (const o of values) o.textContent = decimal(pick(o.dataset['value']));
    const travelled = propagate(now).outputs;
    const multiplied = multiply(now);
    light.forEach((o, i) => (o.value = decimal(travelled[i] ?? 0)));
    sum.forEach((o, i) => (o.value = decimal(multiplied[i] ?? 0)));
  };
  inputs.listen(show);
  onLanguage(() => show(inputs.get()));
  for (const s of sliders) {
    s.addEventListener('input', () => {
      const [a, b] = inputs.get();
      const v = Number(s.value);
      inputs.set(s.dataset['input'] === 'b' ? [a, v] : [v, b]);
    });
  }
  for (const b of $$('[data-cancel]')) b.addEventListener('click', () => inputs.set(cancelFirst()));
  for (const b of $$('[data-ones]')) b.addEventListener('click', () => inputs.set([1, 1]));
}
