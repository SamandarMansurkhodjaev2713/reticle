import { expect, type Page, test } from '@playwright/test';
import { honest } from './machine';

const HOME = './?lang=en';
const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page, browserName }) => {
  await honest(page, browserName);
  const seen: string[] = [];
  errors.set(page, seen);
  page.on('console', (m) => m.type() === 'error' && seen.push(m.text()));
  page.on('pageerror', (e) => seen.push(e.message));
});
test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

/** The page answers: with the scene, or with photographs where the processor would have to draw it. */
const open = (page: Page) =>
  expect(page.locator('html.ready, html:not(.live)')).toHaveCount(1, { timeout: 20_000 });
/** The scene is there. A machine without a graphics card shows photographs, and has nothing to test here. */
const ready = async (page: Page): Promise<void> => {
  await open(page);
  const scene = (await page.locator('html.ready').count()) > 0;
  test.skip(!scene, 'no graphics card: this page shows photographs, see conditions.spec.ts');
};
/** Everything has arrived where the scroll sent it. */
const settled = async (page: Page): Promise<void> => {
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30))),
      ),
  );
  await expect(page.locator('html')).toHaveAttribute('data-rest', 'true', { timeout: 20_000 });
};
/** The site as it is published: in a folder, with one page answering for every unknown address. */
const published = async (page: Page, home = ''): Promise<void> => {
  await page.route('**/reticle/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice('/reticle/'.length);
    const known = /^(assets|fonts)\/|\.html$/.test(path);
    const response = await route.fetch({ url: new URL(known ? path : '404.html', home).href });
    await route.fulfill({ response });
  });
};
const fill = async (page: Page): Promise<void> => {
  await page.getByLabel('Name').fill('Ada Reed');
  await page.getByLabel('Work email').fill('ada@lab.example');
  await page.getByLabel('Lab or company').fill('Optics group');
  await page.getByLabel('What would you run on it first?').fill('A small transformer block');
};

/** The answer has to be seen, not only exist: below the header and with nothing painted over it. */
const answered = async (page: Page): Promise<void> => {
  const heading = page.getByRole('heading', { name: 'Request logged.' });
  await expect(heading).toBeInViewport({ ratio: 1 });
  const clear = (): Promise<boolean> =>
    heading.evaluate((h) => {
      const box = h.getBoundingClientRect();
      return h.contains(document.elementFromPoint(box.left + 8, box.top + 8));
    });
  // it is exposed from left to right, and until then there is nothing under the point
  await expect.poll(clear).toBe(true);
};

