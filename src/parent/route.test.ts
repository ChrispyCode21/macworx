import { describe, expect, it } from 'vitest'
import { resultFromPath, resultPath, TABS, tabFromPath, tabPath } from './route'

describe('the portal route', () => {
  it('opens each tab at its own address', () => {
    for (const tab of TABS) {
      expect(tabFromPath(tabPath(tab))).toBe(tab)
      expect(tabFromPath(`${tabPath(tab)}/`)).toBe(tab)
    }
    expect(tabPath('points')).toBe('/parent/points')
    expect(TABS).toEqual(['overview', 'content', 'points', 'streak', 'devices', 'shop'])
    expect(tabPath('content')).toBe('/parent/content')
  })

  it('reads a result screen’s number from its address, with Overview as its tab', () => {
    expect(resultPath(12)).toBe('/parent/result/12')
    expect(resultFromPath('/parent/result/12')).toBe(12)
    expect(resultFromPath('/parent/result/12/')).toBe(12)
    expect(tabFromPath('/parent/result/12')).toBe('overview')
    for (const path of ['/parent/result', '/parent/result/abc', '/parent/result/1/x', '/parent/overview'])
      expect(resultFromPath(path)).toBeNull()
  })

  it('shows Overview for /parent and any unknown address', () => {
    for (const path of ['/parent', '/parent/', '/parent/nope', '/parent/points/extra', '/parent/Points'])
      expect(tabFromPath(path)).toBe('overview')
  })
})
