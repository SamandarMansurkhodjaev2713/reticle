// Draws the two printed surfaces of the product as line art: the copper, gold and silkscreen of the board,
// and the metal and oxide of the die. Chromium is the pen because it is already here for the tests.
// node art/print.mjs   writes public/models/board.webp and public/models/die.webp, both lossless
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const board = JSON.parse(readFileSync(new URL('board.json', import.meta.url), 'utf8'));
const face = readFileSync(new URL('../public/fonts/mona.woff2', import.meta.url)).toString('base64');

const browser = await chromium.launch();
const page = await browser.newPage();
await page.evaluate(async (face) => {
  const font = new FontFace('Mona', `url(data:font/woff2;base64,${face})`, { weight: '200 900', stretch: '75% 125%' });
  document.fonts.add(await font.load());
  globalThis.random = ((s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646)(20261);
  // each channel is drawn as its own grey picture, then packed: lossy chroma would smear them together
  globalThis.pack = async (layers) => {
    const [w, h] = [layers[0].canvas.width, layers[0].canvas.height];
    const parts = layers.map((l) => l.getImageData(0, 0, w, h).data);
    const out = new ImageData(w, h);
    for (let i = 0; i < out.data.length; i += 4) {
      parts.forEach((p, c) => (out.data[i + c] = p[i]));
      out.data[i + 3] = 255;
    }
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d').putImageData(out, 0, 0);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 1 })).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(s);
  };
  /** A pen in the drawing's own units, zero in the middle, y up. */
  globalThis.sheet = (w, h, width, height) => {
    const pen = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    pen.fillRect(0, 0, w, h);
    pen.setTransform(w / width, 0, 0, -h / height, w / 2, h / 2);
    return pen;
  };
  globalThis.ink = (pen, v) => (pen.fillStyle = pen.strokeStyle = `rgb(${Math.round(v * 255)} 0 0)`);
  globalThis.box = (pen, x, y, w, h, v) => { ink(pen, v); pen.fillRect(x - w / 2, y - h / 2, w, h); };
  globalThis.dot = (pen, x, y, r, v) => { ink(pen, v); pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fill(); };
  globalThis.line = (pen, points, w, v) => {
    ink(pen, v); pen.lineWidth = w; pen.lineJoin = 'round'; pen.lineCap = 'round';
    pen.beginPath(); points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y))); pen.stroke();
  };
  globalThis.write = (pen, text, x, y, size, v, logo = false, align = 'left') => {
    pen.save(); pen.translate(x, y); pen.scale(size / 100, -size / 100); ink(pen, v);
    pen.textAlign = align;
    pen.font = `${logo ? '900' : '600'} 100px Mona, sans-serif`;
    pen.canvas.fontStretch = 'expanded';
    pen.letterSpacing = logo ? '-4px' : '3px';
    if (logo) pen.scale(1.22, 1);
    pen.fillText(text, 0, 0); pen.restore();
  };
}, face);

