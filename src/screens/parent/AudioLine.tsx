import { useEffect, useState } from 'react'
import { COPY } from '../../copy'
import type { AudioNote, ClipRunState } from '../../parent/wordAudio'
import { LiveRegion } from '../../ui/LiveRegion'
import { Safeguard } from '../../ui/Safeguard'

function notes(state: ClipRunState): AudioNote[] {
  switch (state.status) {
    case 'idle':
      return []
    case 'checking':
      return [{ tone: 'info', text: COPY.audioChecking }]
    case 'making':
      return [{ tone: 'info', text: COPY.audioMaking(state.n, state.total) }]
    case 'ended':
      return state.lines
  }
}

/**
 * Where a clip run is, or how it ended (SPEC §5.3). With `late`, for a dialog that is just opening, the region
 * starts empty and fills a moment later: a screen reader may say nothing about one that arrives already filled.
 */
export function AudioLine({ state, late = false }: { state: ClipRunState; late?: boolean }) {
  const [ready, setReady] = useState(!late)
  useEffect(() => {
    if (ready) return
    const timer = setTimeout(() => setReady(true), 100)
    return () => clearTimeout(timer)
  }, [ready])
  return (
    <LiveRegion role="status">
      {(ready ? notes(state) : []).map((note) => (
        <Safeguard key={note.text} tone={note.tone}>
          {note.text}
        </Safeguard>
      ))}
    </LiveRegion>
  )
}
