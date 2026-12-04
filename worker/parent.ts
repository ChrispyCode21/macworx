// The parent API (SPEC §5.3, §6.9, §8). Every route here runs only after parentEmail() accepted the request.
import { addDays, dayNumber, generateMathAssignment } from '../src/engine'
import { storedMix } from './child'
import { error, json, readJson, utcDay } from './http'
import { logChange } from './admin-log'
import { patchChild, postChild } from './children'
import { postPairingCode } from './pair'
import { putPicture } from './picture'
import { deletePassage, getPassage, listPassages, postPassage, putPassage } from './passages'
import { postWordAudio } from './audio'
import { deleteWord, listWords, patchWord, postWords } from './words'
import { childOf } from './parent-request'
import type { ParentRequest } from './parent-request'

/** GET /api/parent/children: the household's children in the order they were added. */
export async function listChildren({ db }: ParentRequest): Promise<Response> {
  const { results } = await db
    .prepare('SELECT id, name, grade, initials FROM children ORDER BY id')
    .all<{ id: number; name: string; grade: string; initials: string }>()
  return json(200, { children: results })
}

/** GET /api/parent/devices: the chosen child's devices. */
export async function listDevices(req: ParentRequest): Promise<Response> {
  const { db } = req
  const childId = await childOf(req)
  if (childId instanceof Response) return childId
  const { results } = await db
    .prepare(
      `SELECT id, label, created_at, revoked_at,
              (SELECT MAX(created_at) FROM results WHERE results.device_id = devices.id) AS last_result_at
       FROM devices WHERE child_id = ? ORDER BY id`,
    )
    .bind(childId)
    .all<{
      id: number
      label: string
      created_at: string
      revoked_at: string | null
      last_result_at: string | null
    }>()
  return json(200, {
    devices: results.map((d) => ({
      id: d.id,
      label: d.label,
      createdAt: d.created_at,
      revokedAt: d.revoked_at,
      lastResultAt: d.last_result_at,
    })),
  })
}

/** How many results and log entries the dashboard lists (SPEC §5.3). */
const LIST_LIMIT = 50

/**
 * The parent's calendar day from the optional `today` query parameter: the Worker's UTC day when absent,
 * else a real YYYY-MM-DD date within 1 day of it. Null for anything else.
 */
function parseToday(url: URL, now: Date): string | null {
  const given = url.searchParams.get('today')
  const utc = utcDay(now)
  if (given === null) return utc
  try {
    // addDays is the calendar check: it throws for a bad format and for a day like 2026-02-30.
    if (addDays(given, 0) !== given) return null
    return Math.abs(dayNumber(given) - dayNumber(utc)) <= 1 ? given : null
  } catch {
    return null
  }
}

/** GET /api/parent/summary: her totals, and what she earned on the parent's calendar day. */
export async function getSummary(req: ParentRequest): Promise<Response> {
  const { db } = req
  const childId = await childOf(req)
  if (childId instanceof Response) return childId
  const today = parseToday(req.url, req.now)
  if (today === null) return error(400, 'bad_day')
  return summaryOf(db, childId, today)
}

/** Her totals, what she earned and how many assignments she finished on `today`; the reads behind GET /api/parent/summary and POST /streak. */
async function summaryOf(db: ParentRequest['db'], childId: number, today: string): Promise<Response> {
  const earned = await db
    .prepare(
      'SELECT COALESCE(SUM(total), 0) AS n, COALESCE(SUM(CASE WHEN finished = 1 THEN 1 ELSE 0 END), 0) AS done FROM results WHERE child_id = ? AND day = ?',
    )
    .bind(childId, today)
    .first<{ n: number; done: number }>()
  const row = await db
    .prepare('SELECT balance, streak, last_day, completed FROM children WHERE id = ?')
    .bind(childId)
    .first<{ balance: number; streak: number; last_day: string | null; completed: number }>()
  if (!row) return error(500, 'server')
  return json(200, {
    balance: row.balance,
    streak: row.streak,
    lastDay: row.last_day,
    completed: row.completed,
    earnedToday: earned?.n ?? 0,
    completedToday: earned?.done ?? 0,
  })
}

