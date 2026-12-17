import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { COPY } from '../../copy'
import { AudioLine } from './AudioLine'

describe('AudioLine', () => {
  it('starts as an empty status region when late, so its line arrives as a change', () => {
    expect(renderToStaticMarkup(<AudioLine state={{ status: 'checking' }} late />)).toBe(
      '<div class="live-region" role="status"></div>',
    )
    expect(renderToStaticMarkup(<AudioLine state={{ status: 'checking' }} />)).toContain(COPY.audioChecking)
  })
})