test('from the first screen to a request, by pointer', async ({ page }) => {
  await page.goto(HOME);
  await open(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Light does the math.');
  await page.getByRole('banner').locator('.mark').click();
  await expect(page).toHaveURL(/#(kit|request)$/);
  await expect(page.getByLabel('Name')).toBeInViewport();
  await fill(page);
  await page.getByRole('button', { name: 'Send the request' }).click();
  await answered(page);
  await expect(page.locator('[data-for]')).toContainText('Ada Reed, Optics group');
  await page.getByRole('button', { name: 'Change it' }).click();
  await expect(page.getByLabel('Name')).toHaveValue('Ada Reed');
});

test('the form explains an error, survives a failure, keeps the answers', async ({ page }) => {
  await page.goto('kit.html?lang=en');
  await page.getByRole('button', { name: 'Send the request' }).click();
  await expect(page.locator('#name-error')).toContainText('we need a name');
  await expect(page.getByLabel('Name')).toBeFocused();
  await fill(page);
  await expect(page.locator('#name-error')).toBeEmpty();
  await page.getByText('Demo controls').click();
  await page.getByLabel('Fail the next send').check();
  await page.getByRole('button', { name: 'Send the request' }).click();
  await expect(page.locator('.failed')).toContainText('Your answers are still here');
  await expect(page.getByLabel('Work email')).toHaveValue('ada@lab.example');
  await page.getByRole('button', { name: 'Send the request' }).click();
  await answered(page);
});

test('an impatient visitor sends one request, and half of one is kept', async ({ page }) => {
  await page.goto('kit.html?lang=en');
  await page.getByLabel('Name').fill('Ada Reed');
  await page.getByLabel('Work email').fill('not an address');
  // away and back, with the form half done
  await page.goto('document.html');
  await page.goto('kit.html');
  await expect(page.getByLabel('Name')).toHaveValue('Ada Reed');
  await page.getByRole('button', { name: 'Send the request' }).dblclick();
  await expect(page.locator('#email-error')).toContainText('Out of spec');
  await fill(page);
  await page.getByRole('button', { name: 'Send the request' }).dblclick();
  await answered(page);
  await page.goto(HOME);
  await expect(page.getByRole('banner').locator('.mark')).toHaveAccessibleName(/Your request/);
});

test('light and arithmetic agree, and output 1 can be cancelled', async ({ page }) => {
  await page.goto(`${HOME}#mesh`);
  await open(page);
  const light = page.locator('#mesh [data-light]');
  const sum = page.locator('#mesh [data-sum]');
  const same = async (): Promise<string[]> => {
    const [a, b] = [await light.allTextContents(), await sum.allTextContents()];
    expect(a).toEqual(b);
    return a;
  };
  await expect(light.first()).not.toHaveText('0');
  const before = await same();
  await page.getByRole('button', { name: 'Set both to 1' }).click();
  expect(await same()).not.toEqual(before);
  await page.getByRole('button', { name: 'Cancel output 1' }).click();
  await expect(light.first()).toHaveText(/^−?0\.0\d$/);
  await same();
  const a = page.getByLabel(/Input a/);
  await a.focus();
  await a.press('End');
  await expect(page.locator('#mesh [data-value=a]')).toHaveText('1.00');
  await same();
});

test('the table on the screen gives the numbers beside it', async ({ page }) => {
  await page.goto(`${HOME}#mesh`);
  await open(page);
  const rows = await page.locator('#mesh .outs li').evaluateAll((all) =>
    all.map((li) => {
      const read = (s: string) =>
        [...li.querySelectorAll(s)].map((e) =>
          Number((e.textContent ?? '').replace(/[ab+\s]/g, '').replace('−', '-')),
        );
      return { terms: read('.eq > span'), sum: read('[data-sum]')[0] ?? NaN };
    }),
  );
  expect(rows).toHaveLength(4);
  for (const { terms, sum } of rows) {
    const [a = NaN, b = NaN] = terms;
    // whoever takes a calculator to the page gets the number on the page
    expect(Math.abs(a * 0.8 + b * 0.35 - sum)).toBeLessThan(0.00501);
  }
});

test('an input is dragged along its waveguide', async ({ page }) => {
  await page.goto(`${HOME}#mesh`);
  await ready(page);
  await settled(page);
  const slider = page.getByLabel('Input a');
  await expect(slider).toBeVisible();
  // the strip leans with the picture, so ask the slider itself where its two ends are
  const [from, to] = await slider.evaluate((e: HTMLInputElement) => {
    const at = (share: number): [number, number] => {
      const m = new DOMMatrix(getComputedStyle(e).transform);
      const box = e.getBoundingClientRect();
      const lean = Math.atan2(m.b, m.a);
      const reach = (share - 0.5) * (e.offsetWidth - 34);
      return [
        box.x + box.width / 2 + Math.cos(lean) * reach,
        box.y + box.height / 2 + Math.sin(lean) * reach,
      ];
    };
    return [at((Number(e.value) + 1) / 2), at(0.1)] as const;
  });
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Number(await slider.inputValue())).toBeLessThan(-0.5);
});

test('scrolling and the ring change the scale', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await page.getByRole('button', { name: /Scales/ }).click();
  const menu = page.getByRole('dialog');
  await expect(menu).toBeVisible();
  await menu.getByRole('link', { name: /Crystal/ }).click();
  await expect(menu).toBeHidden();
  await expect(page).toHaveURL(/#crystal$/, { timeout: 12_000 });
  // the flight ends by handing focus to the heading it arrived at
  await expect(page.getByRole('heading', { name: 'Can it be made?' })).toBeFocused();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(page).toHaveURL(/#wafer$/);
});

test('the ring turns the scale under the hand, and lets go into the flight home', async ({
  page,
}) => {
  await page.goto(HOME);
  await ready(page);
  await settled(page);
  /** Turns the ring by hand, degrees clockwise, from its lowest visible point. */
  const turn = async (degrees: number): Promise<void> => {
    const { x, y, r } = await page.evaluate(() => {
      const box = document.querySelector('.eye .ring')?.getBoundingClientRect() ?? new DOMRect();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      return { x, y, r: (box.width / 2.27) * 1.07 };
    });
    // a point of the ring that is on the screen at every size
    const start = await page.evaluate(
      ([x, y, r]) => {
        for (let a = 0; a < 360; a += 4) {
          const at = (d: number): Element | null =>
            document.elementFromPoint(
              x + Math.cos(((a + d) * Math.PI) / 180) * r,
              y + Math.sin(((a + d) * Math.PI) / 180) * r,
            );
          if (at(0)?.matches('.grab') && at(16)?.matches('.grab')) return a;
        }
        return -1;
      },
      [x, y, r] as const,
    );
    expect(start).toBeGreaterThan(-1);
    const to = (d: number): [number, number] => [
      x + Math.cos(((start + d) * Math.PI) / 180) * r,
      y + Math.sin(((start + d) * Math.PI) / 180) * r,
    ];
    await page.mouse.move(...to(0));
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(...to((degrees * i) / 10));
    await page.mouse.up();
    // letting go of the ring is not a press on it
    await expect(page.locator('dialog.menu')).toBeHidden();
  };
  await turn(16);
  await expect(page).toHaveURL(/#chip$/, { timeout: 12_000 });
  // it is still settling on the scale it stopped close to
  await settled(page);
  await page.evaluate(() => {
    const top = document.querySelector('#crystal')?.getBoundingClientRect().top ?? 0;
    window.scrollBy({ top: top + window.innerHeight * 0.27, behavior: 'instant' });
  });
  await expect(page).toHaveURL(/#crystal$/, { timeout: 12_000 });
  await expect(page.locator('#crystal .words')).toHaveClass(/on/, { timeout: 12_000 });
  // words come a moment before the glass has stopped
  await settled(page);
  await turn(16);
  await expect(page).toHaveURL(/#kit$/, { timeout: 12_000 });
  await expect(page.locator('#kit .words')).toHaveClass(/on/, { timeout: 12_000 });
});

test('at the very end of the page nothing lies over the small print', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await settled(page);
  await page.evaluate(() => window.scrollTo({ top: 1e6, behavior: 'instant' }));
  // the picture is still flying out from the atoms, and the line about how much is in view goes with it
  const clash = (): Promise<boolean> =>
    page.evaluate(() => {
      const [foot, reach] = ['.foot', '.reach'].map((s) => document.querySelector(s));
      if (!foot || !reach?.classList.contains('on')) return false;
      const own = getComputedStyle(foot);
      return own.opacity !== '0' && own.backgroundColor === 'rgba(0, 0, 0, 0)';
    });
  for (let i = 0; i < 12; i++) {
    expect(await clash()).toBe(false);
    await page.waitForTimeout(120);
  }
  await settled(page);
  await expect(page.locator('.foot')).toHaveCSS('opacity', '1');
});

test('a reload in the other language is still a reload in the same place', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await page.evaluate(() => {
    const top = document.querySelector('#mesh')?.getBoundingClientRect().top ?? 0;
    window.scrollBy({ top: top + window.innerHeight * 0.7, behavior: 'instant' });
  });
  await settled(page);
  await page.locator('.top [data-lang]').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await settled(page);
  const at = (): Promise<number> => page.evaluate(() => window.scrollY / window.innerHeight);
  const before = await at();
  await page.reload();
  await open(page);
  await settled(page);
  expect(Math.abs((await at()) - before)).toBeLessThan(0.05);
});

test('a thumb that scrolls from the ring scrolls, and does not turn it', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  await settled(page);
  const swipe = (dx: number, dy: number, end: string): Promise<number> =>
    page.evaluate(
      async ([dx, dy, end]) => {
        const ring = document.querySelector('.eye .grab');
        const at = window.scrollY;
        const send = (type: string, x: number, y: number): boolean | undefined =>
          ring?.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerId: 1,
              pointerType: 'touch',
              clientX: window.innerWidth / 2 + x,
              clientY: window.innerHeight * 0.6 + y,
            }),
          );
        // the browser wants a real finger for this, and the page does not need it
        if (ring) ring.setPointerCapture = () => undefined;
        send('pointerdown', 0, 0);
        for (let i = 1; i <= 6; i++) {
          await new Promise(requestAnimationFrame);
          send('pointermove', (dx * i) / 6, (dy * i) / 6);
        }
        send(end, dx, dy);
        await new Promise((r) => setTimeout(r, 900));
        return Math.abs(window.scrollY - at);
      },
      [dx, dy, end] as const,
    );
  expect(await swipe(4, -30, 'pointercancel')).toBe(0);
  expect(await swipe(-90, -6, 'pointerup')).toBeGreaterThan(40);
});

