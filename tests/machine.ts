import type { Page } from '@playwright/test';

/** Makes the browser name a processor as its graphics card, which is what a machine without a card has. */
export const withoutCard = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    const own = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (name: number): unknown {
      return name === 0x9246 ? 'ANGLE (Google, SwiftShader driver)' : own.call(this, name);
    };
  });

/**
 * The machines that run these tests for every commit have no graphics card. Chromium says so. WebKit answers
 * "Apple GPU" everywhere, draws at two frames a second and changes over to photographs half way through a
 * test, so there it is told from the start. On a computer with a card the same tests run with the scene.
 */
export const honest = async (page: Page, browserName: string): Promise<void> => {
  if (process.env.CI && browserName === 'webkit') await withoutCard(page);
};