/** GET /api/parent/days: the days of the seven ending on the parent's day on which she finished an assignment. */
export async function listDays(req: ParentRequest): Promise<Response> {
  const { db } = req
  const childId = await childOf(req)
  if (childId instanceof Response) return childId
  const today = parseToday(req.url, req.now)
  if (today === null) return error(400, 'bad_day')
  const { results } = await db
    .prepare(
      `SELECT DISTINCT day FROM results
       WHERE child_id = ? AND finished = 1 AND day >= ? AND day <= ? ORDER BY day`,
    )
    .bind(childId, addDays(today, -6), today)
    .all<{ day: string }>()
  return json(200, { days: results.map((r) => r.day) })
}

/** GET /api/parent/results: the latest recorded results, newest first. */
export async function listResults(req: ParentRequest): Promise<Response> {
  const { db } = req
  const childId = await childOf(req)
  if (childId instanceof Response) return childId
  const { results } = await db
    .prepare(
      `SELECT id, kind, json_extract(detail, '$.title') AS title, mix, day, answered, correct, finished, grade, total, created_at
       FROM results WHERE child_id = ? ORDER BY day DESC, id DESC LIMIT ?`,
    )
    .bind(childId, LIST_LIMIT)
    .all<{
      id: number
      kind: 'math' | 'reading' | 'spelling'
      title: string | null
      mix: string | null
      day: string
      answered: number
      correct: number
      finished: number
      grade: string | null
      total: number
      created_at: string
    }>()
  return json(200, {
    results: results.map((r) => ({
      id: r.id,
      kind: r.kind,
      // The passage's title, from the snapshot kept with a reading result; null for math.
      title: r.title,
      // A math result's picks, or null for the fixed mix (and for reading). A mix we can't read fails the list (500).
      mix: storedMix(r.mix),
      day: r.day,
      answered: r.answered,
      correct: r.correct,
      finished: r.finished === 1,
      grade: r.grade,
      total: r.total,
      createdAt: r.created_at,
    })),
  })
}

/** GET /api/parent/log: the latest admin log entries, newest first. */
export async function listLog(req: ParentRequest): Promise<Response> {
  const { db } = req
  const childId = await childOf(req)
  if (childId instanceof Response) return childId
  const { results } = await db
    .prepare(
      'SELECT id, at, email, action, detail FROM admin_log WHERE child_id = ? ORDER BY id DESC LIMIT ?',
    )
    .bind(childId, LIST_LIMIT)
    .all<{ id: number; at: string; email: string; action: string; detail: string }>()
  return json(200, {
    entries: results.map((e) => ({
      id: e.id,
      at: e.at,
      email: e.email,
      action: e.action,
      detail: parseDetail(e.detail),
    })),
  })
}

