import type { ReactNode } from 'react'
import { InfoIcon, ShieldCheckIcon } from '../parent/icons'

/**
 * The parent portal's notice row (docs/DESIGN.md §7, "Safeguard"). check-conventions fails on a hand-written
 * `.safeguard` element outside src/ui/.
 * - info: reassurance or a saved result; shield-check unless the caller names an icon
 * - warn: something to look at; the info icon
 * A notice that reports a result or a problem goes inside an always-mounted `LiveRegion`.
 */
type Props = {
  tone: 'info' | 'warn'
  icon?: ReactNode
  children: ReactNode
}

export function Safeguard({ tone, icon, children }: Props) {
  const mark = icon ?? (tone === 'warn' ? <InfoIcon size={17} /> : <ShieldCheckIcon size={17} />)
  return (
    <p className={`safeguard safeguard-${tone}`}>
      {mark}
      <span>{children}</span>
    </p>
  )
}
