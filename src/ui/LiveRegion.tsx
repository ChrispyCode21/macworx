import type { ReactNode } from 'react'

/**
 * Where a parent portal status or alert line goes. Keep it mounted and swap what is inside: a screen reader
 * announces a change to a region it already has, and may miss one that arrives already filled. Put the styled
 * box inside only while there is a message; otherwise pass `null` or `false`, never whitespace, so the region
 * stays `:empty` and takes no room (src/index.css). The pairing code card (DevicesScreen) shares the
 * `live-region` class on its own `aria-live="polite"` wrapper, so the same applies there.
 */
export function LiveRegion({ role, children }: { role: 'status' | 'alert'; children: ReactNode }) {
  return (
    <div className="live-region" role={role}>
      {children}
    </div>
  )
}
