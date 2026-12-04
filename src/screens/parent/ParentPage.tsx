import { useEffect, useRef, useState } from 'react'
import { COPY } from '../../copy'
import {
  getDays,
  getSummary,
  listDevices,
  listLog,
  listResults,
  localDay,
  makeCode,
  unpair,
} from '../../parent/api'
import type { Device, LogEntry, ParentResult, ResultRow, Summary } from '../../parent/api'
import type { Tab } from '../../parent/route'
import { Button } from '../../ui/Button'
import { LiveRegion } from '../../ui/LiveRegion'
import { minutesLeft } from '../../ui/format'
import { DevicesScreen } from './DevicesScreen'
import { Overview } from './Overview'
import { Pending } from './Pending'
import { PointsScreen } from './PointsScreen'
import { ResultScreen } from './ResultScreen'
import { Shop } from './Shop'
import { StreakScreen } from './StreakScreen'
import { useAdjust } from './useAdjust'
import { useStreakForm } from './useStreakForm'

const MAX_NAME = 40

/** What a failed parent call shows. While the page reloads for a sign-in, nothing. */
function failure(result: Extract<ParentResult<unknown>, { ok: false }>): string | null {
  if (result.error === 'reloading') return null
  if (result.error === 'signed_out') return COPY.parentSignedOut
  if (result.error === 'offline') return COPY.parentOffline
  if (result.error === 'bad_name') return COPY.parentNameProblem
  if (result.error === 'bad_streak' || result.error === 'bad_day') return COPY.parentStreakProblem
  if (result.error === 'bad_amount') return COPY.parentAmountProblem
  if (result.error === 'bad_note') return COPY.parentNoteProblem
  if (result.error === 'busy') return COPY.parentBusy
  return COPY.parentServerTrouble
}

/** What a failed summary read shows: a bad_day there means the device clock is far off, not a streak problem. */
function summaryFailure(result: Extract<ParentResult<unknown>, { ok: false }>): string | null {
  return result.error === 'bad_day' ? COPY.parentServerTrouble : failure(result)
}

/**
 * The parent portal's screen contents (SPEC §5.3): her numbers, results, devices, adjustments and activity log,
 * split across the tabs. All state lives here, so switching tabs never refetches or clears a half-typed form;
 * the Portal remounts it when another child is chosen.
 */
