import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PORT ?? 5209);

// The scene needs a real GPU where there is one; headless runners fall back to software.
const gpu = process.env.CI
  ? {}
  : { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] };

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}/`,
    trace: process.env.CI ? 'retain-on-failure' : 'off',
  },
  webServer: {
    command: `npx vite preview --port ${port} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${port}/`,
    // Vite allows one preview per project; one left open serves the same fresh build
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chromium', launchOptions: gpu },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'phone', use: { ...devices['iPhone 13'] } },
  ],
});
