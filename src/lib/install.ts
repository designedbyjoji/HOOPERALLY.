import { useEffect, useState } from 'react'
import { inAppBrowser } from './auth'
import { isIOS, isStandalone } from './push'

/**
 * Putting HOOPERALLY. on the phone's home screen.
 *
 * iPhone / iPad: no API at all; the page can only tell people to use Share → 加入主畫面.
 * Android: Chrome (and Edge, Samsung Internet) fire `beforeinstallprompt` when the site can be installed
 * and isn't yet; keeping that event lets a button open the browser's own 安裝 dialog. Other Android
 * browsers (Firefox…) don't, so those get written steps (⋮ → 加到主畫面). Chrome also answers
 * getInstalledRelatedApps() for this site (manifest's related_applications), so a phone that already
 * has it installed doesn't see the hint even when it's opened in the browser.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((f) => f())

/** Call once at start-up: the browser's event can fire before Home is on screen. */
export function watchInstallPrompt(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // keep it for our own button instead of Chrome's mini bar
    deferred = e as InstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferred = null
    notify()
  })
}

export const isAndroid = () => /Android/i.test(navigator.userAgent)

export type InstallPlatform = 'ios' | 'android' | null

/** Which hint this browser should get, ignoring whether it was closed. */
export function installPlatform(): InstallPlatform {
  if (isStandalone() || inAppBrowser()) return null
  if (isIOS()) return 'ios'
  if (isAndroid()) return 'android'
  return null
}

/** Opens Android's own install dialog; resolves true when the user installed. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred
  if (!e) return false
  deferred = null
  notify()
  await e.prompt()
  const { outcome } = await e.userChoice
  if (outcome === 'accepted') {
    installed = true
    notify()
  }
  return outcome === 'accepted'
}

/** canPrompt: a one-tap 安裝 button works here. installed: this phone already has the app. */
export function useInstallState(): { canPrompt: boolean; installed: boolean } {
  const [, tick] = useState(0)
  const [related, setRelated] = useState(false)
  useEffect(() => {
    const f = () => tick((n) => n + 1)
    listeners.add(f)
    const nav = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<unknown[]> }
    nav.getInstalledRelatedApps?.()
      .then((apps) => setRelated(apps.length > 0))
      .catch(() => {})
    return () => {
      listeners.delete(f)
    }
  }, [])
  return { canPrompt: deferred !== null, installed: installed || related }
}
