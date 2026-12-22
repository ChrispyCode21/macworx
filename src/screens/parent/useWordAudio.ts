import { useState } from 'react'
import { listWords, makeWordAudio } from '../../parent/api'
import { createClipRun } from '../../parent/wordAudio'
import type { ClipMark, ClipRunState } from '../../parent/wordAudio'

/** The Content screen's clip run (SPEC §5.3). It lives in the Portal, so a run goes on across tabs. */
export function useWordAudio() {
  const [state, setState] = useState<ClipRunState>({ status: 'idle' })
  const [marks, setMarks] = useState<ReadonlyMap<number, ClipMark>>(new Map())
  const [run] = useState(() =>
    // A run's calls are in the background: a run-out sign-in ends the run instead of reloading (SPEC §5.3).
    createClipRun({
      list: () => listWords({ reload: false }),
      make: (id) => makeWordAudio(id, { reload: false }),
      onChange: setState,
      onMark: (id, mark) =>
        setMarks((all) => {
          const next = new Map(all)
          if (mark) next.set(id, mark)
          else next.delete(id)
          return next
        }),
    }),
  )
  return { ...run, state, marks }
}

export type WordAudio = ReturnType<typeof useWordAudio>
