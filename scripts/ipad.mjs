// `npm run ipad`: the Vite dev server and an iPad-sized WebKit window that reloads as files are saved.
// /api/* is answered inside the window (never the real Worker), as a paired iPad. The content comes from the e2e
// files, which are TypeScript, so they are loaded through Vite (Node 22 can't run them itself).
import { createServer } from 'vite'
import { parseIpadArgs } from './ipad-options.mjs'

const LIMITS =
  "This window can't show real pinch, the keyboard, the safe areas, or Home Screen suspend and resume. Check those on the iPad."

let options
try {
  options = parseIpadArgs(process.argv.slice(2))
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
console.log(LIMITS)

const server = await createServer({ server: { host: '127.0.0.1' }, clearScreen: false })
let closing = false
async function stop(code) {
  if (closing) return
  closing = true
  await server.close().catch(() => {})
  process.exit(code)
}
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

try {
  await server.listen() // takes the next free port if 5173 is taken
  const url = server.resolvedUrls?.local[0]
  if (!url) throw new Error('The dev server has no address.')

  const worst = await server.ssrLoadModule('/e2e/worstCase.ts')
  const short = await server.ssrLoadModule('/e2e/shortCase.ts')
  const speech = await server.ssrLoadModule('/e2e/speech.ts')
  const reply = options.short ? short.shortCaseReply : worst.worstCaseReply
  const state = options.short ? short.SHORT_STATE : worst.PAIRED.state

  const { webkit } = await import('@playwright/test')
  let browser
  try {
    browser = await webkit.launch({ headless: false })
  } catch (err) {
    if (/install|Executable doesn't exist/i.test(String(err.message))) {
      console.error("WebKit isn't installed. Run: npx playwright install webkit")
      await stop(1)
    }
    throw err
  }
  const context = await browser.newContext({
    viewport: { width: options.width, height: options.height },
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()
  await speech.giveSpeech(page)
  await page.route('**/api/**', (route) => route.fulfill(reply(new URL(route.request().url()).pathname)))
  await page.addInitScript(
    ({ key, state }) => {
      // Only the first load seeds her numbers; a reload keeps what the app saved since.
      if (localStorage.getItem('macworx.deviceKey')) return
      localStorage.setItem('macworx.deviceKey', key)
      localStorage.setItem('macworx.state', JSON.stringify(state))
    },
    { key: worst.PAIRED.key, state },
  )
  browser.on('disconnected', () => stop(0))
  page.on('close', () => stop(0))
  await page.goto(url)
  console.log(
    `${options.width}x${options.height}, ${options.short ? 'short' : 'worst-case'} content, at ${url}. Close the window or press Ctrl+C to stop.`,
  )
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  await stop(1)
}
