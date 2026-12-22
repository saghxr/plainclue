/**
 * End-to-end tests against a running backend (see README). They build the app
 * and serve it with `vite preview`, which proxies /api to API_PROXY_TARGET.
 */
import { defineConfig, devices } from '@playwright/test'

// Use a specific Chromium instead of the one `playwright install` downloads.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH
const externalUrl = process.env.E2E_BASE_URL

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: externalUrl ?? 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: externalUrl
    ? undefined
    : {
        command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
})
