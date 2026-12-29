import { useLayoutEffect, useRef, useState } from 'react'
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
    const top = back ? (scrolls.current.get(location.key) ?? 0) : 0
    // Until the new page is in and locked (startStack), the document must stay tall enough for the
    // scroll it will have: emptied for a moment, it would let the browser clamp the window to the top,
    // and Safari can keep that clamp, so the page slid in from the top and jumped down when it ended.
    const stack = !swipe && stackSlides()
    if (stack) document.body.style.minHeight = `${Math.max(root.scrollHeight, top + window.innerHeight)}px`
    // copied before the direction is set: that mark gives every .page-enter, the one being left too,
    // the plain slide-in, which would first shift it 24px and the copy with it (a jump as the slide starts)
    // to or from the full-screen camera, outside the shell: its layer goes on the page itself
    const ghost = stack ? copyPage(isCam(location.pathname) || isCam(prev.pathname)) : null
    if (!ghost) document.body.style.minHeight = ''
    if (swipe) delete root.dataset.pageNav // swipe: no slide
    else root.dataset.pageNav = dir
    // a state update in a layout effect is rendered before the browser paints (flushSync can't
    // render from inside an effect, it only warned): the new page is in the DOM on the next commit
    setShown(location)
    window.scrollTo({ top, behavior: 'instant' })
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
 * so what slides away is its DOM, taken out of the page box just before (index.css, "stacked slide").
 * While the slide runs, the new page is a viewport-high box scrolled to where the window will be,
 * so its fixed and sticky bars sit where they belong instead of at the bottom of a tall page. The
 * window itself is scrolled there too, with the box moved down to meet it and the rest of the
 * page's height kept below it: whatever reads the window's scroll (the heading's fade, About's
 * scroll motion) sees the real value from the first frame, and nothing changes when the box lets go.
 */

const PAGE = '.shell-main > .page-enter'
/** 賽事錄影 (and its 匯入 editor): full screen, outside the shell (App.tsx), but they slide like the shell's pages */
const isCam = (path: string) => path === '/gamecam' || path.startsWith('/gamecam/')
const CAM = '.cam-route'
let finishStack = () => {}

