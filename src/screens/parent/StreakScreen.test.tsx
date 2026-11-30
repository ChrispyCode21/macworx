import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Summary } from '../../parent/api'
import { CheckIcon } from '../../parent/icons'
import { StreakScreen } from './StreakScreen'
import type { StreakFormState } from './useStreakForm'

const summary: Summary = {
  balance: 40,
  streak: 3,
  lastDay: '2026-10-16',
  completed: 5,
  earnedToday: 0,
  completedToday: 0,
}
const noop = () => {}

const form = (over: Partial<StreakFormState> = {}): StreakFormState => ({
  streakText: '7',
  dayText: '2026-10-16',
  step: 'edit',
  saving: false,
  saved: false,
  problem: null,
  setStreakText: noop,
  setDayText: noop,
  review: noop,
  back: noop,
  confirm: async () => {},
  ...over,
})

const render = (
  over: Partial<StreakFormState> = {},
  s: Summary | null = summary,
  days: string[] | null = [],
) =>
  renderToStaticMarkup(
    <StreakScreen summary={s} days={days} problem={false} today="2026-10-17" form={form(over)} pending="…" />,
  )

describe('StreakScreen', () => {
  it('shows her streak, its range and the sample personal best', () => {
    const html = render()
    expect(html).toContain('Current streak</h2>')
    expect(html).toContain('3</span><span class="parent-hero-unit">days')
    expect(html).toContain('<p class="parent-hero-line">Oct 14–16</p>')
    expect(html).toContain('Personal best: 14 days')
    expect(html).toMatch(/Personal best: 14 days <span[^>]*>Sample<\/span>/)
  })

  it('says day for one, and shows no range line at streak 0', () => {
    expect(render({}, { ...summary, streak: 1 })).toContain('1</span><span class="parent-hero-unit">day<')
    const none = render({}, { ...summary, streak: 0, lastDay: null })
    expect(none).toContain('0</span><span class="parent-hero-unit">days')
    expect(none).not.toContain('parent-hero-line')
  })

  it('keeps the label, and no unit, while the streak has not arrived', () => {
    const html = render({}, null)
    expect(html).toContain('Current streak</h2>')
    expect(html).toContain('<span class="parent-hero-number">…</span></p>')
    expect(html).not.toContain('parent-hero-unit')
    expect(html).not.toContain('parent-hero-line')
  })

  it('shows Today ✓ only when the last counted day is today', () => {
    expect(render()).not.toContain('Today ✓')
    expect(render({}, { ...summary, lastDay: '2026-10-17' })).toContain('Today ✓')
  })

  it('draws seven tiles, October as the month, and a check on counted days', () => {
    const html = render({}, summary, ['2026-10-15', '2026-10-16'])
    expect(html.match(/streak-tile /g)).toHaveLength(7)
    expect(html).toContain('October')
    expect(html.match(/streak-tile-counted/g)).toHaveLength(2)
    expect(html.match(/<span class="visually-hidden">counted<\/span>/g)).toHaveLength(2)
  })

  it('says loading, not tiles, until the days arrive', () => {
    const html = render({}, summary, null)
    expect(html).toContain('Loading…')
    expect(html).not.toContain('streak-tile')
  })

  it('shows the preview and the Review button while editing', () => {
    const html = render()
    expect(html).toContain('Preview: Oct 10–16 · 3 → 7 days')
    expect(html).toContain('Review streak correction')
    expect(html).not.toContain('parent-review')
    expect(html).toContain('Corrected streak length')
  })

  it('in Review states the old and new values, locks the boxes and offers Confirm and Back', () => {
    const html = render({ step: 'review' })
    expect(html).toContain('Streak 3 → 7 days')
    expect(html).toContain('Last counted day Oct 16 → Oct 16')
    expect(html).toMatch(/parent-review.*>Confirm<\/button>.*>Back<\/button>/)
    expect(html).not.toContain('Review streak correction')
    const inputs = html.match(/<input\b[^>]*>/g) ?? []
    expect(inputs).toHaveLength(2)
    for (const tag of inputs) expect(tag).toContain('disabled')
  })

  it('keeps both announcement regions on the page, empty, before there is anything to say', () => {
    const html = render()
    expect(html).toContain('<div class="live-region" role="status"></div>')
    expect(html).toContain('<div class="live-region" role="alert"></div>')
  })

  it('shows the saved notice and a problem as announcements', () => {
    // The text sits inside the matching region, not merely somewhere after it.
    const inside = (role: string, text: string) =>
      new RegExp(`role="${role}"><p[^>]*><svg.*?</svg><span>${text}</span></p></div>`)
    expect(render({ saved: true })).toMatch(inside('status', 'Streak saved\\.'))
    // The saved notice keeps the check icon (docs/DESIGN.md §7), not the shield-check of a plain notice.
    expect(render({ saved: true })).toContain(renderToStaticMarkup(<CheckIcon size={17} />))
    expect(render({ problem: 'That didn’t save.' })).toMatch(inside('alert', 'That didn’t save\\.'))
  })

  it('disables the boxes and Review until her numbers arrive', () => {
    const html = render({ streakText: '', dayText: '' }, null)
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Review streak correction/)
  })
})
