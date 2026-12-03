// A spelling word's clip: made with Workers AI, kept in R2 (SPEC §6.11, §8, E28-E34). The AI and the bucket are fakes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VOICE } from '../src/engine'
import { clearAccessKeys } from './access'
import { bytesOf, clipName } from './audio'
import { accessToken } from './test/access-keys'
import { createTestDb } from './test/db'

let t: Awaited<ReturnType<typeof createTestDb>>
let token: string
let files: Map<string, { bytes: Uint8Array; contentType: string | undefined }>
let calls: { model: string; input: any }[]
let speak: () => Promise<unknown>
const MP3 = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0])

beforeEach(async () => {
  clearAccessKeys()
  t = await createTestDb()
  token = await accessToken()
  files = new Map()
  calls = []
  speak = async () => MP3
  t.env.PASSAGE_IMAGES = {
    async put(key: string, value: Uint8Array, options?: R2PutOptions) {
      files.set(key, { bytes: value, contentType: (options?.httpMetadata as R2HTTPMetadata)?.contentType })
    },
    async delete(key: string) {
      files.delete(key)
    },
  } as unknown as R2Bucket
  t.env.AI = {
    async run(model: string, input: unknown) {
      calls.push({ model, input })
      return speak()
    },
  } as unknown as Ai
})
afterEach(async () => {
  await t.dispose()
})

const addWord = async (word: string, sentence = '') =>
  (await t.db
    .prepare("INSERT INTO words (word, key, sentence, created_at) VALUES (?, ?, ?, 'now') RETURNING id")
    .bind(word, word.toLowerCase(), sentence)
    .first<{ id: number }>())!.id
const audioOf = async (id: number) =>
  (await t.db.prepare('SELECT audio FROM words WHERE id = ?').bind(id).first<{ audio: string | null }>())!
    .audio
const makeClip = (id: number, signed = true) =>
  t.call('POST', `/api/parent/words/${id}/audio`, { key: null, ...(signed ? { accessToken: token } : {}) })

describe('clipName', () => {
  it('E28: is the same whatever the speech text, and changes with the word, the sentence and the voice', async () => {
    const base = await clipName('because', 'It is fun.')
    expect(base).toMatch(/^words\/[0-9a-f]{64}\.mp3$/)
    expect(await clipName('because', 'It is fun.')).toBe(base)
    // "because" and "Because" are spoken as the same text, but are two stored words.
    expect(await clipName('Because', 'It is fun.')).not.toBe(base)
    expect(await clipName('because', 'It is fun')).not.toBe(base)
    // The split between the parts can't be moved: word "a", sentence "b" is not word "a\nb"-style input.
    expect(await clipName('ab', '')).not.toBe(await clipName('a', 'b'))
    // The voice is part of the name: another speaker, or another model, is another file.
    expect(await clipName('because', 'It is fun.', { ...VOICE, speaker: 'other' })).not.toBe(base)
    expect(await clipName('because', 'It is fun.', { ...VOICE, model: 'other' })).not.toBe(base)
  })
})

describe('bytesOf', () => {
  it('accepts bytes, a buffer, a stream, a Response and base64, and nothing else', async () => {
    expect([...(await bytesOf(MP3))]).toEqual([...MP3])
    expect([...(await bytesOf(MP3.buffer))]).toEqual([...MP3])
    expect([...(await bytesOf(new Response(MP3).body))]).toEqual([...MP3])
    expect([...(await bytesOf(new Response(MP3)))]).toEqual([...MP3])
    expect([...(await bytesOf(btoa(String.fromCharCode(...MP3))))]).toEqual([...MP3])
    expect((await bytesOf(undefined)).length).toBe(0)
    await expect(bytesOf(new Response(MP3, { status: 500 }))).rejects.toThrow('500')
  })
})

