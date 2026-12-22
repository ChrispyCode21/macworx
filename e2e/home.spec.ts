import { expect, test, type Page } from '@playwright/test'
import { addDays, generateMathAssignment, SPELLING } from '../src/engine'
import { fastClock, skipReadyDelay } from './readyDelay'
import { openMix, pickCell, startMath } from './mix'
import { giveSpeech } from './speech'
import { openWorstCase, WORST_TITLE } from './worstCase'

// Her numbers on Home and the streak bonus on the result (SPEC §5.1, §6.8). The Worker is never reachable
// here (every /api call answers 503), so what shows is the stored state plus the results not yet sent.

const KEY = 'test-device-key-0123456789'

function today(): string {
  const d = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** `paired` stores the device key (plain text); `stored` holds the JSON entries. */
async function openApp(page: Page, paired: boolean, stored: Record<string, unknown> = {}) {
  await giveSpeech(page)
  await page.route('/api/**', (route) => route.fulfill({ status: 503, json: { error: 'busy' } }))
  await page.addInitScript(
    ({ key, items }) => {
      if (key) localStorage.setItem('macworx.deviceKey', key)
      for (const [name, value] of Object.entries(items)) localStorage.setItem(name, JSON.stringify(value))
    },
    { key: paired ? KEY : null, items: stored },
  )
  await page.goto('/')
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

/** Types the right answer to the problem on screen. */
async function answer(page: Page) {
  const problem = page.locator('.stacked')
  const [a, b, op] = await Promise.all([
    problem.getAttribute('data-a'),
    problem.getAttribute('data-b'),
    problem.getAttribute('data-operation'),
  ])
  const [x, y] = [Number(a), Number(b)]
  const value = op === 'addition' ? x + y : op === 'subtraction' ? x - y : x * y
  await skipReadyDelay(page)
  await expect(page.locator('.pad[data-ready]')).toBeVisible()
  const digits = op === 'multiplication' ? [...String(value)] : [...String(value)].reverse()
  for (const digit of digits) await page.getByRole('button', { name: digit, exact: true }).click()
  await expect(problem).toHaveAttribute('data-shown', String(value))
}

/** Answers every problem right from problem `from` and opens the result: with "See how I did", or by leaving with `lastButton`. */
async function finishRight(page: Page, lastButton = 'See how I did', from = 1) {
  for (let n = from; n <= 20; n++) {
    await expect(page.getByText(`Problem ${n} of 20`)).toBeVisible()
    await answer(page)
    await page.getByRole('button', { name: 'Check' }).click()
    // Next ignores taps for a moment after Check.
    await skipReadyDelay(page)
    await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
    await page.getByRole('button', { name: n === 20 ? lastButton : 'Next' }).click()
  }
}

const state = (over = {}) => ({
  balance: 100,
  streak: 3,
  lastDay: addDays(today(), -1),
  completed: 5,
  latestGrade: 'Good',
  ...over,
})

test('Home shows her balance and streak, including results not yet sent', async ({ page }) => {
  const answers = generateMathAssignment(1).map((p) => p.answer)
  await openApp(page, true, {
    'macworx.state': state(),
    'macworx.queue': [{ seed: 1, day: today(), answers }],
  })
  const progress = page.locator('.home-progress')
  // 100 + 20 + 4 accuracy bonus + 4 streak bonus (streak 3 becomes 4).
  await expect(progress).toContainText('128')
  await expect(progress).toContainText('available to spend')
  await expect(progress).toContainText('4 days')
  await expect(progress).toContainText('Current streak')
  await expect(page.getByText(/assignments? done|Latest:/)).toHaveCount(0)
  await noSidewaysScroll(page)
  await expect(page.getByText('Macaronis start saving soon!')).toHaveCount(0)
})

test('Home takes the Worker numbers when the connection comes back', async ({ page }) => {
  await openApp(page, true, { 'macworx.state': state() })
  const numbers = page.locator('.home-progress')
  await expect(numbers).toContainText('100')

  await page.unroute('/api/**')
  await page.route('/api/**', (route) =>
    route.request().url().endsWith('/api/seeds')
      ? route.fulfill({ json: { seeds: [] } })
      : route.fulfill({ json: state({ balance: 150, completed: 7 }) }),
  )
  await page.evaluate(() => dispatchEvent(new Event('online')))
  await expect(numbers).toContainText('150')
})

test('Home shows no numbers on a device that is not paired', async ({ page }) => {
  await openApp(page, false)
  await expect(page.getByRole('button', { name: 'Start Math', exact: true })).toBeVisible()
  await expect(page.locator('.home-balance')).toHaveCount(0)
  await expect(page.getByText('Your Macaronis will show up here.')).toBeVisible()
  await expect(page.getByText(/Current streak/)).toHaveCount(0)
})

const FULL = { tag: '@full-assignment' }
const LANDSCAPE = { tag: '@landscape' }
const PORTRAIT = { tag: '@portrait' }

// Also the check that leaving with Done for now after the 20th answer counts as finishing (the other flows leave
// with See how I did).
test('a paired device that has never synced shows no numbers and no streak bonus', FULL, async ({ page }) => {
  test.setTimeout(90_000)
  await fastClock(page)
  await openApp(page, true, { 'macworx.seeds': [21] })
  await expect(page.getByRole('button', { name: 'Start Math', exact: true })).toBeVisible()
  await expect(page.locator('.home-balance')).toHaveCount(0)
  await expect(page.getByText('Your Macaronis will show up here.')).toBeVisible()
  await expect(page.getByText(/Current streak/)).toHaveCount(0)

  await startMath(page)
  await finishRight(page, 'Done for now')
  await expect(page.getByRole('heading', { name: 'Excellent!' })).toBeVisible()
  await expect(page.locator('.result-macaronis')).toHaveText('20 + 4 bonus = 24 Macaronis')
})

// Runs in portrait only: its result line is the widest one the result screen shows, and the result screen has no
// landscape layout of its own, so the upright 820 is the narrower of the two.
test('the streak bonus shows on the first assignment of the day', PORTRAIT, async ({ page }) => {
  test.setTimeout(90_000)
  await fastClock(page)
  await openApp(page, true, { 'macworx.state': state(), 'macworx.seeds': [31] })
  await startMath(page)
  await finishRight(page)
  await expect(page.locator('.result-macaronis')).toHaveText('20 + 4 bonus + 4 streak bonus = 28 Macaronis')
  await expect(page.getByText('Macaronis start saving soon!')).toHaveCount(0)
  await noSidewaysScroll(page)
})

test('the second assignment of the day gets no streak bonus', FULL, async ({ page }) => {
  test.setTimeout(90_000)
  // The first of the day is done and not yet sent: 28 Macaronis, as in the test above.
  const answers = generateMathAssignment(31).map((p) => p.answer)
  await fastClock(page)
  await openApp(page, true, {
    'macworx.state': state(),
    'macworx.queue': [{ seed: 31, day: today(), answers }],
    'macworx.seeds': [32],
  })
  await expect(page.locator('.home-progress')).toContainText('128')
  await startMath(page)
  await finishRight(page)
  await expect(page.locator('.result-macaronis')).toHaveText('20 + 4 bonus = 24 Macaronis')

  await page.getByRole('button', { name: 'Home' }).click()
  await expect(page.locator('.home-progress')).toContainText('152')
})

test('Home shows a Parents link that opens the portal with a full page load', async ({ page }) => {
  await openApp(page, false)
  // Routes added later answer first, so the portal's reads get real answers.
  await page.route('/api/parent/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const child = { id: 1, name: 'Child', grade: '', initials: 'C' }
    const empty = {
      balance: 0,
      streak: 0,
      lastDay: null,
      completed: 0,
      completedToday: 0,
      earnedToday: 0,
      results: [],
      entries: [],
      devices: [],
    }
    return route.fulfill({ json: path === '/api/parent/children' ? { children: [child] } : empty })
  })
  const link = page.getByRole('link', { name: 'Parents' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', '/parent/overview')
  // A document request, not a route inside her app, so Cloudflare Access can ask for a sign-in.
  const documentLoad = page.waitForRequest(
    (req) => req.isNavigationRequest() && new URL(req.url()).pathname === '/parent/overview',
  )
  await link.click()
  await documentLoad
  await expect(page).toHaveURL(/\/parent\/overview$/)
  await expect(page.getByRole('heading', { name: 'A little progress, daily.' })).toBeVisible()
  // The heading shows before the reads answer; her summary showing proves the Overview drew it without throwing.
  await expect(page.locator('.parent-hero-number')).toHaveText('0')
})

// The practice frame on an assignment (SPEC §5.1, docs/DESIGN-PRACTICE.md §6).
test('an assignment shows her balance and streak in the top bar, the title and the progress', async ({
  page,
}) => {
  await openApp(page, true, { 'macworx.state': state(), 'macworx.seeds': [31] })
  await startMath(page)
  const bar = page.locator('.practice-bar')
  await expect(bar).toContainText('macworx')
  await expect(bar).toContainText('100 Macaronis')
  await expect(bar).toContainText('3 days')
  await expect(page.getByRole('heading', { name: 'A little practice, a little progress.' })).toBeVisible()
  await expect(page.getByText('Problem 1 of 20')).toBeVisible()
  const progress = page.getByRole('progressbar')
  await expect(progress).toHaveAttribute('aria-valuenow', '1')
  await expect(progress).toHaveAttribute('aria-valuemax', '20')
  await expect(page.getByRole('button', { name: 'Done for now' })).toContainText('Practice / Math')
  await noSidewaysScroll(page)
})

test('the top bar shows neither number on a device that is not paired', async ({ page }) => {
  await openApp(page, false, { 'macworx.seeds': [31] })
  await startMath(page)
  await expect(page.locator('.practice-bar')).toContainText('macworx')
  await expect(page.locator('.practice-chip')).toHaveCount(0)
})

test('Check sits at the bottom right of the screen', async ({ page }) => {
  await openApp(page, false, { 'macworx.seeds': [31] })
  await startMath(page)
  const box = (await page.getByRole('button', { name: 'Check' }).boundingBox())!
  const view = page.viewportSize()!
  expect(box.x + box.width / 2).toBeGreaterThan(view.width / 2)
  // Portrait scrolls, so only the horizontal side is fixed there; in landscape it is also the lower half.
  if (view.width > view.height) expect(box.y + box.height / 2).toBeGreaterThan(view.height / 2)
})

// Tablets other than the one the layout was drawn on (#201): the Math screen shrinks its number pad to fit and the
// page does not scroll. The keys are 72 in the frame she was drawn on and wherever a landscape row has room, and the
// response stays inside the pad's panel. (In portrait the two stacked panels share the spare height, so the keys
// there are only held to their 48 to 72 range.)
test(
  'the Math screen fits tablets from an iPad mini to an iPad Pro, in both orientations',
  LANDSCAPE,
  async ({ page }) => {
    await openApp(page, false, { 'macworx.seeds': [31] })
    await startMath(page)
    await expect(page.locator('.pad[data-ready]')).toBeVisible()
    // In the landscape project's own 1180x820, the whole practice screen fits with no tolerance at all.
    const own = page.viewportSize()!
    const check = (await page.getByRole('button', { name: 'Check' }).boundingBox())!
    expect(check.y + check.height, 'Check is inside the viewport').toBeLessThanOrEqual(own.height)
    // [width, height, whether the keys are the full 72: true, shorter: false, or only within their range: null]
    const sizes: [number, number, boolean | null][] = [
      [744, 1133, null],
      [768, 1024, null],
      [810, 1080, null],
      [834, 1194, true],
      [1133, 744, true],
      [1024, 768, true],
      [1080, 810, true],
      [1194, 834, true],
      [1366, 1024, true],
      // Short enough that the keys give some height back.
      [1024, 706, false],
    ]
    const measure = () =>
      page.evaluate(() => ({
        key: document.querySelector('.button-key')?.getBoundingClientRect().height ?? 0,
        inside:
          document.querySelector('.practice-panel-warm')!.getBoundingClientRect().bottom -
          parseFloat(getComputedStyle(document.querySelector('.practice-panel-warm')!).paddingBottom) -
          document.querySelector('.pad, .response')!.getBoundingClientRect().bottom,
      }))
    for (const [width, height, room] of sizes) {
      await page.setViewportSize({ width, height })
      const m = await measure()
      const at = `${width}x${height}`
      expect(m.key, `${at} keys`).toBeGreaterThanOrEqual(48 - 1)
      expect(m.key, `${at} keys`).toBeLessThanOrEqual(72 + 1)
      if (room === true) expect(m.key, `${at} keys have room for 72`).toBeGreaterThanOrEqual(71)
      if (room === false) expect(m.key, `${at} keys shrink`).toBeLessThan(71)
      expect(m.inside, `${at} pad leaves its panel`).toBeGreaterThanOrEqual(-1)
    }

    // After Check, the response fits the same panel at the smallest sizes.
    const problem = page.locator('.stacked')
    const [a, b, op] = await Promise.all(
      ['data-a', 'data-b', 'data-operation'].map((name) => problem.getAttribute(name)),
    )
    const right =
      op === 'addition'
        ? Number(a) + Number(b)
        : op === 'subtraction'
          ? Number(a) - Number(b)
          : Number(a) * Number(b)
    const digits = op === 'multiplication' ? [...String(right)] : [...String(right)].reverse()
    for (const digit of digits) await page.getByRole('button', { name: digit, exact: true }).click()
    await page.getByRole('button', { name: 'Check' }).click()
    await expect(page.locator('.response-lead')).toBeVisible()
    for (const [width, height] of [
      [744, 1133],
      [1133, 744],
      [1024, 706],
    ]) {
      await page.setViewportSize({ width, height })
      const m = await measure()
      expect(m.inside, `${width}x${height} response leaves its panel`).toBeGreaterThanOrEqual(-1)
    }
  },
)

// Her app is a fixed size (SPEC §2, "Fixed screen"; #327): on every tablet from an iPad mini to an iPad Pro, in both
// orientations and with the safe areas of an installed app, no child screen's page scrolls either way, and the only
// thing that scrolls or clips is a named content panel. Each test walks its screens before and after Check.
const TABLETS: [number, number][] = [
  [744, 1133],
  [768, 1024],
  [810, 1080],
  [820, 1180],
  [834, 1194],
  [1024, 1366],
  [1133, 744],
  [1024, 768],
  [1080, 810],
  [1180, 820],
  [1194, 834],
  [1366, 1024],
]

/** Two Split View windows (SPEC §2): the narrowest one, 507 wide, and a short one, 550 high. */
const SPLIT_VIEW: [number, number][] = [
  [507, 1180],
  [1180, 550],
]

/** The panels that may scroll on every tablet (SPEC §2): the Reading passage and its hint, and the practice screens', Home's and the mix screen's work areas. */
const PANELS = '.practice-passage, .practice-companion, .practice-activity, .home-main'

/** The result and Pair screens scroll only when a Split View window is too short for them; on a full-screen iPad their buttons fit without scrolling (SPEC §2). */
const SCROLLING_SCREEN = '.screen'

/** The top bars (practice screens; Home and the mix screen). */
const BARS = '.practice-bar, .home-bar'

/** The main buttons: the actions row, and Start on the mix screen. Done is in the actions row. */
const MAIN_BUTTONS = '.practice-buttons button, .mix-start button'

/** The safe areas of an installed iPad (status bar 24, home indicator 20); env() is 0 in the browser. */
async function withSafeAreas(page: Page) {
  await page.route('**/*.css', async (route) => {
    const response = await route.fetch()
    const body = (await response.text())
      .replaceAll('env(safe-area-inset-top)', '24px')
      .replaceAll('env(safe-area-inset-bottom)', '20px')
    await route.fulfill({ response, body })
  })
}

/** Everything that breaks the fixed screen right now, as readable lines (none when it holds). */
function breaks(page: Page, panels: string) {
  return page.evaluate(
    ({ panels, bars, mains }) => {
      // (`panels` is the allowed scrolling areas at this size.)
      const name = (el: Element) =>
        el.tagName.toLowerCase() +
        (el.className && typeof el.className === 'string'
          ? `.${el.className.trim().split(/\s+/).join('.')}`
          : '')
      const found: string[] = []
      const html = document.documentElement
      if (!html.classList.contains('child-app')) found.push('the app shell is off')
      window.scrollTo(9999, 9999)
      if (scrollX !== 0 || scrollY !== 0) found.push(`the page scrolls to ${scrollX},${scrollY}`)
      window.scrollTo(0, 0)
      if (html.scrollHeight > html.clientHeight || html.scrollWidth > html.clientWidth)
        found.push(
          `the page is ${html.scrollWidth}x${html.scrollHeight} in ${html.clientWidth}x${html.clientHeight}`,
        )
      // Anything that clips or scrolls its content (overflow other than visible) must hold all of it, or be a panel.
      for (const el of document.body.querySelectorAll('*')) {
        // A text box holds what she typed and scrolls it inside itself, so a long word is not a cut-off.
        if (el.matches(`${panels}, input, textarea`) || el.closest('.visually-hidden')) continue
        const style = getComputedStyle(el)
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
        // An ellipsis is a planned cut (her name and grade in the top bar).
        if (style.textOverflow === 'ellipsis') continue
        const down = el.scrollHeight - el.clientHeight
        const across = el.scrollWidth - el.clientWidth
        if (down > 1 || across > 1) found.push(`${name(el)} is cut off by ${across} across and ${down} down`)
      }
      // WebKit starts touch-action again from auto inside a scrolling area, so each one must block the pinch itself.
      for (const el of html.querySelectorAll('*')) {
        const style = getComputedStyle(el)
        const scrolls = ['auto', 'scroll'].some((v) => style.overflowX === v || style.overflowY === v)
        if (!scrolls) continue
        const action = style.touchAction
        if (action === 'auto' || action === 'manipulation' || action.includes('pinch-zoom'))
          found.push(`${name(el)} scrolls and its touch-action "${action}" allows a pinch`)
      }
      // Every control outside a panel sits wholly on the screen: Check, Next, Done and the rest are never off it.
      for (const el of document.querySelectorAll('button, input, a, [role="radio"]')) {
        if (el.closest(panels)) continue
        const box = el.getBoundingClientRect()
        if (box.width === 0 && box.height === 0) continue
        if (box.top < -1 || box.left < -1 || box.bottom > innerHeight + 1 || box.right > innerWidth + 1)
          found.push(`${name(el)} "${el.textContent?.trim()}" is off the screen at ${Math.round(box.bottom)}`)
      }
      // The top bar, and everything in it, is wholly on the screen.
      for (const bar of document.querySelectorAll(bars)) {
        for (const el of [bar, ...bar.querySelectorAll('*')]) {
          const box = el.getBoundingClientRect()
          if (el.closest('.visually-hidden') || (box.width === 0 && box.height === 0)) continue
          if (box.top < -1 || box.left < -1 || box.bottom > innerHeight + 1 || box.right > innerWidth + 1)
            found.push(`${name(el)} in the top bar is off the screen at ${Math.round(box.right)}`)
        }
      }
      // A main button is what is found at its own center: nothing covers it, and it is on the screen. Start sits
      // in a scrolling work area, so that area scrolls to it first and goes back.
      for (const el of document.querySelectorAll(mains)) {
        const area = el.closest(panels)
        const before = area?.scrollTop ?? 0
        if (area) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        const box = el.getBoundingClientRect()
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        if (!hit || !el.contains(hit))
          found.push(`${name(el)} "${el.textContent?.trim()}" is not what is at its own center`)
        if (area) area.scrollTop = before
      }
      // A panel that has more than fits must scroll.
      for (const el of document.querySelectorAll(panels)) {
        const style = getComputedStyle(el)
        const scrolls = (v: string) => v === 'auto' || v === 'scroll'
        if (el.scrollHeight - el.clientHeight > 1 && !scrolls(style.overflowY))
          found.push(`${name(el)} has more content than fits and can't scroll`)
        if (el.scrollWidth - el.clientWidth > 1 && !scrolls(style.overflowX))
          found.push(`${name(el)} is wider than it fits and can't scroll`)
      }
      return found
    },
    { panels, bars: BARS, mains: MAIN_BUTTONS },
  )
}

/** Checks `screen` at every tablet size and the Split View ones, then goes back to the size the test began at. */
async function staysFixed(page: Page, screen: string) {
  const own = page.viewportSize()!
  const sizes = [
    ...TABLETS.map((s) => [s, PANELS] as const),
    ...SPLIT_VIEW.map((s) => [s, `${PANELS}, ${SCROLLING_SCREEN}`] as const),
  ]
  for (const [[width, height], panels] of sizes) {
    await page.setViewportSize({ width, height })
    expect(await breaks(page, panels), `${screen} at ${width}x${height}`).toEqual([])
  }
  await page.setViewportSize(own)
}

test('Home, the mix screen and Pair are a fixed size on every tablet', LANDSCAPE, async ({ page }) => {
  await withSafeAreas(page)
  // Pair shows only in the installed app.
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await openApp(page, false)
  await expect(page.getByRole('button', { name: 'Pair this device' })).toBeVisible()
  await staysFixed(page, 'Home')
  await page.getByRole('button', { name: 'Pair this device' }).click()
  await expect(page.locator('.pad[data-ready]')).toBeVisible()
  await staysFixed(page, 'Pair')
  await page.goto('/')
  await openMix(page)
  for (const [operation, level] of [
    ['Addition', 'Easy'],
    ['Subtraction', 'Medium'],
    ['Division', 'Hard'],
  ])
    await pickCell(page, operation, level)
  await staysFixed(page, 'the mix screen')
})

test(
  'Home and the mix screen with the longest content are a fixed size on every tablet',
  LANDSCAPE,
  async ({ page }) => {
    await withSafeAreas(page)
    await openWorstCase(page)
    await expect(page.getByRole('button', { name: 'Start Math', exact: true })).toBeVisible()
    await expect(page.locator('.home-progress')).toContainText('9,999,999')
    await staysFixed(page, 'Home')
    await openMix(page)
    for (const [operation, level] of [
      ['Addition', 'Easy'],
      ['Subtraction', 'Medium'],
      ['Division', 'Hard'],
    ])
      await pickCell(page, operation, level)
    await staysFixed(page, 'the mix screen')
  },
)

test(
  'Math, its result and the result of a finished assignment with the longest content are a fixed size on every tablet',
  FULL,
  async ({ page }) => {
    await withSafeAreas(page)
    await openWorstCase(page)
    await startMath(page)
    await expect(page.locator('.pad[data-ready]')).toBeVisible()
    await staysFixed(page, 'Math')
    await answer(page)
    await page.getByRole('button', { name: 'Check' }).click()
    await expect(page.locator('.response-lead')).toBeVisible()
    await staysFixed(page, 'Math after Check')
    await skipReadyDelay(page)
    await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
    await page.getByRole('button', { name: 'Next' }).click()
    await finishRight(page, 'See how I did', 2)
    await expect(page.locator('.result')).toBeVisible()
    await staysFixed(page, 'the result')
  },
)

test(
  'Spelling, its word after Check and its done screen with the longest content are a fixed size on every tablet',
  LANDSCAPE,
  async ({ page }) => {
    await withSafeAreas(page)
    await openWorstCase(page)
    await page.getByRole('button', { name: 'Start Spelling', exact: true }).click()
    await expect(page.getByRole('progressbar', { name: 'Word 1 of 2' })).toBeVisible()
    await staysFixed(page, 'Spelling')
    // The compact sizes (docs/DESIGN-PRACTICE.md §3): the word box keeps 78 in the frame and gives height back below.
    const box = () => page.locator('.word-box').evaluate((el) => el.getBoundingClientRect().height)
    await page.setViewportSize({ width: 1194, height: 834 })
    expect(await box(), 'the word box keeps its 78 in the 1194x834 frame').toBeGreaterThanOrEqual(77)
    await page.setViewportSize({ width: 1133, height: 744 })
    expect(await box(), 'the word box gives height back on a short tablet').toBeLessThan(60)
    for (let n = 1; n <= 2; n++) {
      // The first word is the longest one, and she types the most the box takes.
      await page
        .getByRole('textbox', { name: 'Type the word' })
        .fill(n === 1 ? 'q'.repeat(SPELLING.typedLength) : 'frend')
      await page.getByRole('button', { name: 'Check' }).click()
      await expect(page.locator('.response-equation')).toBeVisible()
      await staysFixed(page, `Spelling word ${n} after Check`)
      await skipReadyDelay(page)
      await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
      await page.getByRole('button', { name: n === 2 ? 'Finish' : 'Next' }).click()
    }
    await expect(page.getByText('You got 1 of 2 words right!').first()).toBeVisible()
    await staysFixed(page, 'the Spelling done screen')
  },
)

test(
  'Reading, its questions before and after Check and its done screen with the longest content are a fixed size on every tablet',
  LANDSCAPE,
  async ({ page }) => {
    await withSafeAreas(page)
    await openWorstCase(page)
    await page.getByRole('button', { name: 'Start Reading', exact: true }).click()
    await expect(page.getByRole('heading', { name: WORST_TITLE })).toBeVisible()
    await staysFixed(page, 'the Reading passage')
    const ready = async () => {
      await skipReadyDelay(page)
      await expect(page.locator('.practice-buttons button[data-ready]').last()).toBeVisible()
    }
    await ready()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('progressbar', { name: 'Step 2 of 2 · Questions' })).toBeVisible()
    // Five questions are three pairs: the first pair has Read again and Next, the second adds Back, the third has Check.
    for (const pair of [1, 2, 3]) {
      await staysFixed(page, `the Reading questions, pair ${pair}`)
      for (const radiogroup of await page.getByRole('radiogroup').all())
        await radiogroup.getByRole('radio').first().click()
      await ready()
      if (pair < 3) await page.getByRole('button', { name: 'Next', exact: true }).click()
    }
    await page.getByRole('button', { name: 'Check answers' }).click()
    await expect(page.locator('[data-result]').first()).toBeVisible()
    await staysFixed(page, 'the Reading questions after Check')
    await ready()
    // Back to the pair before: two long explanations.
    await page.locator('.practice-buttons').getByRole('button', { name: 'Back', exact: true }).click()
    await expect(page.locator('[data-result]')).toHaveCount(2)
    await staysFixed(page, 'the Reading questions after Check, pair 2')
    await ready()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await ready()
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByText('2 of 5 right')).toBeVisible()
    await staysFixed(page, 'the Reading done screen')
  },
)

// The unpaired samples (the 8-word list and the sample passage) are other components, so they are walked as well.
test(
  'Spelling, its word after Check and its done screen are a fixed size on every tablet',
  LANDSCAPE,
  async ({ page }) => {
    await withSafeAreas(page)
    await openApp(page, false)
    await page.getByRole('button', { name: 'Start Spelling', exact: true }).click()
    await staysFixed(page, 'Spelling')
    for (let n = 1; n <= 8; n++) {
      await page.getByRole('textbox', { name: 'Type the word' }).fill('frend')
      await page.getByRole('button', { name: 'Check' }).click()
      await expect(page.locator('.response-equation')).toBeVisible()
      if (n === 1) await staysFixed(page, 'Spelling after Check')
      await skipReadyDelay(page)
      await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
      await page.getByRole('button', { name: n === 8 ? 'Finish' : 'Next' }).click()
    }
    await expect(page.getByText('You finished all 8 words!').first()).toBeVisible()
    await staysFixed(page, 'the Spelling done screen')
  },
)

test(
  'Reading, its questions before and after Check and its done screen are a fixed size on every tablet',
  LANDSCAPE,
  async ({ page }) => {
    await withSafeAreas(page)
    await openApp(page, false)
    await page.getByRole('button', { name: 'Start Reading', exact: true }).click()
    await staysFixed(page, 'the Reading passage')
    await skipReadyDelay(page)
    await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('progressbar', { name: 'Step 2 of 2 · Questions' })).toBeVisible()
    await staysFixed(page, 'the Reading questions')
    for (const radiogroup of await page.getByRole('radiogroup').all())
      await radiogroup.getByRole('radio').first().click()
    await skipReadyDelay(page)
    await page.getByRole('button', { name: 'Check answers' }).click()
    await expect(page.locator('[data-result]').first()).toBeVisible()
    await staysFixed(page, 'the Reading questions after Check')
    await skipReadyDelay(page)
    await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByText('You finished the passage and its questions!').first()).toBeVisible()
    await staysFixed(page, 'the Reading done screen')
  },
)

