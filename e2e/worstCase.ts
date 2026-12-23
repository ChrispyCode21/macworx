import type { Page } from '@playwright/test'
import { addDays, SPELLING } from '../src/engine'
import { giveSpeech } from './speech'

// The longest content a child screen can be asked to show, for the fixed-screen checks (SPEC §2, "Fixed screen").
// A layout that holds with the short samples can still break on real content, so every screen that shows
// content that varies is walked with this. The Worker is mocked, as in e2e/reading-paid.spec.ts and
// e2e/spelling-paid.spec.ts, and the device is paired, so every screen shows her numbers and her name.

const KEY = 'test-device-key-0123456789'

/** `count` words of filler, in one run of text. */
function words(count: number, seed: string): string {
  return Array.from({ length: count }, (_, i) => `${seed}${i + 1}`).join(' ')
}

/** Today as the app reads it (her local date). */
function today(): string {
  const d = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** A large balance and streak, and a long child name, as the Worker sends them. */
export const WORST_STATE = {
  balance: 9_999_999,
  streak: 9999,
  lastDay: addDays(today(), -1),
  completed: 99_999,
  latestGrade: 'Excellent',
  name: 'Maximilian Bartholomew Featherstonehaugh-Cholmondeley',
  grade: '12',
  initials: 'MB',
}

export const WORST_TITLE = `The Extraordinarily Long Journey of the Lighthouse Keeper's Daughter ${words(8, 'T')}`
/** About 600 characters. */
export const WORST_HINT = words(100, 'hint')
const QUESTIONS = 5
const choices = (q: number) =>
  ['One', 'Two', 'Three', 'Four'].map((label, i) => ({
    id: q * 10 + i,
    text: `${label}: ${words(20, 'choice')}`,
  }))

/** A 40-paragraph passage, a long title and hint, and five questions (three pairs) with long text. */
export const WORST_PASSAGE = {
  id: 1,
  title: WORST_TITLE,
  genre: 'Adventure and mystery',
  minutes: 99,
  hint: WORST_HINT,
  paragraphs: Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}. ${words(60, 'word')}`),
  image: null,
  questions: Array.from({ length: QUESTIONS }, (_, i) => ({
    id: i + 1,
    text: `Question ${i + 1}: ${words(40, 'ask')}?`,
    choices: choices(i + 1),
  })),
}

export const WORST_READING_RESULT = {
  attempt: 9,
  day: today(),
  answered: QUESTIONS,
  correct: 2,
  finished: true,
  grade: 'Good',
  payout: { base: 20, accuracyBonus: 0, streakBonus: 5, total: 25 },
  // Every pick is the first choice: the first question is right, the rest are not.
  questions: WORST_PASSAGE.questions.map((q, i) => ({
    id: q.id,
    right: i === 0,
    rightChoice: i === 0 ? q.choices[0].id : q.choices[1].id,
    explanation: words(80, 'because'),
  })),
}

/** A word of the longest length with the longest sentence (src/engine/config.ts), and a short word after it. */
export const WORST_WORDS = [
  {
    id: 4,
    word: 'p'.repeat(SPELLING.wordLength),
    // Exactly the limit: enough filler, cut to length.
    sentence: words(SPELLING.sentenceLength, 's').slice(0, SPELLING.sentenceLength),
    alternates: [],
    audio: null,
  },
  { id: 9, word: 'friend', sentence: 'My friend came.', alternates: [], audio: null },
]

export const WORST_SPELLING_RESULT = {
  attempt: 9,
  day: today(),
  answered: WORST_WORDS.length,
  correct: 1,
  finished: true,
  grade: 'Good',
  payout: { base: 1, accuracyBonus: 0, streakBonus: 5, total: 6 },
  words: [],
}

export interface FakeReply {
  status?: number
  json: unknown
}

/** The paired device's key and state, for the page's localStorage. */
export const PAIRED = { key: KEY, state: WORST_STATE }

/**
 * What the mocked Worker answers for an `/api/*` path with worst-case content. Math seeds come from the Worker,
 * and its result stays local (the other calls answer 503, as in e2e/home.spec.ts).
 */
export function worstCaseReply(path: string): FakeReply {
  if (path === '/api/state') return { json: WORST_STATE }
  if (path === '/api/seeds') return { json: { seeds: [31] } }
  if (path === '/api/reading/start') return { json: { attempt: 9, passage: WORST_PASSAGE } }
  if (path === '/api/reading/result')
    return { status: 201, json: { result: WORST_READING_RESULT, state: WORST_STATE } }
  if (path === '/api/spelling/start') return { json: { attempt: 9, words: WORST_WORDS } }
  if (path === '/api/spelling/result')
    return { status: 201, json: { result: WORST_SPELLING_RESULT, state: WORST_STATE } }
  return { status: 503, json: { error: 'busy' } }
}

/** Opens the app on a paired device whose Worker answers with worst-case content. */
export async function openWorstCase(page: Page) {
  await giveSpeech(page)
  await page.route('/api/**', (route) =>
    route.fulfill(worstCaseReply(new URL(route.request().url()).pathname)),
  )
  await page.addInitScript(({ key, state }) => {
    localStorage.setItem('macworx.deviceKey', key)
    localStorage.setItem('macworx.state', JSON.stringify(state))
  }, PAIRED)
  await page.goto('/')
}
