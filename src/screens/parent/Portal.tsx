import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { COPY } from '../../copy'
import { chooseChild, getChildren } from '../../parent/api'
import type { Child } from '../../parent/api'
import {
  BookOpenIcon,
  ChevronsUpDownIcon,
  CoinsIcon,
  FlameIcon,
  LayoutDashboardIcon,
  LockKeyholeIcon,
  PlusIcon,
  ShoppingBagIcon,
  SmartphoneIcon,
  SproutIcon,
} from '../../parent/icons'
import { resultFromPath, resultPath, TABS, tabFromPath, tabPath } from '../../parent/route'
import type { Tab } from '../../parent/route'
import { childrenLoad, readSelectedChild, rememberChild } from '../../parent/selection'
import type { ChildrenLoad } from '../../parent/selection'
import { Button } from '../../ui/Button'
import { formatLongDay } from '../../ui/format'
import { ChildForm } from './ChildForm'
import { ChildrenGate } from './ChildrenGate'
import { ContentScreen } from './ContentScreen'
import type { ChildMode } from './ChildForm'
import { ParentPage } from './ParentPage'
import { usePassageForm } from './usePassageForm'
import { useWordAudio } from './useWordAudio'
import { useWordsForm } from './useWordsForm'

const NAV: Record<Tab, { label: string; icon: (size: number) => ReactNode }> = {
  overview: { label: COPY.parentTabOverview, icon: (size) => <LayoutDashboardIcon size={size} /> },
  content: { label: COPY.parentTabContent, icon: (size) => <BookOpenIcon size={size} /> },
  points: { label: COPY.parentTabMacaronis, icon: (size) => <CoinsIcon size={size} /> },
  streak: { label: COPY.parentTabStreak, icon: (size) => <FlameIcon size={size} /> },
  devices: { label: COPY.parentTabDevices, icon: (size) => <SmartphoneIcon size={size} /> },
  shop: { label: COPY.parentTabShop, icon: (size) => <ShoppingBagIcon size={size} /> },
}

const EYEBROW: Record<Tab, string> = {
  overview: COPY.parentEyebrowOverview,
  content: COPY.parentEyebrowContent,
  points: COPY.parentEyebrowMacaronis,
  streak: COPY.parentEyebrowStreak,
  devices: COPY.parentEyebrowDevices,
  shop: COPY.parentEyebrowShop,
}

/** The page title and subline of a tab. With no child known yet there is no name to show: the tab's label. */
function heading(tab: Tab, child: Child | null): { title: string; sub: string | null } {
  if (!child) return { title: NAV[tab].label, sub: null }
  const name = child.name
  switch (tab) {
    case 'content':
      return { title: COPY.parentTitleContent, sub: COPY.parentSubContent }
    case 'overview':
      return {
        title: COPY.parentTitleOverview,
        sub: COPY.parentSubOverview(formatLongDay(new Date()), name),
      }
    case 'points':
      return { title: COPY.parentTitleMacaronis, sub: COPY.parentSubMacaronis(name) }
    case 'streak':
      return { title: COPY.parentTitleStreak, sub: COPY.parentSubStreak(name) }
    case 'devices':
      return { title: COPY.parentTitleDevices(name), sub: COPY.parentSubDevices(name) }
    case 'shop':
      return { title: COPY.parentTitleShop, sub: COPY.parentSubShop(name) }
  }
}

function Avatar({ child }: { child: Child }) {
  return (
    <span className="portal-avatar" aria-hidden="true">
      {child.initials}
    </span>
  )
}

function Who({ child }: { child: Child }) {
  return (
    <span className="portal-who">
      <span className="portal-who-name">{child.name}</span>
      <span className="portal-who-sub">
        {child.grade ? COPY.parentSwitcherSub(child.grade) : COPY.parentChildProfile}
      </span>
    </span>
  )
}

