import { expect, type Page } from '@playwright/test'
import { SPELLING } from '../src/engine'
import { openMix, pickCell, startMath } from './mix'
import { skipReadyDelay } from './readyDelay'
import { giveSpeech } from './speech'
import { openWorstCase, WORST_TITLE } from './worstCase'

// The list of child screens, each reached with the worst-case content (e2e/worstCase.ts). One list, two users: the
// fixed-screen checks in e2e/home.spec.ts check each screen as the walk reaches it, and `npm run screens`
// (e2e/screens.script.ts) photographs it. A screen that can't be reached throws, so none is left off quietly.

/** Called once the screen named `screen` is up and settled. */
export type Visit = (screen: string) => Promise<void>

/** The safe areas of an installed iPad (status bar 24, home indicator 20); env() is 0 in the browser. */
export async function withSafeAreas(page: Page) {
  await page.route('**/*.css', async (route) => {
    const response = await route.fetch()
    const body = (await response.text())
      .replaceAll('env(safe-area-inset-top)', '24px')
      .replaceAll('env(safe-area-inset-bottom)', '20px')
    await route.fulfill({ response, body })
  })
}

/** Types the right answer to the problem on screen. */
export async function answer(page: Page) {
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
export async function finishRight(page: Page, lastButton = 'See how I did', from = 1) {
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

/** Jumps past the ready delay, then waits for the last button of the actions row to take taps. */
async function ready(page: Page) {
  await skipReadyDelay(page)
  await expect(page.locator('.practice-buttons button[data-ready]').last()).toBeVisible()
}

/** An iPad that isn't paired: every /api call answers 503, as in e2e/home.spec.ts. */
export async function openUnpaired(page: Page, installed = false) {
  await giveSpeech(page)
  if (installed)
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await page.route('/api/**', (route) => route.fulfill({ status: 503, json: { error: 'busy' } }))
  await page.goto('/')
}

async function pickMix(page: Page) {
  for (const [operation, level] of [
    ['Addition', 'Easy'],
    ['Subtraction', 'Medium'],
    ['Division', 'Hard'],
  ])
    await pickCell(page, operation, level)
}

/** Home, and the mix screen with three cells picked, with the longest content. */
export async function walkHomeAndMix(page: Page, visit: Visit) {
  await withSafeAreas(page)
  await openWorstCase(page)
  await expect(page.getByRole('button', { name: 'Start Math', exact: true })).toBeVisible()
  await expect(page.locator('.home-progress')).toContainText('9,999,999')
  await visit('home')
  await openMix(page)
  await pickMix(page)
  await visit('mix')
}

/** Home, Pair and the mix screen on a device that isn't paired, in the installed app (Pair shows only there). */
export async function walkUnpaired(page: Page, visit: Visit) {
  await withSafeAreas(page)
  await openUnpaired(page, true)
  await expect(page.getByRole('button', { name: 'Pair this device' })).toBeVisible()
  await visit('home-unpaired')
  await page.getByRole('button', { name: 'Pair this device' }).click()
  await expect(page.locator('.pad[data-ready]')).toBeVisible()
  await visit('pair')
  await page.goto('/')
  await openMix(page)
  await pickMix(page)
  await visit('mix-unpaired')
}

/** Math, after Check, and the result of a finished assignment, with the longest content. */
export async function walkMath(page: Page, visit: Visit) {
  await withSafeAreas(page)
  await openWorstCase(page)
  await startMath(page)
  await expect(page.locator('.pad[data-ready]')).toBeVisible()
  await visit('math')
  await answer(page)
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.locator('.response-lead')).toBeVisible()
  await visit('math-after-check')
  await skipReadyDelay(page)
  await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await finishRight(page, 'See how I did', 2)
  await expect(page.locator('.result')).toBeVisible()
  await visit('math-result')
}

/** Spelling: each word, each after Check, and the done screen, with the longest content. */
export async function walkSpelling(page: Page, visit: Visit) {
  await withSafeAreas(page)
  await openWorstCase(page)
  await page.getByRole('button', { name: 'Start Spelling', exact: true }).click()
  await expect(page.getByRole('progressbar', { name: 'Word 1 of 2' })).toBeVisible()
  await visit('spelling')
  for (let n = 1; n <= 2; n++) {
    if (n === 2) {
      await expect(page.getByRole('progressbar', { name: 'Word 2 of 2' })).toBeVisible()
      await visit('spelling-word-2')
    }
    // The first word is the longest one, and she types the most the box takes.
    await page
      .getByRole('textbox', { name: 'Type the word' })
      .fill(n === 1 ? 'q'.repeat(SPELLING.typedLength) : 'frend')
    await page.getByRole('button', { name: 'Check' }).click()
    await expect(page.locator('.response-equation')).toBeVisible()
    await visit(`spelling-word-${n}-after-check`)
    await ready(page)
    await page.getByRole('button', { name: n === 2 ? 'Finish' : 'Next' }).click()
  }
  await expect(page.getByText('You got 1 of 2 words right!').first()).toBeVisible()
  await visit('spelling-done')
}

/** Reading: the passage, each pair of questions (before and after Check) and the done screen, with the longest content. */
export async function walkReading(page: Page, visit: Visit) {
  await withSafeAreas(page)
  await openWorstCase(page)
  await page.getByRole('button', { name: 'Start Reading', exact: true }).click()
  await expect(page.getByRole('heading', { name: WORST_TITLE })).toBeVisible()
  await visit('reading-passage')
  await ready(page)
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('progressbar', { name: 'Step 2 of 2 · Questions' })).toBeVisible()
  // Five questions are three pairs: the first pair has Read again and Next, the second adds Back, the third has Check.
  for (const pair of [1, 2, 3]) {
    await visit(`reading-questions-pair-${pair}`)
    for (const radiogroup of await page.getByRole('radiogroup').all())
      await radiogroup.getByRole('radio').first().click()
    await ready(page)
    if (pair < 3) await page.getByRole('button', { name: 'Next', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Check answers' }).click()
  await expect(page.locator('[data-result]').first()).toBeVisible()
  await visit('reading-questions-after-check')
  await ready(page)
  // Back to the pair before: two long explanations.
  await page.locator('.practice-buttons').getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.locator('[data-result]')).toHaveCount(2)
  await visit('reading-questions-after-check-pair-2')
  await ready(page)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await ready(page)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('2 of 5 right')).toBeVisible()
  await visit('reading-done')
}

/** The unpaired Spelling sample (8 built-in words), a separate component from the paid Spelling. */
export async function walkSpellingSample(page: Page, visit: Visit) {
  await withSafeAreas(page)
  await openUnpaired(page)
  await page.getByRole('button', { name: 'Start Spelling', exact: true }).click()
  await visit('spelling-sample')
  for (let n = 1; n <= 8; n++) {
    await page.getByRole('textbox', { name: 'Type the word' }).fill('frend')
    await page.getByRole('button', { name: 'Check' }).click()
    await expect(page.locator('.response-equation')).toBeVisible()
    if (n === 1) await visit('spelling-sample-after-check')
    await skipReadyDelay(page)
    await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
    await page.getByRole('button', { name: n === 8 ? 'Finish' : 'Next' }).click()
  }
  await expect(page.getByText('You finished all 8 words!').first()).toBeVisible()
  await visit('spelling-sample-done')
}

/** The unpaired Reading sample (one built-in passage), a separate component from the paid Reading. */
export async function walkReadingSample(page: Page, visit: Visit) {
  await withSafeAreas(page)
  await openUnpaired(page)
  await page.getByRole('button', { name: 'Start Reading', exact: true }).click()
  await visit('reading-sample-passage')
  await skipReadyDelay(page)
  await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('progressbar', { name: 'Step 2 of 2 · Questions' })).toBeVisible()
  await visit('reading-sample-questions')
  for (const radiogroup of await page.getByRole('radiogroup').all())
    await radiogroup.getByRole('radio').first().click()
  await skipReadyDelay(page)
  await page.getByRole('button', { name: 'Check answers' }).click()
  await expect(page.locator('[data-result]').first()).toBeVisible()
  await visit('reading-sample-after-check')
  await skipReadyDelay(page)
  await expect(page.locator('.practice-buttons button[data-ready]')).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('You finished the passage and its questions!').first()).toBeVisible()
  await visit('reading-sample-done')
}

/** Every walk, in the order `npm run screens` photographs them. Each starts on a fresh page. */
export const WALKS = [
  walkHomeAndMix,
  walkUnpaired,
  walkMath,
  walkSpelling,
  walkReading,
  walkSpellingSample,
  walkReadingSample,
]