export function ParentPage({
  tab,
  childName,
  onGo,
  resultId,
  onOpenResult,
  onBackToResults,
  toResults,
  onAtResults,
}: {
  tab: Tab
  childName: string | null
  /** Opens another tab (the Overview links), keeping the selected child. */
  onGo: (tab: Tab) => void
  /** The result whose screen shows in place of Overview, or null. */
  resultId: number | null
  onOpenResult: (id: number) => void
  onBackToResults: () => void
  /** True when Overview should open at its Results list. */
  toResults: boolean
  onAtResults: () => void
}) {
  const [summary, setSummary] = useState<Summary | null>(null)
  // The day and moment the numbers were read at; the Overview shows everything as of this one reading.
  const [summaryAt, setSummaryAt] = useState(() => ({ day: localDay(), at: new Date() }))
  const [results, setResults] = useState<ResultRow[] | null>(null)
  const [log, setLog] = useState<LogEntry[] | null>(null)
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [confirming, setConfirming] = useState<Device | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // True once one of the page's reads has failed: only then does a missing value say it is not available.
  const [readFailed, setReadFailed] = useState(false)
  // The banner text a failed read put up, so a finished load clears that and not a message a click put up since.
  const readProblem = useRef<string | null>(null)
  // A message from a read, which a later successful read clears.
  const readSays = (message: string | null) => {
    readProblem.current = message
    setProblem(message)
  }
  // A message from something the parent did, which no read clears.
  const say = (message: string | null) => {
    readProblem.current = null
    setProblem(message)
  }
  // A successful read clears the message a failed read put up, and leaves one a parent's action put up.
  const readClears = () => {
    const old = readProblem.current
    readProblem.current = null
    setProblem((now) => (now === old ? null : now))
  }
  const [making, setMaking] = useState(false)
  // The last 7 days with the day they were read for; the Streak screen shows everything as of that day.
  const [week, setWeek] = useState<{ day: string; days: string[] } | null>(null)
  // Kept apart from the page banner, which a later successful refresh clears.
  const [daysFailed, setDaysFailed] = useState(false)
  // The days are read the first time the Streak tab shows, and again when a refresh lands on a later day.
  const daysAsked = useRef(false)
  // The day of the newest days read sent; null before the first one and after one fails.
  const daysDay = useRef<string | null>(null)
  // False once the portal has replaced this page (another child was chosen): the reads in flight stop.
  const live = useRef(false)

  // Reads the 7 days ending on `day`. Null when the answer is dropped: the page was replaced, or a later day
  // was asked for meanwhile.
  const readDays = async (day: string) => {
    daysAsked.current = true
    daysDay.current = day
    const result = await getDays(day)
    if (!live.current || daysDay.current !== day) return null
    if (!result.ok) {
      // The next visit to the Streak tab reads again; days read for an earlier day don't stay up.
      daysAsked.current = false
      daysDay.current = null
      setWeek(null)
      setDaysFailed(true)
      readSays(summaryFailure(result))
    } else {
      setDaysFailed(false)
      setWeek({ day, days: result.body.days })
    }
    return result
  }

  // One call at a time, so a run-out Access sign-in reloads the page once, not once per call.
  const refresh = async () => {
    // A replaced page sends no more reads, even when a save it started finishes after the switch.
    if (!live.current) return
    // One clock reading per refresh: the numbers and the Overview's list and sync line all use this day.
    const readAt = new Date()
    const day = localDay(readAt)
    // No message means the page is reloading for a sign-in: nothing says "not available" in the meantime.
    const stop = (message: string | null) => {
      if (message === null) return
      setReadFailed(true)
      readSays(message)
    }
    // Each read is kept as it arrives, so the blocks that did load keep their values when a later read fails.
    const summaryResult = await getSummary(day)
    if (!live.current) return
    if (!summaryResult.ok) return stop(summaryFailure(summaryResult))
    setSummary(summaryResult.body)
    setSummaryAt({ day, at: readAt })
    // Days already asked for, for an earlier day, are read again so the Streak screen moves with the numbers.
    let daysMissed = false
    if (daysDay.current !== null && daysDay.current < day) {
      const daysResult = await readDays(day)
      if (!live.current) return
      if (daysResult && !daysResult.ok) {
        if (daysResult.error === 'reloading') return
        daysMissed = true
      }
    }
    const resultsResult = await listResults()
    if (!live.current) return
    if (!resultsResult.ok) return stop(failure(resultsResult))
    setResults(resultsResult.body.results)
    const devicesResult = await listDevices()
    if (!live.current) return
    if (!devicesResult.ok) return stop(failure(devicesResult))
    setDevices(devicesResult.body.devices)
    const logResult = await listLog()
    if (!live.current) return
    if (!logResult.ok) return stop(failure(logResult))
    setLog(logResult.body.entries)
    setReadFailed(false)
    // A days read that failed in this refresh keeps its message up.
    if (!daysMissed) readClears()
  }
  const adjust = useAdjust({
    balance: summary?.balance ?? null,
    live,
    onSaved: refresh,
    fail: failure,
  })
  const streakForm = useStreakForm({ summary, live, onSaved: refresh, fail: failure })
  useEffect(() => {
    live.current = true
    void refresh()
    return () => {
      live.current = false
    }
  }, [])

  // The last 7 days load when the Streak tab first shows; after that, refresh() reads them again on a later day.
  useEffect(() => {
    if (tab !== 'streak' || daysAsked.current) return
    void (async () => {
      if ((await readDays(localDay()))?.ok) readClears()
    })()
  }, [tab])

  // The code card counts down; check every 15 seconds.
  useEffect(() => {
    if (!code) return
    const timer = setInterval(() => setNow(new Date()), 15_000)
    return () => clearInterval(timer)
  }, [code])

  const onMakeCode = async () => {
    say(null)
    const trimmed = name.trim()
    if (trimmed.length < 1 || trimmed.length > MAX_NAME) return say(COPY.parentNameProblem)
    // One request at a time: a second code voids the first, so a quick double click must not race.
    setMaking(true)
    const result = await makeCode(trimmed)
    if (!live.current) return
    setMaking(false)
    if (!result.ok) return say(failure(result))
    setNow(new Date())
    setCode(result.body)
  }

  const onUnpair = async (device: Device) => {
    setConfirming(null)
    say(null)
    const result = await unpair(device.id)
    if (!live.current) return
    if (!result.ok) return say(failure(result))
    await refresh()
  }

  const onResultProblem = (answer: Extract<ParentResult<unknown>, { ok: false }>) => {
    readSays(failure(answer))
  }

  // Before a list or the numbers arrive: "Loading…", or the plain words once a call has failed.
  const pending = <Pending failed={readFailed} />
  const unavailable = readFailed ? <p>{COPY.parentUnavailable}</p> : null

  const left = code ? minutesLeft(code.expiresAt, now) : 0

  return (
    <>
      <LiveRegion role="alert">
        {problem && tab !== 'content' ? <p className="parent-problem">{problem}</p> : null}
      </LiveRegion>

      {tab === 'shop' && <Shop name={childName} balance={summary?.balance ?? null} problem={readFailed} />}

      {tab === 'overview' && resultId !== null && (
        <ResultScreen
          key={resultId}
          id={resultId}
          onBack={onBackToResults}
          onRead={readClears}
          onProblem={onResultProblem}
        />
      )}

      {tab === 'overview' && resultId === null && (
        <Overview
          summary={summary}
          results={results}
          devices={devices}
          childName={childName}
          today={summaryAt.day}
          now={summaryAt.at}
          onGo={onGo}
          onOpenResult={onOpenResult}
          toResults={toResults}
          onAtResults={onAtResults}
          pending={pending}
          unavailable={unavailable}
        />
      )}

      {tab === 'devices' && (
        <DevicesScreen
          devices={devices}
          unavailable={unavailable}
          onUnpair={setConfirming}
          name={name}
          maxName={MAX_NAME}
          onName={setName}
          making={making}
          onMakeCode={onMakeCode}
          code={code}
          left={left}
          childName={childName}
          balance={summary?.balance ?? null}
          streak={summary?.streak ?? null}
        />
      )}

      {tab === 'streak' && (
        <StreakScreen
          summary={summary}
          days={week?.days ?? null}
          problem={readFailed || daysFailed}
          today={week?.day ?? summaryAt.day}
          form={streakForm}
          pending={pending}
        />
      )}

      {tab === 'points' && (
        <PointsScreen
          summary={summary}
          log={log}
          devices={devices}
          adjust={adjust}
          unavailable={unavailable}
          pending={pending}
        />
      )}

      {tab === 'devices' && confirming && (
        <div
          className="parent-confirm"
          role="alertdialog"
          aria-label={COPY.parentUnpairConfirm(confirming.label)}
        >
          <p>{COPY.parentUnpairConfirm(confirming.label)}</p>
          <Button onClick={() => onUnpair(confirming)}>{COPY.parentUnpair}</Button>
          <Button variant="secondary" onClick={() => setConfirming(null)}>
            {COPY.parentKeepPaired}
          </Button>
        </div>
      )}
    </>
  )
}
