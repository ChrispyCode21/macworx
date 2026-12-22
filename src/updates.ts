import { registerSW } from 'virtual:pwa-register'

// Keeping her app current (SPEC §2, "Updates"). A new service worker waits; her app activates it, and the page
// reloads into it, only from Home (src/App.tsx). The parent portal never calls changeIfReady, so it never reloads.

let waiting = false
let reloading = false
let registration: ServiceWorkerRegistration | undefined
let activate: ((reload?: boolean) => Promise<void>) | undefined
let onReady: (() => void) | undefined

/** Asks the server for a newer worker. Offline or failing, it does nothing. */
function check() {
  registration?.update().catch(() => {})
}

/** Her app listens here to learn a new version is waiting. */
export function whenUpdateReady(fn: () => void) {
  onReady = fn
  return () => void (onReady = undefined)
}

/** Registers the worker and checks for a new version now, and each time the app is shown again. */
export function startUpdates() {
  // The parent portal shares the worker but never registers or listens: the plugin reloads every page that does when
  // a new worker takes over, and a parent may be typing.
  if (location.pathname === '/parent' || location.pathname.startsWith('/parent/')) return
  activate = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true
      onReady?.()
    },
    onRegisteredSW(_url, r) {
      registration = r
      check()
    },
  })
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
  addEventListener('pageshow', check)
}

/** Changes to a waiting new version, once: the page reloads when it takes over. Call only while Home is showing. */
export function changeIfReady() {
  if (!waiting || reloading || !activate) return
  reloading = true
  void activate(true)
}
