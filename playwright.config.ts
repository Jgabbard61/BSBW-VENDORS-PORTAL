import { defineConfig, devices } from '@playwright/test'

// These tests never touch the real shared DB: every data-bearing route
// (/api/portal/*) is mocked per-test via page.route(), and auth is injected
// directly as a signed session cookie (see tests/helpers/auth.ts) instead of
// going through a real login. DATABASE_URL below only has to be a syntactically
// valid Postgres URL so PrismaClient() doesn't throw at import time — it is
// never actually connected to.
const PORT = 3100
const BASE_URL = `http://localhost:${PORT}`
const NEXTAUTH_SECRET = 'test-secret-do-not-use-in-production'
// Also needed in the test-runner process itself, since tests/helpers/auth.ts
// encodes a session cookie with this same secret (must match the webServer's).
process.env.NEXTAUTH_SECRET = NEXTAUTH_SECRET

export default defineConfig({
  testDir: './tests',
  globalSetup: require.resolve('./tests/global-setup'),
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run dev -- -p ' + PORT,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      DATABASE_URL: 'postgresql://test:test@localhost:5432/testdb',
      NEXTAUTH_SECRET,
      NEXTAUTH_URL: BASE_URL,
    },
  },
})