test('no line of the form is ever under the header, however the visitor got to it', async ({
  page,
}) => {
  await page.goto(HOME);
  await open(page);
  await page.evaluate(() => window.scrollTo({ top: 1e6, behavior: 'instant' }));
  // one after another from the last, as a thumb goes back up, and the page jumps to each
  for (const label of ['What would you run on it first?', 'Lab or company', 'Work email', 'Name']) {
    const line = page.getByLabel(label);
    await line.evaluate((box: HTMLElement) => {
      const { top } = box.getBoundingClientRect();
      window.scrollBy({ top: top - 30, behavior: 'instant' });
      box.focus();
    });
    const covered = (): Promise<boolean> =>
      line.evaluate((box) => {
        const { x, y, width, height } = box.getBoundingClientRect();
        return document.elementFromPoint(x + width / 2, y + height / 2) !== box;
      });
    await expect.poll(covered).toBe(false);
  }
});

test('the outline of the focus is for keys: a click leaves none, Tab brings it back', async ({
  page,
  isMobile,
  browserName,
}) => {
  test.skip(isMobile, 'phones have no Tab key');
  await page.goto(HOME);
  await open(page);
  const opener = page.locator('.dial');
  await opener.click();
  await page.locator('[data-close]').click();
  await expect(page.locator('dialog.menu')).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(opener).toHaveCSS('outline-width', '0px');
  // Safari moves between buttons with Option and Tab unless a system setting says otherwise
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await opener.press(tab);
  await page.keyboard.press(`Shift+${tab}`);
  await expect(opener).toBeFocused();
  await expect(opener).toHaveCSS('outline-width', '3px');
});