describe('POST /api/parent/words/:id/audio', () => {
  it('E29: makes the clip from the speech text and the one voice, and stores it under its name', async () => {
    const id = await addWord('because', "Because it's fun")
    const { status, body } = await makeClip(id)
    const name = await clipName('because', "Because it's fun")
    expect([status, body]).toEqual([200, { audio: name }])
    expect(calls).toEqual([
      {
        model: '@cf/deepgram/aura-2-en',
        input: { text: "Because. Because it's fun.", speaker: 'thalia', encoding: 'mp3' },
      },
    ])
    expect(await audioOf(id)).toBe(name)
    expect(files.get(name)?.contentType).toBe('audio/mpeg')
    expect([...files.get(name)!.bytes]).toEqual([...MP3])
  })

  it('stores a clip for a word with no sentence, and making it again replaces the same file', async () => {
    const id = await addWord('friend')
    const first = (await makeClip(id)).body.audio
    expect(calls[0]!.input.text).toBe('Friend.')
    expect((await makeClip(id)).body.audio).toBe(first)
    expect(calls).toHaveLength(2)
    expect([...files.keys()]).toEqual([first])
  })

  it('accepts MP3 that starts with a frame sync rather than an ID3 tag', async () => {
    const id = await addWord('friend')
    speak = async () => new Uint8Array([0xff, 0xf3, 0x64, 0xc4])
    expect((await makeClip(id)).status).toBe(200)
  })

  it('accepts the voice answering with a stream, a Response or base64', async () => {
    const id = await addWord('friend')
    for (const answer of [new Response(MP3).body, new Response(MP3), btoa(String.fromCharCode(...MP3))]) {
      speak = async () => answer
      const { status, body } = await makeClip(id)
      expect(status).toBe(200)
      expect([...files.get(body.audio)!.bytes]).toEqual([...MP3])
    }
  })

  it('E32: without an Access token it is 401 and the voice is never called', async () => {
    const id = await addWord('friend')
    expect((await makeClip(id, false)).status).toBe(401)
    expect(calls).toEqual([])
    expect(files.size).toBe(0)
    expect(await audioOf(id)).toBeNull()
  })

  it('E33: a failing voice, or one with no audio, is 502 speech_failed and nothing is stored', async () => {
    const id = await addWord('friend')
    for (const answer of [
      async () => {
        throw new Error('model down')
      },
      async () => new Uint8Array(0),
      async () => undefined,
      // Something came back, but it is not MP3 audio: a JSON body, a text answer, an error answer.
      async () => new TextEncoder().encode('{"error":"model down"}'),
      async () => new Response('model down'),
      async () => new Response(MP3, { status: 500 }),
    ]) {
      speak = answer
      const { status, body } = await makeClip(id)
      expect([status, body]).toEqual([502, { error: 'speech_failed' }])
      expect(files.size).toBe(0)
      expect(await audioOf(id)).toBeNull()
    }
  })

  it('E34: a sentence changed while the clip is being made is 409 busy, the new file is removed and no name is kept', async () => {
    const id = await addWord('friend', 'A good friend.')
    speak = async () => {
      await t.db.prepare("UPDATE words SET sentence = 'Another.' WHERE id = ?").bind(id).run()
      return MP3
    }
    const { status, body } = await makeClip(id)
    expect([status, body]).toEqual([409, { error: 'busy' }])
    expect(files.size).toBe(0)
    expect(await audioOf(id)).toBeNull()
  })

  it('E34: a word deleted while the clip is being made is 404 unknown_word and the new file is removed', async () => {
    const id = await addWord('friend')
    speak = async () => {
      await t.db.prepare('DELETE FROM words WHERE id = ?').bind(id).run()
      return MP3
    }
    const { status, body } = await makeClip(id)
    expect([status, body]).toEqual([404, { error: 'unknown_word' }])
    expect(files.size).toBe(0)
  })

  it('is 404 unknown_word for a word that is not there, before the voice is asked', async () => {
    const { status, body } = await makeClip(99)
    expect([status, body]).toEqual([404, { error: 'unknown_word' }])
    expect(calls).toEqual([])
  })

  it('is 503 no_audio when the Worker has no voice, or no file store, and asks nobody', async () => {
    const id = await addWord('friend')
    const ai = t.env.AI
    delete t.env.AI
    expect([(await makeClip(id)).status, (await makeClip(id)).body]).toEqual([503, { error: 'no_audio' }])
    t.env.AI = ai
    delete t.env.PASSAGE_IMAGES
    expect((await makeClip(id)).body).toEqual({ error: 'no_audio' })
    expect(calls).toEqual([])
  })
})
