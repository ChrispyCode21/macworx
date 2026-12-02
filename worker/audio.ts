// A spelling word's spoken clip: made with Workers AI, kept in R2 under `words/` (SPEC §6.11, §8, E28-E34).
// Only a parent route reaches it, behind Access like every /api/parent/* path.
import { speechText, VOICE } from '../src/engine'
import { error, json } from './http'
import type { ParentRequest } from './parent-request'

/**
 * The clip's R2 key: the SHA-256 (hex) of the stored word, the stored sentence and the voice, never of the speech
 * text. The parts are joined with a newline, which none of them can contain, so the split is unambiguous.
 */
export async function clipName(word: string, sentence: string): Promise<string> {
  const input = new TextEncoder().encode(`${word}\n${sentence}\n${VOICE.model}:${VOICE.speaker}`)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', input))
  const hex = [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${VOICE.audioPrefix}${hex}.mp3`
}

/**
 * The audio bytes of what the voice answered. The binding's type says a string, but a stream, bytes or a `Response`
 * are accepted too, so a different shape at runtime isn't an error. A string is base64.
 */
export async function bytesOf(output: unknown): Promise<Uint8Array> {
  if (output instanceof Uint8Array) return output
  if (output instanceof ArrayBuffer) return new Uint8Array(output)
  if (output instanceof ReadableStream) return new Uint8Array(await new Response(output).arrayBuffer())
  if (output instanceof Response) return new Uint8Array(await output.arrayBuffer())
  if (typeof output === 'string') return Uint8Array.from(atob(output), (char) => char.charCodeAt(0))
  return new Uint8Array(0)
}

interface Speaker {
  run(model: string, input: unknown): Promise<unknown>
}

interface AudioRow {
  word: string
  sentence: string
  audio: string | null
}

/** POST /api/parent/words/:id/audio: makes the word's clip from its stored word and sentence. */
export async function postWordAudio({ db, params, bucket, ai }: ParentRequest): Promise<Response> {
  const id = Number(params.id)
  const row = await db
    .prepare('SELECT word, sentence, audio FROM words WHERE id = ?')
    .bind(id)
    .first<AudioRow>()
  if (!row) return error(404, 'unknown_word')
  if (!ai || !bucket) return error(503, 'no_audio')

  let bytes: Uint8Array
  try {
    const output = await (ai as unknown as Speaker).run(VOICE.model, {
      text: speechText(row.word, row.sentence),
      speaker: VOICE.speaker,
      encoding: 'mp3',
    })
    bytes = await bytesOf(output)
  } catch (e) {
    console.error(e)
    return error(502, 'speech_failed')
  }
  if (bytes.length === 0) return error(502, 'speech_failed')

  const name = await clipName(row.word, row.sentence)
  await bucket.put(name, bytes, { httpMetadata: { contentType: 'audio/mpeg' } })
  // The name is kept only if the word and sentence are still the ones the clip was made from (a parent may have
  // edited or deleted the word meanwhile).
  const saved = await db
    .prepare('UPDATE words SET audio = ? WHERE id = ? AND word = ? AND sentence = ?')
    .bind(name, id, row.word, row.sentence)
    .run()
  if (saved.meta.changes === 0) {
    await removeFile(bucket, name)
    const still = await db.prepare('SELECT 1 AS ok FROM words WHERE id = ?').bind(id).first()
    return still ? error(409, 'busy') : error(404, 'unknown_word')
  }
  if (row.audio && row.audio !== name) await removeFile(bucket, row.audio)
  return json(200, { audio: name })
}

/** Deletes a clip's file. A failure leaves a file nobody can reach, which is not the parent's problem: it is logged. */
export async function removeFile(bucket: R2Bucket, name: string): Promise<void> {
  try {
    await bucket.delete(name)
  } catch (e) {
    console.error(e)
  }
}