/** An entry's details as an object; anything that isn't one reads as empty. */
function parseDetail(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/** DELETE /api/parent/devices/:id: unpairs an iPad. Its key is refused from then on (§6.9). */
export async function unpairDevice(req: ParentRequest): Promise<Response> {
  const { db, now, params } = req
  const childId = await childOf(req)
  if (childId instanceof Response) return childId
  const id = Number(params.id)
  if (!Number.isInteger(id) || id < 1) return error(404, 'unknown_device')
  const device = await db
    .prepare('SELECT revoked_at FROM devices WHERE id = ? AND child_id = ?')
    .bind(id, childId)
    .first<{ revoked_at: string | null }>()
  if (!device) return error(404, 'unknown_device')
  // Unpairing twice is fine: the first time is the one recorded, and the only one logged.
  if (device.revoked_at === null) {
    await db.batch([
      db
        .prepare('UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
        .bind(now.toISOString(), id),
      logChange(db, req, childId, 'unpair', { deviceId: id }),
    ])
  }
  return json(200, { ok: true })
}

const MAX_STREAK = 3650
const WRITE_ATTEMPTS = 3

/** The checked body of POST /api/parent/streak, or the error code to answer with. */
function parseStreak(body: unknown, now: Date): { streak: number; lastDay: string | null } | string {
  if (typeof body !== 'object' || body === null) return 'bad_streak'
  const { streak, lastDay } = body as Record<string, unknown>
  if (typeof streak !== 'number' || !Number.isInteger(streak) || streak < 0 || streak > MAX_STREAK)
    return 'bad_streak'
  if (lastDay === undefined) return 'bad_day'
  // Empty means no last counted day, and only a streak of 0 can go with that.
  if (lastDay === null || lastDay === '') return streak === 0 ? { streak, lastDay: null } : 'bad_day'
  if (typeof lastDay !== 'string') return 'bad_day'
  try {
    // addDays is the calendar check: it throws for a bad format and for a day like 2026-02-30.
    if (addDays(lastDay, 0) !== lastDay) return 'bad_day'
    if (dayNumber(lastDay) > dayNumber(utcDay(now)) + 1) return 'bad_day'
  } catch {
    return 'bad_day'
  }
  return { streak, lastDay }
}

/** POST /api/parent/streak { streak, lastDay }: sets her streak and last counted day (SPEC §5.3). */
export async function postStreak(req: ParentRequest): Promise<Response> {
  const { request, db, email, now } = req
  const childId = await childOf(req)
  if (childId instanceof Response) return childId
  const parsed = parseStreak(await readJson(request), now)
  if (typeof parsed === 'string') return error(400, parsed)

  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const child = await db
      .prepare('SELECT streak, last_day, revision FROM children WHERE id = ?')
      .bind(childId)
      .first<{ streak: number; last_day: string | null; revision: string }>()
    if (!child) return error(500, 'no_child')
    const revision = crypto.randomUUID()
    const detail = {
      before: { streak: child.streak, lastDay: child.last_day },
      after: parsed,
    }
    // One transaction: the update applies only if nobody wrote since we read, and the log row only if it did.
    const [update] = await db.batch([
      db
        .prepare('UPDATE children SET streak = ?, last_day = ?, revision = ? WHERE id = ? AND revision = ?')
        .bind(parsed.streak, parsed.lastDay, revision, childId, child.revision),
      db
        .prepare(
          `INSERT INTO admin_log (at, email, action, detail, child_id)
           SELECT ?, ?, 'streak', ?, ? WHERE (SELECT revision FROM children WHERE id = ?) = ?`,
        )
        .bind(now.toISOString(), email, JSON.stringify(detail), childId, childId, revision),
    ])
    // The write has committed: answer from the Worker's own day, never a `today` the caller sent.
    if (update.meta.changes === 1) return summaryOf(db, childId, utcDay(now))
  }
  return error(503, 'busy')
}

/** The limits on an adjustment (SPEC §5.3). */
const MAX_AMOUNT = 100_000
const MAX_NOTE = 200

/** POST /api/parent/balance { amount, note }: adds or removes Macaronis, never below 0 (SPEC §5.3). */
export async function postBalance(req: ParentRequest): Promise<Response> {
  const { db, request } = req
  const childId = await childOf(req)
  if (childId instanceof Response) return childId
  const body = (await readJson(request)) as { amount?: unknown; note?: unknown } | null | undefined
  const amount = body?.amount
  if (
    typeof amount !== 'number' ||
    !Number.isInteger(amount) ||
    amount === 0 ||
    Math.abs(amount) > MAX_AMOUNT
  )
    return error(400, 'bad_amount')
  const note = typeof body?.note === 'string' ? body.note.trim() : ''
  if (note.length < 1 || note.length > MAX_NOTE) return error(400, 'bad_note')

  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const child = await db
      .prepare('SELECT balance, revision FROM children WHERE id = ?')
      .bind(childId)
      .first<{ balance: number; revision: string }>()
    if (!child) return error(500, 'server')
    const after = child.balance + amount
    if (after < 0) return json(409, { error: 'overdraw', balance: child.balance })

    // One transaction: the balance changes only if nobody wrote since we read, and the log row is
    // written only if it did (it checks for this write's new revision).
    const revision = crypto.randomUUID()
    const [update] = await db.batch([
      db
        .prepare('UPDATE children SET balance = balance + ?, revision = ? WHERE id = ? AND revision = ?')
        .bind(amount, revision, childId, child.revision),
      db
        .prepare(
          `INSERT INTO admin_log (at, email, action, detail, child_id)
           SELECT ?, ?, 'balance', ?, ? WHERE (SELECT revision FROM children WHERE id = ?) = ?`,
        )
        .bind(
          req.now.toISOString(),
          req.email,
          JSON.stringify({ amount, before: child.balance, after, note }),
          childId,
          childId,
          revision,
        ),
    ])
    if (update.meta.changes === 1) return json(200, { balance: after })
  }
  return error(503, 'busy')
}

