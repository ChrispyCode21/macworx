// ARCHITECTURE.md's engine file table has one row for every source file in src/engine/ (#307).
import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it("lists every engine file in ARCHITECTURE.md's table", () => {
  const section = readFileSync('ARCHITECTURE.md', 'utf8').split('## Question engine')[1].split('\n## ')[0]
  const listed = [...section.matchAll(/^\| `([^`]+\.ts)` \|/gm)].map((m) => m[1])
  // engine-purity.test.mjs puts zz- probe files in the folder while it runs.
  const files = readdirSync('src/engine').filter(
    (f) => /\.tsx?$/.test(f) && !f.includes('.test.') && !f.startsWith('zz-'),
  )
  expect(listed.sort()).toEqual(files.sort())
})
