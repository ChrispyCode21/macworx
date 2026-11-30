import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SampleLabel } from './SampleLabel'

describe('SampleLabel', () => {
  it('is a span with its class and the word Sample', () => {
    expect(renderToStaticMarkup(<SampleLabel />)).toBe('<span class="parent-sample">Sample</span>')
  })
})
