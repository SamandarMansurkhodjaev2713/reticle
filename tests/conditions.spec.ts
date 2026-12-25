import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { honest, withoutCard } from './machine';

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
/** With the scene, or with photographs where there is no graphics card. */
const open = (page: Page) =>
  expect(page.locator('html.ready, html:not(.live)')).toHaveCount(1, { timeout: 20_000 });
const ready = async (page: Page): Promise<void> => {
  await open(page);
  test.skip((await page.locator('html.ready').count()) === 0, 'no graphics card');
};
/** The picture has stopped, wherever the address or the scroll has sent it. */
const settled = async (page: Page): Promise<void> => {
  if ((await page.locator('html.ready').count()) === 0) return;
  await page.waitForTimeout(100);
  await expect(page.locator('html')).toHaveAttribute('data-rest', 'true', { timeout: 20_000 });
};
const violations = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations.map(
    (v) => `${v.id}: ${v.nodes[0]?.target.join(' ') ?? ''}`,
  );

test.beforeEach(({ page, browserName }) => honest(page, browserName));

test('every number stands on the ring under its own mark', async ({ page }) => {
  // the first screen is laid out before the script comes, so this needs no graphics card
  await page.route('**/assets/*.js', (route) => route.abort());
  for (const [width, height] of [
    [390, 844],
    [360, 740],
    [768, 1024],
    [1440, 780],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('./ru/');
    await page.evaluate(() => document.fonts.ready);
    const off = await page.evaluate(() => {
      const ring = document.querySelector('.eye .ring')?.getBoundingClientRect() ?? new DOMRect();
      const [cx, cy] = [ring.x + ring.width / 2, ring.y + ring.height / 2];
      const turn = document.querySelector<SVGElement>('.eye .turn')?.style.transform ?? '';
      const spin = parseFloat(turn.replace('rotate(', ''));
      return [...document.querySelectorAll<SVGTextElement>('.eye .turn text')]
        .map((text) => ({ text, box: text.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0)
        .map(({ text, box }) => {
          const [x, y] = [box.x + box.width / 2 - cx, box.y + box.height / 2 - cy];
          const own = parseFloat(
            (text.parentElement?.getAttribute('transform') ?? '').replace('rotate(', ''),
          );
          const angle = (Math.atan2(x, -y) * 180) / Math.PI - own - spin;
          return [
            Math.hypot(x, y) - (215.5 / 454) * ring.width,
            ((((angle + 180) % 360) + 360) % 360) - 180,
          ];
        });
    });
    expect(off.length).toBe(12);
    for (const [far = 99, aside = 99] of off) {
      expect(Math.abs(far), `${width}: off the ring`).toBeLessThan(3);
      expect(Math.abs(aside), `${width}: off its mark`).toBeLessThan(2);
    }
  }
});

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
    await ready(page);
    await settled(page);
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
    await open(page);
    for (const stop of STOPS) {
      await page.evaluate((s) => (location.hash = s), stop);
      await settled(page);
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

test('a photograph is round in every browser and fits the window', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  for (const [width, height] of [
    [1512, 830],
    [1440, 780],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const path of ['./?lang=en', './kit.html?lang=en']) {
      await page.goto(path);
      const first = page.locator('.still').first();
      if (path.includes('kit') && width < 760) {
        await expect(first).toBeHidden();
        continue;
      }
      for (const picture of await page.locator('.still').all()) {
        await picture.scrollIntoViewIfNeeded();
        const box = await picture.boundingBox();
        const inside = await picture.locator('img').boundingBox();
        expect(Math.abs((box?.width ?? 0) - (box?.height ?? 99))).toBeLessThanOrEqual(1);
        expect(Math.abs((inside?.width ?? 0) - (inside?.height ?? 99))).toBeLessThanOrEqual(1);
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      const top = await first.boundingBox();
      expect((top?.y ?? 0) + (top?.height ?? 0), `${path} ${width}`).toBeLessThanOrEqual(height);
    }
  }
});

test('under a photograph nothing is promised that only the scene can do', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('./?lang=en');
  await expect(page.locator('html')).not.toHaveClass(/live/);
  for (const text of ['Turn the ring', 'holding the lamp', 'Across in', 'Turn the board'])
    for (const line of await page.locator('.words').getByText(text).all())
      await expect(line).toBeHidden();
  await expect(page.getByText('Light crosses the whole chip')).toBeVisible();
  // the header and the menu know which photograph is being looked at
  await page.evaluate(() => document.querySelector('#crystal')?.scrollIntoView());
  await expect(page.locator('[data-power]')).toHaveText('10⁻⁹');
});

test('a scene the processor would have to draw gives way to photographs', async ({ page }) => {
  await withoutCard(page);
  await page.goto('./?lang=en');
  await expect(page.locator('html')).not.toHaveClass(/live/);
  await expect(page.locator('#wafer .still img')).toBeVisible();
});

test('until the scene comes a photograph stands in the glass, and the way down is open', async ({
  page,
}) => {
  let release = (): void => undefined;
  const held = new Promise<void>((done) => (release = done));
  let asked = false;
  await page.route(/scene-[^/]*\.js/, async (route) => {
    asked = true;
    await held;
    await route.abort();
  });
  await page.goto('./?lang=en');
  const picture = page.locator('.poster img');
  await expect(page.locator('h1')).toBeInViewport();
  const plain = page.locator('html:not(.live)');
  await expect.poll(async () => asked || (await plain.count()) > 0).toBe(true);
  test.skip(!asked, 'no graphics card: photographs from the start');
  await expect(picture).toBeInViewport();
  expect(
    await picture.evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth)),
  ).toBeGreaterThan(600);
  await page.locator('#chip').evaluate((chip) => chip.scrollIntoView({ block: 'center' }));
  await expect(picture).toHaveAttribute('src', /chip\.webp$/, { timeout: 15_000 });
  release();
  await expect(page.locator('html')).not.toHaveClass(/live/);
  await expect(page.locator('#chip .still img')).toBeInViewport();
});

test('a lost graphics card leaves the reader where he was', async ({ page }) => {
  await page.goto('./?lang=en#chip');
  await ready(page);
  await page.locator('.eye canvas').evaluate((canvas: HTMLCanvasElement) => {
    canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  await expect(page.locator('html')).not.toHaveClass(/live/);
  await expect(page.getByRole('heading', { name: 'What’s on it?' })).toBeInViewport();
});

test('reduced motion replaces the flight with a cut', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?lang=en');
  await ready(page);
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
  await open(page);
  await page.goto('ru/kit.html');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Запросить комплект');
  expect(errors).toEqual([]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('everything can be read', async ({ page }) => {
    await page.goto('ru/');
    for (const title of ['Считает сам свет.', 'Как свет считает?', 'Поставьте себе на стол.']) {
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
    }
  });
});
