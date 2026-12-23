import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { WALKS, type Visit } from './childScreens'

// `npm run screens`: photographs every child screen at the iPad sizes, saves each picture under screens/, and puts
// them on two contact sheets (portrait.png, landscape.png) so a UI change can be looked at by opening two images.
// It never compares pixels and is not a test (npm run test:e2e doesn't run it).

const OUT = resolve('screens')
const SIZES = {
  portrait: [
    [744, 1133],
    [820, 1180],
  ],
  landscape: [
    [1133, 744],
    [1180, 820],
  ],
} as const

type Shot = { screen: string; width: number; height: number; file: string }

/** The sheet: every picture under its label, in a grid of `columns` pictures `cell` px wide. */
function sheetHtml(shots: Shot[], columns: number, cell: number): string {
  const figures = shots
    .map(
      (s) =>
        `<figure><figcaption>${s.screen} · ${s.width}×${s.height}</figcaption><img src="${s.file}" width="${cell}"></figure>`,
    )
    .join('')
  return `<!doctype html><meta charset="utf-8"><style>
body{margin:0;padding:12px;background:#fff;font:600 16px system-ui,sans-serif}
main{display:grid;grid-template-columns:repeat(${columns},${cell}px);gap:16px}
figure{margin:0}figcaption{padding:2px 0 4px}img{display:block;border:1px solid #888}
</style><main>${figures}</main>`
}

/** Walks with a fresh page; each screen the walk reaches is photographed at every size. */
async function photograph(
  browser: Browser,
  shots: Shot[],
  walk: (page: Page, visit: Visit) => Promise<void>,
) {
  const [start] = SIZES.portrait
  const context = await browser.newContext({
    hasTouch: true,
    deviceScaleFactor: 1,
    viewport: { width: start[0], height: start[1] },
  })
  const page = await context.newPage()
  await walk(page, async (screen) => {
    for (const [width, height] of [...SIZES.portrait, ...SIZES.landscape]) {
      await page.setViewportSize({ width, height })
      // Let the layout settle after the resize.
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      const file = `${screen}-${width}x${height}.png`
      await page.screenshot({ path: join(OUT, file) })
      shots.push({ screen, width, height, file })
    }
    await page.setViewportSize({ width: start[0], height: start[1] })
  })
  await context.close()
}

test('photograph every child screen at the iPad sizes', async ({ browser }) => {
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  const shots: Shot[] = []
  for (const walk of WALKS) await photograph(browser, shots, walk)

  const sheets = [
    { name: 'portrait', columns: 5, cell: 340 },
    { name: 'landscape', columns: 4, cell: 440 },
  ] as const
  // One pixel per pixel, so a sheet of this many pictures stays within the browser's image size limit.
  const sheetPage = await browser.newPage({ deviceScaleFactor: 1 })
  for (const { name, columns, cell } of sheets) {
    const widths: readonly number[] = SIZES[name].map(([w]) => w)
    // Per screen, the smaller size first.
    const list = shots.filter((s) => widths.includes(s.width)).sort((a, b) => a.width - b.width)
    const screens = [...new Set(shots.map((s) => s.screen))]
    const sorted = screens.flatMap((screen) => list.filter((s) => s.screen === screen))
    expect(sorted.length, `${name}: a picture of every screen at every size`).toBe(screens.length * 2)
    const html = join(OUT, `${name}.html`)
    writeFileSync(html, sheetHtml(sorted, columns, cell))
    await sheetPage.setViewportSize({ width: columns * (cell + 16) + 8, height: 800 })
    await sheetPage.goto(pathToFileURL(html).href)
    await sheetPage.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0))
    await sheetPage.screenshot({ path: join(OUT, `${name}.png`), fullPage: true })
    rmSync(html)
  }
  console.log(
    `\nContact sheets:\n  ${join(OUT, 'portrait.png')}\n  ${join(OUT, 'landscape.png')}\nFull-size pictures: ${OUT}`,
  )
})
