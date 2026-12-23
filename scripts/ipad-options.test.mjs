import { describe, expect, it } from 'vitest'
import { parseIpadArgs } from './ipad-options.mjs'

describe('parseIpadArgs', () => {
  it('opens landscape at 1180x820 by default', () => {
    expect(parseIpadArgs([])).toEqual({ width: 1180, height: 820, short: false })
  })
  it('--portrait opens at 820x1180', () => {
    expect(parseIpadArgs(['--portrait'])).toMatchObject({ width: 820, height: 1180 })
  })
  it('--size takes any size, as two words or with =', () => {
    expect(parseIpadArgs(['--size', '744x1133'])).toMatchObject({ width: 744, height: 1133 })
    expect(parseIpadArgs(['--size=1024x768'])).toMatchObject({ width: 1024, height: 768 })
  })
  it('--short asks for ordinary short content', () => {
    expect(parseIpadArgs(['--short']).short).toBe(true)
  })
  it('rejects a bad size and unknown options', () => {
    expect(() => parseIpadArgs(['--size', 'big'])).toThrow(/--size/)
    expect(() => parseIpadArgs(['--size'])).toThrow(/--size/)
    expect(() => parseIpadArgs(['--wide'])).toThrow(/Unknown option/)
  })
})
