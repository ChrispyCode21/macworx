import { describe, expect, it } from 'vitest'
import { COPY } from '../copy'
import type { ParentResult } from './api'
import { AUDIO_MISSES_IN_A_ROW, createClipRun, idsToClip } from './wordAudio'
import type { ClipMark, ClipRunState } from './wordAudio'
import type { WordItem } from './wordList'

const word = (id: number, w: string, audio: string | null = null): WordItem => ({
  id,
  word: w,
  sentence: '',
  alternates: [],
  grade: null,
  audio,
})
/** The word as an edit of its sentence leaves it: no clip. */
const resaid = (item: WordItem): WordItem => ({ ...item, sentence: 'Said again.', audio: null })
const words = (count: number) => Array.from({ length: count }, (_, i) => word(i + 1, `w${i + 1}`))

type Answer = ParentResult<unknown>
const ok: Answer = { ok: true, body: { audio: 'words/a.mp3' } }
const no = (error: string): Answer => ({ ok: false, status: 400, error })

type ListAnswer = ParentResult<{ words: WordItem[] }>
const listed = (items: WordItem[]): ListAnswer => ({ ok: true, body: { words: items } })

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** A run whose reads and calls wait until the test answers them. */
function harness() {
  const reads: ((answer: ListAnswer) => void)[] = []
  const calls: { id: number; answer: (answer: Answer) => void }[] = []
  const states: ClipRunState[] = []
  const marks = new Map<number, ClipMark | null>()
  const run = createClipRun({
    list: () => new Promise<ListAnswer>((resolve) => reads.push(resolve)),
    make: (id) => new Promise<Answer>((answer) => calls.push({ id, answer })),
    onChange: (state) => states.push(state),
    onMark: (id, mark) => marks.set(id, mark),
  })
  return {
    run,
    calls,
    mark: (id: number) => marks.get(id),
    asked: () => calls.map((c) => c.id),
    state: () => states.at(-1),
    lines: () => {
      const last = states.at(-1)
      return last?.status === 'ended' ? last.lines.map((l) => l.text) : null
    },
    read: async (answer: ListAnswer, at = reads.length - 1) => {
      reads[at]!(answer)
      await settle()
    },
    answer: async (answer: Answer) => {
      calls.at(-1)!.answer(answer)
      await settle()
    },
  }
}

/** Presses the button on a list and answers its calls in turn. */
async function pressed(list: WordItem[], ...answers: Answer[]) {
  const h = harness()
  h.run.makeMissing()
  await h.read(listed(list))
  for (const answer of answers) await h.answer(answer)
  return h
}

describe('idsToClip', () => {
  const list = [word(1, 'friend'), word(2, 'because', 'words/b.mp3'), word(3, "don't"), word(4, 'their')]

  it('takes only the words with no clip', () => {
    expect(idsToClip(list)).toEqual([1, 3, 4])
  })

  it('after a save takes only the words sent, matched by the key the Worker uses', () => {
    const sent = [{ word: ' Friend ' }, { word: 'because' }, { word: 'don’t' }]
    expect(idsToClip(list, sent)).toEqual([1, 3])
  })
})

