import { COPY } from '../copy'

/**
 * The visible "Sample" label of a value the app has no source for yet (SPEC §5.3, "Sample data";
 * docs/DESIGN.md §7). check-conventions fails on a hand-written `.parent-sample` element outside src/ui/.
 */
export function SampleLabel() {
  return <span className="parent-sample">{COPY.parentSample}</span>
}
