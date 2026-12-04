import type { MouseEvent, ReactNode } from 'react'

/** A real link that a plain click handles inside the portal; middle click and "open in a new tab" still work. */
export function PortalLink({
  href,
  onPlainClick,
  className,
  children,
}: {
  href: string
  onPlainClick: () => void
  className?: string
  children: ReactNode
}) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    onPlainClick()
  }
  return (
    <a className={className} href={href} onClick={onClick}>
      {children}
    </a>
  )
}
