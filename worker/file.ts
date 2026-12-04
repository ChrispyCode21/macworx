// A file from R2 for her iPad: passage pictures and spelling clips (SPEC §8). The caller has already checked the
// device key and that the file's name is one a row holds.
import { error } from './http'

/** The file under `key`, or 404 `not_found` when R2 has none. */
export async function sendFile({
  bucket,
  key,
  type,
  ifNoneMatch,
}: {
  bucket: R2Bucket
  key: string
  /** The content type for an object stored without one. */
  type: string
  /** The request's If-None-Match, so an unchanged file answers 304. */
  ifNoneMatch: string | null
}): Promise<Response> {
  // A value R2 can't use as a condition is no reason to fail: the file is simply sent whole.
  const object = await (ifNoneMatch
    ? bucket.get(key, { onlyIf: new Headers({ 'If-None-Match': ifNoneMatch }) }).catch(() => bucket.get(key))
    : bucket.get(key))
  if (!object) return error(404, 'not_found')
  // A replaced file keeps its name, so it is revalidated on each use rather than trusted for a year.
  const revalidate = {
    ETag: object.httpEtag,
    'Cache-Control': 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
  }
  // The conditional get found it unchanged: an object without a body.
  if (!('body' in object)) return new Response(null, { status: 304, headers: revalidate })
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? type,
      ...revalidate,
    },
  })
}
