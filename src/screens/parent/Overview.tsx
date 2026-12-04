import { useEffect, useRef } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { COPY } from '../../copy'
import { REWARDS } from '../../engine'
import { LIST_LIMIT } from '../../parent/api'
import type { Device, ResultRow, Summary } from '../../parent/api'
import {
  ChevronRightIcon,
  CheckIcon,
  CoinsIcon,
  FlameIcon,
  ShoppingBagIcon,
  SunIcon,
  TabletIcon,
} from '../../parent/icons'
import {
  connectedDevices,
  kindWords,
  lastSyncedLine,
  OVERVIEW_LINKS,
  practiceWords,
  todaysAssignments,
} from '../../parent/overview'
import { resultPath, tabPath } from '../../parent/route'
import type { Tab } from '../../parent/route'
import { reachOf } from '../../parent/shop'
import { formatCalendarDay, formatClock, formatNumber } from '../../ui/format'
import { HeroLine, HeroNumber, HeroPanel, HeroRow, HeroUnit } from '../../ui/HeroPanel'
import { HeadingAction, SectionHeading } from '../../ui/SectionHeading'
import { Panel } from '../../ui/Panel'
import { PortalLink } from './PortalLink'

interface Props {
  /** Her numbers; null before they arrive. */
  summary: Summary | null
  /** Her latest results, newest first; null before they arrive. */
  results: ResultRow[] | null
  /** Every device of hers, unpaired ones too; null before they arrive. */
  devices: Device[] | null
  /** The chosen child's name; null when no child is known. */
  childName: string | null
  /** The parent's calendar day, YYYY-MM-DD. */
  today: string
  /** The moment the numbers were read, for "Last synced"; read once with `today`, so both name the same day. */
  now: Date
  /** Opens another tab, keeping the selected child. */
  onGo: (tab: Tab) => void
  /** Opens a reading result's screen. */
  onOpenResult: (id: number) => void
  /** True when she should land on Results (Back to Results); `onAtResults` is called once she has. */
  toResults?: boolean
  onAtResults?: () => void
  /** What shows in place of a value that has not arrived. */
  pending: ReactNode
  /** What shows in place of the results when they could not be loaded. */
  unavailable: ReactNode
}

/** A link that a plain click turns into a tab change. */
function TabLink({
  tab,
  onGo,
  className,
  children,
}: {
  tab: Tab
  onGo: (tab: Tab) => void
  className?: string
  children: ReactNode
}) {
  return (
    <PortalLink href={tabPath(tab)} onPlainClick={() => onGo(tab)} className={className}>
      {children}
    </PortalLink>
  )
}

/** One of today's assignments: its kind and grade, when it was recorded and what it earned. */
function AssignmentRow({ result: r, onOpen }: { result: ResultRow; onOpen: (id: number) => void }) {
  const content = (
    <>
      <span className="overview-tile">
        <CheckIcon size={17} />
      </span>
      <span className="overview-detail">
        <span className="overview-title">{COPY.parentAssignmentTitle(kindWords(r), r.grade)}</span>
        <span className="overview-meta">{COPY.parentCompletedAt(formatClock(r.createdAt))}</span>
      </span>
      <span className="overview-amount">+{formatNumber(r.total)}</span>
    </>
  )
  if (r.kind !== 'reading') return <div className="overview-row">{content}</div>
  return (
    <PortalLink
      href={resultPath(r.id)}
      onPlainClick={() => onOpen(r.id)}
      className="overview-row overview-row-link"
    >
      {content}
      <ChevronRightIcon size={18} />
    </PortalLink>
  )
}

/** One of the two number cards (docs/DESIGN.md §9): an icon, a value, its label, and a link to its tab. */
function StatCard({
  icon,
  value,
  label,
  tab,
  linkText,
  onGo,
}: {
  icon: ReactNode
  value: ReactNode
  label: string
  tab: Tab
  linkText: string
  onGo: (tab: Tab) => void
}) {
  return (
    <Panel as="div" className="overview-stat">
      {icon}
      <p className="overview-stat-value">{value}</p>
      <p className="overview-stat-label">{label}</p>
      <TabLink tab={tab} onGo={onGo} className="overview-stat-link">
        {linkText}
      </TabLink>
    </Panel>
  )
}

/**
 * The Overview tab (SPEC §5.3): Today's homework, her two numbers, today's assignments, links to Devices and
 * Shop, and her results. The DOM is the phone order; the wide layout places it with grid areas.
 */
