// Proves the Safeguard, SampleLabel and LiveRegion rules fire (src/ui/): drops a file with hand-written
// elements into src/screens/parent/, runs check-conventions on it, and removes it again.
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
