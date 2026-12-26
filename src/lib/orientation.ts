import { ScreenOrientation } from '@capacitor/screen-orientation'
import { isNative } from './native'

/**
 * In the app on a phone, the screen stays upright except on the pages made for lying sideways.
 * (Info.plist / the Android manifest still list every orientation: the app can only turn to those.)
 * The iPad and the web turn freely, as before.
 */
const TURNABLE = ['/gamecam', '/gamecam/edit', '/scoreboard', '/clipboard']

/** A phone, not a tablet: the same test index.html uses for its sideways layout. */
const isPhone = () => Math.min(screen.width, screen.height) <= 500

let unlocked: boolean | null = null

/** Lock or free the screen for the page at this path, and tell index.html's viewport which it is. */
export function fitOrientation(pathname: string) {
  if (!isNative || !isPhone()) return
  const turn = TURNABLE.includes(pathname)
  // <html class="vp-turnable">: the only pages that get index.html's sideways (desktop) layout in the app
  document.documentElement.classList.toggle('vp-turnable', turn)
  ;(window as Window & { __fitViewport?: () => void }).__fitViewport?.()
  if (turn === unlocked) return
  unlocked = turn
  ;(turn ? ScreenOrientation.unlock() : ScreenOrientation.lock({ orientation: 'portrait' })).catch(() => {})
}

/** The path in the address's hash (HashRouter), for before the router is up. */
export const hashPath = () => location.hash.replace(/^#/, '').split('?')[0] || '/'
