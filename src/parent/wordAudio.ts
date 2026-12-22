// The Content screen's clip run (SPEC §5.3): which words need a clip, and asking for them one at a time.
import { COPY } from '../copy'
import { normalizeTyped } from '../engine'
import type { ParentResult } from './api'
import type { WordItem } from './wordList'

/** A run ends early once this many words in a row get no clip: each try is a paid call. */
export const AUDIO_MISSES_IN_A_ROW = 3

export interface AudioNote {
  tone: 'info' | 'warn'
  text: string
}

export type ClipRunState =
  | { status: 'idle' }
  | { status: 'checking' }
  /** `n` is the word being made, of `total`. */
  | { status: 'making'; n: number; total: number }
  /** How the run ended. With nothing to say, there are no lines. */
  | { status: 'ended'; lines: AudioNote[] }

/** Where one word's clip is: waiting or being made, made, or not made. */
export type ClipMark = 'making' | 'made' | 'missing'

/**
 * The ids of the words with no clip. With `sent` (the words of a save), only theirs, matched by the Worker's own
 * key, since a save answers no ids.
 */
export function idsToClip(list: readonly WordItem[], sent?: readonly { word: string }[]): number[] {
  const keys = sent && new Set(sent.map((entry) => normalizeTyped(entry.word)))
  return list.filter((w) => w.audio === null && (!keys || keys.has(normalizeTyped(w.word)))).map((w) => w.id)
}

type Stop = 'unavailable' | 'offline' | 'signed_out' | 'reloading' | 'misses'

/** The errors that end a run at once, from a list read or a clip call. */
function stopFor(error: string): Stop | null {
  if (error === 'offline' || error === 'reloading') return error
  if (error === 'signed_out' || error === 'unauthorized') return 'signed_out'
  return null
}

const warn = (text: string): AudioNote => ({ tone: 'warn', text })
const info = (text: string): AudioNote => ({ tone: 'info', text })

const STOP_LINE: Record<'unavailable' | 'offline' | 'signed_out', string> = {
  unavailable: COPY.audioUnavailable,
  offline: COPY.parentOffline,
  signed_out: COPY.parentSignedOut,
}

function newRun(fromButton: boolean) {
  return {
    fromButton,
    /** Word ids waiting for their call, in order, each once. */
    queue: [] as number[],
    made: new Set<number>(),
    missed: new Set<number>(),
    /** Ids a list read left out because an earlier run's call for them was still on its way. */
    pending: new Set<number>(),
    inARow: 0,
    reads: 0,
    readTrouble: false,
    over: false,
  }
}
type Run = ReturnType<typeof newRun>

/**
 * One queue of words to make clips for, with at most one call in flight. A save, an edit or the button adds to the
 * run under way, or starts one.
 */