test('the ring says it turns, until it has been turned', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  const root = page.locator('html');
  await expect(root).not.toHaveClass(/turned/);
  // a press on the wafer itself goes closer, and that is a turn as good as any
  const glass = await page.locator('.hand').boundingBox();
  await page.mouse.click(
    (glass?.x ?? 0) + (glass?.width ?? 0) / 2,
    (glass?.y ?? 0) + (glass?.height ?? 0) * 0.62,
  );
  await expect(page).toHaveURL(/#chip$/, { timeout: 12_000 });
  await expect(root).toHaveClass(/turned/);
  await page.reload();
  await expect(root).toHaveClass(/turned/);
});

test('a touch lets the light in and the detectors answer', async ({ page }) => {
  await page.goto(`${HOME}#chip`);
  await ready(page);
  await expect(page.locator('#chip .words')).not.toHaveClass(/answered/);
  await page.getByRole('button', { name: 'Let the light in' }).click();
  await expect(page.locator('#chip .words')).toHaveClass(/answered/, { timeout: 15_000 });
  await expect(page.getByText('Across in 0.3 nanoseconds')).toBeVisible();
});

/** Puts the page at a place of the journey: 2.5 is half way between the third scale and the fourth. */
const stopAt = (page: Page, stop: number): Promise<void> =>
  page.evaluate((u) => {
    const tops = [...document.querySelectorAll('.station')].map(
      (s) => s.getBoundingClientRect().top + window.scrollY,
    );
    const next = Math.floor(u) + 1;
    const top = (tops[next] ?? 0) + (-1.35 + (u % 1) * 1.5) * window.innerHeight;
    window.scrollTo({ top, behavior: 'instant' });
  }, stop);

test('words are never left half faded, and one line is said between scales', async ({ page }) => {
  await page.goto(HOME);
  await ready(page);
  for (const [stop, line] of [
    [0.3, 'chip'],
    [2.55, 'waveguide'],
    [3.5, 'crystal'],
  ] as const) {
    await stopAt(page, stop);
    await settled(page);
    const shown = await page
      .locator('.words, .pass')
      .evaluateAll((all) => all.map((e) => Number(getComputedStyle(e).getPropertyValue('--show'))));
    expect(shown.filter((v) => v > 0 && v < 1)).toEqual([]);
    await expect(page.locator(`#${line} .pass`).first()).toHaveCSS('--show', '1.000');
  }
});

