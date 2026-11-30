import { COPY } from '../../copy'
import { Button } from '../../ui/Button'
import { Panel } from '../../ui/Panel'

interface Props {
  /** True when the children can't be listed. Otherwise the gate is out of sight, with an empty alert. */
  shown: boolean
  /** True when the sign-in has run out: reloading signs in again, so there is no Try again. */
  signedOut: boolean
  /** True while Try again reads the children again. */
  retrying: boolean
  onRetry: () => void
}

/**
 * What every screen shows when the children can't be listed (SPEC §5.3): no forms, no switcher. It stays
 * mounted, so a screen reader has the alert before its message arrives.
 */
export function ChildrenGate({ shown, signedOut, retrying, onRetry }: Props) {
  const message = signedOut
    ? COPY.parentSignedOut
    : retrying
      ? COPY.parentLoading
      : COPY.parentChildrenUnavailable
  return (
    <Panel className={shown ? undefined : 'visually-hidden'}>
      <p
        role="alert" // conventions-ignore: mounted with the gate, which is out of sight until it has a message
      >
        {shown ? message : null}
      </p>
      {shown && !signedOut && (
        <Button aria-disabled={retrying} onClick={onRetry}>
          {COPY.parentTryAgain}
        </Button>
      )}
    </Panel>
  )
}
