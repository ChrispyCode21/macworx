import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { COPY } from '../../copy'
import { WordsCard } from './WordsCard'
import type { WordAudio } from './useWordAudio'
import type { WordsForm } from './useWordsForm'

const form = (over: Partial<WordsForm> = {}): WordsForm => ({
  draft: '',
  setDraft: () => {},
  count: 0,
  problems: [],
  saving: false,
  note: null,
  save: async () => {},
  advice: [],
  addAlternate: () => {},
  removeAlternate: () => {},
  ...over,
})
const audio = (state: WordAudio['state'] = { status: 'idle' }): WordAudio => ({
  state,
  marks: new Map(),
  afterSave: () => {},
  afterEdit: () => {},
  makeMissing: () => {},
})
const render = (over: Partial<WordsForm> = {}, state?: WordAudio['state']) =>
  renderToStaticMarkup(<WordsCard form={form(over)} audio={audio(state)} />)
const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;')

describe('WordsCard', () => {
  it('shows the Spelling card from the design, with the hint before the box and Save disabled when empty', () => {
    const html = render()
    for (const text of [
      COPY.wordsHeading,
      COPY.wordsSub,
      COPY.wordsLabel,
      COPY.wordsHint,
      COPY.wordsBlankLines,
      COPY.wordsUse,
      COPY.wordsSave,
    ])
      expect(html).toContain(escaped(text))
    expect(html).toContain('0 words')
    expect(html.indexOf(COPY.wordsHint)).toBeLessThan(html.indexOf('<textarea'))
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save word list/)
    expect(html).toContain('spellCheck="false"')
    expect(html).not.toContain('safeguard')
  })

  it('counts the words, and enables Save when there are some and nothing to fix', () => {
    const html = render({ draft: 'because\nfriend', count: 2 })
    expect(html).toContain('2 words')
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Save word list/)
    expect(render({ count: 1 })).toContain('1 word<')
  })

  it('lists what to fix in plain words, and keeps Save off', () => {
    const html = render({
      count: 2,
      problems: ['The word "ice cream" can only have letters, apostrophes and hyphens.'],
    })
    expect(html).toContain('A few things to fix before saving:')
    expect(html).toContain('ice cream')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save word list/)
    expect(html).not.toMatch(/<p[^>]*>(?:(?!<\/p>)[\s\S])*<ul/)
  })

  it('lists dictionary advice: a warning for a word in neither, an offer with Add, and Remove once added', () => {
    const neither = render({ advice: [{ word: 'xqzt', advice: { kind: 'neither' }, added: false }] })
    expect(neither).toContain(escaped(COPY.wordsInNeither('xqzt')))
    expect(neither).not.toContain('>Add<')
    const offer = render({
      advice: [{ word: 'colour', advice: { kind: 'only', from: 'UK', other: 'color' }, added: false }],
    })
    expect(offer).toContain(escaped('"colour" is in the UK dictionary only.'))
    expect(offer).toContain(escaped('Also accept "color"?'))
    expect(offer).toMatch(/<button[^>]*aria-label="Add alternate for colour"[^>]*>Add</)
    const added = render({
      advice: [{ word: 'colour', advice: { kind: 'only', from: 'UK', other: 'color' }, added: true }],
    })
    expect(added).toContain(escaped('Also accepting "color".'))
    expect(added).toMatch(/<button[^>]*aria-label="Remove alternate for colour"[^>]*>Remove</)
    // A word found in only one dictionary with no other spelling to offer is said and left at that.
    const none = render({
      advice: [{ word: 'tyre', advice: { kind: 'only', from: 'UK', other: null }, added: false }],
    })
    expect(none).toContain(escaped('"tyre" is in the UK dictionary only.'))
    expect(none).not.toContain('>Add<')
    // Advice never keeps Save off.
    const saveable = render({
      count: 1,
      advice: [{ word: 'xqzt', advice: { kind: 'neither' }, added: false }],
    })
    expect(saveable).not.toMatch(/<button[^>]*disabled=""[^>]*>Save word list/)
  })

  it('has Make missing audio after Edit list, which waits while a run is checking or making', () => {
    const off = /<button[^>]*disabled=""[^>]*>Make missing audio/
    const idle = render()
    expect(idle.indexOf(`>${COPY.wordsEdit}<`)).toBeLessThan(idle.indexOf(COPY.audioMake))
    expect(idle).not.toMatch(off)
    const checking = render({}, { status: 'checking' })
    expect(checking).toMatch(off)
    expect(checking).toContain(COPY.audioChecking)
    const making = render({}, { status: 'making', n: 2, total: 3 })
    expect(making).toMatch(off)
    expect(making).toContain('Making audio: 2 of 3…')
  })

  it('shows how a clip run ended, under the button, in a status region', () => {
    const html = render(
      {},
      {
        status: 'ended',
        lines: [
          { tone: 'warn', text: COPY.audioUnavailable },
          { tone: 'info', text: COPY.audioStillNeed(2) },
        ],
      },
    )
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Make missing audio/)
    expect(html).toContain('role="status"')
    expect(html.indexOf(COPY.audioMake)).toBeLessThan(html.indexOf(escaped(COPY.audioUnavailable)))
    expect(html).toContain('2 words still need audio.')
  })

  it('says which skipped words had a sentence that was not added, naming 10 at most', () => {
    const last = ' To add or change a sentence, use Edit list.'
    const text = (...words: string[]) => COPY.wordsAdded(0, words.length, words)
    expect(text('rain')).toBe(
      `Added 0 words. 1 was already there. The sentence for "rain" wasn't added.${last}`,
    )
    expect(text('rain', 'their')).toContain(` The sentences for "rain" and "their" weren't added.${last}`)
    expect(text('a', 'b', 'c')).toContain(` The sentences for "a", "b" and "c" weren't added.${last}`)
    const many = Array.from({ length: 13 }, (_, i) => `w${i + 1}`)
    expect(text(...many)).toContain(` "w9", "w10" and 3 more weren't added.${last}`)
    expect(text(...many)).not.toContain('w11')
  })

  it('says how many words were added and how many were already there, and shows Saving… while one is sent', () => {
    expect(COPY.wordsAdded(3, 0, [])).toBe('Added 3 words.')
    expect(COPY.wordsAdded(1, 1, [])).toBe('Added 1 word. 1 was already there.')
    expect(COPY.wordsAdded(0, 2, [])).toBe('Added 0 words. 2 were already there.')
    expect(render({ note: { tone: 'info', text: COPY.wordsAdded(2, 1, []) } })).toContain('Added 2 words.')
    expect(render({ count: 2, saving: true })).toMatch(/<button[^>]*disabled=""[^>]*>Saving…/)
  })
})
