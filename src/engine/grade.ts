// The grade of one assignment (SPEC §6.6).
import { GRADES, type Grade } from './config'

export function grade(correct: number, size: number): Grade {
  const valid =
    Number.isInteger(correct) && Number.isInteger(size) && size >= 1 && correct >= 0 && correct <= size
  if (!valid) throw new RangeError(`Invalid result: ${correct} of ${size}`)
  // Whole-number comparison, so exactly 90% is Great: 18 × 100 >= 90 × 20.
  const match = GRADES.find((g) => correct * 100 >= g.minPercent * size)
  return (match ?? GRADES[GRADES.length - 1]).label
}