test(
  'the parent portal is an ordinary page: no app shell, so it scrolls and zooms',
  LANDSCAPE,
  async ({ page }) => {
    await page.goto('/parent')
    await expect(page.locator('.parent')).toBeVisible()
    await expect(page.locator('html')).not.toHaveClass(/child-app/)
    await expect(page.locator('html')).toHaveCSS('touch-action', 'manipulation')
  },
)

// A real two-finger pinch (CDP touch events; Input.synthesizePinchGesture does nothing). Chromium only: WebKit has no pinch zoom to test.
test.describe('a two-finger pinch does not zoom her app', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 1180, height: 820 } })

  async function pinch(page: Page, x: number, y: number) {
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', spread: number | null) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          spread === null
            ? []
            : [
                { x: x - spread, y, id: 1 },
                { x: x + spread, y, id: 2 },
              ],
      })
    await touch('touchStart', 20)
    for (let spread = 30; spread <= 200; spread += 10) await touch('touchMove', spread)
    await touch('touchEnd', null)
    await page.waitForTimeout(300)
  }

  test('on Home and on the Reading passage', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP touch events are Chromium only')
    await openApp(page, false)
    await expect(page.locator('.home-main')).toBeVisible()
    await pinch(page, 590, 400)
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1)
    await page.getByRole('button', { name: 'Start Reading', exact: true }).click()
    await expect(page.locator('.practice-passage')).toBeVisible()
    const box = (await page.locator('.practice-passage').boundingBox())!
    await pinch(page, box.x + box.width / 2, box.y + box.height / 2)
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1)
  })
})

