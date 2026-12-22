import { expect, test, type Page, type Route } from '@playwright/test'

// The Content screen's spelling clips (SPEC §5.3): asked for after a save or an edit and with Make missing audio, one
// word at a time. /api/parent is answered by the test, which keeps the word list.

interface Word {
  id: number
  word: string
  sentence: string
  alternates: string[]
  grade: number | null
  audio: string | null
}

const word = (id: number, text: string, audio: string | null = null): Word => ({
  id,
  word: text,
  sentence: '',
  alternates: [],
  grade: null,
  audio,
})

const made = (route: Route) => route.fulfill({ json: { audio: 'words/new.mp3' } })

async function api(page: Page, words: Word[], clip: (route: Route) => Promise<void> = made) {
  const clips: number[] = []
  await page.route('/api/parent/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const one = url.pathname.match(/^\/api\/parent\/words\/(\d+)(\/audio)?$/)
    if (one?.[2] && request.method() === 'POST') {
      clips.push(Number(one[1]))
      return clip(route)
    }
    if (one && request.method() === 'PATCH') {
      const body = request.postDataJSON() as Partial<Word>
      const found = words.find((w) => w.id === Number(one[1]))!
      // As the Worker does, a changed word or sentence removes the clip.
      const changed = body.word !== found.word || body.sentence !== found.sentence
      Object.assign(found, body, changed ? { audio: null } : {})
      return route.fulfill({ json: { word: found } })
    }
    if (url.pathname === '/api/parent/words' && request.method() === 'POST')
      return route.fulfill({ status: 201, json: { added: 2, skipped: 0, sentencesNotAdded: [] } })
    const answers: Record<string, unknown> = {
      '/api/parent/children': { children: [{ id: 1, name: 'Ada', grade: '4', initials: 'A' }] },
      '/api/parent/summary': {
        balance: 0,
        streak: 0,
        lastDay: null,
        completed: 0,
        earnedToday: 0,
        completedToday: 0,
      },
      '/api/parent/days': { days: [] },
      '/api/parent/results': { results: [] },
      '/api/parent/log': { entries: [] },
      '/api/parent/devices': { devices: [] },
      '/api/parent/passages': { passages: [] },
      '/api/parent/words': { words },
    }
    return route.fulfill({ json: answers[url.pathname] })
  })
  return clips
}

/** A clip call that waits until it is released. */
function gated() {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  return {
    release: () => release(),
    clip: async (route: Route) => {
      await gate
      await made(route)
    },
  }
}

const wordsBox = (page: Page) => page.getByRole('textbox', { name: /^Words/ })
const saveWords = (page: Page) => page.getByRole('button', { name: 'Save word list' })
const makeMissing = (page: Page) => page.getByRole('button', { name: 'Make missing audio' })

test('after a save the clips are made one at a time, with progress, and the run goes on across tabs', async ({
  page,
}) => {
  const held = gated()
  const clips = await api(page, [word(1, 'one'), word(2, 'two'), word(3, 'other')], held.clip)
  await page.goto('/parent/content')
  await wordsBox(page).fill('one\ntwo')
  await saveWords(page).click()

  await expect(page.getByText('Making audio: 1 of 2…')).toBeVisible()
  await expect(page.getByText('Added 2 words.')).toBeVisible()
  await expect(makeMissing(page)).toBeDisabled()
  await expect.poll(() => clips).toEqual([1])

  const nav = page.getByRole('navigation', { name: 'Parent sections' })
  await nav.getByRole('link', { name: 'Shop' }).click()
  await nav.getByRole('link', { name: 'Content' }).click()
  await expect(page.getByText('Making audio: 1 of 2…')).toBeVisible()
  expect(clips).toEqual([1])

  held.release()
  await expect(page.getByText('Audio made for 2 words.')).toBeVisible()
  await expect(makeMissing(page)).toBeEnabled()
  expect(clips).toEqual([1, 2])
})

