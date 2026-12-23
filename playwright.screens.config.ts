import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

// `npm run screens` (e2e/screens.script.ts): WebKit only, one project. It borrows the app server and port from
// playwright.config.ts. `npm run test:e2e` never reads this file, and the script isn't named *.spec.ts.
export default defineConfig({
  ...base,
  testMatch: /screens\.script\.ts$/,
  fullyParallel: false,
  reporter: 'list',
  timeout: 300_000,
  projects: [{ name: 'screens', use: { ...devices['Desktop Safari'], hasTouch: true } }],
})
