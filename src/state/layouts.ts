export interface View {
  readonly width: number;
  readonly height: number;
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

/** Every scale gets its own staging: the eyepiece moves and changes size with the argument. */
export function layouts({ width: w, height: h, phone }: View): readonly Layout[] {
  if (phone) {
    const top = 64;
    const free = h - top;
    const r1 = Math.min(w * 0.435, free * 0.27);
    const r2 = Math.min(w * 0.435, free * 0.26);
    const r4 = Math.min(w * 0.4, free * 0.21);
    // what the table above and the sliders below leave for the mesh
    const short = h <= 700;
    const ceiling = short ? 250 : 282;
    const floor = h - (short ? 163 : 254);
    return [
      round(w / 2, top + r1 * 1.15, r1),
      round(w / 2, h - r2 * 1.15 - Math.max(20, (h - 600) * 0.34), r2),
      {
        x: w / 2,
        y: h * 0.47,
        r: w * 0.44,
        sx: w / 2,
        sy: ceiling + (floor - ceiling) * 0.46,
        sr: Math.min(w * 0.5, (floor - ceiling) * 0.49),
      },
      short
        ? { ...round(w * 0.6, h * 0.385, h * 0.148), sr: h * 0.23 }
        : { ...round(w * 0.56, h * 0.42, r4), sr: r4 * 1.55 },
      {
        x: w / 2,
        y: h * 1.02,
        r: Math.min(w * 0.98, h * 0.5),
        sx: w * 0.52,
        sy: h * 0.72,
        sr: w * 0.5,
      },
      { ...round(w * 0.55, h * 0.3, 24), sr: Math.min(w * 0.86, h * 0.4) },
    ];
  }
  if (h < 480) {
    // A phone on its side: the header takes a seventh of the height, so everything sits lower and smaller.
    const r = h * 0.36;
    return [
      round(w * 0.76, h * 0.57, r),
      round(w * 0.045 + r * 1.14, h * 0.57, r),
      { x: w / 2, y: h * 0.55, r, sx: w * 0.49, sy: h * 0.565, sr: Math.min(h * 0.6, w * 0.27) },
      { x: w * 0.79, y: h * 0.57, r, sx: w * 0.8, sy: h * 0.5, sr: r * 1.7 },
      {
        x: w * 0.52,
        y: h * 0.45 + w * 0.6 * 1.135,
        r: w * 0.6,
        sx: w * 0.52,
        sy: h * 0.78,
        sr: h * 0.42,
      },
      { ...round(w * 0.77, h * 0.55, 24), sr: h * 0.74 },
    ];
  }
  const low = Math.min(h, w * 0.62);
  const r1 = low * 0.445;
  const r2 = low * 0.41;
  const r4 = low * 0.4;
  return [
    round(w * 0.735, h * 0.595, r1),
    round(w * 0.055 + r2 * 1.14, h * 0.565, r2),
    {
      x: w / 2,
      y: h * 0.5,
      r: low * 0.44,
      sx: w * 0.495,
      sy: h * (h < 621 ? 0.52 : 0.54),
      sr: Math.min(h * 0.5, w * 0.27),
    },
    { x: w * 0.655, y: h * 0.565, r: r4, sx: w * 0.675, sy: h * 0.5, sr: low * 0.68 },
    {
      x: w * 0.54,
      y: h * 0.33 + w * 0.62 * 1.135,
      r: w * 0.62,
      sx: w * 0.56,
      sy: h * 0.68,
      sr: h * 0.46,
    },
    { ...round(w * 0.67, h * 0.45, 40), sr: low * 0.86 },
  ];
}

/** Where on the barrel the index mark sits at each station, degrees clockwise from the top. */
export const INDEX = { desk: [-48, 48, 0, 44, -24, 0], phone: [0, 0, 0, 0, 0, 0] } as const;

export const viewNow = (): View => {
  const width = document.documentElement.clientWidth;
  const height = window.innerHeight;
  return { width, height, phone: width < 760 || (width <= 1000 && height >= width) };
};
