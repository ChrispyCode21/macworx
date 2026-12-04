// An assignment's spoken clips (SPEC §5.7 step 2, E36), played through Web Audio: the bytes are fetched and decoded
// here, so no media element loads a URL and the Content-Security-Policy needs no `media-src`.

export interface Clips {
  /**
   * Plays the clip of the word at `index`. `fallback` is called instead when there is none ready, or when it can't be
   * played. Call it straight from a tap: iOS starts audio only from one.
   */
  play(index: number, fallback: () => void): void
  /** Stops a clip that is playing. */
  stop(): void
  /** Stops, and lets the audio go. */
  close(): void
}

function newContext(): AudioContext | null {
  try {
    return typeof AudioContext === 'undefined' ? null : new AudioContext()
  } catch {
    return null
  }
}

/** Starts fetching the clips, one per word in order (null for a word without one). Nothing waits for them. */
export function loadClips(
  names: readonly (string | null)[],
  fetchClip: (name: string) => Promise<ArrayBuffer | null>,
): Clips {
  const context = names.some((name) => name !== null) ? newContext() : null
  const ready: AudioBuffer[] = []
  let playing: AudioBufferSourceNode | null = null

  const load = async (name: string, index: number) => {
    const bytes = await fetchClip(name)
    if (bytes) ready[index] = await context!.decodeAudioData(bytes)
  }
  if (context)
    names.forEach((name, index) => {
      // A clip that can't be fetched or decoded is simply never ready.
      if (name !== null) load(name, index).catch(() => {})
    })

  const stop = () => {
    playing?.stop()
    playing = null
  }

  return {
    play(index, fallback) {
      stop()
      const buffer = ready[index]
      if (!context || !buffer) return fallback()
      try {
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(context.destination)
        // Both inside the tap. A context made outside one starts suspended, and iOS may interrupt it later.
        const resumed = context.state === 'running' ? null : context.resume()
        source.start()
        playing = source
        resumed?.catch(() => {
          // Not if she has moved on or tapped again meanwhile.
          if (playing !== source) return
          stop()
          fallback()
        })
      } catch {
        fallback()
      }
    },
    stop,
    close() {
      stop()
      context?.close().catch(() => {})
    },
  }
}
