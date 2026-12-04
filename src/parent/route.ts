/** The portal's six tabs and their addresses (SPEC §5.3). Pure, so it is tested without a browser. */
export type Tab = 'overview' | 'content' | 'points' | 'streak' | 'devices' | 'shop'

/** In navigation order. */
export const TABS: readonly Tab[] = ['overview', 'content', 'points', 'streak', 'devices', 'shop']

export const tabPath = (tab: Tab): string => `/parent/${tab}`

/** The address of a reading result's screen. It isn't a tab: Overview stays highlighted on it. */
export const resultPath = (id: number): string => `/parent/result/${id}`

const trimmed = (pathname: string): string =>
  pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname

/** The tab an address shows: `/parent/<tab>` exactly, and Overview for anything else. */
export function tabFromPath(pathname: string): Tab {
  const path = trimmed(pathname)
  return TABS.find((tab) => tabPath(tab) === path) ?? 'overview'
}

/** The number in a result screen's address, or null for any other address. */
export function resultFromPath(pathname: string): number | null {
  const found = /^\/parent\/result\/(\d+)$/.exec(trimmed(pathname))
  return found ? Number(found[1]) : null
}
