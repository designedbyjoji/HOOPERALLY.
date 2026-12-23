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
  const pendingStack = useRef<{ ghost: HTMLElement; dir: 'forward' | 'back'; top: number } | null>(null)

  useLayoutEffect(() => {
    const prev = shownRef.current
    if (location === prev) return
    shownRef.current = location

    if (location.pathname === prev.pathname) {
      setShown(location)
      return
    }

    finishStack() // a slide still running ends here, so the page left is measured where it really is
    const back = navType === 'POP'
    scrolls.current.set(prev.key, window.scrollY)
    const root = document.documentElement
    const swipe = back && !takeAppTraversal()
    // Home is the bottom of the stack: reaching it any way (tab bar, logo, a page sending you home)
    // slides it in from the left, as going back does
    const dir = back || location.pathname === '/' ? 'back' : 'forward'
    if (swipe) delete root.dataset.pageNav // swipe: no slide
    else root.dataset.pageNav = dir
    const ghost = !swipe && stackSlides() ? copyPage() : null
    flushSync(() => setShown(location))
    const top = back ? (scrolls.current.get(location.key) ?? 0) : 0
    window.scrollTo({ top, behavior: 'instant' })
    // flushSync can't render from inside an effect, so the new page is only in the DOM on the next commit
    pendingStack.current = ghost && { ghost, dir, top }
  }, [location, navType])

  useLayoutEffect(() => {
    const p = pendingStack.current
    pendingStack.current = null
    if (p) startStack(p.ghost, p.dir, p.top)
  }, [shown])

  return shown
}

/* ---------- the stacked slide (phone) ----------
 * Like a native navigation stack: going forward the new page slides in from the right edge over
 * the old one, which drifts a little to the left and darkens; going back the page slides out to the
 * right and uncovers the one before. The old page is gone from React the moment the route changes,
 * so what slides away is a still copy of its DOM, taken just before (index.css, "stacked slide").
 * While the slide runs, the new page is a viewport-high box scrolled to where the window will be,
 * so its fixed and sticky bars sit where they belong instead of at the bottom of a tall page.
 */

const PAGE = '.shell-main > .page-enter'
let finishStack = () => {}

function stackSlides(): boolean {
  return matchMedia('(max-width: 767px)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** A still copy of the page on screen, laid over the viewport exactly where it is now. */
function copyPage(): HTMLElement | null {
  const page = document.querySelector<HTMLElement>(PAGE)
  if (!page) return null
  const rect = page.getBoundingClientRect()
  const copy = page.cloneNode(true) as HTMLElement
  copy.className = 'page-ghost-copy'
  Object.assign(copy.style, { top: `${rect.top}px`, left: `${rect.left}px`, width: `${rect.width}px` })
  copy.querySelectorAll('video, audio, iframe').forEach((el) => el.remove())

  // what a copy doesn't carry over: drawn canvases and scrolled boxes (chat, carousels)
  const from = page.querySelectorAll<HTMLElement>('*')
  const to = copy.querySelectorAll<HTMLElement>('*')
  const scrolled: [HTMLElement, number, number][] = []
  from.forEach((el, i) => {
    const twin = to[i]
    if (!twin) return
    if (el instanceof HTMLCanvasElement && twin instanceof HTMLCanvasElement && el.width && el.height) {
      try { twin.getContext('2d')?.drawImage(el, 0, 0) } catch { /* a tainted or WebGL canvas stays blank */ }
    }
    if (el.scrollTop || el.scrollLeft) scrolled.push([twin, el.scrollTop, el.scrollLeft])
  })

  const ghost = document.createElement('div')
  ghost.className = 'page-ghost'
  ghost.inert = true
  ghost.setAttribute('aria-hidden', 'true')
  const layer = document.createElement('div')
  layer.className = 'page-ghost-layer'
  layer.append(copy)
  const shade = document.createElement('div')
  shade.className = 'page-ghost-shade'
  ghost.append(shade, layer)
  ;(ghost as HTMLElement & { restoreScroll?: () => void }).restoreScroll = () =>
    scrolled.forEach(([el, top, left]) => { el.scrollTop = top; el.scrollLeft = left })
  return ghost
}

function startStack(ghost: HTMLElement, dir: 'forward' | 'back', top: number) {
  const page = document.querySelector<HTMLElement>(PAGE)
  const main = page?.parentElement
  if (!page || !main) return
  const root = document.documentElement
  root.dataset.pageStack = dir
  // forward: the copy lies under the new page; back: over it
  if (dir === 'forward') main.prepend(ghost)
  else main.append(ghost)
  ;(ghost as HTMLElement & { restoreScroll?: () => void }).restoreScroll?.()
  page.scrollTop = top

  let done = false
  const finish = () => {
    if (done) return
    done = true
    clearTimeout(timer)
    page.removeEventListener('animationend', onEnd)
    ghost.remove()
    // both marks go together: with only page-stack gone, the plain slide-in (data-page-nav) would
    // take over the page's animation and play again from transparent, a flash at the end of every slide
    delete root.dataset.pageStack
    delete root.dataset.pageNav
    window.scrollTo({ top, behavior: 'instant' })
    finishStack = () => {}
  }
  const onEnd = (e: AnimationEvent) => { if (e.target === page) finish() }
  page.addEventListener('animationend', onEnd)
  const timer = setTimeout(finish, 700) // in case the animation never runs (tab in the background)
  finishStack = finish
}
