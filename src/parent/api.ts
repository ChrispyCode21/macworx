// The parent page's calls (SPEC §5.3, §6.9). Cloudflare Access guards /api/parent: when its session has
// run out, a call gets a redirect to sign in instead of an answer. The page then reloads /parent once, so
// Access can ask the parent to sign in again. A JSON answer is the Worker's own and never reloads (it's
// what a preview, which has no Access, always gets), so a refusal there can't loop.

import type { Mix } from '../engine'
import type { ChildFields } from './childFields'
import { pickChild, readSelectedChild } from './selection'
import type { WordItem } from './wordList'

const RELOADED = 'macworx.parentReloaded'

/** The one-reload flag. Storage that refuses reads as "already reloaded", so it can never loop. */
function flag(op: 'get' | 'set' | 'clear'): boolean {
  try {
    if (op === 'get') return sessionStorage.getItem(RELOADED) !== null
    if (op === 'set') sessionStorage.setItem(RELOADED, '1')
    else sessionStorage.removeItem(RELOADED)
    return true
  } catch {
    return true
  }
}

/** A refusal the Worker answered with JSON also carries that answer as `body`, unchecked. */
export type ParentResult<T> =
  { ok: true; body: T } | { ok: false; status: number; error: string; body?: unknown }

/** `reload: false` for a call the parent didn't start: a run-out sign-in answers `signed_out` and never reloads. */
export async function parentCall<T>(
  path: string,
  init: RequestInit = {},
  { reload = true }: { reload?: boolean } = {},
): Promise<ParentResult<T>> {
  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', ...init.headers },
    })
  } catch {
    return { ok: false, status: 0, error: 'offline' }
  }
  const body = response.type === 'opaqueredirect' ? null : await response.json().catch(() => null)
  if (body === null) {
    // Cloudflare's own error pages (5xx) aren't a sign-in: say so, don't reload.
    if (response.status >= 500) return { ok: false, status: response.status, error: 'server' }
    if (reload && !flag('get')) {
      flag('set')
      location.reload()
      return { ok: false, status: response.status, error: 'reloading' }
    }
    return { ok: false, status: response.status, error: 'signed_out' }
  }
  flag('clear')
  return response.ok
    ? { ok: true, body: body as T }
    : {
        ok: false,
        status: response.status,
        error: String((body as { error?: unknown }).error ?? 'server'),
        body,
      }
}

export interface Device {
  id: number
  label: string
  createdAt: string
  revokedAt: string | null
  /** When the Worker recorded the device's latest result, or null when it has sent none. */
  lastResultAt: string | null
}

export interface Summary {
  balance: number
  streak: number
  lastDay: string | null
  completed: number
  /** The Macaronis she earned on the parent's calendar day (results only, not adjustments). */
  earnedToday: number
  /** The assignments she finished on the parent's calendar day (left-early results do not count). */
  completedToday: number
}

export interface ResultRow {
  id: number
  kind: 'math' | 'reading' | 'spelling'
  /** The passage's title of a reading result; null for math. */
  title: string | null
  /** A math result's picks in the order she picked them; null for the fixed mix and for reading. */
  mix: Mix | null
  day: string
  answered: number
  correct: number
  finished: boolean
  grade: string | null
  total: number
  /** When the Worker recorded the result, an ISO timestamp. */
  createdAt: string
}

/** A reading result as it was recorded (SPEC §6.8, D14); `picked` and `right` are choice ids. */
export interface ReadingResult {
  kind: 'reading'
  title: string
  questions: {
    text: string
    choices: { id: number; text: string }[]
    picked: number
    right: number
  }[]
}

/** One result as the Worker sends it. The portal has a screen for a reading result only (SPEC §5.3). */
export type ResultDetail = ReadingResult | { kind: 'math' | 'spelling' }

export interface LogEntry {
  id: number
  at: string
  email: string
  action: string
  detail: Record<string, unknown>
}

/** How many results and log entries the Worker sends (SPEC §5.3). */
export const LIST_LIMIT = 50

/** The longest note the Worker accepts on an adjustment (SPEC §5.3). */
export const MAX_NOTE = 200

/** The largest amount the Worker accepts on an adjustment (SPEC §5.3). */
export const MAX_AMOUNT = 100_000