test('there is no place to stop without words', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto(HOME);
  await ready(page);
  const joints = [0.2, 0.23, 0.51, 0.53, 0.78, 0.83, 1.19, 1.21, 1.23, 1.88, 1.9, 2.04, 2.07, 2.09];
  joints.push(2.7, 2.72, 2.81, 2.83, 3.2, 3.22, 3.24, 3.67, 3.7, 3.81, 3.84);
  // down and up again: a line leaves later than it comes, so both ways are different
  for (const stop of [...joints, ...joints.toReversed()]) {
    await stopAt(page, stop);
    await settled(page);
    const shown = await page
      .locator('.words, .pass')
      .evaluateAll((all) => all.map((e) => Number(getComputedStyle(e).getPropertyValue('--show'))));
    expect.soft(shown.filter((v) => v === 1).length, `at ${stop}`).toBe(1);
  }
});

test('the ring never covers the words beside it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'upright the words stand below the ring');
  test.setTimeout(150_000);
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(HOME);
    await ready(page);
    const stops = [0.12, 0.18, 0.7, 0.79, 0.82, 0.9, 1.1, 1.19, 2.72, 2.8, 2.9, 3.1, 3.2, 3.7, 3.8];
    for (const stop of [...stops, ...stops.toReversed()]) {
      await stopAt(page, stop);
      await settled(page);
      const deep = await page.evaluate(() => {
        const eye = document.querySelector('.eye .ring')?.getBoundingClientRect();
        const words = document.querySelector('.words.on');
        if (!eye || !words) return 0;
        const [x, y, r] = [eye.x + eye.width / 2, eye.y + eye.height / 2, eye.width / 2];
        let most = 0;
        for (const text of words.querySelectorAll('h1, h2, .lead, .small, .mark, .huge, .per')) {
          const range = document.createRange();
          range.selectNodeContents(text);
          for (const b of range.getClientRects()) {
            const dx = Math.max(b.left - x, x - b.right, 0);
            const dy = Math.max(b.top - y, y - b.bottom, 0);
            if (b.width) most = Math.max(most, r - Math.hypot(dx, dy));
          }
        }
        return most;
      });
      expect.soft(deep, `${width}x${height} at ${stop}`).toBeLessThan(6);
    }
  }
});

test('the index of the menu stands at the section you are in', async ({ page }) => {
  await page.goto(`${HOME}#mesh`);
  await ready(page);
  for (const [name, power] of [
    ['Waveguide', -6],
    ['Mesh', -4],
    ['Crystal', -9],
    ['Wafer', -1],
  ] as const) {
    await page.locator('[data-menu]').click();
    await page.locator('.menu').getByRole('link', { name }).click();
    await expect(page.locator('.menu')).toBeHidden();
    await expect(page.locator(`#${name.toLowerCase()} .words`)).toHaveClass(/on/);
    await page.locator('[data-menu]').click();
    await page.waitForTimeout(1300);
    // both turn about one centre: the mark and the index must point the same way
    const apart = await page.evaluate((p) => {
      const way = (selector: string): number => {
        const m = new DOMMatrix(
          getComputedStyle(document.querySelector(selector) ?? document.body).transform,
        );
        return (Math.atan2(m.b, m.a) * 180) / Math.PI;
      };
      const d = way('.wheel .index') - way('.wheel .turn') - p * -9.5;
      return Math.abs(((d + 540) % 360) - 180);
    }, power);
    expect(apart, name).toBeLessThan(0.5);
    await page.keyboard.press('Escape');
    await expect(page.locator('.menu')).toBeHidden();
  }
});

test('a deep link opens its scale', async ({ page }) => {
  await page.goto(`${HOME}#waveguide`);
  await expect(page.getByRole('heading', { name: 'Why is it efficient?' })).toBeInViewport();
  await open(page);
  if (await page.locator('html.ready').count())
    await expect(page.locator('#waveguide .words')).toHaveClass(/on/);
});

