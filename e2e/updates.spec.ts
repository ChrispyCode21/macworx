import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'

// Her app changes to a new version only on Home, once, and never in the parent portal (SPEC §2, "Updates").
// One build is served as two versions from one origin: version 2 has another index.html (a build marker) and a
// service worker that precaches it.

test.use({ serviceWorkers: 'allow' })

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
}

let server: Server
let version = 1
let origin = ''

test.beforeEach(async () => {
  version = 1
  server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url ?? '/', 'http://x').pathname
      // The portal reloads itself when an API call isn't JSON (a sign-in page, src/parent/api.ts); answer with JSON.
      if (path.startsWith('/api/')) {
        res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"unauthorized"}')
        return
      }
      const file = path === '/' || path.startsWith('/parent') ? '/index.html' : path
      let body: string | Buffer = await readFile(join('dist', normalize(file)))
      if (file === '/index.html') {
        body = body.toString().replace('<head>', `<head><meta name="build" content="${version}">`)
      } else if (file === '/sw.js' && version === 2) {
        body = body
          .toString()
          .replace(/(url:\s*"index\.html",\s*revision:\s*")[^"]*(")/, '$1version-2$2')
          .concat('\n// version 2')
      }
      res.writeHead(200, {
        'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
      })
      res.end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((done) => server.listen(0, 'localhost', done))
  origin = `http://localhost:${(server.address() as AddressInfo).port}`
})

test.afterEach(() => void server.close())

const build = (page: Page) => page.locator('meta[name="build"]').getAttribute('content')

/** Installs version 1, reopens it under the worker, and lets its own update check finish. */
async function installed(page: Page, path: string) {
  await page.goto(origin + path)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.evaluate(async () => void (await (await navigator.serviceWorker.ready).update()))
}

/** Deploys version 2, then brings the app back to the front the way the iPad does. */
async function deployAndResume(page: Page) {
  version = 2
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

test(
  'changes to the new version on Home without being relaunched, once',
  { tag: '@landscape' },
  async ({ page }) => {
    let loads = 0
    page.on('framenavigated', (frame) => frame === page.mainFrame() && loads++)
    await installed(page, '/')
    await expect(page.getByRole('button', { name: 'Start Math', exact: true })).toBeVisible()
    expect(await build(page)).toBe('1')
    loads = 0
    await deployAndResume(page)
    await expect.poll(() => build(page).catch(() => null)).toBe('2')
    await expect(page.locator('.home-version')).toBeVisible()
    // Coming back again does not reload it again.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await page.waitForTimeout(1500)
    expect(loads).toBe(1)
  },
)

test(
  'waits during an assignment, keeps her picks, and changes once she is back on Home',
  { tag: '@landscape' },
  async ({ page }) => {
    await installed(page, '/')
    await page.getByRole('button', { name: 'Start Math', exact: true }).click()
    await page.getByRole('button', { name: /, Addition, Medium$/ }).click()
    await page.getByRole('button', { name: 'Start 20 problems' }).click()
    await expect(page.locator('.pad[data-ready]')).toBeVisible()
    await page.getByRole('button', { name: '1', exact: true }).click()
    await expect(page.locator('.stacked')).toHaveAttribute('data-shown', '1')
    await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true))

    await deployAndResume(page)
    // The new version is downloaded and waiting, but nothing reloads.
    await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.waiting != null)
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true)
    await expect(page.locator('.stacked')).toHaveAttribute('data-shown', '1')
    expect(await build(page)).toBe('1')

    await page.getByRole('button', { name: 'Done for now' }).click()
    await expect.poll(() => build(page).catch(() => null)).toBe('2')
  },
)

test(
  'the parent portal is never reloaded, even when her app changes version',
  { tag: '@landscape' },
  async ({ page, context }) => {
    // Her app in one tab installs the worker; the portal sits in another, under that worker.
    const child = await context.newPage()
    await installed(child, '/')
    await page.goto(origin + '/parent')
    await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true))

    await deployAndResume(child)
    await expect.poll(() => build(child).catch(() => null)).toBe('2')
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true)
    expect(await build(page)).toBe('1')
  },
)
