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

/** Where a clip run is, or how it ended (SPEC §5.3). */
export function AudioLine({ state }: { state: ClipRunState }) {
  return (
    <LiveRegion role="status">
      {notes(state).map((note) => (
        <Safeguard key={note.text} tone={note.tone}>
          {note.text}
        </Safeguard>
      ))}
    </LiveRegion>
  )
}
