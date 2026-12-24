export interface View {
  readonly width: number;
  readonly height: number;
  /** The same with the browser's own bar out of the way. Only the canvas reaches down there. */
  readonly tall: number;
  /** The upright staging: phones, and tablets held upright. */
  readonly phone: boolean;
}

export interface Layout {
  /** Centre and radius of the eyepiece, CSS pixels. */
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Where the lens points and how large 4 x 10^z metres is drawn; the barrel may sit off this axis. */
  readonly sx: number;
  readonly sy: number;
  readonly sr: number;
}

export const round = (x: number, y: number, r: number): Layout => ({
  x,
  y,
  r,
  sx: x,
  sy: y,
  sr: r,
});

/** Upright, how much lower the glass comes between two scales, as a share of the height. */
export const LOWER = 0.1;

/**
 * The atoms get the largest whole glass that fits between the header and the foot of the window, so the
 * scale bar and the ring are on screen in any browser. The camera points a little to the left of its middle:
 * seen at this angle, that puts the wall between crystal and glass in the middle of the picture.
 */
function whole(w: number, h: number, bar: number): Layout {
  const outer = Math.min((h - bar - 20) / 2, w * 0.3);
  const r = outer / 1.135;
  const x = Math.max(w * 0.61, Math.min(w - outer - 16, outer + w * 0.34));
  const y = bar + 6 + (h - bar - 20) / 2;
  const sr = r * 1.12;
  return { x, y, r, sx: x - sr * 0.26, sy: y, sr };
}

/**
 * The first glass: centre, radius, and where and how large the picture in it is. These lines lean on nothing
 * outside, because they also run in the page itself, before the script, and put the glass into the first paint.
 */
export const firstGlass = (
  w: number,
  h: number,
): readonly [number, number, number, number, number] => {
  if (w < 760 || (w <= 1000 && h >= w)) {
    // The glass is wider than the screen and runs off three of its edges.
    const rim = h * (h <= 700 ? 0.58 : 0.61);
    const r = Math.min(w * 1.02, h * 0.55);
    return [w / 2, rim - r, r, 64 + (rim - 64) * 0.53, Math.min(w, (rim - 64) * 0.9) * 0.66];
  }
  if (h < 480) return [w * 0.76, h * 0.57, h * 0.36, h * 0.57, h * 0.36];
  // a laptop window is lower than it looks in a design: the ring shrinks to fit it, the picture inside does not
  const bar = h <= 620 ? 62 : 76;
  const sr = Math.min(h, w * 0.62) * 0.445;
  const r = Math.min(sr, (h - bar - 20) / 2.27);
  const y = Math.min(Math.max(h * 0.595, bar + 6 + r * 1.135), h - 14 - r * 1.135);
  return [Math.min(w * 0.735, w - 16 - r * 1.135), y, r, y, sr];
};

/** Every scale gets its own staging: the eyepiece moves and changes size with the argument. */
export function layouts({ width: w, height: h, phone }: View): readonly Layout[] {
  const [fx, fy, fr, fsy, fsr] = firstGlass(w, h);
  const first: Layout = { x: fx, y: fy, r: fr, sx: fx, sy: fsy, sr: fsr };
  if (phone) {
    // The glass is wider than the screen and runs off three of its edges. Its lower rim is an arc
    // across the page, under the thumb, and the words stand below it.
    const top = 64;
    const short = h <= 700;
    // on a tablet the barrel is twice as thick, and the words need what it takes
    const wide = w >= 600;
    const r = Math.min(w * 1.02, h * 0.55);
    const lens = (share: number, sr: number, sy = 0.5, sx = 0.5): Layout => {
      const rim = h * share;
      const side = Math.min(w, (rim - top) * 0.9);
      return {
        x: w / 2,
        y: rim - r,
        r,
        sx: w * sx,
        sy: top + (rim - top) * sy,
        sr: side * sr,
      };
    };
    // on the mesh the strips run from the inputs above the rim to four plates under the header
    const rim = h * (short ? 0.73 : wide ? 0.735 : 0.77);
    const unit = (rim - 205) / 4.96;
    return [
      first,
      lens(short ? 0.58 : 0.64, 0.92, 0.5),
      { x: w / 2, y: rim - r, r, sx: w / 2, sy: 165 + unit * 1.16, sr: unit * 2 },
      lens(short || wide ? 0.565 : 0.63, 0.7, 0.48, 0.56),
      lens(short ? 0.64 : 0.67, 0.66, 0.5),
      { ...round(w * 0.5, h * 0.36, 24), sr: Math.min(w * 1.42, h * 0.64) },
    ];
  }
  if (h < 480) {
    // A phone on its side: the header takes a seventh of the height, so everything sits lower and smaller.
    const r = h * 0.36;
    return [
      first,
      round(w * 0.045 + r * 1.14, h * 0.57, r),
      { x: w / 2, y: h * 0.55, r, sx: w * 0.49, sy: h * 0.565, sr: Math.min(h * 0.6, w * 0.27) },
      { x: w * 0.79, y: h * 0.57, r, sx: w * 0.8, sy: h * 0.5, sr: r * 1.7 },
      whole(w, h, 56),
      { ...round(w * 0.77, h * 0.55, 24), sr: h * 0.74 },
    ];
  }
  const low = Math.min(h, w * 0.62);
  const r2 = low * 0.41;
  const r4 = low * 0.4;
  const bar = h <= 620 ? 62 : 76;
  // a laptop window is lower than it looks in a design: the ring shrinks to fit it, the picture inside does not
  const fit = (l: Layout): Layout => {
    const r = Math.min(l.r, (h - bar - 20) / 2 / 1.135);
    const y = Math.min(Math.max(l.y, bar + 6 + r * 1.135), h - 14 - r * 1.135);
    const x = Math.min(l.x, w - 16 - r * 1.135);
    return { ...l, x, r, y, sx: l.sx + x - l.x, sy: l.sy + y - l.y };
  };
  return [
    first,
    fit(round(w * 0.055 + r2 * 1.14, h * 0.565, r2)),
    {
      x: w / 2,
      y: h * 0.5,
      r: low * 0.44,
      sx: w * 0.495,
      sy: h * (h < 621 ? 0.52 : 0.54),
      sr: Math.min(h * 0.5, w * 0.27),
    },
    fit({ x: w * 0.71, y: h * 0.565, r: r4, sx: w * 0.73, sy: h * 0.5, sr: low * 0.68 }),
    whole(w, h, bar),
    { ...round(w * 0.67, h * 0.45, 40), sr: low * 0.86 },
  ];
}

/** Where on the barrel the index mark sits at each station, degrees clockwise from the top. */
export const INDEX = {
  desk: [-48, 48, 0, 44, -24, 0],
  phone: [180, 180, 180, 180, 180, 180],
} as const;

/** Two strips nobody sees, as tall as the smallest and the largest the window gets. */
let ruler: HTMLElement | null = null;

/**
 * A phone's address bar comes and goes while a finger scrolls. The picture is laid out for the window
 * with the bar in it and drawn a little further down, so nothing on the page moves when the bar does.
 */
export const viewNow = (): View => {
  if (!ruler) {
    ruler = document.createElement('i');
    ruler.className = 'ruler';
    ruler.append(document.createElement('i'));
    document.body.append(ruler);
  }
  const width = document.documentElement.clientWidth;
  const height = ruler.offsetHeight || window.innerHeight;
  const large = ruler.firstElementChild?.clientHeight ?? 0;
  const phone = width < 760 || (width <= 1000 && height >= width);
  return { width, height, tall: Math.max(height, large), phone };
};
