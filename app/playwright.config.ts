import { defineConfig, devices } from '@playwright/test';

/** Functional tests: the production build, in the installed Chrome, at phone sizes. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: process.env.CI ? 2 : 3,
  timeout: 30_000,
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: 'http://localhost:4173',
    channel: 'chrome',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    viewport: { width: 390, height: 844 },
    contextOptions: { reducedMotion: 'reduce' },
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'phone' },
    { name: 'small phone', testMatch: 'screens.spec.ts', use: { viewport: { width: 360, height: 640 } } },
  ],
  webServer: { command: 'npx vite build && npm run preview -- --strictPort', url: 'http://localhost:4173', timeout: 120_000 },
});