test('languages keep the place and the choice', async ({ page }) => {
  await page.goto('document.html?lang=en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const link = page.locator('a.lang[lang=ru]').first();
  await page.goto(new URL((await link.getAttribute('href')) ?? '', page.url()).href);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reticle текстом');
});

test('the language changes in place: same scene, same answers, and Back works', async ({
  page,
}) => {
  await page.goto('kit.html?lang=en');
  await page.evaluate(() => Object.assign(window, { sameLoad: true }));
  await page.getByRole('button', { name: 'Send the request' }).click();
  await page.getByLabel('Name').fill('Ada Reed');
  await page.locator('[data-menu]').click();
  const menu = page.getByRole('dialog');
  const link = menu.locator('[data-lang]');
  await link.click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page).toHaveURL(/\/ru\/kit\.html/);
  await expect(page).toHaveTitle(/Запросить комплект/);
  await expect(link).toBeFocused();
  await expect(link).toHaveAttribute('hreflang', 'en');
  await expect(page.getByRole('status')).toHaveText('Страница теперь на русском');
  await page.waitForTimeout(1100);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.locator('#name')).toHaveValue('Ada Reed');
  // an error written by the script changes with everything else
  await expect(page.locator('#email-error')).toHaveText(/Вне допуска/);
  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#name')).toHaveValue('Ada Reed');
  expect(await page.evaluate(() => 'sameLoad' in window)).toBe(true);
});

test('a frame is drawn once, whatever happened on the way', async ({ page }) => {
  // light that lets itself in used to start a second loop, and from there on every frame cost double
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    const ran = new Map<FrameRequestCallback, number>();
    const twice = { count: 0 };
    Object.assign(window, { twice });
    window.requestAnimationFrame = (run) =>
      raf((time) => {
        if (ran.get(run) === time) twice.count++;
        ran.set(run, time);
        run(time);
      });
  });
  await page.goto(HOME);
  await ready(page);
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const to = document.documentElement.scrollHeight - innerHeight;
        const start = performance.now();
        const step = (): void => {
          const share = Math.min(1, (performance.now() - start) / 4000);
          window.scrollTo({ top: to * share, behavior: 'instant' });
          if (share < 1) setTimeout(step, 16);
          else done();
        };
        step();
      }),
  );
  await page.keyboard.press('3');
  await page.waitForTimeout(1500);
  expect(
    await page.evaluate(() => (window as unknown as { twice: { count: number } }).twice.count),
  ).toBe(0);
});

test('the page belongs to the hand: a turn of the wheel ends a flight where it is', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'a wheel');
  await page.goto(HOME);
  await ready(page);
  await settled(page);
  await page.mouse.move(700, 400);
  await page.evaluate(() => {
    const note = (): void => void Object.assign(window, { turnedAt: window.scrollY });
    window.addEventListener('wheel', note, { capture: true, once: true });
  });
  await page.keyboard.press('4');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await page.mouse.wheel(0, 40);
  await settled(page);
  const flown = await page.evaluate(
    () => window.scrollY - (window as unknown as { turnedAt: number }).turnedAt,
  );
  // the wheel asked for 40 px; one more frame of the flight may have been on its way
  expect(Math.abs(flown)).toBeLessThan(140);
  await expect(page).not.toHaveURL(/#waveguide$/);
});

test('another width, a reload and Back all return to the same place', async ({
  page,
  isMobile,
}) => {
  await page.goto(HOME);
  await ready(page);
  const share = () =>
    page.evaluate(() => {
      const chip = document.querySelector('#chip')?.getBoundingClientRect();
      return chip ? -chip.top / chip.height : NaN;
    });
  await page.evaluate(() => {
    const chip = document.querySelector('#chip')?.getBoundingClientRect();
    window.scrollTo({
      top: (chip?.top ?? 0) + scrollY + (chip?.height ?? 0) * 0.5,
      behavior: 'instant',
    });
  });
  await settled(page);
  const place = await share();
  expect(place).toBeCloseTo(0.5, 1);
  if (!isMobile) {
    const size = page.viewportSize() ?? { width: 1440, height: 900 };
    await page.setViewportSize({ width: size.width - 240, height: size.height - 90 });
    await settled(page);
    expect(Math.abs((await share()) - place)).toBeLessThan(0.02);
    await page.setViewportSize(size);
    await settled(page);
    expect(Math.abs((await share()) - place)).toBeLessThan(0.02);
  }
  await page.reload();
  await ready(page);
  await settled(page);
  expect(Math.abs((await share()) - place)).toBeLessThan(0.02);
  await page.goto('document.html?lang=en');
  await page.goBack();
  await ready(page);
  await settled(page);
  expect(Math.abs((await share()) - place)).toBeLessThan(0.02);
});

