import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { WALKS, type Visit } from './childScreens'

// `npm run screens`: photographs every child screen at the iPad sizes, saves each picture under screens/, and puts
// them on contact sheets of a few pages each (portrait-1.png, …, landscape-1.png, …) so a UI change can be looked at
// by opening a handful of images.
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

// The contact sheets are pages, so an image viewer shows each at full size (it shrinks one over about 3.7 megapixels
// or 2,576 px on its long side): portrait-1.png, portrait-2.png, and so on, and the same for landscape.
const PAGES = {
  portrait: { columns: 6, rows: 3, cell: 350 },
  landscape: { columns: 4, rows: 5, cell: 480 },
}
const GAP = 8
const MAX_PIXELS = 3_700_000
const MAX_SIDE = 2576

/** One page: every picture under its label, in a grid of `columns` pictures `cell` px wide. */
function pageHtml(shots: Shot[], columns: number, cell: number): string {
  const figures = shots
    .map(
      (s) =>
        `<figure><figcaption>${s.screen} · ${s.width}×${s.height}</figcaption><img src="${s.file}" width="${cell}"></figure>`,
    )
    .join('')
  return `<!doctype html><meta charset="utf-8"><style>
body{margin:0;padding:${GAP}px;background:#fff;font:600 14px/20px system-ui,sans-serif}
main{display:grid;grid-template-columns:repeat(${columns},${cell}px);gap:${GAP}px;align-items:start}
figure{margin:0}figcaption{height:20px;overflow:hidden;white-space:nowrap}img{display:block;outline:1px solid #888}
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

  // One pixel per pixel. A page stays under what an image viewer shows at full size.
  const sheetPage = await browser.newPage({ deviceScaleFactor: 1 })
  const pages: string[] = []
  for (const [name, { columns, rows, cell }] of Object.entries(PAGES)) {
    const widths: readonly number[] = SIZES[name as keyof typeof SIZES].map(([w]) => w)
    // Per screen, the smaller size first, so the two sizes of a screen sit side by side.
    const list = shots.filter((s) => widths.includes(s.width)).sort((a, b) => a.width - b.width)
    const screens = [...new Set(shots.map((s) => s.screen))]
    const sorted = screens.flatMap((screen) => list.filter((s) => s.screen === screen))
    expect(sorted.length, `${name}: a picture of every screen at every size`).toBe(screens.length * 2)
    const perPage = columns * rows
    for (let first = 0; first < sorted.length; first += perPage) {
      const file = `${name}-${first / perPage + 1}.png`
      const html = join(OUT, `${name}.html`)
      writeFileSync(html, pageHtml(sorted.slice(first, first + perPage), columns, cell))
      await sheetPage.setViewportSize({ width: columns * cell + (columns - 1) * GAP + 2 * GAP, height: 800 })
      await sheetPage.goto(pathToFileURL(html).href)
      await sheetPage.waitForFunction(() =>
        [...document.images].every((i) => i.complete && i.naturalWidth > 0),
      )
      const png = await sheetPage.screenshot({ path: join(OUT, file), fullPage: true })
      rmSync(html)
      // The PNG header holds the size: width at byte 16, height at byte 20.
      const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)]
      expect(width * height, `${file} is ${width}x${height}, over ${MAX_PIXELS} pixels`).toBeLessThanOrEqual(
        MAX_PIXELS,
      )
      expect(
        Math.max(width, height),
        `${file} is ${width}x${height}, over ${MAX_SIDE} on its long side`,
      ).toBeLessThanOrEqual(MAX_SIDE)
      pages.push(file)
    }
  }
  console.log(
    `\nContact sheet pages:\n${pages.map((p) => `  ${join(OUT, p)}`).join('\n')}\nFull-size pictures: ${OUT}`,
  )
})