/** Red: 0 laminate, 0.3 copper pour under the mask, 0.6 a trace, 1 bare gold. Green: silkscreen, and holes where red is 1 too. */
const drawBoard = (b) => {
  const W = 2560, H = Math.round((W * b.size[1]) / b.size[0]);
  const cu = sheet(W, H, ...b.size), silk = sheet(W, H, ...b.size);
  const [POUR, TRACE, GOLD] = [0.3, 0.6, 1];
  const [hw, hh] = [b.size[0] / 2, b.size[1] / 2];
  box(cu, 0, 0, b.size[0] - 0.03, b.size[1] - 0.03, POUR);
  const via = (x, y, r = 0.0062) => {
    dot(cu, x, y, r + 0.004, 0); dot(cu, x, y, r, GOLD); dot(silk, x, y, r * 0.52, 1);
  };
  const tented = (x, y) => { dot(cu, x, y, 0.0055, 0.62); dot(cu, x, y, 0.0026, 0.1); };
  const pads = [];
  const pad = (x, y, w, h) => pads.push([x, y, w, h]);

  // moats between supply planes
  for (const p of [
    [[0.42, hh], [0.42, 0.3], [0.56, 0.22], [hw, 0.22]],
    [[-0.62, hh], [-0.62, 0.5], [-0.52, 0.42], [0.42, 0.42]],
    [[-hw, -0.36], [-0.95, -0.36], [-0.62, -0.42], [-0.56, -0.5], [-0.56, -hh]],
    [[0.44, -hh], [0.44, -0.44], [0.5, -0.38], [0.86, -0.38], [0.86, -0.27], [hw, -0.27]],
  ]) line(cu, p, 0.0075, 0);
  // stitching along the edge and over the pour
  for (let x = -hw + 0.03; x < hw; x += 0.05) for (const s of [-1, 1]) tented(x, s * (hh - 0.028));
  for (let y = -hh + 0.05; y < hh; y += 0.05) for (const s of [-1, 1]) tented(s * (hw - 0.028), y);
  for (let i = 0; i < 520; i++) {
    const [x, y] = [Math.round((random() * 2 - 1) * hw / 0.025) * 0.025, Math.round((random() * 2 - 1) * hh / 0.025) * 0.025];
    if (Math.abs(x) < hw - 0.04 && Math.abs(y) < hh - 0.04) tented(x, y);
  }

  // traces: parallel copies of one path, mitred, so a bus turns as a router turns it
  const PITCH = 0.0068, WIDE = 0.0032;
  const beside = (path, d) => path.map((p, i) => {
    const dir = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const u = i ? dir(path[i - 1], p) : dir(p, path[1]), v = i < path.length - 1 ? dir(p, path[i + 1]) : u;
    const n = [-(u[1] + v[1]), u[0] + v[0]], k = 2 / (n[0] ** 2 + n[1] ** 2);
    return [p[0] + n[0] * k * d, p[1] + n[1] * k * d];
  });
  const lines = [];
  for (const { n, path } of b.buses) for (let i = 0; i < n; i++) lines.push(beside(path, (i - (n - 1) / 2) * PITCH));
  // the eight optical inputs share a clock, so their copper is tuned to one length with meanders
  const { n, from, to, y, pitch } = b.tuned;
  for (let i = 0; i < n; i++) {
    const k = i - (n - 1) / 2, y0 = y + k * PITCH, y1 = y + k * pitch, step = 0.013, path = [[from, y0], [from - 0.03, y0]];
    let x = from - 0.03 - Math.abs(y1 - y0); path.push([x, y1]);
    const waves = 4 + Math.round(Math.abs(k) * -0.7 + 9), amp = 0.0095;
    x -= 0.02 + 0.02 * (i % 2); path.push([x, y1]);
    for (let j = 0; j < waves; j++) { path.push([x, y1 + amp], [x - step / 2, y1 + amp], [x - step / 2, y1 - amp * 0.2], [x - step, y1 - amp * 0.2]); x -= step; }
    path.push([x, y1], [to + 0.02 * Math.abs(k), y1]); lines.push(path);
  }
  for (const l of lines) line(cu, l, WIDE + 0.0062, 0);
  for (const l of lines) line(cu, l, WIDE, TRACE);
  for (const l of lines.slice(-n)) via(...l.at(-1));

  // pads and outlines
  const frame = (x, y, w, h, corner = 0) => {
    const [a, c] = [w / 2, h / 2];
    if (!corner) { line(silk, [[x - a, y - c], [x + a, y - c], [x + a, y + c], [x - a, y + c], [x - a, y - c]], 0.0028, 0.9); return; }
    for (const s of [-1, 1]) for (const t of [-1, 1]) line(silk, [[x + s * a, y + t * (c - corner)], [x + s * a, y + t * c], [x + s * (a - corner), y + t * c]], 0.0032, 0.9);
  };
  const name = (text, x, y, size = 0.026, align = 'center') => write(silk, text, x, y, size, 0.9, false, align);
  for (const { ref, kind, x, y, w, h } of b.chips) {
    const leads = (side, count, len) => {
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count - 0.5;
        if (side === 'x') for (const s of [-1, 1]) pad(x + s * (w / 2 + 0.024), y + t * h, len, 0.0105);
        else for (const s of [-1, 1]) pad(x + t * w, y + s * (h / 2 + 0.024), 0.0105, len);
      }
    };
    if (kind === 'qfp') { leads('x', 11, 0.034); leads('y', 11, 0.034); }
    if (kind === 'soic') leads('x', 9, 0.034);
    if (kind === 'soicv') leads('y', Math.round(w / 0.021), 0.034);
    if (kind === 'qfn') { for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { const t = ((i + 0.5) / 6 - 0.5) * 0.09; pad(x + s * 0.052, y + t, 0.016, 0.008); pad(x + t, y + s * 0.052, 0.008, 0.016); } }
    const m = kind === 'lid' ? 0.03 : kind === 'qfn' ? 0.04 : 0.1;
    frame(x, y, w + (kind.startsWith('soicv') ? 0.02 : m), h + (kind === 'soic' ? 0.02 : m), 0.026);
    dot(silk, x - w / 2 - 0.062 + (kind === 'qfn' || kind === 'lid' ? 0.026 : 0), y + h / 2 + 0.03 - (kind === 'soicv' ? 0.02 : 0), 0.0062, 0.9);
    name(ref, x + w / 2 + (kind === 'soicv' ? 0.022 : 0.03), y - h / 2 - (kind === 'soicv' ? 0.0 : 0.062), 0.028, 'left');
  }
  for (const [ref, x, y] of b.coils) { for (const s of [-1, 1]) pad(x + s * 0.033, y, 0.02, 0.05); frame(x, y, 0.094, 0.082); name(ref, x - 0.056, y - 0.01, 0.024, 'right'); }
  for (const [ref, x, y] of b.cans) { for (const s of [-1, 1]) pad(x + s * 0.032, y, 0.028, 0.014); frame(x, y, 0.082, 0.074, 0.02); name(ref, x, y - 0.062, 0.022); write(silk, '+', x - 0.052, y + 0.012, 0.03, 0.9, false, 'center'); }
  for (const [ref, x, y] of b.crystals) { frame(x, y, 0.09, 0.066); for (const s of [-1, 1]) for (const t of [-1, 1]) pad(x + s * 0.028, y + t * 0.019, 0.018, 0.013); name(ref, x, y + 0.042, 0.024); }
  for (const [ref, x, y, k] of b.headers) { frame(x, y, k * 0.0254 + 0.012, 0.064); for (let i = 0; i < k; i++) for (const s of [-1, 1]) via(x + (i - (k - 1) / 2) * 0.0254, y + s * 0.0127, 0.0085); name(ref, x - k * 0.0127 - 0.014, y - 0.01, 0.026, 'right'); }
  for (const [ref, x, y] of b.buttons) { for (const s of [-1, 1]) for (const t of [-1, 1]) pad(x + s * 0.036, y + t * 0.022, 0.02, 0.013); frame(x, y, 0.066, 0.066); name(ref, x, y - 0.055, 0.024); write(silk, 'RESET', x, y + 0.042, 0.022, 0.9, false, 'center'); }
  for (const [, x, y] of b.lamps) { pad(x, y - 0.009, 0.011, 0.008); pad(x, y + 0.009, 0.011, 0.008); }
  const counts = { C: 4, R: 1 };
  for (const { ref, from: [ax, ay], to: [bx, by], n, turn, size } of b.rows) {
    for (let i = 0; i < n; i++) {
      const [x, y, d] = [ax + ((bx - ax) * i) / (n - 1), ay + ((by - ay) * i) / (n - 1), size * 0.44];
      for (const s of [-1, 1]) turn ? pad(x, y + s * d, size * 0.56, size * 0.42) : pad(x + s * d, y, size * 0.42, size * 0.56);
      counts[ref]++;
    }
    name(`${ref}${counts[ref] - n}`, ax - (turn ? 0.022 : 0.026), ay - 0.008, 0.02, 'right');
    // a few of them reach down to an inner plane
    for (let i = 0; i < n; i += 2) { const [x, y] = [ax + ((bx - ax) * i) / (n - 1), ay + ((by - ay) * i) / (n - 1)]; tented(x + (turn ? 0 : size * 1.25), y + (turn ? size * 1.3 : 0)); }
  }
  for (const [x, y, w, h] of pads) box(cu, x, y, w + 0.007, h + 0.007, 0);
  for (const [x, y, w, h] of pads) { box(cu, x, y, w, h, GOLD); box(silk, x, y, w, h, 0); }
  // clock lines carry no mask: it would slow the edges
  for (const y of [-0.6, -0.7]) { const p = [[1.15, y], [0.95, y]]; line(cu, p, 0.022, 0); line(cu, p, 0.0085, GOLD); via(0.95, y, 0.008); }
  // camera marks for the pick-and-place machine
  for (const [x, y] of [[-1.02, 0.76], [1.02, -0.77], [-1.02, -0.77]]) { dot(cu, x, y, 0.02, 0); dot(cu, x, y, 0.0095, GOLD); }
  // test points, lettered
  'ABCDE'.split('').forEach((c, i) => { const x = -0.6 + i * 0.045; dot(cu, x, 0.475, 0.014, 0); dot(cu, x, 0.475, 0.0095, GOLD); write(silk, c, x, 0.496, 0.02, 0.9, false, 'center'); });
  for (const w of b.words) write(silk, w.text, w.x, w.y, w.size, 0.94, w.logo, w.center ? 'center' : 'left');
  // Lettering that sits on top of the parts. It is read straight down, so it shares the picture with the board.
  for (const { kind, x, y, w, h, mark } of b.chips) {
    const m = Math.min(w, h) * (kind === 'soicv' ? 0.17 : kind === 'lid' ? 0.1 : 0.135), wide = kind === 'lid' ? w - 0.09 : w - 0.03;
    box(silk, x, y, w - 0.012, h - 0.012, 0);
    mark.forEach((text, i) => write(silk, text, x - wide / 2 + 0.004, y + ((mark.length - 1) / 2 - i) * m * 1.45 - m * 0.36, m * (i ? 0.9 : 1), i ? 0.62 : 0.72));
  }
  for (const [, x, y] of b.coils) { box(silk, x, y, 0.064, 0.064, 0); write(silk, '100', x, y - 0.009, 0.026, 0.6, false, 'center'); }
  for (const [, x, y] of b.cans) { box(silk, x, y, 0.064, 0.064, 0); ink(silk, 1); silk.beginPath(); silk.arc(x, y, 0.027, 2.1, 4.18); silk.fill(); write(silk, '47', x + 0.006, y + 0.003, 0.017, 1, false, 'center'); write(silk, '16V', x + 0.008, y - 0.015, 0.015, 1, false, 'center'); }
  for (const [, x, y] of b.crystals) { box(silk, x, y, 0.066, 0.046, 0); write(silk, '25.000', x, y - 0.006, 0.016, 0.7, false, 'center'); }
  for (const [, x, y, k] of b.headers) box(silk, x, y, k * 0.0254, 0.0508, 0);
  // serial sticker with a data matrix: a white patch with the pattern left out of it
  const [sx, sy] = [0.22, -0.755];
  box(silk, sx, sy, 0.2, 0.07, 0.98);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) if (j === 0 || i === 0 || (i === 11 && j % 2) || (j === 11 && i % 2 === 0) || (i < 11 && j < 11 && random() < 0.48)) box(silk, sx - 0.088 + i * 0.0048, sy - 0.0264 + j * 0.0048, 0.0049, 0.0049, 0.05);
  write(silk, 'DK-1 07/64', sx - 0.02, sy + 0.006, 0.02, 0.05); write(silk, 'QC 11.26', sx - 0.02, sy - 0.018, 0.018, 0.05);
  return pack([cu, silk]);
};