/** The parent portal (SPEC §5.3): the shell, the six tabs, and the child every screen is for. */
export function Portal() {
  const [tab, setTab] = useState<Tab>(() => tabFromPath(location.pathname))
  // The reading result whose screen is open (its tab is Overview), or null.
  const [resultId, setResultId] = useState<number | null>(() => resultFromPath(location.pathname))
  const [toResults, setToResults] = useState(false)
  const [load, setLoad] = useState<ChildrenLoad>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [retrying, setRetrying] = useState(false)
  const [open, setOpen] = useState(false)
  const [childMode, setChildMode] = useState<ChildMode>('add')
  const [focusName, setFocusName] = useState(false)
  const [renames, setRenames] = useState(0)
  // The passage a parent is pasting on Content, and its save: kept here so they survive a switch to another tab.
  const passageForm = usePassageForm()
  const wordAudio = useWordAudio()
  const wordsForm = useWordsForm(wordAudio.afterSave)
  const title = useRef<HTMLHeadingElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const onPop = () => {
      setTab(tabFromPath(location.pathname))
      setResultId(resultFromPath(location.pathname))
    }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    let live = true
    void getChildren().then((result) => {
      if (!live) return
      // The page is reloading for Access to sign in again: show nothing, not a refusal in the meantime.
      const next = childrenLoad(result, readSelectedChild())
      setRetrying(false)
      if (!next) return
      // Before the screens mount, so their first reads are for this child.
      if (next.status === 'ready') chooseChild(next.selected.id)
      setLoad(next)
      // The Try again button is gone once the screens (or the Add form) show: focus goes to the page heading.
      if (attempt > 0 && next.status !== 'unavailable') title.current?.focus()
    })
    return () => {
      live = false
    }
  }, [attempt])

  // The gate stays mounted while it reads again, so focus stays on its button.
  const retry = () => {
    if (retrying) return
    setRetrying(true)
    setAttempt((n) => n + 1)
  }

  const show = (path: string) => {
    history.pushState(null, '', path)
    setTab(tabFromPath(path))
    setResultId(resultFromPath(path))
    setOpen(false)
    window.scrollTo(0, 0)
    title.current?.focus()
  }
  const go = (next: Tab) => {
    // From a result's screen, choosing Overview (its tab) goes back to Overview.
    if (next === tab && resultId === null) return
    show(tabPath(next))
  }
  const backToResults = () => {
    setToResults(true)
    show(tabPath('overview'))
  }
  const onNav = (next: Tab) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    go(next)
  }

  const choose = (child: Child) => {
    if (load.status !== 'ready') return
    chooseChild(child.id)
    rememberChild(child.id)
    setLoad({ ...load, selected: child })
    setOpen(false)
    // The row that had focus is gone: focus goes back to the button that opened the list.
    trigger.current?.focus()
  }

  // Opens Overview's Children panel in a mode, with the Name box focused (the list is a way in to it).
  const showForm = (mode: ChildMode) => {
    setChildMode(mode)
    setFocusName(true)
    setOpen(false)
    if (tab !== 'overview' || resultId !== null) {
      history.pushState(null, '', tabPath('overview'))
      setTab('overview')
      setResultId(null)
      window.scrollTo(0, 0)
    }
  }
  const renameRow = (child: Child) => {
    if (load.status !== 'ready') return
    chooseChild(child.id)
    rememberChild(child.id)
    setLoad({ ...load, selected: child })
    showForm('rename')
  }
  const onAdded = (child: Child) => {
    // Called after an await, so it updates from the latest state, not the render where Save was pressed.
    chooseChild(child.id)
    rememberChild(child.id)
    setLoad((l) => ({
      status: 'ready',
      children: l.status === 'ready' ? [...l.children, child] : [child],
      selected: child,
    }))
    setChildMode('add')
    title.current?.focus()
  }
  const onRenamed = (child: Child) => {
    // Called after an await: a functional update keeps a child switched to meanwhile.
    setLoad((l) =>
      l.status !== 'ready'
        ? l
        : {
            ...l,
            children: l.children.map((c) => (c.id === child.id ? child : c)),
            selected: l.selected.id === child.id ? child : l.selected,
          },
    )
    // The page reads again, so the activity log shows the rename.
    setRenames((n) => n + 1)
  }

  const onSwitcherKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return
    setOpen(false)
    trigger.current?.focus()
  }

  const child = load.status === 'ready' ? load.selected : null
  const { title: pageTitle, sub } =
    resultId === null ? heading(tab, child) : { title: COPY.parentResultTitle, sub: null }
  const onOverview = tab === 'overview' && resultId === null

  return (
    <div className="parent portal">
      <header className="portal-header">
        <span className="portal-brand">
          <SproutIcon size={25} />
          {COPY.parentBrand}
        </span>
        <span className="parent-chip parent-chip-soft parent-chip-upper">{COPY.parentSpace}</span>
      </header>

      <div className="portal-side">
        <span className="portal-brand portal-brand-side">
          <SproutIcon size={27} />
          {COPY.parentBrand}
        </span>

        {load.status === 'ready' && (
          <div className="portal-switcher" onKeyDown={onSwitcherKey}>
            <Button
              ref={trigger}
              variant="bare"
              aria-expanded={open}
              aria-controls={open ? 'portal-children' : undefined}
              onClick={() => setOpen(!open)}
            >
              <Avatar child={load.selected} />
              <Who child={load.selected} />
              <ChevronsUpDownIcon size={17} />
            </Button>
            {open && (
              <ul id="portal-children" aria-label={COPY.parentSwitcherLabel}>
                {load.children.map((c) => (
                  <li key={c.id} className="portal-child-row">
                    <Button
                      variant="bare"
                      aria-current={c.id === load.selected.id ? 'true' : undefined}
                      onClick={() => choose(c)}
                    >
                      <Avatar child={c} />
                      <Who child={c} />
                    </Button>
                    <Button
                      variant="bare"
                      aria-label={COPY.parentSwitcherRenameLabel(c.name)}
                      onClick={() => renameRow(c)}
                    >
                      {COPY.parentSwitcherRename}
                    </Button>
                  </li>
                ))}
                <li className="portal-add-row">
                  <Button variant="bare" onClick={() => showForm('add')}>
                    <PlusIcon size={18} />
                    {COPY.parentSwitcherAdd}
                  </Button>
                </li>
              </ul>
            )}
          </div>
        )}

        <nav className="portal-nav" aria-label={COPY.parentNavLabel}>
          {TABS.map((t) => (
            <a key={t} href={tabPath(t)} aria-current={t === tab ? 'page' : undefined} onClick={onNav(t)}>
              <span className="portal-nav-icon">{NAV[t].icon(22)}</span>
              {NAV[t].label}
            </a>
          ))}
        </nav>

        <div className="portal-assurance">
          <span className="parent-chip parent-chip-soft parent-chip-upper">{COPY.parentSpace}</span>
          <p>
            <LockKeyholeIcon size={15} />
            {COPY.parentAssurance}
          </p>
        </div>
      </div>

      <div className="portal-content">
        <div className="portal-heading">
          <p className="portal-eyebrow">{EYEBROW[tab]}</p>
          <h1 ref={title} tabIndex={-1}>
            {pageTitle}
          </h1>
          {sub && <p className="portal-sub">{sub}</p>}
        </div>
        <main className="portal-main">
          {load.status === 'ready' && tab === 'content' && (
            <ContentScreen form={passageForm} words={wordsForm} audio={wordAudio} />
          )}
          {/* Stays mounted on Content too (it shows nothing of its own there), so no tab's state is lost. */}
          {load.status === 'ready' && (
            <ParentPage
              key={`${load.selected.id}-${renames}`}
              tab={tab}
              childName={load.selected.name}
              onGo={go}
              resultId={resultId}
              onOpenResult={(id) => show(resultPath(id))}
              onBackToResults={backToResults}
              toResults={toResults}
              onAtResults={() => setToResults(false)}
            />
          )}
          {load.status === 'none' && <p>{COPY.parentNoChildren}</p>}
          {/* One place for both states, so the form (and its "Added" line) survives the first child being added. */}
          {(load.status === 'none' || (load.status === 'ready' && onOverview)) && (
            <ChildForm
              mode={childMode}
              onMode={setChildMode}
              child={load.status === 'ready' ? load.selected : null}
              focusName={focusName}
              onFocused={() => setFocusName(false)}
              onAdded={onAdded}
              onRenamed={onRenamed}
            />
          )}
          {/* Always here, so its alert exists before there is anything to say. */}
          <ChildrenGate
            shown={load.status === 'unavailable'}
            signedOut={load.status === 'unavailable' && load.signedOut}
            retrying={retrying}
            onRetry={retry}
          />
        </main>
        {onOverview && (
          <p className="portal-note">
            <LockKeyholeIcon size={13} />
            {COPY.parentAssurance}
          </p>
        )}
      </div>
    </div>
  )
}