test('Home shows Math, Spelling and Reading;Spelling and Reading open their practice, and both return to Home without any request; Shop does nothing yet', async ({
  page,
}) => {
  const api: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) api.push(r.url())
  })
  await openApp(page, false)
  for (const name of ['Math', 'Spelling', 'Reading']) {
    await expect(page.getByRole('button', { name: `Start ${name}`, exact: true })).toBeVisible()
  }
  // The shop screen doesn't exist yet (SPEC §5.1 step 1): both Shop controls are there and do nothing.
  for (const shop of [
    page.getByRole('button', { name: 'Shop', exact: true }),
    page.getByRole('button', { name: 'Explore the shop' }),
  ]) {
    await expect(shop).toBeVisible()
    await expect(shop).toHaveAttribute('aria-disabled', 'true')
    await shop.click({ force: true })
  }
  await expect(page).toHaveURL(/\/$/)
  for (const name of ['Spelling', 'Reading']) {
    await page.getByRole('button', { name: `Start ${name}`, exact: true }).click()
    await expect(page.getByRole('button', { name: `Practice  /  ${name}, Back`, exact: true })).toBeVisible()
    if (name === 'Spelling') {
      await expect(page.getByRole('progressbar', { name: 'Word 1 of 8' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Play word', exact: true })).toBeVisible()
      await page.getByRole('textbox', { name: 'Type the word' }).fill('friend')
      await page.getByRole('button', { name: 'Check' }).click()
      await expect(page.getByRole('button', { name: 'Next' })).toBeVisible()
    } else {
      await expect(page.getByRole('progressbar', { name: 'Step 1 of 2 · Read' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Next' })).toBeVisible()
    }
    const before = api.length
    await page.getByRole('button', { name: `Practice  /  ${name}, Back`, exact: true }).click()
    await expect(page.getByRole('button', { name: `Start ${name}`, exact: true })).toBeVisible()
    expect(api.length).toBe(before)
  }
})

// Her progress sits beside the subjects from 768 wide and above them on a phone (SPEC §5.1 step 1). Sets its own viewports.
test(
  'Home is two columns on an iPad, either way up, and one column on a phone',
  LANDSCAPE,
  async ({ page }) => {
    await openApp(page, true, { 'macworx.state': state() })
    const subjects = page.locator('.home-subjects')
    const side = page.locator('.home-side')
    for (const [width, height] of [
      [1180, 820],
      [820, 1180],
    ]) {
      await page.setViewportSize({ width, height })
      const [a, b] = [(await subjects.boundingBox())!, (await side.boundingBox())!]
      expect(b.x).toBeGreaterThan(a.x + a.width - 1)
      expect(Math.abs(a.y - b.y)).toBeLessThan(40)
      await noSidewaysScroll(page)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    const [a, b] = [(await subjects.boundingBox())!, (await side.boundingBox())!]
    expect(b.y + b.height).toBeLessThanOrEqual(a.y + 1)
    await noSidewaysScroll(page)
    await page.setViewportSize({ width: 320, height: 640 })
    await noSidewaysScroll(page)
    await expect(page.getByRole('button', { name: 'Start Math', exact: true })).toBeVisible()
  },
)