/** Red: how much metal there is. Green: how thick the oxide is, which the eye reads as colour. Millimetres. */
const drawDie = () => {
  const [W, H] = [26, 20], K = 64;
  const metal = sheet(W * K, H * K, W, H), oxide = sheet(W * K, H * K, W, H);
  const both = (x, y, w, h, m, o) => { box(metal, x, y, w, h, m); box(oxide, x, y, w, h, o); };
  both(0, 0, W, H, 0.3, 0.32);
  // dummy tiles keep the polisher flat wherever nothing else is drawn
  for (let x = -12.9; x < 12.9; x += 0.16) for (let y = -9.9; y < 9.9; y += 0.16) box(metal, x, y, 0.095, 0.095, 0.42);
  // seal ring, twice
  for (const [e, w] of [[0.38, 0.07], [0.24, 0.03]]) { ink(metal, 0.95); metal.lineWidth = w; metal.strokeRect(-13 + e, -10 + e, W - 2 * e, H - 2 * e); }
  // the electronics: rows of memory, logic, converters
  const cells = (x, y, w, h) => {
    both(x, y, w, h, 0.34, 0.5 + random() * 0.1);
    for (let v = y - h / 2 + 0.04; v < y + h / 2; v += 0.055) for (let u = x - w / 2; u < x + w / 2;) { const l = 0.02 + random() * 0.09; box(metal, u + l / 2, v, l * 0.8, 0.032, 0.2 + random() * 0.6); u += l; }
    for (let v = y - h / 2; v <= y + h / 2; v += 0.33) line(metal, [[x - w / 2, v], [x + w / 2, v]], 0.018, 0.85);
  };
  const memory = (x, y, w, h) => {
    const o = 0.62 + random() * 0.16; both(x, y, w, h, 0.5, o);
    const n = 2 + Math.floor(random() * 2);
    for (let i = 0; i < n; i++) { const c = x - w / 2 + ((i + 0.5) * w) / n, bw = w / n - 0.12;
      both(c, y, bw, h - 0.1, 0.62, o + 0.05);
      for (let u = c - bw / 2; u < c + bw / 2; u += 0.047) line(metal, [[u, y - h / 2 + 0.08], [u, y + h / 2 - 0.08]], 0.016, 0.36);
      box(metal, c, y, bw, 0.09, 0.22); box(metal, c, y, bw, 0.03, 0.8); }
  };
  const analog = (x, y, w, h) => {
    both(x, y, w, h, 0.24, 0.16 + random() * 0.08);
    for (let u = x - w / 2 + 0.24; u < x + w / 2 - 0.1; u += 0.42) for (let v = y - h / 2 + 0.24; v < y + h / 2 - 0.1; v += 0.42) {
      if (random() < 0.25) continue;
      if (random() < 0.4) { ink(metal, 0.9); metal.lineWidth = 0.022; for (let r = 0.05; r < 0.17; r += 0.042) { metal.beginPath(); for (let a = 0; a <= 8; a++) metal[a ? 'lineTo' : 'moveTo'](u + Math.cos((a + 0.5) * Math.PI / 4) * r, v + Math.sin((a + 0.5) * Math.PI / 4) * r); metal.stroke(); } }
      else { box(metal, u, v, 0.32, 0.32, 0.78); box(oxide, u, v, 0.32, 0.32, 0.3); for (let k = -3; k <= 3; k++) box(metal, u + k * 0.045, v, 0.012, 0.3, 0.45); }
    }
  };
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
    const [x, y] = [-4.5 + i * 1.8, s * (4.325 + j * 2.65)];
    [memory, cells, memory, analog, cells][(i * 2 + j * 3 + (s > 0 ? 0 : 1)) % 5](x, y, 1.68, 2.52);
  }
  // supply rails across the electronics
  for (const s of [-1, 1]) { for (const y of [2.72, 5.65, 8.5]) line(metal, [[-5.6, s * y], [5.6, s * y]], 0.13, 0.82); for (let i = 0; i <= 6; i++) line(metal, [[-5.4 + i * 1.8, s * 2.72], [-5.4 + i * 1.8, s * 8.5]], 0.05, 0.75); }
  // bare silicon photonics in the middle: clean glass, nothing under it
  both(0, 0, 8.6, 4.6, 0.12, 0.44); both(-7.25, 0, 1.5, 16.8, 0.16, 0.5); both(10.4, 0, 1.9, 16.8, 0.16, 0.24); both(-10.1, 0, 4.2, 16.9, 0.13, 0.46);
  ink(metal, 0.12); ink(oxide, 0.44);
  // the same bends as the 64 rails in the shader, one rail wider
  const spread = (x) => { const [a, b] = x < 0 ? [4.4, 6.9] : [4.2, 8.6], t = Math.min(1, Math.max(0, (Math.abs(x) - a) / (b - a))); return 32.6 * (0.062 + 0.188 * t * t * (3 - 2 * t)) + 0.1; };
  for (const pen of [metal, oxide]) { pen.beginPath(); for (let x = -7; x <= 9.6; x += 0.05) pen.lineTo(x, spread(x)); for (let x = 9.6; x >= -7; x -= 0.05) pen.lineTo(x, -spread(x)); pen.fill(); }
  // wires from the pads into the electronics
  for (let x = -11.7; x <= 11.71; x += 0.52) for (const s of [-1, 1]) if (Math.abs(x) < 6.6) line(metal, [[x, s * 9.1], [x, s * 8.85], [x * 0.8, s * 8.62], [x * 0.8, s * 8.5]], 0.05, 0.8);
  for (let x = -11.7; x <= 11.71; x += 0.52) for (const s of [-1, 1]) if (Math.abs(x) >= 6.6) line(metal, [[x, s * 9.1], [x, s * 8.75]], 0.05, 0.7);
  // test structures in the corners: combs, a vernier, the ladder of mask revisions
  for (const [x, y] of [[-9.2, 8.55], [8.2, 8.55], [-9.2, -8.55], [8.2, -8.55]]) for (let i = 0; i < 14; i++) line(metal, [[x + i * 0.09, y - 0.12], [x + i * 0.09, y + 0.05 + (i % 2) * 0.1]], 0.03, 0.95);
  write(metal, 'RETICLE RT-64', 5.75, 8.2, 0.3, 0.95); write(metal, '© 2026 REV C', 5.75, 7.8, 0.22, 0.9);
  '1A 2C 3A 4B 5A 6C 7B'.split(' ').forEach((c, i) => { box(metal, 5.9 + i * 0.32, 7.45, 0.27, 0.22, 0.7); write(metal, c, 5.9 + i * 0.32, 7.39, 0.16, 0.1, false, 'center'); });
  for (const [x, y] of [[-6.1, 7.7], [6.3, -7.7]]) { box(oxide, x, y, 0.7, 0.7, 0.44); box(metal, x, y, 0.7, 0.7, 0.12); box(metal, x, y, 0.5, 0.07, 1); box(metal, x, y, 0.07, 0.5, 1); }
  return pack([metal, oxide]);
};

for (const [name, draw, data] of [['board', drawBoard, board], ['die', drawDie, null]]) {
  const file = Buffer.from(await page.evaluate(`(${draw})(${JSON.stringify(data)})`), 'base64');
  writeFileSync(new URL(`../public/models/${name}.webp`, import.meta.url), file);
  console.log(name, Math.round(file.length / 1024), 'KB');
}
await browser.close();
