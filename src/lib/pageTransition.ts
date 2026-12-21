import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useNavigationType } from 'react-router-dom'
import type { Location } from 'react-router-dom'

/**
 * When the app itself last stepped through history (a back button's navigate(-1) ends up in
 * history.go). A back navigation without one just before it came from outside the page: the edge
 * swipe, or the browser's / phone's back button.
 */
let appTraversalAt = 0
for (const name of ['go', 'back', 'forward'] as const) {
  const original = history[name].bind(history) as (delta?: number) => void
  history[name] = (delta?: number) => {
    appTraversalAt = Date.now()
    original(delta)
  }
}

/** True once for a back navigation the app started (within a second, so a stray call can't linger). */
function takeAppTraversal(): boolean {
  const ours = Date.now() - appTraversalAt < 1000
  appTraversalAt = 0
  return ours
}

/**
 * The location the routes should render, trailing the real one by a moment so a page change can
 * note its direction and keep scroll right before the new page is drawn.
 *
 * The animation itself is plain CSS on the page alone (index.css, "page transitions"): each page
 * slides in as it mounts, from the right going forward, from the left going back
 * (<html data-page-nav="forward|back">). The menu is never part of it, so the phone tab bar stays
 * the real, live glass element the whole time. (A whole-screen View Transition was tried first:
 * Safari draws no backdrop blur in its snapshots, and re-showing the bar flashed a square.)
 *
 * Scroll: a new page opens at the top, going back returns to where that page was left.
 * Changes that stay on the same page (search params) swap without any of this.
 *
 * Going back by the edge swipe (iOS app, Safari) or by the browser's / Android's own back button
 * plays no slide: the swipe already slid the previous page in, and a second slide on top of it
 * looked like the page moved twice. Only our own back buttons (history.go(-1)) slide in from the left.
 */
export function useTransitionLocation(): Location {
  const location = useLocation()
  const navType = useNavigationType()
  const [shown, setShown] = useState(location)
  const shownRef = useRef(location)
  const scrolls = useRef(new Map<string, number>())

  useLayoutEffect(() => {
    const prev = shownRef.current
    if (location === prev) return
    shownRef.current = location

    if (location.pathname === prev.pathname) {
      setShown(location)
      return
    }

    const back = navType === 'POP'
    scrolls.current.set(prev.key, window.scrollY)
    if (back && !takeAppTraversal()) delete document.documentElement.dataset.pageNav // swipe: no slide
    else document.documentElement.dataset.pageNav = back ? 'back' : 'forward'
    flushSync(() => setShown(location))
    window.scrollTo({ top: back ? (scrolls.current.get(location.key) ?? 0) : 0, behavior: 'instant' })
  }, [location, navType])

  return shown
}