test('Edit list opened during a run shows the line in the dialog', async ({ page }) => {
  const held = gated()
  await api(page, [word(1, 'one')], held.clip)
  await page.goto('/parent/content')
  await makeMissing(page).click()
  await expect(page.getByText('Making audio: 1 of 1…')).toBeVisible()

  await page.getByRole('button', { name: 'Edit list' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit list' })
  await expect(dialog.getByRole('status')).toHaveText('Making audio: 1 of 1…')
  held.release()
  await expect(dialog.getByRole('status')).toHaveText('Audio made for 1 word.')
})

test('when audio is unavailable the save stands, and the line says so', async ({ page }) => {
  const clips = await api(page, [word(1, 'one'), word(2, 'two')], (route) =>
    route.fulfill({ status: 503, json: { error: 'no_audio' } }),
  )
  await page.goto('/parent/content')
  await wordsBox(page).fill('one\ntwo')
  await saveWords(page).click()

  await expect(page.getByText("Audio can't be made right now.")).toBeVisible()
  await expect(
    page.getByText('2 words still need audio. Choose Make missing audio to try again later.'),
  ).toBeVisible()
  await expect(page.getByText('Added 2 words.')).toBeVisible()
  await expect(wordsBox(page)).toHaveValue('')
  expect(clips).toEqual([1])
})

test('Make missing audio asks only for words with no clip', async ({ page }) => {
  const words = [word(1, 'one', 'words/a.mp3'), word(2, 'two')]
  const clips = await api(page, words)
  await page.goto('/parent/content')
  await makeMissing(page).click()
  await expect(page.getByText('Audio made for 1 word.')).toBeVisible()
  expect(clips).toEqual([2])

  words[1]!.audio = 'words/b.mp3'
  await makeMissing(page).click()
  await expect(page.getByText('Every word has audio.')).toBeVisible()
  expect(clips).toEqual([2])
})

test('an edit that removes a clip asks for it, with the line in the dialog; one that keeps it asks for nothing', async ({
  page,
}) => {
  const clips = await api(page, [word(1, 'one', 'words/a.mp3')])
  await page.goto('/parent/content')
  await page.getByRole('button', { name: 'Edit list' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit list' })

  await dialog.getByRole('button', { name: 'Edit one' }).click()
  await dialog.getByLabel('Other spellings that are also right').fill('won')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog.getByText('Also right: won')).toBeVisible()
  expect(clips).toEqual([])

  await dialog.getByRole('button', { name: 'Edit one' }).click()
  await dialog.getByLabel('Sentence').fill('Just one.')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog.getByText('Audio made for 1 word.')).toBeVisible()
  expect(clips).toEqual([1])
})

test('an edited word far down the list shows its audio on its own row, until the dialog closes', async ({
  page,
}) => {
  const held = gated()
  const words = Array.from({ length: 40 }, (_, i) =>
    word(i + 1, `word${'abcdefgh'[i >> 3]}${'abcdefgh'[i & 7]}`, 'words/a.mp3'),
  )
  const last = words.at(-1)!.word
  await api(page, words, held.clip)
  await page.goto('/parent/content')
  const open = page.getByRole('button', { name: 'Edit list' })
  await open.click()
  const dialog = page.getByRole('dialog', { name: 'Edit list' })
  await dialog.getByRole('button', { name: `Edit ${last}` }).click()
  await dialog.getByLabel('Sentence').fill('Just one.')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()

  const row = dialog.getByRole('listitem').filter({ hasText: last })
  await expect(row.getByText('Making audio…')).toBeInViewport()
  held.release()
  await expect(row.getByText('Audio made.')).toBeInViewport()
  await expect(dialog.getByRole('listitem').getByText('Audio made.')).toHaveCount(1)

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await open.click()
  await expect(row).toBeVisible()
  await expect(row.getByText('Audio made.')).toHaveCount(0)
})
