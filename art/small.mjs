// A phone shows the kit at half the size, so it gets pictures of half the size.
// Run after art/pack.mjs or art/print.mjs: node art/small.mjs
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const jobs = [
  ['kit-light', 1024, 0.9],
  ['board', 1280, 0.86],
  ['die', 1040, 0.86],
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, width, quality] of jobs) {
  const at = (tail) => new URL(`../public/models/${name}${tail}.webp`, import.meta.url);
  const out = await page.evaluate(
    async ([data, width, quality]) => {
      const file = await (await fetch(`data:image/webp;base64,${data}`)).blob();
      const full = await createImageBitmap(file);
      const height = Math.round((full.height * width) / full.width);
      const canvas = new OffscreenCanvas(width, height);
      const pen = canvas.getContext('2d');
      pen.imageSmoothingQuality = 'high';
      pen.drawImage(full, 0, 0, width, height);
      const bytes = await (await canvas.convertToBlob({ type: 'image/webp', quality })).bytes();
      return Array.from(bytes, (b) => String.fromCharCode(b)).join('');
    },
    [readFileSync(at('')).toString('base64'), width, quality],
  );
  writeFileSync(at('-small'), Buffer.from(out, 'latin1'));
  console.log(name, Math.round(out.length / 1024), 'KB');
}
await browser.close();
