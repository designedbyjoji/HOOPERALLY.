import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useNavigationType } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { showsTabBar } from './tabBar'

/**
 * The location the routes should render, trailing the real one so a page change can run as a
 * View Transition: the browser snapshots the old page, we swap in the new one, and CSS
 * (index.css, "page transitions") slides one into the other. Going back plays it in reverse.
 *
 * Also owns scroll on page changes: a new page opens at the top, going back returns to where
 * that page was left. Changes that stay on the same page (search params) swap instantly.
 * Browsers without View Transitions, and reduced motion, get the same swap without the animation.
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
    const update = () => {
      scrolls.current.set(prev.key, window.scrollY)
      flushSync(() => setShown(location))
      window.scrollTo({ top: back ? (scrolls.current.get(location.key) ?? 0) : 0, behavior: 'instant' })
    }

    const animate = typeof document.startViewTransition === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!animate) {
      update()
      return
    }
    const root = document.documentElement
    root.dataset.pageNav = back ? 'back' : 'forward'
    // The phone tab bar (see index.css): 'keep' holds it still when both pages have it; 'arrive'
    // leaves it out of the animation when it comes back, and it rises in once the page has landed,
    // because Safari draws no glass blur inside a transition. Leaving, it goes with its page.
    const barBefore = showsTabBar(prev.pathname)
    const barAfter = showsTabBar(location.pathname)
    const bar = barBefore && barAfter ? 'keep' : barAfter ? 'arrive' : ''
    if (bar) root.dataset.pageNavBar = bar
    else delete root.dataset.pageNavBar
    const vt = document.startViewTransition(update)
    vt.finished.finally(() => {
      // a newer transition may have taken over; leave its direction in place
      if (shownRef.current !== location) return
      delete root.dataset.pageNav
      if (bar === 'arrive') root.dataset.pageNavBar = 'arrived'
      else delete root.dataset.pageNavBar
    })
  }, [location, navType])

  return shown
}
