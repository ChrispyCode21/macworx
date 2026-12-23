import { expect, type Page } from '@playwright/test'
import { SPELLING } from '../src/engine'
import { openMix, pickCell } from './mix'
import { fastClock, skipReadyDelay } from './readyDelay'
import { giveSpeech } from './speech'
import { openWorstCase, WORST_TITLE } from './worstCase'

// Every child screen, reached with the worst-case content (e2e/worstCase.ts). `npm run screens` photographs each one
// (e2e/screens.script.ts). A screen that can't be reached throws, so none is ever left off quietly.

/** Called once the screen named `name` is up and settled. */
export type Snap = (name: string) => Promise<void>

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

/** Types the right answer to the problem on screen. */
async function answer(page: Page) {
  const problem = page.locator('.stacked')
  const [a, b, op] = await Promise.all([
    problem.getAttribute('data-a'),
    problem.getAttribute('data-b'),
    problem.getAttribute('data-operation'),
  ])
  const [x, y] = [Number(a), Number(b)]
  // Division has one box per digit of the dividend, so the quotient is padded with zeros on the left.
  const value =
    op === 'addition'
      ? String(x + y)
      : op === 'subtraction'
        ? String(x - y)
        : op === 'division'
          ? String(x / y).padStart(String(x).length, '0')
          : String(x * y)
  await skipReadyDelay(page)
  await expect(page.locator('.pad[data-ready]')).toBeVisible()
  const digits = op === 'multiplication' || op === 'division' ? [...value] : [...value].reverse()
  for (const digit of digits) await page.getByRole('button', { name: digit, exact: true }).click()
  await expect(problem).toHaveAttribute('data-shown', String(value))
}

async function ready(page: Page) {
  await skipReadyDelay(page)
  await expect(page.locator('.practice-buttons button[data-ready]').last()).toBeVisible()
}

/** Home, the mix screen, Math, Spelling and Reading with the longest content, on a paired device. */
export async function walkChildScreens(page: Page, snap: Snap) {
  await fastClock(page)
  await withSafeAreas(page)
  await openWorstCase(page)
  await expect(page.getByRole('button', { name: 'Start Math', exact: true })).toBeVisible()
  await expect(page.locator('.home-progress')).toContainText('9,999,999')
  await snap('home')

  // Math goes last: its result stays unsent (the Worker is mocked to 503), and Spelling and Reading wait for it.
  await page.getByRole('button', { name: 'Start Spelling', exact: true }).click()
  await expect(page.getByRole('progressbar', { name: 'Word 1 of 2' })).toBeVisible()
  await snap('spelling')
  for (let n = 1; n <= 2; n++) {
    await page
      .getByRole('textbox', { name: 'Type the word' })
      .fill(n === 1 ? 'q'.repeat(SPELLING.typedLength) : 'frend')
    await page.getByRole('button', { name: 'Check' }).click()
    await expect(page.locator('.response-equation')).toBeVisible()
    if (n === 1) await snap('spelling-after-check')
    await ready(page)
    await page.getByRole('button', { name: n === 2 ? 'Finish' : 'Next' }).click()
  }
  await expect(page.getByText('You got 1 of 2 words right!').first()).toBeVisible()
  await snap('spelling-done')

  await page.goto('/')
  await page.getByRole('button', { name: 'Start Reading', exact: true }).click()
  await expect(page.getByRole('heading', { name: WORST_TITLE })).toBeVisible()
  await snap('reading-passage')
  await ready(page)
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('progressbar', { name: 'Step 2 of 2 · Questions' })).toBeVisible()
  // Five questions are three pairs.
  for (const pair of [1, 2, 3]) {
    if (pair === 1) await snap('reading-questions')
    for (const radiogroup of await page.getByRole('radiogroup').all())
      await radiogroup.getByRole('radio').first().click()
    await ready(page)
    if (pair < 3) await page.getByRole('button', { name: 'Next', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Check answers' }).click()
  await expect(page.locator('[data-result]').first()).toBeVisible()
  await snap('reading-questions-after-check')
  await ready(page)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('2 of 5 right')).toBeVisible()
  await snap('reading-done')

  await page.goto('/')
  await openMix(page)
  for (const [operation, level] of [
    ['Addition', 'Easy'],
    ['Subtraction', 'Medium'],
    ['Division', 'Hard'],
  ])
    await pickCell(page, operation, level)
  await snap('mix')
  await page.getByRole('button', { name: 'Start 20 problems' }).click()
  for (let n = 1; n <= 20; n++) {
    await expect(page.getByText(`Problem ${n} of 20`)).toBeVisible()
    if (n === 1) await snap('math')
    await answer(page)
    await page.getByRole('button', { name: 'Check' }).click()
    await expect(page.locator('.response-lead')).toBeVisible()
    if (n === 1) await snap('math-after-check')
    await ready(page)
    await page.getByRole('button', { name: n === 20 ? 'See how I did' : 'Next' }).click()
  }
  await expect(page.locator('.result')).toBeVisible()
  await snap('math-result')
}

/** The Pair screen, which shows on an unpaired device in the installed app. */
export async function walkPairScreen(page: Page, snap: Snap) {
  await withSafeAreas(page)
  await giveSpeech(page)
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await page.route('/api/**', (route) => route.fulfill({ status: 503, json: { error: 'busy' } }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Pair this device' }).click()
  await expect(page.locator('.pad[data-ready]')).toBeVisible()
  await snap('pair')
}
