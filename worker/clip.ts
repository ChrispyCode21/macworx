// A spelling word's clip for her iPad (SPEC §6.11, §8, E35). The caller has already checked the device key.
import { VOICE } from '../src/engine'
import { sendFile } from './file'
import { error } from './http'

/** A clip name without its prefix: a SHA-256 in hex, then `.mp3` (worker/audio.ts `clipName`). */
const NAME = /^[0-9a-f]{64}\.mp3$/

/**
 * The clip named `name`, or 404 `not_found` for a name no word holds, a clip missing from R2, or a Worker with no
 * bucket. The bucket is never listed.
 */
export async function getSpellingClip({
  db,
  bucket,
  name,
  ifNoneMatch = null,
}: {
  db: D1Database
  bucket: R2Bucket | undefined
  name: string
  ifNoneMatch?: string | null
}): Promise<Response> {
  if (!bucket || !NAME.test(name)) return error(404, 'not_found')
  const key = `${VOICE.audioPrefix}${name}`
  const known = await db.prepare('SELECT 1 AS ok FROM words WHERE audio = ?').bind(key).first()
  if (!known) return error(404, 'not_found')
  return sendFile({ bucket, key, type: 'audio/mpeg', ifNoneMatch })
}
