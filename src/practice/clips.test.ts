import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadClips } from './clips'

/** A fake Web Audio: `log` records what happens; bytes of length 0 don't decode. */
function fakeAudio({ resume = () => Promise.resolve() } = {}) {
  const log: string[] = []
  class FakeContext {
    state = 'suspended'
    destination = {}
    decodeAudioData(bytes: ArrayBuffer) {
      return bytes.byteLength
        ? Promise.resolve({ length: bytes.byteLength })
        : Promise.reject(new Error('not audio'))
    }
    createBufferSource() {
      const source = {
        buffer: null as { length: number } | null,
        connect: () => {},
        start: () => log.push(`start ${source.buffer!.length}`),
        stop: () => log.push(`stop ${source.buffer!.length}`),
      }
      return source
    }
    resume() {
      log.push('resume')
      return resume()
    }
    close() {
      log.push('close')
      return Promise.resolve()
    }
  }
  vi.stubGlobal('AudioContext', FakeContext)
  return log
}

const settled = () => new Promise((resolve) => setTimeout(resolve))
const sizes: Record<string, number> = { a: 1, b: 2, broken: 0 }
const fetchClip = async (name: string) => {
  if (name === 'offline') throw new TypeError('Load failed')
  return name in sizes ? new ArrayBuffer(sizes[name]!) : null
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('spelling clips', () => {
  it('E36: plays a clip that has arrived, from the tap, and not the fallback', async () => {
    const log = fakeAudio()
    const clips = loadClips(['a', 'b'], fetchClip)
    await settled()
    const fallback = vi.fn()
    clips.play(0, fallback)
    expect(log).toEqual(['resume', 'start 1'])
    clips.play(1, fallback)
    expect(log.slice(2)).toEqual(['stop 1', 'resume', 'start 2'])
    clips.close()
    expect(log.slice(5)).toEqual(['stop 2', 'close'])
    expect(fallback).not.toHaveBeenCalled()
  })

  it('E36: falls back for no clip, one not here yet, and one that can’t be fetched or decoded', async () => {
    const log = fakeAudio()
    const clips = loadClips(['a', null, 'missing', 'offline', 'broken'], fetchClip)
    const fallback = vi.fn()
    clips.play(0, fallback)
    await settled()
    for (const index of [1, 2, 3, 4]) clips.play(index, fallback)
    expect(fallback).toHaveBeenCalledTimes(5)
    expect(log).toEqual([])
  })

  it('E36: falls back when the audio won’t start, unless she has stopped it meanwhile', async () => {
    fakeAudio({ resume: () => Promise.reject(new Error('not allowed')) })
    const clips = loadClips(['a'], fetchClip)
    await settled()
    const fallback = vi.fn()
    clips.play(0, fallback)
    await settled()
    expect(fallback).toHaveBeenCalledTimes(1)
    clips.play(0, fallback)
    clips.stop()
    await settled()
    expect(fallback).toHaveBeenCalledTimes(1)
  })

  it('E36: falls back without Web Audio', async () => {
    vi.stubGlobal('AudioContext', undefined)
    const clips = loadClips(['a'], fetchClip)
    await settled()
    const fallback = vi.fn()
    clips.play(0, fallback)
    expect(fallback).toHaveBeenCalledTimes(1)
    clips.close()
  })
})
