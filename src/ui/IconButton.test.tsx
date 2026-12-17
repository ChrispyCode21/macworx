import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { IconButton } from './IconButton'

it('renders a labelled icon button and passes its props on', () => {
  const html = renderToStaticMarkup(
    <IconButton aria-label="Edit Night Sky" disabled data-pencil={2}>
      <svg />
    </IconButton>,
  )
  expect(html).toContain('class="button button-icon"')
  expect(html).toContain('type="button"')
  expect(html).toContain('aria-label="Edit Night Sky"')
  expect(html).toContain('disabled=""')
  expect(html).toContain('data-pencil="2"')
  expect(html).toContain('<svg></svg>')
})