describe('createClipRun', () => {
  it('reads the list, then makes one clip at a time with the progress, and says how many were made', async () => {
    const h = harness()
    h.run.makeMissing()
    expect(h.state()).toEqual({ status: 'checking' })
    await h.read(listed(words(2)))
    expect(h.asked()).toEqual([1])
    expect(h.state()).toEqual({ status: 'making', n: 1, total: 2 })
    await h.answer(ok)
    expect(h.asked()).toEqual([1, 2])
    expect(h.state()).toEqual({ status: 'making', n: 2, total: 2 })
    await h.answer(ok)
    expect(h.lines()).toEqual(['Audio made for 2 words.'])
  })

  it('lets a save join a run under way, asking for each word once and never two at a time', async () => {
    const h = harness()
    h.run.makeMissing()
    await h.read(listed(words(2)))
    h.run.afterSave([{ word: 'w1' }, { word: 'w2' }, { word: 'w3' }])
    await h.read(listed(words(3)))
    expect(h.asked()).toEqual([1])
    expect(h.state()).toEqual({ status: 'making', n: 1, total: 3 })
    for (let i = 0; i < 3; i++) await h.answer(ok)
    expect(h.asked()).toEqual([1, 2, 3])
    expect(h.lines()).toEqual([COPY.audioMade(3)])
  })

  it('asks again for a word whose sentence was edited during its own call, and does not count that answer', async () => {
    for (const first of [no('busy'), ok]) {
      const h = await pressed(words(1))
      h.run.afterEdit(resaid(word(1, 'w1')), word(1, 'w1'))
      expect(h.asked()).toEqual([1])
      await h.answer(first)
      expect(h.asked()).toEqual([1, 1])
      await h.answer(ok)
      expect(h.lines()).toEqual([COPY.audioMade(1)])
    }
  })

  it('waits for the answer, with no second call, when an edit during the call kept the word and sentence', async () => {
    const h = await pressed(words(1))
    h.run.afterEdit(word(1, 'w1'), word(1, 'w1'))
    await h.answer(ok)
    expect(h.asked()).toEqual([1])
    expect(h.lines()).toEqual([COPY.audioMade(1)])
  })

  it('does not ask again for an edit that kept the word, answered after the clip was made', async () => {
    const h = await pressed(words(2), ok)
    h.run.afterEdit(word(1, 'w1'), word(1, 'w1'))
    await h.answer(ok)
    expect(h.asked()).toEqual([1, 2])
    expect(h.lines()).toEqual([COPY.audioMade(2)])
  })

  it('does not ask again for a word a list read still shows without the clip made since', async () => {
    const h = await pressed(words(2))
    h.run.afterSave(words(2))
    await h.answer(ok)
    await h.answer(ok)
    // The run waits for the read before it closes.
    expect(h.state()).toEqual({ status: 'checking' })
    await h.read(listed(words(2)))
    expect(h.asked()).toEqual([1, 2])
    expect(h.lines()).toEqual([COPY.audioMade(2)])
  })

  it('counts a word that got no clip as still needing one', async () => {
    for (const error of ['speech_failed', 'server', 'something_else', 'busy']) {
      const h = await pressed(words(2), no(error), ok)
      expect(h.lines(), error).toEqual([COPY.audioStillNeed(1)])
    }
  })

  it('leaves a word that is gone out of the total and does not mention it', async () => {
    const h = await pressed(words(2), no('unknown_word'))
    expect(h.state()).toEqual({ status: 'making', n: 1, total: 1 })
    await h.answer(ok)
    expect(h.lines()).toEqual([COPY.audioMade(1)])
  })

  it('stops after 3 words in a row with no clip, with no 4th call', async () => {
    expect(AUDIO_MISSES_IN_A_ROW).toBe(3)
    const miss = no('speech_failed')
    for (const third of [miss, no('busy')]) {
      const stopped = await pressed(words(5), miss, miss, third)
      expect(stopped.asked()).toEqual([1, 2, 3])
      expect(stopped.lines()).toEqual([COPY.audioStillNeed(5)])
    }
  })

  it('leaves the count of misses where it was for a word that is gone', async () => {
    const miss = no('speech_failed')
    const h = await pressed(words(6), miss, miss, no('unknown_word'), miss)
    expect(h.asked()).toEqual([1, 2, 3, 4])
    expect(h.lines()).toEqual([COPY.audioStillNeed(5)])
  })

  it('leaves the count of misses where it was for a busy answer about a word edited during its call', async () => {
    const miss = no('speech_failed')
    const h = await pressed(words(4), miss, miss)
    h.run.afterEdit(resaid(word(3, 'w3')), word(3, 'w3'))
    await h.answer(no('busy'))
    // The edited word waits behind the rest of the queue.
    expect(h.asked()).toEqual([1, 2, 3, 4])
    await h.answer(miss)
    expect(h.asked()).toEqual([1, 2, 3, 4])
    expect(h.lines()).toEqual([COPY.audioStillNeed(4)])
  })

  it('starts the count of misses again after a clip is made', async () => {
    const miss = no('speech_failed')
    const h = await pressed(words(6), miss, miss, ok, miss, miss)
    expect(h.asked()).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('stops at once when audio is unavailable, offline or signed out, saying why and how many are left', async () => {
    for (const [error, why] of [
      ['no_audio', COPY.audioUnavailable],
      ['offline', COPY.parentOffline],
      ['signed_out', COPY.parentSignedOut],
      ['unauthorized', COPY.parentSignedOut],
    ] as const) {
      const h = await pressed(words(3), ok, no(error))
      expect(h.asked(), error).toEqual([1, 2])
      expect(h.lines(), error).toEqual([why, COPY.audioStillNeed(2)])
    }
    expect((await pressed(words(2), no('reloading'))).lines()).toEqual([])
  })

  it('says every word has audio after the button only', async () => {
    const all = [word(1, 'w1', 'words/a.mp3')]
    expect((await pressed(all)).lines()).toEqual(['Every word has audio.'])
    const saved = harness()
    saved.run.afterSave(all)
    await saved.read(listed(all))
    expect(saved.lines()).toEqual([])
  })

  it('asks for an edited word only when the edit left it with no clip, without reading the list', () => {
    const h = harness()
    h.run.afterEdit(word(1, 'w1', 'words/a.mp3'), word(1, 'w1'))
    expect(h.state()).toBeUndefined()
    h.run.afterEdit(word(2, 'w2'), word(2, 'w2'))
    expect(h.asked()).toEqual([2])
  })

  it('words the lines for one word and for more', () => {
    expect(COPY.audioMade(1)).toBe('Audio made for 1 word.')
    expect(COPY.audioStillNeed(1)).toBe(
      '1 word still needs audio. Choose Make missing audio to try again later.',
    )
    expect(COPY.audioStillNeed(2)).toBe(
      '2 words still need audio. Choose Make missing audio to try again later.',
    )
  })

  it('says why when the list cannot be read', async () => {
    for (const [error, lines] of [
      ['offline', [COPY.parentOffline]],
      ['signed_out', [COPY.parentSignedOut]],
      ['server', [COPY.audioNotChecked(true)]],
      ['reloading', []],
    ] as const) {
      const h = harness()
      h.run.makeMissing()
      await h.read(no(error) as ListAnswer)
      expect(h.lines(), error).toEqual(lines)
    }
  })

  it('goes on after a read it could not make during a run, and says so at the end', async () => {
    const h = await pressed(words(1))
    h.run.afterSave([{ word: 'new' }])
    await h.read(no('server') as ListAnswer)
    await h.answer(ok)
    expect(h.lines()).toEqual([COPY.audioMade(1), COPY.audioNotChecked(true)])
  })

  it('keeps the still-need line when a read failed, without saying the hint twice', async () => {
    const h = await pressed(words(1))
    h.run.afterSave([{ word: 'new' }])
    await h.read(no('server') as ListAnswer)
    await h.answer(no('speech_failed'))
    expect(h.lines()).toEqual([COPY.audioStillNeed(1), COPY.audioNotChecked(false)])
    expect(COPY.audioNotChecked(false)).toBe("Some words couldn't be checked for audio.")
    expect(COPY.audioNotChecked(true)).toBe(
      "Some words couldn't be checked for audio. Choose Make missing audio to try again.",
    )
  })

  it('does not say every word has audio after the button when the list could not be read', async () => {
    const h = harness()
    h.run.makeMissing()
    await h.read(no('server') as ListAnswer)
    expect(h.lines()).toEqual([COPY.audioNotChecked(true)])
  })

  it('after a run ends early, drops its outstanding read and waits for its call before the next one', async () => {
    const h = await pressed(words(2))
    h.run.afterSave(words(2))
    h.run.afterSave(words(2))
    await h.read(no('offline') as ListAnswer, 2)
    expect(h.lines()).toEqual([COPY.parentOffline, COPY.audioStillNeed(2)])
    await h.read(listed(words(2)), 1)
    expect(h.lines()).toEqual([COPY.parentOffline, COPY.audioStillNeed(2)])
    h.run.afterEdit(word(3, 'w3'), word(3, 'w3'))
    expect(h.asked()).toEqual([1])
    await h.answer(ok)
    expect(h.asked()).toEqual([1, 3])
    await h.answer(ok)
    expect(h.lines()).toEqual([COPY.audioMade(1)])
  })

  /** Word 2's call is on its way when a save's read ends the run; the button then starts another that lists it. */
  async function pressedDuringAnEarlierCall() {
    const h = await pressed(words(2), ok)
    h.run.afterSave(words(2))
    await h.read(no('offline') as ListAnswer)
    h.run.makeMissing()
    await h.read(listed([word(1, 'w1', 'words/a.mp3'), word(2, 'w2')]))
    expect(h.asked()).toEqual([1, 2])
    expect(h.state()).toEqual({ status: 'checking' })
    return h
  }

  it('does not pay again for a word whose call from an earlier run makes its clip', async () => {
    const h = await pressedDuringAnEarlierCall()
    await h.answer(ok)
    expect(h.asked()).toEqual([1, 2])
    expect(h.lines()).toEqual([COPY.audioAll])
  })

  it('asks once more for a word whose call from an earlier run gets no clip', async () => {
    const h = await pressedDuringAnEarlierCall()
    await h.answer(no('speech_failed'))
    expect(h.asked()).toEqual([1, 2, 2])
    await h.answer(ok)
    expect(h.asked()).toEqual([1, 2, 2])
    expect(h.lines()).toEqual([COPY.audioMade(1)])
  })

  it('asks again for a word left to an earlier call when an edit changed its sentence during that call', async () => {
    const h = await pressedDuringAnEarlierCall()
    h.run.afterEdit(resaid(word(2, 'w2')), word(2, 'w2'))
    await h.answer(ok)
    expect(h.asked()).toEqual([1, 2, 2])
    await h.answer(ok)
    expect(h.lines()).toEqual([COPY.audioMade(1)])
  })

  /** Word 2's call is on its way when a save's read ends the run, and nothing else reads the list. */
  async function endedDuringACall() {
    const h = await pressed(words(2), ok)
    h.run.afterSave(words(2))
    await h.read(no('offline') as ListAnswer)
    expect(h.asked()).toEqual([1, 2])
    return h
  }

  it('waits for the call of a run that ended, when the only thing after it is an edit of that word', async () => {
    for (const [edited, first, asked] of [
      [word(2, 'w2'), no('busy'), [1, 2, 2]],
      [word(2, 'w2'), ok, [1, 2]],
      [resaid(word(2, 'w2')), ok, [1, 2, 2]],
    ] as const) {
      const h = await endedDuringACall()
      h.run.afterEdit(edited, word(2, 'w2'))
      expect(h.asked()).toEqual([1, 2])
      await h.answer(first)
      expect(h.asked(), JSON.stringify(first)).toEqual(asked)
    }
  })

  it('asks again on a busy answer after an edit that kept the word, without counting a miss', async () => {
    const miss = no('speech_failed')
    const h = await pressed(words(3), miss, miss)
    h.run.afterEdit(word(3, 'w3'), word(3, 'w3'))
    await h.answer(no('busy'))
    expect(h.asked()).toEqual([1, 2, 3, 3])
    await h.answer(ok)
    expect(h.lines()).toEqual([COPY.audioStillNeed(2)])
  })

  it('keeps an edit of the sentence with its call when that run ends before the answer', async () => {
    const h = await pressed(words(2), ok)
    h.run.afterEdit(resaid(word(2, 'w2')), word(2, 'w2'))
    h.run.afterSave(words(2))
    await h.read(no('offline') as ListAnswer)
    h.run.makeMissing()
    await h.read(listed([word(1, 'w1', 'words/a.mp3'), word(2, 'w2')]))
    await h.answer(ok)
    expect(h.asked()).toEqual([1, 2, 2])
  })

  it('still says a read failed when a run ends early', async () => {
    const h = await pressed(words(1))
    h.run.afterSave([{ word: 'new' }])
    await h.read(no('server') as ListAnswer)
    await h.answer(no('offline'))
    expect(h.lines()).toEqual([COPY.parentOffline, COPY.audioStillNeed(1), COPY.audioNotChecked(false)])
  })

  it('counts a word left to an earlier call as still needing audio when the run ends first', async () => {
    const h = await pressedDuringAnEarlierCall()
    h.run.makeMissing()
    await h.read(no('offline') as ListAnswer)
    expect(h.lines()).toEqual([COPY.parentOffline, COPY.audioStillNeed(1)])
    await h.answer(ok)
    expect(h.asked()).toEqual([1, 2])
  })

  describe('the mark of each word', () => {
    const edit = (h: ReturnType<typeof harness>, id: number) =>
      h.run.afterEdit(resaid(word(id, `w${id}`)), word(id, `w${id}`))

    it('goes from making to made, and stays made when a later edit starts another run', async () => {
      const h = harness()
      edit(h, 1)
      expect(h.mark(1)).toBe('making')
      await h.answer(ok)
      expect(h.mark(1)).toBe('made')
      edit(h, 2)
      expect([h.mark(1), h.mark(2)]).toEqual(['made', 'making'])
    })

    it('is missing for a word that got no clip and for every word left when a run ends early', async () => {
      const h = harness()
      for (const id of [1, 2, 3]) edit(h, id)
      await h.answer(no('speech_failed'))
      expect([1, 2, 3].map(h.mark)).toEqual(['missing', 'making', 'making'])
      await h.answer(no('no_audio'))
      expect([1, 2, 3].map(h.mark)).toEqual(['missing', 'missing', 'missing'])
    })

    it('stays making until the second answer when an edit changed the word during its call', async () => {
      const h = harness()
      edit(h, 1)
      edit(h, 1)
      await h.answer(ok)
      expect(h.mark(1)).toBe('making')
      await h.answer(ok)
      expect(h.mark(1)).toBe('made')
    })

    it('is made when the call of a run that ended early makes the clip', async () => {
      const next: ((h: ReturnType<typeof harness>) => void)[] = [
        () => {},
        (h) => h.run.afterEdit(word(2, 'w2'), word(2, 'w2')),
      ]
      for (const then of next) {
        const h = await endedDuringACall()
        expect(h.mark(2)).toBe('missing')
        then(h)
        await h.answer(ok)
        expect(h.mark(2)).toBe('made')
      }
    })

    it('is gone for a word that is gone, and made for an edit that kept the clip', async () => {
      const h = harness()
      edit(h, 1)
      await h.answer(no('unknown_word'))
      expect(h.mark(1)).toBeNull()
      h.run.afterEdit(word(2, 'w2', 'words/a.mp3'), word(2, 'w2'))
      expect(h.mark(2)).toBe('made')
    })
  })
})