interface StoredResult {
  id: number
  kind: 'math' | 'reading' | 'spelling'
  seed: number | null
  detail: string | null
  day: string
  answers: string
  answered: number
  correct: number
  finished: number
  grade: string | null
  total: number
  mix: string | null
}

const RESULT_COLUMNS = 'id, kind, seed, detail, mix, day, answers, answered, correct, finished, grade, total'

/** A stored result's answers, or null when they don't match its answered count. */
function storedAnswers(row: StoredResult): number[] | null {
  try {
    const value: unknown = JSON.parse(row.answers)
    return Array.isArray(value) && value.length === row.answered && value.every((a) => typeof a === 'number')
      ? (value as number[])
      : null
  } catch {
    return null
  }
}

/** A math result with its problems, her answers and the right answers (SPEC §8). */
function resultView(row: StoredResult & { seed: number }, answers: number[]) {
  const mix = storedMix(row.mix)
  const problems = generateMathAssignment(row.seed, mix ?? undefined)
  return {
    id: row.id,
    kind: 'math' as const,
    mix,
    day: row.day,
    answered: row.answered,
    correct: row.correct,
    finished: row.finished === 1,
    grade: row.grade,
    total: row.total,
    problems: answers.map((answer, i) => ({
      operation: problems[i].operation,
      a: problems[i].a,
      b: problems[i].b,
      answer,
      rightAnswer: problems[i].answer,
    })),
  }
}

/** A reading result: the passage's title and each question as it was when recorded (SPEC §6.8, D14). */
function readingView(row: StoredResult) {
  const detail = JSON.parse(row.detail ?? '{}') as {
    title: string
    questions: {
      text: string
      explanation?: string
      choices: { id: number; text: string }[]
      picked: number
      right: number
    }[]
  }
  return {
    id: row.id,
    kind: 'reading' as const,
    day: row.day,
    answered: row.answered,
    correct: row.correct,
    finished: row.finished === 1,
    grade: row.grade,
    total: row.total,
    title: detail.title ?? '',
    questions: (detail.questions ?? []).map((q) => ({ ...q, explanation: q.explanation ?? '' })),
  }
}

/** A spelling result: each word with its alternates, her typing and whether it matched, as recorded (SPEC §6.8, D15). */
function spellingView(row: StoredResult) {
  const detail = JSON.parse(row.detail ?? '{}') as {
    words?: { word: string; alternates: string[]; typed: string; matched: boolean }[]
  }
  return {
    id: row.id,
    kind: 'spelling' as const,
    day: row.day,
    answered: row.answered,
    correct: row.correct,
    finished: row.finished === 1,
    grade: row.grade,
    total: row.total,
    words: (detail.words ?? []).map(({ word, alternates, typed, matched }) => ({
      word,
      alternates,
      typed,
      matched,
    })),
  }
}

