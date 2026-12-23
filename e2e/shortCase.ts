import type { FakeReply } from './worstCase'

// Ordinary short content for `npm run ipad -- --short`: a paired iPad with a short name, a short passage and two words.

export const SHORT_STATE = {
  balance: 125,
  streak: 3,
  lastDay: '2000-01-01',
  completed: 12,
  latestGrade: 'Great',
  name: 'Mia',
  grade: '4',
  initials: 'M',
}

const SHORT_PASSAGE = {
  id: 1,
  title: 'The Lighthouse',
  genre: 'Adventure',
  minutes: 3,
  hint: 'Look for what the keeper does each night.',
  paragraphs: ['The keeper climbed the stairs.', 'She lit the lamp before dark.'],
  image: null,
  questions: [1, 2].map((q) => ({
    id: q,
    text: `What did the keeper do (${q})?`,
    choices: ['Lit the lamp', 'Went fishing', 'Slept', 'Sang'].map((text, i) => ({ id: q * 10 + i, text })),
  })),
}

const SHORT_WORDS = [
  { id: 4, word: 'lamp', sentence: 'She lit the lamp.', alternates: [], audio: null },
  { id: 9, word: 'friend', sentence: 'My friend came.', alternates: [], audio: null },
]

const PAYOUT = { base: 10, accuracyBonus: 0, streakBonus: 0, total: 10 }

export function shortCaseReply(path: string): FakeReply {
  if (path === '/api/state') return { json: SHORT_STATE }
  if (path === '/api/seeds') return { json: { seeds: [31] } }
  if (path === '/api/reading/start') return { json: { attempt: 9, passage: SHORT_PASSAGE } }
  if (path === '/api/spelling/start') return { json: { attempt: 9, words: SHORT_WORDS } }
  if (path === '/api/reading/result' || path === '/api/spelling/result') {
    const reading = path === '/api/reading/result'
    const result = {
      attempt: 9,
      day: '2000-01-02',
      answered: 2,
      correct: 2,
      finished: true,
      grade: 'Excellent',
      payout: PAYOUT,
      ...(reading
        ? {
            questions: SHORT_PASSAGE.questions.map((q) => ({
              id: q.id,
              right: true,
              rightChoice: q.choices[0].id,
              explanation: 'The keeper lit the lamp.',
            })),
          }
        : { words: [] }),
    }
    return { status: 201, json: { result, state: SHORT_STATE } }
  }
  return { status: 503, json: { error: 'busy' } }
}
