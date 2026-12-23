import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const SIZES = [
  [1920, 1080],
  [1440, 900],
  [1280, 720],
  [1200, 550],
  [768, 1024],
  [844, 390],
  [390, 844],
  [360, 740],
  [320, 640],
] as const;
const STOPS = ['wafer', 'chip', 'mesh', 'waveguide', 'crystal', 'kit', 'request'] as const;

const sideways = (page: Page) =>
  page.evaluate(
    () =>
      Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) -
      document.documentElement.clientWidth,
  );
const violations = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations.map(
    (v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`,
  );

test('no sideways scroll at any size, in either language', async ({ page, isMobile }) => {
  test.skip(isMobile, 'sizes are set by hand');
  test.setTimeout(120_000);
  for (const path of ['?lang=en', 'ru/', 'ru/document.html', 'ru/kit.html', '404.html']) {
    await page.goto(`./${path}`);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      expect(await sideways(page), `${path} ${width}x${height}`).toBeLessThanOrEqual(0);
    }
  }
});

test('on the mesh nothing covers anything', async ({ page, isMobile }) => {
  test.skip(isMobile, 'sizes are set by hand');
  test.setTimeout(120_000);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    // away first: the same address again would not load anything
    await page.goto('ru/kit.html');
    await page.goto('ru/#mesh');
    await expect(page.locator('html')).toHaveClass(/ready/, { timeout: 20_000 });
    await page.waitForTimeout(900);
    const hits = await page.evaluate(() => {
      const parts = '.top, #mesh .head, #mesh .outs li, #mesh .play';
      const boxes = [...document.querySelectorAll(parts)].map((e) => e.getBoundingClientRect());
      const over = (a: DOMRect, b: DOMRect) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
      return boxes.flatMap((a, i) =>
        boxes.slice(i + 1).flatMap((b, j) => (over(a, b) ? [`${i} and ${i + 1 + j}`] : [])),
      );
    });
    // plates of one colour tuck a pixel or two under each other, so no seam shows between them
    expect(hits, `${width}x${height}`).toEqual([]);
  }
});

for (const path of ['?lang=en', 'ru/']) {
  test(`axe finds nothing on the way down: ${path}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(`./${path}`);
    await expect(page.locator('html')).toHaveClass(/ready/, { timeout: 20_000 });
    for (const stop of STOPS) {
      await page.evaluate((s) => (location.hash = s), stop);
      await page.waitForTimeout(900);
      expect(await violations(page), stop).toEqual([]);
    }
  });
}

for (const path of ['document.html?lang=en', 'ru/document.html', 'kit.html?lang=en', '404.html']) {
  test(`axe finds nothing on ${path}`, async ({ page }) => {
    await page.goto(`./${path}`);
    expect(await violations(page)).toEqual([]);
  });
}

test('without WebGL the story is told in photographs', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('./?lang=en');
  await expect(page.locator('html')).not.toHaveClass(/live/);
  for (const picture of await page.locator('.still img').all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((i) => (i as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
  await page.locator('#mesh [data-ones]').click();
  await expect(page.locator('#mesh [data-value=a]')).toHaveText('1.00');
  await expect(page.getByRole('button', { name: 'Send the request' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('reduced motion replaces the flight with a cut', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?lang=en');
  await expect(page.locator('html')).toHaveClass(/ready/, { timeout: 20_000 });
  await page.keyboard.press('5');
  await expect(page).toHaveURL(/#crystal$/, { timeout: 1500 });
  await expect(page.locator('#crystal .words')).toHaveCSS('--show', '1.000');
});

test('blocked storage breaks nothing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    }
  });
  await page.goto('./?lang=en');
  await expect(page.locator('html')).toHaveClass(/ready/, { timeout: 20_000 });
  await page.goto('ru/kit.html');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Запросить комплект');
  expect(errors).toEqual([]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('everything can be read', async ({ page }) => {
    await page.goto('ru/');
    for (const title of ['Считает свет.', 'Как свет считает?', 'Поставьте себе на стол.']) {
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
    }
  });
});
