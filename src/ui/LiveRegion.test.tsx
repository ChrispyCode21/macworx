import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LiveRegion } from './LiveRegion'

describe('LiveRegion', () => {
  it('stays in the page, with nothing at all inside, while there is no message', () => {
    for (const nothing of [null, false]) {
      expect(renderToStaticMarkup(<LiveRegion role="alert">{nothing}</LiveRegion>)).toBe(
        '<div class="live-region" role="alert"></div>',
      )
    }
  })

  it('holds the message inside the region', () => {
    expect(
      renderToStaticMarkup(
        <LiveRegion role="status">
          <p>Saved</p>
        </LiveRegion>,
      ),
    ).toBe('<div class="live-region" role="status"><p>Saved</p></div>')
  })
})
