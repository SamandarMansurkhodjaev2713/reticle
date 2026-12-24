import { STATIONS } from '../state/journey';

/** Degrees of barrel per power of ten. */
export const DECADE = 21;
/** In the menu the scale is tighter and runs downwards, so all six stops are in view. */
export const MENU_DECADE = -9.5;
const BAND = 1.135;
const RADIUS = 200;
const point = (degrees: number, r: number): string => {
  const a = ((degrees - 90) * Math.PI) / 180;
  return `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
};
export const sup = (power: number): string =>
  `10${power < 0 ? '⁻' : ''}${[...String(Math.abs(power))].map((d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)] ?? '').join('')}`;

/** An arrow beside the mark: this ring turns, and both ways. */
const way = (side: number): string =>
  `<g transform="rotate(${side * 10.5}) translate(${side * 1.5} ${-(RADIUS + 17.5)})"><path class="way" d="M${-2.2 * side} -4.4L${2.2 * side} 0L${-2.2 * side} 4.4"/></g>`;

/** The engraved scale. Powers of ten sit DECADE degrees apart, so turning the barrel is the zoom itself. */
export function scale(decade = DECADE): string {
  const outer = RADIUS * BAND;
  let ticks = '';
  let numbers = '';
  for (let e = -10; e <= 1; e++) {
    if (e < 1) {
      for (let m = 2; m < 10; m++) {
        const at = (e + Math.log10(m)) * decade;
        ticks += `M${point(at, RADIUS + 1.5)}L${point(at, RADIUS + (m === 5 ? 10 : 6.5))}`;
      }
    }
    ticks += `M${point(e * decade, RADIUS + 1.5)}L${point(e * decade, RADIUS + 6)}`;
    const stop = STATIONS.some((s) => s.power === e);
    const digits = (way: string, turn = ''): string =>
      `<text class="${way}${stop ? ' stop' : ''}"${turn}>${sup(e)}</text>`;
    // Where the scale is read at the lower rim, the numbers stand the other way up. They are turned in the
    // drawing and not by a style: browsers do not agree on the middle of a line of text.
    const both =
      decade === DECADE
        ? digits('up') + digits('low', ' transform="rotate(180 0 -4)"')
        : digits('up');
    numbers += `<g transform="rotate(${e * decade}) translate(0 ${-(RADIUS + 11.5)})">${both}</g>`;
  }
  const box = `viewBox="${-outer} ${-outer} ${outer * 2} ${outer * 2}"`;
  // two pictures, so the numbers can turn as a layer without being drawn again
  return `<div class="ring" aria-hidden="true"><svg class="turn" ${box}><path d="${ticks}"/>${numbers}</svg><svg class="index" ${box}><circle class="grab" r="${(RADIUS + outer) / 2}" stroke-width="${outer - RADIUS}"/><path d="M0 ${-RADIUS + 1}L-5 ${-RADIUS + 11}H5Z"/>${way(-1)}${way(1)}</svg></div>`;
}
