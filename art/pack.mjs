// Turns baked .ppm images and the raw model into what the page loads.
// Chromium is the encoder because it is already here for the tests: node art/pack.mjs
import { chromium } from '@playwright/test';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const jobs = [
  ['.work/light.ppm', 'public/models/kit-light.webp', 2048, 0.9],
  ['.work/shade.ppm', 'public/models/kit-shade.webp', 768, 0.88],
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [from, to, size, quality] of jobs) {
  const file = readFileSync(from);
  const header = /^P6 (\d+) (\d+) 255\n/.exec(file.subarray(0, 32).toString('latin1'));
  const [w, h] = [Number(header[1]), Number(header[2])];
  const data = file.subarray(header[0].length).toString('base64');
  const out = await page.evaluate(
    async ([data, w, h, size, quality]) => {
      const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const image = new ImageData(w, h);
      for (let i = 0, j = 0; j < raw.length; i += 4, j += 3) {
        image.data.set([raw[j], raw[j + 1], raw[j + 2], 255], i);
      }
      const canvas = new OffscreenCanvas(size, size);
      const bitmap = await createImageBitmap(image);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, size, size);
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 8192) {
        s += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }
      return btoa(s);
    },
    [data, w, h, Math.min(size, w), quality],
  );
  writeFileSync(to, Buffer.from(out, 'base64'));
  console.log(to, Math.round(out.length * 0.75 / 1024), 'KB');
}
copyFileSync('.work/kit-raw.glb', 'public/models/kit.glb');
await browser.close();
