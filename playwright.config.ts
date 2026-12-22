import { basename } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// Browser checks of the built app (SPEC §2): the app runs on an iPad, installed from Safari.
// WebKit stands in for iPad Safari; Chromium catches engine-specific layout bugs. A phone width (402, the native
// phone frame in docs/DESIGN.md) runs only e2e/phone.spec.ts.
// The port is 4173 in CI. Elsewhere PLAYWRIGHT_PORT sets it, or else the checkout's folder name does (4173 to 4672),
// so two worktrees can run Playwright at once.
function pickPort(): number {
  if (process.env.PLAYWRIGHT_PORT) return Number(process.env.PLAYWRIGHT_PORT)
  if (process.env.CI) return 4173
  let hash = 0
  for (const char of basename(process.cwd())) hash = (hash * 31 + char.charCodeAt(0)) % 500
  return 4173 + hash
}
const PORT = pickPort()

const ipads = [
  { name: 'portrait', viewport: { width: 820, height: 1180 } },
  { name: 'landscape', viewport: { width: 1180, height: 820 } },
]
const phone = { name: 'phone', viewport: { width: 402, height: 874 } }
const browsers = [
  { name: 'webkit', use: devices['Desktop Safari'] },
  { name: 'chromium', use: devices['Desktop Chrome'] },
]

// The parent portal isn't iPad-specific (a parent's phone, tablet or computer), so its specs run on two
// projects, not four: WebKit at 820 wide (the tablet side-bar range, 768px to 1023px) and Chromium at 1180
// (the wide layout, 1024px and up). Both engines and both breakpoints stay covered; phone widths come from
// the phone projects below (and from tests that call setViewportSize themselves).
const PORTAL_SPECS = /(parent|portal)\.spec\.ts$/
// The phone projects run this spec alone: her app and the wide portal tests assert iPad and tablet layouts.
const PHONE_SPECS = /phone.spec.ts$/
const runsPortal = (project: string) => project === 'webkit-portrait' || project === 'chromium-landscape'
// Tapping through a whole assignment checks flow and payout, not orientation, so those tests run once per
// engine (landscape). Each screen they reach keeps a layout check in portrait from a quicker test.
// A test that sets its own viewport (page.setViewportSize) or applies only in landscape is tagged @landscape and
// runs the same way, once per engine, instead of once per orientation.
const LANDSCAPE_ONLY = /@(full-assignment|landscape)\b/
// A test that needs the narrower upright layout, and nothing else, is tagged @portrait: once per engine, in portrait.
const PORTRAIT_ONLY = /@portrait\b/

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // No retries: a flaky test is a race to fix, not to hide.
  retries: 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // The service worker would cache the app between tests; each test starts from a fresh page.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: browsers.flatMap((browser) => [
    ...ipads.map((ipad) => {
      const name = `${browser.name}-${ipad.name}`
      return {
        name,
        use: { ...browser.use, viewport: ipad.viewport, hasTouch: true },
        testIgnore: runsPortal(name) ? PHONE_SPECS : [PORTAL_SPECS, PHONE_SPECS],
        grepInvert: ipad.name === 'portrait' ? LANDSCAPE_ONLY : PORTRAIT_ONLY,
      }
    }),
    {
      name: `${browser.name}-${phone.name}`,
      use: { ...browser.use, viewport: phone.viewport, hasTouch: true },
      testMatch: PHONE_SPECS,
    },
  ]),
  // The production build under the production headers (vite.config.ts applies public/_headers).
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    // Always a fresh build, never an older preview left running on the port.
    reuseExistingServer: false,
    timeout: 180_000,
  },
})