export function createClipRun({
  list,
  make,
  onChange,
  onMark,
}: {
  list: () => Promise<ParentResult<{ words: WordItem[] }>>
  make: (id: number) => Promise<ParentResult<unknown>>
  onChange: (state: ClipRunState) => void
  /** Each word's own mark as it changes; null when the word is gone. Marks outlast the run that set them. */
  onMark: (id: number, mark: ClipMark | null) => void
}) {
  let run: Run | null = null
  /** The call on its way. It can outlast its run, and the next call still waits for it. */
  /**
   * `edited`: an edit was saved during the call, so a busy answer asks again. `changed`: that edit changed the
   * word or sentence, so any answer is about the old text and the word is asked again.
   */
  let calling: { id: number; run: Run; edited: boolean; changed: boolean } | null = null

  const current = (fromButton: boolean): Run => {
    if (!run || run.over) run = newRun(fromButton)
    return run
  }

  const add = (to: Run, id: number) => {
    to.made.delete(id)
    to.missed.delete(id)
    if (!to.queue.includes(id)) to.queue.push(id)
    onMark(id, 'making')
  }

  const end = (ended: Run, stop: Stop | null) => {
    ended.over = true
    // A word whose call is still on its way counts as without a clip.
    if (calling?.run === ended) ended.missed.add(calling.id)
    for (const id of ended.pending) ended.missed.add(id)
    for (const id of ended.queue) ended.missed.add(id)
    ended.queue = []
    for (const id of ended.missed) onMark(id, 'missing')
    const left = ended.missed.size
    const stillNeed = left > 0 ? [info(COPY.audioStillNeed(left))] : []
    let lines: AudioNote[]
    if (stop === 'reloading') lines = []
    else {
      if (stop && stop !== 'misses') lines = [warn(STOP_LINE[stop]), ...stillNeed]
      else if (left > 0) lines = stillNeed
      else if (ended.made.size > 0) lines = [info(COPY.audioMade(ended.made.size))]
      else lines = ended.fromButton && !ended.readTrouble ? [info(COPY.audioAll)] : []
      // A list that couldn't be read: say so, after what the run did (SPEC §5.3).
      if (ended.readTrouble) lines.push(warn(COPY.audioNotChecked(left === 0)))
    }
    onChange({ status: 'ended', lines })
  }

  /** Starts the next call when none is on its way, says where the run is, and closes it when nothing is left. */
  const step = () => {
    const now = run
    if (!now || now.over) return
    if (!calling) {
      const id = now.queue.shift()
      if (id !== undefined) {
        calling = { id, run: now, edited: false, changed: false }
        void make(id).then(answered)
      } else if (now.reads === 0) return end(now, null)
    }
    const mine = calling?.run === now ? calling.id : null
    if (mine === null && now.queue.length === 0) return onChange({ status: 'checking' })
    const done = now.made.size + now.missed.size
    const waiting = now.queue.length + (mine !== null && !now.queue.includes(mine) ? 1 : 0)
    onChange({ status: 'making', n: done + 1, total: done + waiting })
  }

  const answered = (result: ParentResult<unknown>) => {
    const call = calling
    calling = null
    if (!call || call.run !== run || call.run.over) {
      // An earlier run's call that the run under way left a word to: with no clip from it, the word is asked again.
      if (call && run && !run.over && run.pending.delete(call.id) && (!result.ok || call.changed))
        add(run, call.id)
      else if (call && result.ok && !call.changed) onMark(call.id, 'made')
      return step()
    }
    const now = call.run
    // An edit during the call: an answer about the old text, or a busy one, asks again (SPEC §5.3).
    if (call.changed || (call.edited && !result.ok && result.error === 'busy')) add(now, call.id)
    const again = now.queue.includes(call.id)
    if (result.ok) {
      now.inARow = 0
      if (!again) {
        now.made.add(call.id)
        onMark(call.id, 'made')
      }
      return step()
    }
    if (result.error === 'unknown_word') {
      now.queue = now.queue.filter((id) => id !== call.id)
      onMark(call.id, null)
      return step()
    }
    if (!again) {
      now.missed.add(call.id)
      onMark(call.id, 'missing')
    }
    // `busy` about the old text of a word queued again is not a miss: the word is still to be asked.
    if (result.error === 'busy' && again) return step()
    const stop = result.error === 'no_audio' ? 'unavailable' : stopFor(result.error)
    if (stop) return end(now, stop)
    now.inARow += 1
    if (now.inARow >= AUDIO_MISSES_IN_A_ROW) return end(now, 'misses')
    step()
  }

  const read = (fromButton: boolean, sent?: readonly { word: string }[]) => {
    const to = current(fromButton)
    to.reads += 1
    step()
    void list().then((result) => {
      // A run that ended early has no use for the answer.
      if (to.over) return
      to.reads -= 1
      if (result.ok) {
        for (const id of idsToClip(result.body.words, sent)) {
          // A list read before a clip was made, or while it is being made, still shows the word without one.
          if (to.made.has(id)) continue
          if (calling?.id !== id) add(to, id)
          else if (calling.run !== to) {
            to.pending.add(id)
            onMark(id, 'making')
          }
        }
      } else {
        const stop = stopFor(result.error)
        if (stop) return end(to, stop)
        to.readTrouble = true
      }
      step()
    })
  }

  return {
    /** After a save: every word sent that has no clip. */
    afterSave: (sent: readonly { word: string }[]) => read(false, sent),
    /** After an edit: the word, when the edit left it with no clip. `before` is the word as it was. */
    afterEdit: (word: WordItem, before: Pick<WordItem, 'word' | 'sentence'>) => {
      if (word.audio !== null) return onMark(word.id, 'made')
      const to = current(false)
      const changed = word.word !== before.word || word.sentence !== before.sentence
      if (calling?.id === word.id) {
        // Its call is on its way: wait for the answer, which asks again when busy or about old text.
        calling.edited = true
        if (changed) calling.changed = true
        if (calling.run !== to) to.pending.add(word.id)
        onMark(word.id, 'making')
        return step()
      }
      // A clip this run just made, and an edit that kept it: an answer that crossed the clip's.
      if (!changed && to.made.has(word.id)) return step()
      add(to, word.id)
      step()
    },
    /** The button: every word in the list with no clip. */
    makeMissing: () => read(true),
  }
}
