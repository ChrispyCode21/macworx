import { expect, test, type Locator, type Page } from '@playwright/test'

// The parent portal's shell (SPEC §5.3): six tabs at their own addresses, the phone and wide layouts, and the
// child switcher. /api/parent is answered by the test. The 820 and 1180 projects are wide; the phone projects
// (402) run phone.spec.ts, and other phone widths set their own viewport.

const children = [
  { id: 1, name: 'Ada', grade: '4', initials: 'A' },
  { id: 2, name: 'Bo', grade: '', initials: 'B' },
]

const TABS = [
  { path: 'overview', label: 'Overview', title: 'A little progress, daily.' },
  { path: 'content', label: 'Content', title: 'Make practice personal.' },
  { path: 'points', label: 'Macaronis', title: 'Macaronis, kept fair.' },
  { path: 'streak', label: 'Streak', title: 'Make every day count.' },
  { path: 'devices', label: 'Devices', title: "Ada's devices, connected." },
  { path: 'shop', label: 'Shop', title: 'Motivation, made personal.' },
]

const READS = ['summary', 'results', 'devices', 'log']

/** The alert or status lines that hold a message: the regions stay mounted, empty, the rest of the time. */
const filled = (scope: Page | Locator, role: 'alert' | 'status') =>
  scope.getByRole(role).filter({ hasText: /\S/ })

