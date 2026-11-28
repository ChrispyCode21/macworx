import { describe, expect, it, vi } from 'vitest'
import type { ParentResult } from '../../parent/api'
import { checkAdjust } from '../../parent/adjust'
import type { AdjustCheck } from '../../parent/adjust'
import { submitAdjust, visibleStep } from './useAdjust'

describe('visibleStep', () => {
  const removal = (balance: number): AdjustCheck =>
    checkAdjust({ amountText: '30', note: 'x', removing: true, balance })

  it('holds Review only while the change can still be made', () => {
    expect(visibleStep('review', removal(40))).toBe('review')
    // A sync lowered her balance under the removal.
    expect(visibleStep('review', removal(20))).toBe('form')
    expect(visibleStep('review', null)).toBe('form')
    expect(visibleStep('form', removal(40))).toBe('form')
  })
})

const fail = (error: string, status = 400): ParentResult<never> => ({ ok: false, status, error })

describe('submitAdjust', () => {
  it('posts the signed amount and the note once, and reports the new balance', async () => {
    const adjustBalance = vi.fn().mockResolvedValue({ ok: true, body: { balance: 25 } })
    const out = await submitAdjust(-15, 'Counted twice', { current: true }, { adjustBalance })
    expect(adjustBalance).toHaveBeenCalledExactlyOnceWith(-15, 'Counted twice')
    expect(out).toEqual({ kind: 'saved', balance: 25 })
  })

  it('takes her balance from the overdraw reply', async () => {
    const refusal = { ...fail('overdraw', 409), body: { error: 'overdraw', balance: 30 } }
    const adjustBalance = vi.fn().mockResolvedValue(refusal)
    const out = await submitAdjust(-41, 'x', { current: true }, { adjustBalance })
    expect(out).toEqual({ kind: 'overdraw', balance: 30 })
  })

  it('treats an overdraw reply without a balance as a plain error', async () => {
    const adjustBalance = vi.fn().mockResolvedValue(fail('overdraw', 409))
    const out = await submitAdjust(-41, 'x', { current: true }, { adjustBalance })
    expect(out).toMatchObject({ kind: 'error', result: { error: 'overdraw' } })
  })

  it('passes other errors on, such as busy', async () => {
    const adjustBalance = vi.fn().mockResolvedValue(fail('busy', 503))
    const out = await submitAdjust(5, 'x', { current: true }, { adjustBalance })
    expect(out).toMatchObject({ kind: 'error', result: { error: 'busy' } })
  })

  it('says nothing when the page was replaced while the call ran', async () => {
    const live = { current: true }
    const adjustBalance = vi.fn().mockImplementation(async () => {
      live.current = false
      return { ok: true, body: { balance: 60 } }
    })
    const out = await submitAdjust(20, 'x', live, { adjustBalance })
    expect(out).toEqual({ kind: 'stale' })
  })
})
