import type { ComponentProps } from 'react'
import { Button } from './Button'

interface Props extends Omit<ComponentProps<typeof Button>, 'variant' | 'aria-label'> {
  /** What the button does, for a screen reader: the icon alone doesn't say it. */
  'aria-label': string
}

/**
 * The parent portal's small square button that is only an icon, such as a row's pencil or [x]
 * (docs/DESIGN.md §7). The icon sits in the middle and the styles set its size. check-conventions fails on a
 * bare <Button> that holds only an icon outside src/ui/.
 */
export function IconButton(props: Props) {
  return <Button variant="icon" {...props} />
}