function stackSlides(): boolean {
  return matchMedia('(max-width: 767px)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * The page on screen, moved into a layer over the viewport exactly where it is now. Its real nodes
 * move, not a copy: React drops the emptied page box on the next commit anyway, and a copy would
 * lose what only the live page holds (a map drawn with WebGL, decoded pictures, running video).
 * The layer goes in at once, so the page never leaves the screen even for a frame.
 */
function copyPage(cam = false): HTMLElement | null {
  const page = document.querySelector<HTMLElement>(PAGE) ?? document.querySelector<HTMLElement>(CAM)
  // the shell's main box goes when the camera opens, and isn't there yet when it closes: the page itself then
  const main = cam ? document.body : page?.parentElement
  if (!page || !main) return null
  // the camera's box holds only its full-screen page: the copy covers the screen
  const isCam = page.matches(CAM)
  const rect = isCam ? { top: 0, left: 0, width: window.innerWidth } : page.getBoundingClientRect()
  // scroll offsets don't survive a move: note them first (chat, carousels)
  const scrolled: [HTMLElement, number, number][] = []
  page.querySelectorAll<HTMLElement>('*').forEach((el) => {
    if (el.scrollTop || el.scrollLeft) scrolled.push([el, el.scrollTop, el.scrollLeft])
  })

  const copy = document.createElement('div')
  copy.className = 'page-ghost-copy'
  Object.assign(copy.style, { top: `${rect.top}px`, left: `${rect.left}px`, width: `${rect.width}px` })
  if (isCam) copy.style.height = `${window.innerHeight}px` // the camera fills it
  copy.append(...page.childNodes)
  copy.querySelectorAll('video, audio').forEach((el) => (el as HTMLMediaElement).pause())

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
  main.append(ghost)
  scrolled.forEach(([el, top, left]) => { el.scrollTop = top; el.scrollLeft = left })
  return ghost
}

function startStack(ghost: HTMLElement, dir: 'forward' | 'back', top: number) {
  const page = document.querySelector<HTMLElement>(PAGE)
  const main = page?.parentElement
  const cam = document.querySelector<HTMLElement>(`${CAM} > .gc-page`)
  if (!page && cam && ghost.parentElement === document.body) return dir === 'forward' ? camIn(ghost, cam) : camBack(ghost, cam)
  // back from the camera: its copy, on the page, goes over the shell's page as any other would
  const fromCam = ghost.parentElement === document.body && !!page
  if (!page || !main || (ghost.parentElement !== main && !fromCam)) {
    ghost.remove() // the new page isn't one of the shell's (full-screen camera, sign-in)
    document.body.style.minHeight = ''
    return
  }
  const root = document.documentElement
  // forward: the old page lies under the new one; back: over it
  // (moving it resets scroll offsets inside, so they're carried over)
  const scrolled = [...ghost.querySelectorAll<HTMLElement>('*')].filter((el) => el.scrollTop || el.scrollLeft).map((el) => [el, el.scrollTop, el.scrollLeft] as const)
  if (dir === 'forward') main.prepend(ghost)
  else main.append(ghost)
  scrolled.forEach(([el, top, left]) => { el.scrollTop = top; el.scrollLeft = left })
  const full = page.offsetHeight // measured before the box is locked to one screen
  root.dataset.pageStack = dir
  const screen = page.clientHeight
  page.style.top = `${top}px`
  page.style.marginBottom = `${Math.max(0, full - top - screen)}px`
  document.body.style.minHeight = '' // the margin below the locked page holds the height from here
  window.scrollTo({ top, behavior: 'instant' })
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
    page.style.top = ''
    page.style.marginBottom = ''
    if (window.scrollY !== top) window.scrollTo({ top, behavior: 'instant' })
    finishStack = () => {}
  }
  const onEnd = (e: AnimationEvent) => { if (e.target === page) finish() }
  page.addEventListener('animationend', onEnd)
  const timer = setTimeout(finish, 700) // in case the animation never runs (tab in the background)
  finishStack = finish
}

/** From one full-screen camera page back to the other (匯入 → 賽事錄影): the one left slides off to the right over it. */
function camBack(ghost: HTMLElement, cam: HTMLElement) {
  const root = document.documentElement
  document.body.style.minHeight = ''
  ghost.classList.add('over-cam')
  root.dataset.pageStack = 'back'
  let done = false
  const finish = () => {
    if (done) return
    done = true
    clearTimeout(timer)
    cam.removeEventListener('animationend', onEnd)
    ghost.remove()
    delete root.dataset.pageStack
    delete root.dataset.pageNav
    finishStack = () => {}
  }
  const onEnd = (e: AnimationEvent) => { if (e.target === cam) finish() }
  cam.addEventListener('animationend', onEnd)
  const timer = setTimeout(finish, 700)
  finishStack = finish
}

/** Into 賽事錄影: the camera slides in from the right edge over the page left, which drifts and darkens. */
function camIn(ghost: HTMLElement, cam: HTMLElement) {
  const root = document.documentElement
  document.body.style.minHeight = ''
  root.dataset.pageStack = 'forward'
  let done = false
  const finish = () => {
    if (done) return
    done = true
    clearTimeout(timer)
    cam.removeEventListener('animationend', onEnd)
    ghost.remove()
    delete root.dataset.pageStack
    delete root.dataset.pageNav
    finishStack = () => {}
  }
  const onEnd = (e: AnimationEvent) => { if (e.target === cam) finish() }
  cam.addEventListener('animationend', onEnd)
  const timer = setTimeout(finish, 700)
  finishStack = finish
}