/** GET /api/parent/results/:id: one recorded result, with its problems, questions or words. */
export async function getResult(req: ParentRequest): Promise<Response> {
  const { db, params } = req
  const childId = await childOf(req)
  if (childId instanceof Response) return childId
  const id = Number(params.id)
  if (!Number.isInteger(id) || id < 1) return error(404, 'unknown_result')
  const row = await db
    .prepare(`SELECT ${RESULT_COLUMNS} FROM results WHERE id = ? AND child_id = ?`)
    .bind(id, childId)
    .first<StoredResult>()
  if (!row) return error(404, 'unknown_result')
  if (row.kind === 'reading') return json(200, { result: readingView(row) })
  if (row.kind === 'spelling') return json(200, { result: spellingView(row) })
  const answers = storedAnswers(row)
  if (!answers || row.seed === null) return error(500, 'server')
  return json(200, { result: resultView({ ...row, seed: row.seed }, answers) })
}

/** Parent routes, matched on method and path pattern. */
export const PARENT_ROUTES: {
  method: string
  pattern: RegExp
  run: (req: ParentRequest) => Promise<Response>
}[] = [
  { method: 'GET', pattern: /^\/api\/parent\/children$/, run: listChildren },
  { method: 'POST', pattern: /^\/api\/parent\/children$/, run: postChild },
  { method: 'PATCH', pattern: /^\/api\/parent\/children\/(?<id>\d+)$/, run: patchChild },
  { method: 'GET', pattern: /^\/api\/parent\/summary$/, run: getSummary },
  { method: 'GET', pattern: /^\/api\/parent\/days$/, run: listDays },
  { method: 'GET', pattern: /^\/api\/parent\/results$/, run: listResults },
  { method: 'GET', pattern: /^\/api\/parent\/results\/(?<id>\d+)$/, run: getResult },
  { method: 'GET', pattern: /^\/api\/parent\/log$/, run: listLog },
  { method: 'GET', pattern: /^\/api\/parent\/devices$/, run: listDevices },
  { method: 'DELETE', pattern: /^\/api\/parent\/devices\/(?<id>\d+)$/, run: unpairDevice },
  { method: 'POST', pattern: /^\/api\/parent\/balance$/, run: postBalance },
  { method: 'POST', pattern: /^\/api\/parent\/pairing-code$/, run: (req) => postPairingCode(req) },
  { method: 'POST', pattern: /^\/api\/parent\/streak$/, run: postStreak },
  { method: 'GET', pattern: /^\/api\/parent\/passages$/, run: listPassages },
  { method: 'POST', pattern: /^\/api\/parent\/passages$/, run: postPassage },
  { method: 'GET', pattern: /^\/api\/parent\/passages\/(?<id>\d+)$/, run: getPassage },
  { method: 'PUT', pattern: /^\/api\/parent\/passages\/(?<id>\d+)$/, run: putPassage },
  { method: 'DELETE', pattern: /^\/api\/parent\/passages\/(?<id>\d+)$/, run: deletePassage },
  { method: 'PUT', pattern: /^\/api\/parent\/passages\/(?<id>\d+)\/image$/, run: putPicture },
  { method: 'GET', pattern: /^\/api\/parent\/words$/, run: listWords },
  { method: 'POST', pattern: /^\/api\/parent\/words$/, run: postWords },
  { method: 'PATCH', pattern: /^\/api\/parent\/words\/(?<id>\d+)$/, run: patchWord },
  { method: 'DELETE', pattern: /^\/api\/parent\/words\/(?<id>\d+)$/, run: deleteWord },
  { method: 'POST', pattern: /^\/api\/parent\/words\/(?<id>\d+)\/audio$/, run: postWordAudio },
]
