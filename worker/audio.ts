// A spelling word's spoken clip: made with Workers AI, kept in R2 under `words/` (SPEC §6.11, §8, E28-E34).
// Only a parent route reaches it, behind Access like every /api/parent/* path.
import { speechText, VOICE } from '../src/engine'
import { sha256Hex } from './auth'
import { error, json } from './http'
import type { ParentRequest } from './parent-request'

/**
 * The clip's R2 key: the SHA-256 (hex) of the stored word, the stored sentence and the voice, never of the speech
 * text. The parts are joined with newlines. The word and the voice can't contain one, which keeps the split
 * unambiguous even though the sentence can.
 */
export async function clipName(
  word: string,
  sentence: string,
  voice: { model: string; speaker: string } = VOICE,
): Promise<string> {
  const hex = await sha256Hex(`${word}\n${sentence}\n${voice.model}:${voice.speaker}`)
  return `${VOICE.audioPrefix}${hex}.mp3`
}

/**
 * The audio bytes of what the voice answered. The binding's type says a string, but a stream, bytes or a `Response`
 * are accepted too, so a different shape at runtime isn't an error. A string is base64. A `Response` that is not ok
 * throws: its body is an error, not audio.
 */
export async function bytesOf(output: unknown): Promise<Uint8Array> {
  if (output instanceof Uint8Array) return output
  if (output instanceof ArrayBuffer) return new Uint8Array(output)
  if (output instanceof ReadableStream) return new Uint8Array(await new Response(output).arrayBuffer())
  if (output instanceof Response) {
    if (!output.ok) throw new Error(`the voice answered ${output.status}`)
    return new Uint8Array(await output.arrayBuffer())
  }
  if (typeof output === 'string') return Uint8Array.from(atob(output), (char) => char.charCodeAt(0))
  return new Uint8Array(0)
}

/** Whether the bytes start as an MP3 file does: an `ID3` tag, or a frame sync (eleven set bits). */
function isMp3(bytes: Uint8Array): boolean {
  const [first, second = 0, third] = bytes
  if (first === 0x49 && second === 0x44 && third === 0x33) return true
  return first === 0xff && (second & 0xe0) === 0xe0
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

  let output: unknown
  let bytes: Uint8Array
  try {
    output = await (ai as unknown as Speaker).run(VOICE.model, {
      text: speechText(row.word, row.sentence),
      speaker: VOICE.speaker,
      encoding: 'mp3',
    })
    bytes = await bytesOf(output)
  } catch (e) {
    console.error(e)
    return error(502, 'speech_failed')
  }
  // Anything that isn't MP3 is "no audio" (SPEC E33). The log names the answer's shape, never its content.
  if (!isMp3(bytes)) {
    const shape = (output as object | null | undefined)?.constructor?.name ?? typeof output
    console.error(`the voice answered with no MP3 audio: ${shape}, ${bytes.length} bytes`)
    return error(502, 'speech_failed')
  }

  const name = await clipName(row.word, row.sentence)
  await bucket.put(name, bytes, { httpMetadata: { contentType: 'audio/mpeg' } })
  // The name is kept only if the word and sentence are still the ones the clip was made from (a parent may have
  // edited or deleted the word meanwhile).
  const saved = await db
    .prepare('UPDATE words SET audio = ? WHERE id = ? AND word = ? AND sentence = ?')
    .bind(name, id, row.word, row.sentence)
    .run()
  if (saved.meta.changes === 0) {
    await removeFile(db, bucket, name)
    const still = await db.prepare('SELECT 1 AS ok FROM words WHERE id = ?').bind(id).first()
    return still ? error(409, 'busy') : error(404, 'unknown_word')
  }
  if (row.audio && row.audio !== name) await removeFile(db, bucket, row.audio)
  return json(200, { audio: name })
}

/**
 * Deletes a clip's file, unless a word row holds its name: names come from the word, sentence and voice, not the row,
 * so a word added again or a sentence put back can share the name of a removal still on its way. This narrows that
 * race but doesn't close it: a row can take the name between the look and the delete. A failure leaves a file nobody
 * can reach, which is not the parent's problem: it is logged.
 */
export async function removeFile(db: D1Database, bucket: R2Bucket, name: string): Promise<void> {
  try {
    if (await db.prepare('SELECT 1 FROM words WHERE audio = ?').bind(name).first()) return
    await bucket.delete(name)
  } catch (e) {
    console.error(e)
  }
}
