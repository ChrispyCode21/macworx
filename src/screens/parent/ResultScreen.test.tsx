import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ReadingResult } from '../../parent/api'
import { resultState, ResultView } from './ResultScreen'
import type { ResultState } from './ResultScreen'

const reading: ReadingResult = {
  kind: 'reading',
  title: 'The Fox',
  questions: [
    {
      text: 'Who ran?',
      choices: [
        { id: 11, text: 'The fox' },
        { id: 12, text: 'The hen' },
      ],
      picked: 12,
      right: 11,
    },
    {
      text: 'Where to?',
      choices: [
        { id: 21, text: 'Home' },
        { id: 22, text: 'Away' },
      ],
      picked: 21,
      right: 21,
    },
  ],
}

const render = (state: ResultState) => renderToStaticMarkup(<ResultView state={state} onBack={() => {}} />)

describe('a reading result’s screen (SPEC §5.3)', () => {
  it('D14: shows the title, then each question with its choices, her choice and the right one, in order', () => {
    const html = render({ status: 'ready', result: reading })
    const text = html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')
    expect(text).toBe(
      '|Back to Results|The Fox|Who ran?|The fox|Right answer|The hen|Her choice|Where to?|Home|Her choice|Right answer|Away|',
    )
    expect(html).toContain('href="/parent/overview"')
  })

  it('says so while loading, when it can’t be read, and for a result it can’t show', () => {
    expect(render({ status: 'loading' })).toContain('Loading…')
    expect(render({ status: 'unread' })).toContain('Not available right now.')
    expect(render({ status: 'missing' })).toContain('We can&#x27;t find that result.')
  })

  it('finds no screen for an unknown result or one that isn’t reading', () => {
    expect(resultState({ ok: true, body: { result: reading } })).toEqual({ status: 'ready', result: reading })
    expect(resultState({ ok: true, body: { result: { kind: 'math' } } })).toEqual({ status: 'missing' })
    expect(resultState({ ok: false, status: 404, error: 'unknown_result' })).toEqual({ status: 'missing' })
    expect(resultState({ ok: false, status: 0, error: 'offline' })).toEqual({ status: 'unread' })
    expect(resultState({ ok: false, status: 0, error: 'reloading' })).toEqual({ status: 'loading' })
  })
})
