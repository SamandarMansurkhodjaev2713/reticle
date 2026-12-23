import type { Inputs } from './optics';
import { kept } from './store';

type Listener = (inputs: Inputs) => void;
const listeners = new Set<Listener>();

function restore(): Inputs {
  const [a, b] = (kept.get('inputs') ?? '').split(',').map(Number);
  const fine = (v: number | undefined): v is number => v !== undefined && Math.abs(v) <= 1;
  return fine(a) && fine(b) && (a !== 0 || b !== 0) ? [a, b] : [0.8, 0.35];
}
let current: Inputs = restore();

export const inputs = {
  get: (): Inputs => current,
  set(next: Inputs): void {
    current = next;
    kept.set('inputs', next.join(','));
    for (const listener of listeners) listener(next);
  },
  listen(listener: Listener): void {
    listeners.add(listener);
    listener(current);
  },
};
