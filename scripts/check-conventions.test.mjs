// Proves the Safeguard, SampleLabel and LiveRegion rules fire (src/ui/) and the invisible and bidi
// character rule: drops probe files with offending lines into src/, worker/, e2e/ and scripts/, runs
// check-conventions on them, and removes them again.
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const probe = 'src/screens/parent/zz-safeguard-probe.tsx'
const SLOW = 30_000

describe('check-conventions: Safeguard, SampleLabel and LiveRegion', { timeout: SLOW }, () => {
  beforeAll(() => {
    writeFileSync(
      probe,
      [
        'export const a = <p className="safeguard safeguard-info" />',
        'export const b = <p className={`x ${y} safeguard-warn`} />',
        "export const c = <p className={cx('x', 'safeguard')} />",
        'export const d = <p className="my-safeguard x-safeguard-y" />',
        'export const e = <p role="alert" />',
        "export const f = <p role={'status'} />",
        'export const g = <div className="live-region" />',
        'export const h = <p role="status" /> // conventions-ignore: a deliberate exception',
        'export const i = <LiveRegion role="alert">{null}</LiveRegion>',
        'export const j = <div role="alertdialog" className="my-live-region" />',
        'export const k = <span className="parent-sample" />',
        'export const l = <span className={`x ${y} device-sample`} />',
        'export const m = <span className="my-parent-sample parent-sample-x" />',
        '',
      ].join('\n'),
    )
  })
  afterAll(() => rmSync(probe, { force: true }))

  it('rejects a hand-written .safeguard however the class is built, and not a lookalike', () => {
    const r = spawnSync('node scripts/check-conventions.mjs', { shell: true, encoding: 'utf8' })
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    expect(r.status, out).not.toBe(0)
    for (const line of [1, 2, 3])
      expect(out).toContain(`zz-safeguard-probe.tsx:${line}  Use <Safeguard> from src/ui/Safeguard`)
    expect(out).not.toContain('zz-safeguard-probe.tsx:4  Use <Safeguard>')
  })

  it('rejects a hand-written Sample label, under its old name too, and not a lookalike', () => {
    const r = spawnSync('node scripts/check-conventions.mjs', { shell: true, encoding: 'utf8' })
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    expect(r.status, out).not.toBe(0)
    for (const line of [11, 12])
      expect(out).toContain(`zz-safeguard-probe.tsx:${line}  Use <SampleLabel> from src/ui/SampleLabel`)
    expect(out).not.toContain('zz-safeguard-probe.tsx:13 ')
  })

  it('rejects a status or alert line outside <LiveRegion>, unless the line is ignored', () => {
    const r = spawnSync('node scripts/check-conventions.mjs', { shell: true, encoding: 'utf8' })
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    expect(r.status, out).not.toBe(0)
    for (const line of [5, 6])
      expect(out).toContain(`zz-safeguard-probe.tsx:${line}  Put a status or alert line inside <LiveRegion>`)
    expect(out).toContain('zz-safeguard-probe.tsx:7  Use <LiveRegion> from src/ui/LiveRegion')
    // The ignored line, LiveRegion's own role prop, an alertdialog and a lookalike class.
    for (const line of [8, 9, 10]) expect(out).not.toContain(`zz-safeguard-probe.tsx:${line} `)
  })
})

describe('check-conventions: IconButton', { timeout: SLOW }, () => {
  const iconProbe = 'src/screens/parent/zz-icon-button-probe.tsx'
  beforeAll(() => {
    writeFileSync(
      iconProbe,
      [
        'export const a = (',
        '  <Button',
        '    variant="bare"',
        '    onClick={() => go()}',
        '  >',
        '    <PencilIcon size={17} />',
        '  </Button>',
        ')',
        'export const b = <Button variant="bare"><PlusIcon /> {label}</Button>',
        'export const c = <Button variant="danger"><UnlinkIcon /></Button>',
        'export const d = <IconButton aria-label={label}><XIcon /></IconButton>',
        'export const e = <Button variant="bare"><Who /><ChevronsUpDownIcon /></Button>',
        '',
      ].join('\n'),
    )
  })
  afterAll(() => rmSync(iconProbe, { force: true }))

  it('rejects a bare <Button> around only an icon, and not one with more in it', () => {
    const r = spawnSync('node scripts/check-conventions.mjs', { shell: true, encoding: 'utf8' })
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    expect(r.status, out).not.toBe(0)
    expect(out).toContain('zz-icon-button-probe.tsx:2  Use <IconButton> from src/ui/IconButton')
    expect(out.match(/Use <IconButton>/g)).toHaveLength(1)
  })
})