/** Answers every read; `calls` holds each one as `/api/parent/summary?child=1`. */
async function portalApi(page: Page, replies: Record<string, unknown> = {}) {
  const calls: string[] = []
  const list = children.map((c) => ({ ...c }))
  const initialsFor = (name: string) =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('')
  await page.route('/api/parent/**', (route) => {
    const url = new URL(route.request().url())
    calls.push(`${route.request().method()} ${url.pathname}${url.search}`.replace(/^GET /, ''))
    const body = route.request().postDataJSON() as { name: string; grade?: string; initials?: string }
    if (route.request().method() === 'POST' && url.pathname === '/api/parent/children') {
      const child = {
        id: list.length + 1,
        name: body.name,
        grade: body.grade ?? '',
        initials: body.initials || initialsFor(body.name),
      }
      list.push(child)
      return route.fulfill({ status: 201, json: child })
    }
    if (route.request().method() === 'PATCH') {
      const child = list.find((c) => `/api/parent/children/${c.id}` === url.pathname)!
      Object.assign(child, { ...body, initials: body.initials || initialsFor(body.name) })
      return route.fulfill({ json: child })
    }
    const answers: Record<string, unknown> = {
      '/api/parent/children': { children: list },
      '/api/parent/summary': {
        balance: 41,
        streak: 3,
        lastDay: '2026-10-16',
        completed: 5,
        earnedToday: 0,
        completedToday: 0,
      },
      '/api/parent/days': { days: [] },
      '/api/parent/results': { results: [] },
      '/api/parent/log': { entries: [] },
      '/api/parent/devices': { devices: [] },
      '/api/parent/passages': { passages: [] },
      ...replies,
    }
    return route.fulfill({ json: answers[url.pathname] })
  })
  return calls
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Parent sections' })
const current = (page: Page) => nav(page).locator('[aria-current="page"]')
/** The reads named `name`. A summary read also carries the parent's day (`&today=YYYY-MM-DD`), checked and left off. */
const reads = (calls: string[], name: string) =>
  calls
    .filter((c) => c.startsWith(`/api/parent/${name}`))
    .map((c) => {
      if (name !== 'summary') return c
      expect(c).toMatch(/&today=\d{4}-\d{2}-\d{2}$/)
      return c.replace(/&today=[\d-]+$/, '')
    })

test('every tab opens directly, with its title and one current link', async ({ page }) => {
  await portalApi(page)
  for (const tab of TABS) {
    await page.goto(`/parent/${tab.path}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(tab.title)
    await expect(current(page)).toHaveCount(1)
    await expect(current(page)).toHaveText(tab.label)
    await expect(nav(page).getByRole('link')).toHaveCount(6)
  }
  // The last tab, Shop, has its screen.
  await expect(page.locator('.shop')).toBeVisible()
})

test('the Shop screen is read-only: rewards, a disabled editor and an empty Last redeemed', async ({
  page,
}) => {
  await portalApi(page)
  await page.goto('/parent/shop')
  const shop = page.locator('.shop')
  await expect(shop.getByText('Ada has 41 Macaronis')).toBeVisible()
  await expect(shop.getByText('1 reward within reach.')).toBeVisible()
  await expect(shop.getByText('4 active')).toBeVisible()
  await expect(shop.getByText('30 Macaronis · Within reach')).toBeVisible()
  await expect(shop.getByText('75 Macaronis · 34 more to go')).toBeVisible()
  await expect(shop.getByText('300 Macaronis · 259 more to go')).toBeVisible()
  await expect(shop.getByText('10,000 Macaronis · 9,959 more to go')).toBeVisible()
  for (const name of ['Ice Cream', 'Pet Store', 'Camping', 'Puppy'])
    await expect(shop.locator('.shop-name', { hasText: name })).toBeVisible()

  await expect(shop.getByText('Editing rewards is coming soon.')).toBeVisible()
  await expect(shop.getByText('Read-only')).toBeVisible()
  await expect(shop.getByText('No rewards redeemed yet.')).toBeVisible()

  const controls = shop.locator('button, input')
  expect(await controls.count()).toBeGreaterThanOrEqual(10)
  for (const control of await controls.all()) await expect(control).toBeDisabled()

  // At 1024px and wider the editor sits to the right of the rewards list; below, under it.
  const list = await shop.locator('.shop-rewards').boundingBox()
  const editor = await shop.locator('.shop-editor').boundingBox()
  if (page.viewportSize()!.width >= 1024) expect(editor!.x).toBeGreaterThan(list!.x + list!.width - 1)
  else expect(editor!.y).toBeGreaterThan(list!.y + list!.height - 1)
})

test('/parent and unknown addresses show Overview and keep their address', async ({ page }) => {
  await portalApi(page)
  for (const path of ['/parent', '/parent/', '/parent/nope']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('A little progress, daily.')
    await expect(current(page)).toHaveText('Overview')
    expect(new URL(page.url()).pathname).toBe(path)
  }
})

test('tabs change the address without a page load, and Back and Forward move between them', async ({
  page,
}) => {
  await portalApi(page)
  let loads = 0
  page.on('load', () => loads++)
  await page.goto('/parent')
  const path = () => new URL(page.url()).pathname

  await nav(page).getByRole('link', { name: 'Streak' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Make every day count.')
  expect(path()).toBe('/parent/streak')
  await nav(page).getByRole('link', { name: 'Devices' }).click()
  expect(path()).toBe('/parent/devices')

  // The tab that is already open adds no history entry.
  const length = await page.evaluate(() => history.length)
  await nav(page).getByRole('link', { name: 'Devices' }).click()
  expect(await page.evaluate(() => history.length)).toBe(length)

  await page.goBack()
  await expect(current(page)).toHaveText('Streak')
  expect(path()).toBe('/parent/streak')
  await page.goBack()
  await expect(current(page)).toHaveText('Overview')
  expect(path()).toBe('/parent')
  await page.goForward()
  await expect(current(page)).toHaveText('Streak')
  expect(loads).toBe(1)

  await page.reload()
  await expect(current(page)).toHaveText('Streak')
  expect(path()).toBe('/parent/streak')
})

test('on a phone the tabs are a bar at the bottom and the header shows', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 })
  await portalApi(page)
  await page.goto('/parent/overview')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

  const bar = await nav(page).boundingBox()
  expect(bar).not.toBeNull()
  expect(Math.round(bar!.y + bar!.height)).toBe(874)
  await expect(page.locator('.portal-header')).toBeVisible()
  await expect(page.locator('.portal-header')).toContainText('macworx')
  await expect(page.locator('.portal-header')).toContainText('Parent space')
  await expect(page.locator('.portal-assurance')).toBeHidden()
  await expect(page.locator('.portal-eyebrow')).toBeHidden()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)

  // The footer note ends Overview and is clear of the bar. Overview can still grow as its reads land, so
  // scroll to the bottom again until it settles (WebKit measured before it had, now and then).
  await expect
    .poll(async () => {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      const note = (await page.locator('.portal-note').boundingBox())!
      const barNow = (await nav(page).boundingBox())!
      return note.y + note.height - barNow.y
    })
    .toBeLessThanOrEqual(0)
})

test('the wide layout starts at 768px wide', async ({ page }) => {
  await portalApi(page)
  await page.setViewportSize({ width: 767, height: 900 })
  await page.goto('/parent/overview')
  await expect(page.locator('.portal-header')).toBeVisible()
  await expect(page.locator('.portal-side')).not.toHaveCSS('position', 'sticky')
  await page.setViewportSize({ width: 768, height: 900 })
  await expect(page.locator('.portal-header')).toBeHidden()
  await expect(page.locator('.portal-side')).toHaveCSS('position', 'sticky')
})

test('at tablet widths a side bar replaces the header and the bar', async ({ page }) => {
  await portalApi(page)
  await page.goto('/parent/overview')
  const viewport = page.viewportSize()!
  const side = await page.locator('.portal-side').boundingBox()
  expect(side!.x).toBe(0)
  expect(side!.width).toBe(216)
  const bar = await nav(page).boundingBox()
  expect(bar!.y + bar!.height).toBeLessThan(viewport.height)
  await expect(page.locator('.portal-header')).toBeHidden()
  await expect(page.locator('.portal-note')).toBeHidden()
  await expect(page.locator('.portal-assurance')).toBeVisible()
  await expect(page.locator('.portal-assurance')).toContainText(
    'Parent-only controls. Their progress stays theirs.',
  )
  await expect(page.locator('.portal-eyebrow')).toBeVisible()
  await expect(page.locator('.portal-eyebrow')).toHaveText('Overview')
})

test('the child switcher picks the first child, switches every read, and is remembered', async ({ page }) => {
  const calls = await portalApi(page)
  await page.goto('/parent/overview')
  await expect(page.getByText("Ada's overview")).toBeVisible()
  await expect.poll(() => reads(calls, 'log').length).toBe(1)
  for (const name of READS) expect(reads(calls, name)).toEqual([`/api/parent/${name}?child=1`])

  const switcher = page.locator('.portal-switcher > button')
  await expect(switcher).toContainText('4 · Child profile')
  await switcher.click()
  const list = page.getByRole('list', { name: 'Choose a child' })
  // Each child has a choose button and a Rename button, and the list ends with "Add a child".
  await expect(list.getByRole('button')).toHaveCount(5)
  calls.length = 0
  await list.getByRole('button', { name: /^Bo/ }).click()
  await expect(page.getByText("Bo's overview")).toBeVisible()
  await expect(list).toHaveCount(0)
  await expect.poll(() => reads(calls, 'log').length).toBe(1)
  await page.waitForTimeout(300)
  for (const name of READS) expect(reads(calls, name)).toEqual([`/api/parent/${name}?child=2`])
  await expect(page.locator('.portal-switcher > button')).toContainText('Bo')

  // Tabs keep the child.
  await nav(page).getByRole('link', { name: 'Devices' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Bo's devices, connected.")

  calls.length = 0
  await page.reload()
  await expect.poll(() => reads(calls, 'summary').length).toBe(1)
  expect(reads(calls, 'summary')).toEqual(['/api/parent/summary?child=2'])
})

test('a remembered child who is gone falls back to the first', async ({ page }) => {
  const calls = await portalApi(page)
  await page.addInitScript(() => localStorage.setItem('macworx.parentChild', '99'))
  await page.goto('/parent/overview')
  await expect(page.getByText("Ada's overview")).toBeVisible()
  // The heading can show before the summary read goes out, so wait for it as the tests around this do.
  await expect.poll(() => reads(calls, 'summary').length).toBe(1)
  expect(reads(calls, 'summary')).toEqual(['/api/parent/summary?child=1'])
})

test("when the children can't be listed, Try again lists them and the remembered child is used", async ({
  page,
}) => {
  const calls = await portalApi(page)
  await page.addInitScript(() => localStorage.setItem('macworx.parentChild', '2'))
  let first = true
  await page.route('/api/parent/children', (route) => {
    if (!first) return route.fallback()
    first = false
    return route.fulfill({ status: 503, json: { error: 'server' } })
  })
  await page.goto('/parent/overview')
  await expect(filled(page, 'alert')).toHaveText("We can't show your children right now.")
  // No forms, no switcher and no reads for a child.
  await expect(panel(page)).toHaveCount(0)
  await expect(page.locator('.portal-switcher')).toHaveCount(0)
  expect(reads(calls, 'summary')).toEqual([])
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText("Bo's overview")).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect.poll(() => reads(calls, 'summary').length).toBe(1)
  expect(reads(calls, 'summary')).toEqual(['/api/parent/summary?child=2'])
})

test("the gate's alert is in the page, empty, before its message and when the children list", async ({
  page,
}) => {
  await portalApi(page)
  let answer: () => void = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  let first = true
  await page.route('/api/parent/children', async (route) => {
    if (!first) return route.fallback()
    first = false
    await held
    return route.fulfill({ status: 503, json: { error: 'server' } })
  })
  await page.goto('/parent/overview')
  // The gate's is the one alert paragraph; the other regions are divs.
  const gate = page.locator('main p[role="alert"]')
  await expect(gate).toHaveText('')
  await gate.evaluate((el) => el.setAttribute('data-first', 'true'))
  answer()
  await expect(gate).toHaveText("We can't show your children right now.")
  await expect(gate).toHaveAttribute('data-first', 'true')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText("Ada's overview")).toBeVisible()
  await expect(gate).toHaveText('')
  await expect(gate).toHaveAttribute('data-first', 'true')
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0)
})

test('a household with no children shows "No children yet." and only the Add form, on every tab', async ({
  page,
}) => {
  await portalApi(page)
  let added: (typeof children)[number] | null = null
  await page.route('/api/parent/children', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as { name: string }
      added = { id: 1, name: body.name, grade: '', initials: body.name[0] }
      return route.fulfill({ status: 201, json: added })
    }
    return route.fulfill({ json: { children: added ? [added] : [] } })
  })
  for (const tab of TABS) {
    await page.goto(`/parent/${tab.path}`)
    await expect(page.getByText('No children yet.')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(tab.label)
    await expect(page.locator('.portal-switcher')).toHaveCount(0)
    // Add only: Rename has nothing to rename.
    await expect(panel(page)).toBeVisible()
    await expect(panel(page).getByRole('radio')).toHaveCount(0)
  }
  // Adding on Overview keeps the form, so its "Added" line shows as the screens appear.
  await page.goto('/parent/overview')
  await panel(page).getByLabel('Name', { exact: true }).fill('Ada')
  await panel(page).getByRole('button', { name: 'Save' }).click()
  await expect(filled(panel(page), 'status')).toHaveText('Added Ada.')
  await expect(page.getByText('No children yet.')).toHaveCount(0)
  await expect(page.locator('.portal-switcher > button')).toContainText('Ada')
})

test('with storage blocked, the portal still works', async ({ page }) => {
  await portalApi(page)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('blocked')
      },
    })
  })
  await page.goto('/parent/overview')
  await expect(page.getByText("Ada's overview")).toBeVisible()
  await page.locator('.portal-switcher > button').click()
  await page.getByRole('list', { name: 'Choose a child' }).getByRole('button', { name: /^Bo/ }).click()
  await expect(page.getByText("Bo's overview")).toBeVisible()
})

test('a save that finishes after a child switch sends no more reads', async ({ page }) => {
  const calls = await portalApi(page)
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let saves = 0
  // The call carries `?child=1`, which a pattern without the query doesn't match.
  await page.route('/api/parent/balance?*', async (route) => {
    saves++
    await held
    return route.fulfill({ json: { balance: 42 } })
  })
  await page.goto('/parent/points')
  await expect(page.getByLabel('Macaronis to add')).toBeVisible()
  await page.getByLabel('Macaronis to add').fill('1')
  await page.getByLabel('Reason · required').fill('A note')
  await page.getByRole('button', { name: /^Review/ }).click()
  await page.getByRole('button', { name: 'Confirm' }).click()
  // Held open from here, so the switch happens while the save is still running.
  await expect.poll(() => saves).toBe(1)

  await page.locator('.portal-switcher > button').click()
  await page.getByRole('list', { name: 'Choose a child' }).getByRole('button', { name: /^Bo/ }).click()
  // Bo's log is the last of Bo's own reads, so any read after it comes from the save.
  await expect.poll(() => reads(calls, 'log')).toContain('/api/parent/log?child=2')
  calls.length = 0
  const saved = page.waitForResponse('/api/parent/balance?*')
  release()
  await saved
  await page.waitForTimeout(300)
  expect(calls).toEqual([])
})

test('Escape closes the child list', async ({ page }) => {
  await portalApi(page)
  await page.goto('/parent/overview')
  const switcher = page.locator('.portal-switcher > button')
  await switcher.click()
  await expect(switcher).toHaveAttribute('aria-expanded', 'true')
  await expect(switcher).toHaveAttribute('aria-controls', 'portal-children')
  await page.getByRole('list', { name: 'Choose a child' }).getByRole('button').first().focus()
  await page.keyboard.press('Escape')
  await expect(switcher).toHaveAttribute('aria-expanded', 'false')
  await expect(switcher).not.toHaveAttribute('aria-controls')
  await expect(switcher).toBeFocused()
})

test('choosing a child returns focus to the switcher, and a tab change closes the list', async ({ page }) => {
  await portalApi(page)
  await page.goto('/parent/overview')
  const switcher = page.locator('.portal-switcher > button')
  await switcher.click()
  await page.getByRole('list', { name: 'Choose a child' }).getByRole('button', { name: /^Bo/ }).click()
  await expect(switcher).toBeFocused()
  await switcher.click()
  await expect(switcher).toHaveAttribute('aria-expanded', 'true')
  await nav(page).getByRole('link', { name: 'Streak' }).click()
  await expect(switcher).toHaveAttribute('aria-expanded', 'false')
})

test('an Access reload on the first children call never flashes the sign-in alert', async ({ page }) => {
  // Records whether an alert ever holds a message, on any load of the page. The empty regions don't count.
  // React's first fill adds a text node, so childList is needed as well as characterData.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const alerts = [...document.querySelectorAll('[role="alert"]')]
      if (alerts.some((a) => /\S/.test(a.textContent ?? ''))) sessionStorage.setItem('test.alertSeen', '1')
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })
  const calls = await portalApi(page)
  let first = true
  await page.route('/api/parent/children', (route) => {
    if (!first) return route.fallback()
    first = false
    // Like an Access sign-in page: not JSON.
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<html>Sign in</html>' })
  })
  let loads = 0
  page.on('load', () => loads++)
  await page.goto('/parent/overview')
  await expect.poll(() => loads).toBe(2)
  await expect(page.getByText("Ada's overview")).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('test.alertSeen'))).toBeNull()
  expect(reads(calls, 'children')).toHaveLength(1)
})

test('a signed-out Worker shows the sign-in message on every tab, with no forms or Try again', async ({
  page,
}) => {
  // Like an Access sign-in page: not JSON. The first answer reloads the page; the second is the message.
  await page.route('/api/parent/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html>Sign in</html>' }),
  )
  for (const tab of TABS) {
    await page.goto(`/parent/${tab.path}`)
    await expect(filled(page, 'alert')).toHaveText(
      'Your sign-in has run out. Reload the page to sign in again.',
    )
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(tab.label)
    await expect(page.getByText('Loading…')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0)
    await expect(panel(page)).toHaveCount(0)
  }
})

const panel = (page: Page) => page.getByRole('region', { name: 'Children' })
const switcherList = (page: Page) => page.getByRole('list', { name: 'Choose a child' })

test('the child list has a Rename button per child and an "Add a child" row', async ({ page }) => {
  await portalApi(page)
  await page.goto('/parent/overview')
  await page.locator('.portal-switcher > button').click()
  await expect(switcherList(page).getByRole('button', { name: 'Rename Ada' })).toBeVisible()
  await expect(switcherList(page).getByRole('button', { name: 'Rename Bo' })).toBeVisible()
  await expect(switcherList(page).getByRole('button', { name: 'Add a child' })).toBeVisible()
})

test('"Add a child" opens Overview in Add mode with Name focused, and adding selects the new child', async ({
  page,
}) => {
  const calls = await portalApi(page)
  await page.goto('/parent/streak')
  await page.locator('.portal-switcher > button').click()
  await switcherList(page).getByRole('button', { name: 'Add a child' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('A little progress, daily.')
  expect(new URL(page.url()).pathname).toBe('/parent/overview')
  await expect(page.locator('.portal-switcher > button')).toHaveAttribute('aria-expanded', 'false')
  await expect(panel(page).getByRole('radio', { name: 'Add a child' })).toBeChecked()
  await expect(panel(page).getByLabel('Name', { exact: true })).toBeFocused()

  const save = panel(page).getByRole('button', { name: 'Save' })
  await expect(save).toBeDisabled()
  await panel(page).getByLabel('Name', { exact: true }).fill('Mary Jane')
  await expect(panel(page).getByLabel('Initials')).toHaveAttribute('placeholder', 'MJ')
  await expect(save).toBeEnabled()
  calls.length = 0
  await save.click()

  await expect(page.getByText("Mary Jane's overview")).toBeVisible()
  await expect(page.locator('.portal-switcher > button')).toContainText('Mary Jane')
  await expect(filled(panel(page), 'status')).toHaveText('Added Mary Jane.')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect.poll(() => reads(calls, 'log').length).toBe(1)
  expect(reads(calls, 'summary')).toEqual(['/api/parent/summary?child=3'])
  expect(calls).toContain('POST /api/parent/children')

  // The choice is remembered.
  calls.length = 0
  await page.reload()
  await expect.poll(() => reads(calls, 'summary').length).toBe(1)
  expect(reads(calls, 'summary')).toEqual(['/api/parent/summary?child=3'])
})

test('Rename on a row opens Overview in Rename mode for that child; the initials follow the new name', async ({
  page,
}) => {
  const calls = await portalApi(page)
  await page.goto('/parent/overview')
  await page.locator('.portal-switcher > button').click()
  await switcherList(page).getByRole('button', { name: 'Rename Bo' }).click()
  await expect(page.getByText("Bo's overview")).toBeVisible()
  await expect(panel(page).getByRole('radio', { name: 'Rename' })).toBeChecked()
  await expect(panel(page).getByLabel('Name', { exact: true })).toHaveValue('Bo')
  await expect(panel(page).getByLabel('Name', { exact: true })).toBeFocused()
  // Her initials are the ones filled from her name, so the box starts empty and follows the name.
  await expect(panel(page).getByLabel('Initials')).toHaveValue('')

  await panel(page).getByLabel('Name', { exact: true }).fill('Zed Yu')
  calls.length = 0
  // Driven from the keyboard: a mouse click does not focus a button in Safari.
  const save = panel(page).getByRole('button', { name: 'Save' })
  await save.focus()
  await page.keyboard.press('Enter')
  await expect(filled(panel(page), 'status')).toHaveText('Saved. Zed Yu is up to date.')
  await expect(page.locator('.portal-switcher > button')).toContainText('Zed Yu')
  await expect(save).toBeFocused()
  await expect(page.locator('.portal-switcher > button')).not.toBeFocused()
  expect(calls).toContain('PATCH /api/parent/children/2')
  await page.locator('.portal-switcher > button').click()
  await expect(switcherList(page).getByRole('button', { name: 'Rename Zed Yu' })).toBeVisible()
  await expect(switcherList(page).locator('.portal-avatar').nth(1)).toHaveText('ZY')
})

test('a rename that fails leaves focus on Save', async ({ page }) => {
  await portalApi(page)
  await page.route('/api/parent/children/1', (route) =>
    route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'bad_name' }),
    }),
  )
  await page.goto('/parent/overview')
  await panel(page).getByRole('radio', { name: 'Rename' }).click()
  await panel(page).getByLabel('Name', { exact: true }).fill('Ada Q')
  const save = panel(page).getByRole('button', { name: 'Save' })
  await save.focus()
  await page.keyboard.press('Enter')
  await expect(filled(panel(page), 'alert')).toBeVisible()
  await expect(save).toBeFocused()
  await expect(page.locator('.portal-switcher > button')).not.toBeFocused()
})

test('Add keeps what is typed when another child is chosen, and clears it after a save', async ({ page }) => {
  await portalApi(page)
  await page.goto('/parent/overview')
  const name = panel(page).getByLabel('Name', { exact: true })
  await name.fill('Mary Jane')
  await page.locator('.portal-switcher > button').click()
  await switcherList(page).getByRole('button', { name: /^Bo/ }).first().click()
  await expect(page.getByText("Bo's overview")).toBeVisible()
  await expect(name).toHaveValue('Mary Jane')

  await panel(page).getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText("Mary Jane's overview")).toBeVisible()
  await expect(name).toHaveValue('')
})

test('a name over 20 characters can be saved and says why it is not', async ({ page }) => {
  const calls = await portalApi(page)
  await page.goto('/parent/overview')
  await panel(page).getByLabel('Name', { exact: true }).fill('A'.repeat(21))
  await expect(panel(page).getByRole('button', { name: 'Save' })).toBeEnabled()
  calls.length = 0
  // The panel's alert region is there, empty, before the refusal.
  await expect(panel(page).getByRole('alert')).toHaveText('')
  await panel(page).getByRole('button', { name: 'Save' }).click()
  await expect(panel(page).getByRole('alert')).toHaveText('Give the name 1 to 20 characters.')
  expect(calls.filter((c) => c.startsWith('POST'))).toEqual([])
})

test('a grade over 5 characters says why it is not saved, and sends nothing', async ({ page }) => {
  const calls = await portalApi(page)
  await page.goto('/parent/overview')
  await panel(page).getByLabel('Name', { exact: true }).fill('Ada')
  await panel(page).getByLabel('Grade (optional)').fill('Sixth!')
  calls.length = 0
  await panel(page).getByRole('button', { name: 'Save' }).click()
  await expect(filled(panel(page), 'alert')).toHaveText('Keep the grade to 5 characters or fewer.')
  expect(calls.filter((c) => c.startsWith('POST'))).toEqual([])
})

test('typed initials stay, and Rename can be chosen from the panel', async ({ page }) => {
  await portalApi(page)
  await page.goto('/parent/overview')
  await panel(page).getByRole('radio', { name: 'Rename' }).click()
  await expect(panel(page).getByLabel('Name', { exact: true })).toHaveValue('Ada')
  await expect(panel(page).getByLabel('Grade (optional)')).toHaveValue('4')
  await panel(page).getByLabel('Initials').fill('ax')
  await panel(page).getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.portal-switcher .portal-avatar').first()).toHaveText('AX')
})

test('a rename that finishes after a child switch leaves the switched-to child selected', async ({
  page,
}) => {
  const calls = await portalApi(page)
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('/api/parent/children/1', async (route) => {
    await held
    return route.fallback()
  })
  await page.goto('/parent/overview')
  await panel(page).getByRole('radio', { name: 'Rename' }).click()
  await panel(page).getByLabel('Name', { exact: true }).fill('Ada Q')
  await panel(page).getByRole('button', { name: 'Save' }).click()

  await page.locator('.portal-switcher > button').click()
  await switcherList(page).getByRole('button', { name: /^Bo/ }).first().click()
  await expect(page.getByText("Bo's overview")).toBeVisible()
  await expect.poll(() => reads(calls, 'summary').length).toBe(2)
  calls.length = 0
  release()

  await expect(filled(panel(page), 'status')).toHaveText('Saved. Ada Q is up to date.')
  await expect(page.locator('.portal-switcher > button')).toContainText('Bo')
  await expect(page.getByText("Bo's overview")).toBeVisible()
  await expect.poll(() => reads(calls, 'summary').length).toBe(1)
  expect(reads(calls, 'summary')).toEqual(['/api/parent/summary?child=2'])
})

test('Escape closes the list and returns focus to the switcher after the Rename button', async ({ page }) => {
  await portalApi(page)
  await page.goto('/parent/overview')
  const switcher = page.locator('.portal-switcher > button')
  await switcher.click()
  await switcherList(page).getByRole('button', { name: 'Rename Ada' }).focus()
  await page.keyboard.press('Escape')
  await expect(switcher).toHaveAttribute('aria-expanded', 'false')
  await expect(switcher).toBeFocused()
})

// Overview (SPEC §5.3, §7.O).

/** A finished result of today, 2026-10-17, recorded at 4:05 pm local time. */
const todayResult = {
  id: 7,
  kind: 'math',
  mix: null,
  day: '2026-10-17',
  answered: 20,
  correct: 20,
  finished: true,
  grade: 'Excellent',
  total: 24,
  createdAt: new Date(2026, 9, 17, 16, 5).toISOString(),
}

test('Overview: the hero count and tiles are the child’s, with an empty assignments list', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 9, 17, 18, 0))
  await portalApi(page, {
    '/api/parent/summary': {
      balance: 41,
      streak: 3,
      lastDay: '2026-10-16',
      completed: 5,
      earnedToday: 0,
      completedToday: 2,
    },
  })
  await page.goto('/parent/overview')
  const hero = page.locator('.overview-hero')
  await expect(hero.locator('.parent-hero-number')).toHaveText('2')
  await expect(hero).toContainText('assignments done')
  await expect(hero).not.toContainText(' of ')
  await expect(hero.locator('.parent-hero-line')).toHaveCount(0)
  const tiles = page.locator('.overview-stats')
  await expect(tiles.getByText('41', { exact: true })).toBeVisible()
  await expect(tiles.getByText('3 days')).toBeVisible()
  await expect(page.getByText('No assignments yet today.')).toBeVisible()
  await expect(page.getByText('0 connected devices')).toBeVisible()
  await expect(page.getByText('4 rewards · 1 within reach')).toBeVisible()
  await expect(page.getByText("Ada's rewards shop")).toBeVisible()
})

test('Overview: today’s finished assignments are listed and View all goes to Results', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 17, 18, 0))
  await portalApi(page, {
    '/api/parent/summary': {
      balance: 41,
      streak: 3,
      lastDay: '2026-10-16',
      completed: 5,
      earnedToday: 24,
      completedToday: 1,
    },
    '/api/parent/results': {
      results: [
        todayResult,
        { ...todayResult, id: 6, finished: false, grade: null, total: 3 },
        { ...todayResult, id: 5, day: '2026-10-16', total: 11 },
        { ...todayResult, id: 4, day: '2026-10-15', kind: 'reading', title: 'The Fox' },
      ],
    },
    '/api/parent/results/4': {
      result: {
        kind: 'reading',
        title: 'The Fox',
        questions: [{ text: 'Who ran?', choices: [{ id: 1, text: 'The fox' }], picked: 1, right: 1 }],
      },
    },
    '/api/parent/devices': {
      devices: [
        {
          id: 1,
          label: 'Her iPad',
          createdAt: new Date(2026, 9, 1).toISOString(),
          revokedAt: null,
          lastResultAt: todayResult.createdAt,
        },
      ],
    },
  })
  await page.goto('/parent/overview')
  await expect(page.locator('.parent-hero-line')).toHaveText('24 Macaronis earned today.')
  const list = page.locator('.overview-list').first()
  await expect(list.locator('.overview-row')).toHaveCount(1)
  await expect(list).toContainText('Math · Excellent')
  await expect(list).toContainText('Completed today, 4:05 pm')
  await expect(list.locator('.overview-amount')).toHaveText('+24')
  await expect(page.getByText('1 connected device', { exact: true })).toBeVisible()
  await expect(page.getByText('Last synced today, 4:05 pm')).toBeVisible()

  await page.getByRole('link', { name: 'View all' }).click()
  await expect(page.getByRole('heading', { name: 'Results' })).toBeFocused()

  // A reading result opens its own screen, and Back to Results returns to the list.
  await page.getByRole('link', { name: 'The Fox' }).click()
  await expect(page).toHaveURL(/\/parent\/result\/4$/)
  await expect(page.getByRole('heading', { name: 'Who ran?' })).toBeVisible()
  await expect(current(page)).toHaveText('Overview')
  await page.getByRole('link', { name: 'Back to Results' }).click()
  await expect(page).toHaveURL(/\/parent\/overview$/)
  await expect(page.getByRole('heading', { name: 'Results', exact: true })).toBeFocused()
})

test('Overview: every shortcut lands on its tab, keeps the child and does not reload', async ({ page }) => {
  await portalApi(page)
  await page.goto('/parent/overview')
  await page.locator('.portal-switcher > button').click()
  await switcherList(page).getByRole('button', { name: /^Bo/ }).first().click()
  await expect(page.getByText("Bo's overview")).toBeVisible()

  const cases = [
    { link: 'Manage Macaronis →', path: '/parent/points', title: 'Macaronis, kept fair.' },
    { link: 'Manage streak →', path: '/parent/streak', title: 'Make every day count.' },
    { link: /connected device/, path: '/parent/devices', title: "Bo's devices, connected." },
    { link: /rewards shop/, path: '/parent/shop', title: 'Motivation, made personal.' },
  ]
  for (const c of cases) {
    // The chosen child is remembered in the browser, so Bo is still chosen after the load.
    await page.goto('/parent/overview')
    await expect(page.getByText("Bo's overview")).toBeVisible()
    await page.evaluate(() => {
      ;(window as unknown as { stayed: boolean }).stayed = true
    })
    const link = page.locator('.overview').getByRole('link', { name: c.link })
    await expect(link).toHaveAttribute('href', c.path)
    await link.click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(c.title)
    expect(new URL(page.url()).pathname).toBe(c.path)
    expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true)
    await expect(page.locator('.portal-switcher > button')).toContainText('Bo')
  }
})

test('Overview: the right column sits beside the left one when wide, and below on a tablet', async ({
  page,
}) => {
  await portalApi(page)
  await page.goto('/parent/overview')
  const hero = (await page.locator('.overview-hero').boundingBox())!
  const stats = (await page.locator('.overview-stats').boundingBox())!
  if (page.viewportSize()!.width >= 1024) expect(stats.x).toBeGreaterThan(hero.x + hero.width - 1)
  else expect(stats.y).toBeGreaterThan(hero.y + hero.height - 1)
})
