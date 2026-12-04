// GET /api/spelling/audio/:name (SPEC §8, E35). The bucket is a fake: no real R2 in tests.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clearAccessKeys } from './access'
import { handle } from './index'
import { createTestDb, DEVICE_KEY } from './test/db'

let t: Awaited<ReturnType<typeof createTestDb>>
let gets: string[]
const BYTES = new Uint8Array([0x49, 0x44, 0x33, 4])
const HASH = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)

/** Holds the keys in `files`. */
const fakeBucket = (...files: string[]) =>
  ({
    async get(key: string, options?: { onlyIf?: Headers }) {
      gets.push(key)
      if (!files.includes(key)) return null
      const base = { httpEtag: '"e"', httpMetadata: { contentType: 'audio/mpeg' } }
      if (options?.onlyIf?.get('If-None-Match') === '"e"') return base
      return { ...base, body: new Blob([BYTES]).stream() }
    },
  }) as unknown as R2Bucket

beforeEach(async () => {
  clearAccessKeys()
  t = await createTestDb()
  gets = []
  await t.db
    .prepare('INSERT INTO words (id, word, key, created_at, audio) VALUES (1, ?, ?, ?, ?)')
    .bind('friend', 'friend', 'x', `words/${HASH}.mp3`)
    .run()
})
afterEach(async () => {
  await t.dispose()
})

function get(
  name: string,
  bucket: R2Bucket | undefined,
  { key = DEVICE_KEY, ifNoneMatch }: { key?: string | null; ifNoneMatch?: string } = {},
) {
  const headers: Record<string, string> = {}
  if (key) headers.Authorization = `Bearer ${key}`
  if (ifNoneMatch) headers['If-None-Match'] = ifNoneMatch
  return handle(
    new Request(`https://macworx.test/api/spelling/audio/${name}`, { headers }),
    { ...t.env, PASSAGE_IMAGES: bucket },
    new Date('2026-10-17T12:00:00Z'),
    t.certs.fetchCerts,
  )
}

describe('GET /api/spelling/audio/:name', () => {
  it("E35: sends a word's clip as audio/mpeg to a device key, and 304 when it is unchanged", async () => {
    const bucket = fakeBucket(`words/${HASH}.mp3`)
    const res = await get(`${HASH}.mp3`, bucket)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('audio/mpeg')
    expect(res.headers.get('Cache-Control')).toBe('private, no-cache')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BYTES)
    expect((await get(`${HASH}.mp3`, bucket, { ifNoneMatch: '"e"' })).status).toBe(304)
  })

  it('E35: refuses a request with no key or a wrong one (401), and reads nothing', async () => {
    for (const key of [null, 'not-a-device-key']) {
      const res = await get(`${HASH}.mp3`, fakeBucket(`words/${HASH}.mp3`), { key })
      expect(res.status).toBe(401)
    }
    expect(gets).toEqual([])
  })

  it('E35: answers 404 for a name no word holds, and never reads the bucket for it', async () => {
    const bucket = fakeBucket(`words/${OTHER}.mp3`, '3.webp')
    for (const name of [`${OTHER}.mp3`, HASH, `words%2F${HASH}.mp3`, '..%2F3.webp', '3.webp', '']) {
      const res = await get(name, bucket)
      expect(res.status, name).toBe(404)
      expect(await res.json()).toEqual({ error: 'not_found' })
    }
    expect(gets).toEqual([])
  })

  it('E35: answers 404 for a clip missing from R2, and with no bucket', async () => {
    expect((await get(`${HASH}.mp3`, fakeBucket())).status).toBe(404)
    expect((await get(`${HASH}.mp3`, undefined)).status).toBe(404)
  })
})
