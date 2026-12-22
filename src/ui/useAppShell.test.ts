import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SETTLE_MS, SHELL_CLASS, lockAppShell } from './useAppShell'

/** A window and document with only what the shell touches. */
function fakeWindow() {
  const classes = new Set<string>()
  const root = { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } }
  const doc = Object.assign(new EventTarget(), { documentElement: root, visibilityState: 'visible' })
  const win = Object.assign(new EventTarget(), {
    document: doc,
    scrollX: 0,
    scrollY: 0,
    scrollTo(x: number, y: number) {
      win.scrollX = x
      win.scrollY = y
    },
  })
  return { win, doc, classes, lock: () => lockAppShell(win as unknown as Window) }
}

const cancelable = (type: string, touches = 0) =>
  Object.assign(new Event(type, { cancelable: true }), { touches: { length: touches } })

describe('the app shell (SPEC §2, "Fixed screen")', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('locks her app to the screen, and unlocking undoes it', () => {
    const { classes, lock } = fakeWindow()
    const unlock = lock()
    expect(classes.has(SHELL_CLASS)).toBe(true)
    unlock()
    expect(classes.size).toBe(0)
  })

  it('puts the page back at the top when the keyboard closes', () => {
    const { win, lock } = fakeWindow()
    lock()
    // iOS scrolled the page to show the word box.
    win.scrollTo(0, 140)
    win.dispatchEvent(new Event('focusout'))
    expect(win.scrollY).toBe(0)
  })

  it('puts the page back after a rotation, and again once the iPad has settled', () => {
    const { win, lock } = fakeWindow()
    lock()
    win.scrollTo(0, 60)
    win.dispatchEvent(new Event('orientationchange'))
    expect(win.scrollY).toBe(0)
    // An installed app can move the page again a moment after the rotation.
    win.scrollTo(0, 30)
    vi.advanceTimersByTime(SETTLE_MS)
    expect(win.scrollY).toBe(0)
  })

  it('puts the page back when she comes back to the app, not while it is hidden', () => {
    const { win, doc, lock } = fakeWindow()
    lock()
    win.scrollTo(0, 50)
    doc.visibilityState = 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(win.scrollY).toBe(50)
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(win.scrollY).toBe(0)
    win.scrollTo(0, 20)
    win.dispatchEvent(new Event('pageshow'))
    expect(win.scrollY).toBe(0)
  })

  it('stops a pinch, and leaves a one-finger drag alone', () => {
    const { doc, lock } = fakeWindow()
    lock()
    const pinch = cancelable('gesturestart')
    doc.dispatchEvent(pinch)
    expect(pinch.defaultPrevented).toBe(true)
    const twoFingers = cancelable('touchmove', 2)
    doc.dispatchEvent(twoFingers)
    expect(twoFingers.defaultPrevented).toBe(true)
    const drag = cancelable('touchmove', 1)
    doc.dispatchEvent(drag)
    expect(drag.defaultPrevented).toBe(false)
  })

  it('stops a double-tap zoom while locked, and not once unlocked', () => {
    const { doc, lock } = fakeWindow()
    const unlock = lock()
    const locked = cancelable('dblclick')
    doc.dispatchEvent(locked)
    expect(locked.defaultPrevented).toBe(true)
    // A touchend is never prevented: two quick taps on one pad key still type two digits.
    const tap = cancelable('touchend')
    doc.dispatchEvent(tap)
    expect(tap.defaultPrevented).toBe(false)
    unlock()
    const unlocked = cancelable('dblclick')
    doc.dispatchEvent(unlocked)
    expect(unlocked.defaultPrevented).toBe(false)
  })

  it('does nothing once unlocked', () => {
    const { win, doc, lock } = fakeWindow()
    lock()()
    win.scrollTo(0, 40)
    win.dispatchEvent(new Event('focusout'))
    expect(win.scrollY).toBe(40)
    const pinch = cancelable('gesturestart')
    doc.dispatchEvent(pinch)
    expect(pinch.defaultPrevented).toBe(false)
  })
})