/** The browser's local calendar day as YYYY-MM-DD: the parent's "today" (SPEC §5.3). */
export function localDay(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export interface Child {
  id: number
  name: string
  grade: string
  initials: string
}

/** The child every call below is for (SPEC §8: the `child` query parameter). */
let selected: number | null = null

export const chooseChild = (id: number | null) => {
  selected = id
}

/** Adds a passage the parent pasted (SPEC §8). Content is shared, so it takes no `child`. */
export const savePassage = (passage: unknown) =>
  parentCall<{ id: number }>('/api/parent/passages', { method: 'POST', body: JSON.stringify({ passage }) })

/** A saved passage as the list shows it (SPEC §5.3). */
export interface PassageItem {
  id: number
  title: string
  minutes: number
  questions: number
  timesRead: number
}

export const listPassages = () => parentCall<{ passages: PassageItem[] }>('/api/parent/passages')

/** The JSON of one passage, for the Content box. */
export const getPassage = (id: number) =>
  parentCall<{ passage: Record<string, unknown> }>(`/api/parent/passages/${id}`)

export const replacePassage = (id: number, passage: unknown) =>
  parentCall<{ id: number }>(`/api/parent/passages/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ passage }),
  })

/** Sends a passage's picture: the file's bytes (SPEC §8). The Worker decides what it is from its first bytes. */
export const uploadPicture = (id: number, file: File) =>
  parentCall<{ image: string }>(`/api/parent/passages/${id}/image`, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
  })

export const removePassage = (id: number) =>
  parentCall<{ ok: true }>(`/api/parent/passages/${id}`, { method: 'DELETE' })

/** Adds the words a parent pasted (SPEC §8). Content is shared, so it takes no `child`. */
export const addWords = (words: readonly unknown[]) =>
  parentCall<{ added: number; skipped: number; sentencesNotAdded: string[] }>('/api/parent/words', {
    method: 'POST',
    body: JSON.stringify({ words }),
  })

/** Every word, alphabetical (SPEC §8). */
export const listWords = (options?: { reload?: boolean }) =>
  parentCall<{ words: WordItem[] }>('/api/parent/words', {}, options)

/** Changes a word; only the fields sent change. */
export const editWord = (id: number, fields: { word?: string; sentence?: string; alternates?: string[] }) =>
  parentCall<{ word: WordItem }>(`/api/parent/words/${id}`, { method: 'PATCH', body: JSON.stringify(fields) })

/** Makes a word's clip from its stored word and sentence (SPEC §8). Every call is paid. */
export const makeWordAudio = (id: number, options?: { reload?: boolean }) =>
  parentCall<{ audio: string }>(`/api/parent/words/${id}/audio`, { method: 'POST' }, options)

export const removeWord = (id: number) =>
  parentCall<{ ok: true }>(`/api/parent/words/${id}`, { method: 'DELETE' })

export const getChildren = () => parentCall<{ children: Child[] }>('/api/parent/children')

/** Adds a child (SPEC §8). Not for a chosen child, so it takes no `child`; empty initials fill from the name. */
export const addChild = (fields: ChildFields) =>
  parentCall<Child>('/api/parent/children', { method: 'POST', body: JSON.stringify(fields) })

/** Renames a child; the child is named in the path (SPEC §8). */
export const renameChild = (id: number, fields: ChildFields) =>
  parentCall<Child>(`/api/parent/children/${id}`, { method: 'PATCH', body: JSON.stringify(fields) })

/**
 * A call for the selected child. With none chosen yet, the first child is chosen (SPEC §5.3); a failure to
 * list the children, or a household with none, comes back as the call's own failure.
 */
async function scoped<T>(
  path: string,
  init?: RequestInit,
  extra?: Record<string, string>,
): Promise<ParentResult<T>> {
  if (selected === null) {
    const found = await getChildren()
    if (!found.ok) return found
    // The remembered child when there is one, else the first (SPEC §5.3).
    const picked = pickChild(found.body.children, readSelectedChild())
    if (!picked) return { ok: false, status: 404, error: 'no_child' }
    selected = picked.id
  }
  const more = Object.entries(extra ?? {})
    .map(([key, value]) => `&${key}=${encodeURIComponent(value)}`)
    .join('')
  return parentCall<T>(`${path}?child=${selected}${more}`, init)
}

export const getSummary = (today: string = localDay()) =>
  scoped<Summary>('/api/parent/summary', undefined, { today })

/** The days among the seven ending today on which she finished an assignment (SPEC §8). */
export const getDays = (today: string = localDay()) =>
  scoped<{ days: string[] }>('/api/parent/days', undefined, { today })

export const listResults = () => scoped<{ results: ResultRow[] }>('/api/parent/results')

export const getResult = (id: number) => scoped<{ result: ResultDetail }>(`/api/parent/results/${id}`)

export const listLog = () => scoped<{ entries: LogEntry[] }>('/api/parent/log')

export const listDevices = () => scoped<{ devices: Device[] }>('/api/parent/devices')

export const unpair = (id: number) => scoped<{ ok: true }>(`/api/parent/devices/${id}`, { method: 'DELETE' })

export const setStreak = (streak: number, lastDay: string | null) =>
  scoped<Summary>('/api/parent/streak', { method: 'POST', body: JSON.stringify({ streak, lastDay }) })

export const adjustBalance = (amount: number, note: string) =>
  scoped<{ balance: number }>('/api/parent/balance', {
    method: 'POST',
    body: JSON.stringify({ amount, note }),
  })

export const makeCode = (name: string) =>
  scoped<{ code: string; expiresAt: string }>('/api/parent/pairing-code', {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