export function Overview({
  summary,
  results,
  devices,
  childName,
  today,
  now,
  onGo,
  onOpenResult,
  toResults,
  onAtResults,
  pending,
  unavailable,
}: Props) {
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  const showResults = () => {
    resultsHeading.current?.scrollIntoView?.({ block: 'start' })
    resultsHeading.current?.focus()
  }
  useEffect(() => {
    if (!toResults) return
    showResults()
    onAtResults?.()
  }, [toResults])
  const todays = results ? todaysAssignments(results, today) : null
  const connected = devices ? connectedDevices(devices) : null
  const { withinCount } = reachOf(summary?.balance ?? null)

  const viewAll = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    showResults()
  }

  return (
    <div className="overview">
      <HeroPanel variant="overview" label={COPY.parentHomeworkLabel} icon={<SunIcon size={21} />}>
        <HeroRow>
          <HeroNumber>{summary ? formatNumber(summary.completedToday) : pending}</HeroNumber>
          {summary && <HeroUnit>{COPY.parentHomeworkUnit(summary.completedToday)}</HeroUnit>}
        </HeroRow>
        {summary && summary.earnedToday > 0 && (
          <HeroLine>{COPY.parentHomeworkEarned(summary.earnedToday)}</HeroLine>
        )}
      </HeroPanel>

      <div className="overview-stats">
        <StatCard
          icon={<CoinsIcon size={20} />}
          value={summary ? formatNumber(summary.balance) : pending}
          label={COPY.parentStatMacaronis}
          tab={OVERVIEW_LINKS.macaronis}
          linkText={COPY.parentManageMacaronis}
          onGo={onGo}
        />
        <StatCard
          icon={<FlameIcon size={20} />}
          value={summary ? COPY.parentStreakValue(summary.streak) : pending}
          label={COPY.parentStatStreak}
          tab={OVERVIEW_LINKS.streak}
          linkText={COPY.parentManageStreak}
          onGo={onGo}
        />
      </div>

      {summary && (
        <p className="overview-totals">
          {COPY.parentTotalsLine(
            summary.completed,
            summary.lastDay ? formatCalendarDay(summary.lastDay) : COPY.parentNoLastDay,
          )}
        </p>
      )}

      <div className="overview-block overview-assignments">
        <SectionHeading
          id="overview-assignments-heading"
          action={
            <HeadingAction href="#overview-results" onClick={viewAll}>
              {COPY.parentViewAll}
            </HeadingAction>
          }
        >
          {COPY.parentAssignmentsHeading}
        </SectionHeading>
        <Panel className="overview-list" aria-labelledby="overview-assignments-heading">
          {results === null && pending}
          {todays?.length === 0 && <p className="overview-empty">{COPY.parentNoAssignmentsToday}</p>}
          {todays?.map((r, i) => (
            <div key={r.id} className="overview-item">
              {i > 0 && <hr className="parent-divider" />}
              <AssignmentRow result={r} onOpen={onOpenResult} />
            </div>
          ))}
        </Panel>
      </div>

      <div className="overview-block overview-sync">
        <SectionHeading id="overview-sync-heading">{COPY.parentSyncHeading}</SectionHeading>
        <Panel className="overview-links" aria-labelledby="overview-sync-heading">
          <TabLink tab={OVERVIEW_LINKS.devices} onGo={onGo} className="overview-link-row">
            <TabletIcon size={20} />
            <span className="overview-detail">
              <span className="overview-title">
                {connected ? COPY.parentDevicesRowTitle(connected.count) : pending}
              </span>
              {connected && (
                <span className="overview-meta">{lastSyncedLine(connected.lastSyncedAt, now)}</span>
              )}
            </span>
            <ChevronRightIcon size={18} />
          </TabLink>
          <hr className="parent-divider" />
          <TabLink tab={OVERVIEW_LINKS.shop} onGo={onGo} className="overview-link-row">
            <ShoppingBagIcon size={20} />
            <span className="overview-detail">
              <span className="overview-title">
                {childName ? COPY.parentShopHeading(childName) : COPY.parentShopHeadingPlain}
              </span>
              <span className="overview-meta">{COPY.parentRewardsRowMeta(REWARDS.length, withinCount)}</span>
            </span>
            <ChevronRightIcon size={18} />
          </TabLink>
        </Panel>
      </div>

      <Panel className="overview-results" id="overview-results">
        <h2 ref={resultsHeading} tabIndex={-1}>
          {COPY.parentResultsHeading}
        </h2>
        {results === null && unavailable}
        {results?.length === 0 && <p>{COPY.parentNoResults}</p>}
        {results && results.length > 0 && (
          <div className="parent-table-wrap">
            <table className="parent-table">
              <thead>
                <tr>
                  <th scope="col">{COPY.parentColDate}</th>
                  <th scope="col">{COPY.parentColPractice}</th>
                  <th scope="col">{COPY.parentColRight}</th>
                  <th scope="col">{COPY.parentColGrade}</th>
                  <th scope="col">{COPY.parentColEarned}</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.id}>
                    <td>{formatCalendarDay(r.day)}</td>
                    <td>
                      {r.kind === 'reading' ? (
                        <PortalLink href={resultPath(r.id)} onPlainClick={() => onOpenResult(r.id)}>
                          {practiceWords(r)}
                        </PortalLink>
                      ) : (
                        practiceWords(r)
                      )}
                    </td>
                    <td>{COPY.parentRightOf(r.correct, r.answered)}</td>
                    <td>{r.finished && r.grade ? r.grade : COPY.parentLeftEarly}</td>
                    <td>{formatNumber(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {results?.length === LIST_LIMIT && <p>{COPY.parentLatest(LIST_LIMIT)}</p>}
      </Panel>
    </div>
  )
}
