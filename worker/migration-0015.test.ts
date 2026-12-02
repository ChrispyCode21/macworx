// The upgrade from a 0014 database to 0015: `words.audio` (SPEC §6.11).
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migrationStatements } from './test/db'

let mf: Miniflare
let db: D1Database
const upTo14 = () => migrationStatements('0014_id_floor.sql').length
const upgrade = async () => {
  for (const sql of migrationStatements().slice(upTo14())) await db.prepare(sql).run()
}
const run = (sql: string) => db.prepare(sql).run()

beforeEach(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default { fetch() { return new Response("") } }',
      d1Databases: ['DB'],
    }),
  )
  db = (await mf.getD1Database('DB')) as unknown as D1Database
  for (const sql of migrationStatements('0014_id_floor.sql')) await db.prepare(sql).run()
})
afterEach(async () => {
  await mf.dispose()
})

describe('migration 0015', () => {
  it('keeps every word and gives each no clip', async () => {
    await run(
      "INSERT INTO words (word, key, sentence, created_at) VALUES ('Friend', 'friend', 'A friend.', 'now')",
    )
    await run("INSERT INTO words (word, key, created_at) VALUES ('because', 'because', 'now')")
    await upgrade()
    const rows = await db.prepare('SELECT word, sentence, audio FROM words ORDER BY id').all<any>()
    expect(rows.results).toEqual([
      { word: 'Friend', sentence: 'A friend.', audio: null },
      { word: 'because', sentence: '', audio: null },
    ])
  })

  it('leaves the table strict and its unique key in force, and takes a clip name as text only', async () => {
    await upgrade()
    await run("INSERT INTO words (word, key, audio, created_at) VALUES ('a', 'a', 'words/x.mp3', 'now')")
    await expect(run("INSERT INTO words (word, key, created_at) VALUES ('A', 'a', 'now')")).rejects.toThrow()
    await expect(
      run("INSERT INTO words (word, key, audio, created_at) VALUES ('b', 'b', x'00', 'now')"),
    ).rejects.toThrow()
  })
})