test('sound is off until asked for, and the choice is kept', async ({ page }) => {
  await page.goto(HOME);
  await open(page);
  const meter = page.locator('.hear');
  await expect(meter).toHaveAttribute('aria-pressed', 'false');
  await meter.click();
  await expect(meter).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await open(page);
  await expect(meter).toHaveAttribute('aria-pressed', 'true');
  await meter.click();
  await expect(meter).toHaveAttribute('aria-pressed', 'false');
});

test('the menu can change its mind half way', async ({ page }) => {
  await page.goto(`${HOME}#chip`);
  await open(page);
  const opener = page.locator('[data-menu]');
  const menu = page.getByRole('dialog');
  await opener.click();
  await expect(opener).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.locator('[aria-current=true]')).toBeFocused();
  await page.waitForTimeout(480);
  // both in one task, so the menu has no time to close between them, however slow the machine
  await menu.evaluate((dialog) => {
    for (let i = 0; i < 2; i++)
      dialog.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
  });
  await page.waitForTimeout(900);
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(opener).toHaveAttribute('aria-expanded', 'false');
  await expect(opener).toBeFocused();
});

test('a request is remembered after a reload and in the other language', async ({ page }) => {
  await page.goto('kit.html?lang=en');
  await fill(page);
  await page.getByRole('button', { name: 'Send the request' }).click();
  await answered(page);
  await page.goto(HOME);
  await open(page);
  await expect(page.locator('[data-mine]')).toHaveText(
    'The die in the frame is yours: Optics group.',
  );
  // nobody offers the kit to someone who has just asked for it
  const offer = page.getByRole('banner').locator('.mark');
  await expect(offer).toHaveText(/request/i, { useInnerText: true });
  await expect(offer).not.toHaveText(/kit/i, { useInnerText: true });
  await page.goto('ru/kit.html');
  await expect(page.getByRole('heading', { name: 'Заявка записана.' })).toBeVisible();
  await expect(page.locator('[data-for]')).toContainText('Ada Reed, Optics group');
  await page.getByRole('button', { name: 'Начать заново' }).click();
  await expect(page.getByLabel('Имя')).toHaveValue('');
  await expect(page.locator('html')).not.toHaveClass(/asked/);
});

test('a wrong address keeps its look at any depth, in its own language', async ({
  page,
  baseURL,
}) => {
  await published(page, baseURL);
  for (const [path, language] of [
    ['reticle/nope/deeper', 'en'],
    ['reticle/ru/nope/deeper', 'ru'],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 212, 0)');
    await expect(page.locator('.dial')).toBeVisible();
  }
});

test('404 can be brought into focus', async ({ page, baseURL }) => {
  await published(page, baseURL);
  await page.goto('404.html');
  const heading = page.getByRole('heading', { level: 1 });
  const soft = () => heading.evaluate((h) => parseFloat(h.style.getPropertyValue('--soft')));
  expect(await soft()).toBeGreaterThan(5);
  const knob = page.getByRole('slider');
  await knob.fill('64');
  expect(await soft()).toBe(0);
  await expect(page.getByRole('link', { name: 'Back to the wafer' })).toBeVisible();
});

test.describe('by keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'phones have no Tab key');
  test('digits, plus and minus', async ({ page }) => {
    await page.goto(HOME);
    await ready(page);
    await page.keyboard.press('3');
    await expect(page).toHaveURL(/#mesh$/, { timeout: 12_000 });
    await page.keyboard.press('-');
    await expect(page).toHaveURL(/#chip$/, { timeout: 12_000 });
    await page.keyboard.press('+');
    await expect(page).toHaveURL(/#mesh$/, { timeout: 12_000 });
  });

  test('the form, from the address bar to the answer', async ({ page, browserName }) => {
    await page.goto('kit.html?lang=en');
    // Safari moves between links with Option and Tab unless a system setting says otherwise
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press(tab);
      if (await page.getByLabel('Name').evaluate((e) => e === document.activeElement)) break;
    }
    for (const text of ['Ada', 'ada@lab.example', 'Lab', 'A matrix I know the answer to']) {
      await page.keyboard.type(text);
      await page.keyboard.press(tab);
    }
    await page.keyboard.press('Enter');
    await answered(page);
  });
});
