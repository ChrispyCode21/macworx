import { useEffect, useState } from 'react'
import { COPY } from '../../copy'
import { getResult } from '../../parent/api'
import type { ParentResult, ReadingResult, ResultDetail } from '../../parent/api'
import { tabPath } from '../../parent/route'
import { Panel } from '../../ui/Panel'
import { Pending } from './Pending'
import { PortalLink } from './PortalLink'

export type ResultState =
  { status: 'loading' | 'missing' | 'unread' } | { status: 'ready'; result: ReadingResult }

/** What the screen shows for the Worker's answer. While the page reloads for a sign-in, it stays loading. */
export function resultState(answer: ParentResult<{ result: ResultDetail }>): ResultState {
  if (answer.ok) {
    const { result } = answer.body
    return result.kind === 'reading' ? { status: 'ready', result } : { status: 'missing' }
  }
  if (answer.error === 'unknown_result') return { status: 'missing' }
  return { status: answer.error === 'reloading' ? 'loading' : 'unread' }
}

/** A reading result's screen (SPEC §5.3): the title, then each question with its choices, as recorded. */
export function ResultView({ state, onBack }: { state: ResultState; onBack: () => void }) {
  return (
    <div className="parent-result">
      <PortalLink href={tabPath('overview')} onPlainClick={onBack} className="result-back">
        {COPY.parentBackToResults}
      </PortalLink>
      <Panel className="result-panel">
        {(state.status === 'loading' || state.status === 'unread') && (
          <Pending failed={state.status === 'unread'} />
        )}
        {state.status === 'missing' && <p>{COPY.parentResultMissing}</p>}
        {state.status === 'ready' && (
          <>
            <h2>{state.result.title}</h2>
            <ol className="result-questions">
              {state.result.questions.map((q, i) => (
                <li key={i}>
                  <h3>{q.text}</h3>
                  <ul className="result-choices">
                    {q.choices.map((c) => (
                      <li key={c.id}>
                        <span>{c.text}</span>
                        {c.id === q.picked && (
                          <span className="parent-chip parent-chip-soft">{COPY.parentHerChoice}</span>
                        )}
                        {c.id === q.right && (
                          <span className="parent-chip result-right">{COPY.parentRightAnswer}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </>
        )}
      </Panel>
    </div>
  )
}

/** Reads one result of the selected child. Give it the result's number as its `key`. */
export function ResultScreen({
  id,
  onBack,
  onRead,
  onProblem,
}: {
  id: number
  onBack: () => void
  /** The result was read. */
  onRead: () => void
  /** The read was refused or didn't arrive, for a reason the page's banner should say. */
  onProblem: (answer: Extract<ParentResult<unknown>, { ok: false }>) => void
}) {
  const [state, setState] = useState<ResultState>({ status: 'loading' })
  useEffect(() => {
    let live = true
    void getResult(id).then((answer) => {
      if (!live) return
      setState(resultState(answer))
      if (answer.ok) onRead()
      else if (answer.error !== 'unknown_result') onProblem(answer)
    })
    return () => {
      live = false
    }
  }, [id])
  return <ResultView state={state} onBack={onBack} />
}
