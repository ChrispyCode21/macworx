import { useEffect } from 'react'

/** The class on <html> that locks her app to the screen (src/index.css, "app shell"). */
export const SHELL_CLASS = 'child-app'
/** A second settle after a rotation: an installed iPad app can report the old size for a moment. */
export const SETTLE_MS = 300

/**
 * Locks her app to the screen (SPEC §2, "Fixed screen"): the page is the viewport's size and can't scroll, a
 * pinch does nothing, and the page is put back at the top whenever the iPad may have moved it (a rotation, coming
 * back to the app, the keyboard closing). Its size is CSS's (the body is fixed to the viewport), never a measured
 * number that could be a frame late. The returned function undoes all of it. The parent portal never calls it.
 */
export function lockAppShell(win: Window = window): () => void {
  const doc = win.document
  const root = doc.documentElement
  const timers = new Set<ReturnType<typeof setTimeout>>()

  // Undo any pan iOS left behind: the keyboard scrolls the page to the word box, and a rotation can leave an offset.
  const settle = () => {
    if (win.scrollX !== 0 || win.scrollY !== 0) win.scrollTo(0, 0)
  }
  const settleSoon = () => {
    settle()
    const timer = setTimeout(() => {
      timers.delete(timer)
      settle()
    }, SETTLE_MS)
    timers.add(timer)
  }
  const onVisible = () => {
    if (doc.visibilityState === 'visible') settleSoon()
  }
  // Safari's own pinch gesture events; preventing them is what stops a pinch on iPadOS.
  const noPinch = (event: Event) => event.preventDefault()
  const noTwoFingers = (event: TouchEvent) => {
    if (event.touches.length > 1) event.preventDefault()
  }

  // CSS can't block a double-tap zoom and still let a panel scroll; WebKit skips the zoom when dblclick is prevented.
  // Not touchend: two quick taps on one pad key must still type two digits.
  const noDoubleTap = (event: Event) => event.preventDefault()

  root.classList.add(SHELL_CLASS)
  doc.addEventListener('dblclick', noDoubleTap)
  settle()
  win.addEventListener('resize', settle)
  win.addEventListener('orientationchange', settleSoon)
  win.addEventListener('pageshow', settleSoon)
  win.addEventListener('focusout', settleSoon)
  doc.addEventListener('visibilitychange', onVisible)
  doc.addEventListener('gesturestart', noPinch)
  doc.addEventListener('gesturechange', noPinch)
  doc.addEventListener('touchmove', noTwoFingers, { passive: false })

  return () => {
    for (const timer of timers) clearTimeout(timer)
    root.classList.remove(SHELL_CLASS)
    doc.removeEventListener('dblclick', noDoubleTap)
    win.removeEventListener('resize', settle)
    win.removeEventListener('orientationchange', settleSoon)
    win.removeEventListener('pageshow', settleSoon)
    win.removeEventListener('focusout', settleSoon)
    doc.removeEventListener('visibilitychange', onVisible)
    doc.removeEventListener('gesturestart', noPinch)
    doc.removeEventListener('gesturechange', noPinch)
    doc.removeEventListener('touchmove', noTwoFingers)
  }
}

/** Her app's shell, for as long as her app is on screen. */
export function useAppShell(): void {
  useEffect(() => lockAppShell(), [])
}