describe('check-conventions: invisible and bidi characters', { timeout: SLOW }, () => {
  const srcProbe = 'src/zz-hidden-probe.ts'
  // In worker/test/, since worker/imports.test.ts reads every file directly in worker/.
  const workerProbe = 'worker/test/zz-hidden-probe.ts'
  const jsonProbe = 'scripts/zz-hidden-probe.json'
  const cssProbe = 'e2e/zz-hidden-probe.css'
  const bomProbe = 'scripts/zz-bom-probe.txt'
  const byteOrderMark = String.fromCodePoint(0xfeff)
  // Built from code points, so this file holds none of them.
  const characters = [0x200b, 0x202e, 0x2066, 0x00ad, 0x200c, 0x2060].map((c) => String.fromCodePoint(c))
  const [zeroWidth, override, isolate, softHyphen, nonJoiner, wordJoiner] = characters
  beforeAll(() => {
    writeFileSync(
      srcProbe,
      [
        `export const a = 'x${zeroWidth}y'`,
        `// x${override}y`,
        `export const c = 'x${isolate}y' // conventions-ignore: this rule has no opt-out`,
        "export const d = '\\u202E'",
        '',
      ].join('\n'),
    )
    writeFileSync(workerProbe, `export const a = 'x${softHyphen}y'\n`)
    writeFileSync(jsonProbe, `"x${nonJoiner}y"\n`)
    writeFileSync(cssProbe, `/* x${wordJoiner}y */\n`)
    writeFileSync(bomProbe, `${byteOrderMark}x\nx${byteOrderMark}y\n`)
  })
  afterAll(() => {
    rmSync(srcProbe, { force: true })
    rmSync(workerProbe, { force: true })
    rmSync(jsonProbe, { force: true })
    rmSync(cssProbe, { force: true })
    rmSync(bomProbe, { force: true })
  })

  it('rejects them in code, comments and ignored lines, but not written as escapes', () => {
    const r = spawnSync('node scripts/check-conventions.mjs', { shell: true, encoding: 'utf8' })
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    expect(r.status, out).not.toBe(0)
    for (const [place, code, column] of [
      [`${srcProbe}:1`, '200B', 20],
      [`${srcProbe}:2`, '202E', 5],
      [`${srcProbe}:3`, '2066', 20],
      [`${workerProbe}:1`, '00AD', 20],
      [`${jsonProbe}:1`, '200C', 3],
      [`${cssProbe}:1`, '2060', 5],
    ])
      expect(out).toContain(`${place}  Invisible or bidi character U+${code} at column ${column}:`)
    expect(out).not.toContain(`${srcProbe}:4 `)
    for (const character of characters) expect(out).not.toContain(character)
  })

  it('asks for a leading byte-order mark to be saved away, not escaped', () => {
    const r = spawnSync('node scripts/check-conventions.mjs', { shell: true, encoding: 'utf8' })
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    expect(r.status, out).not.toBe(0)
    expect(out).toContain(`${bomProbe}:1  File starts with a byte-order mark: save it as UTF-8 without BOM`)
    expect(out).not.toContain(`${bomProbe}:1  Invisible`)
    // Anywhere else it is a hidden character like the others.
    expect(out).toContain(`${bomProbe}:2  Invisible or bidi character U+FEFF at column 2:`)
  })
})
