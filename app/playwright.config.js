import { defineConfig } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: process.env.E2E_BASE_URL || `http://localhost:${PORT}` },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
        port: PORT,
        // Test build only: no production backend URL is available here (issue #633).
        env: { ALLOW_LOCAL_BACKEND: '1' },
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
  projects: [
    {
      name: 'onboarding-smoke',
      testMatch: /onboarding\.spec\.js/,
      use: { baseURL: process.env.E2E_BASE_URL || `http://localhost:${PORT}` },
    },
    {
      name: 'chromium',
      testIgnore: /onboarding\.spec\.js/,
      use: { baseURL: process.env.E2E_BASE_URL || `http://localhost:${PORT}` },
    },
  ],
});
