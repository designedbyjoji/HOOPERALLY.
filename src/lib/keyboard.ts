/**
 * The phone keyboard, on every page. iOS doesn't shrink the page for it: it pans the page up under
 * it instead, and once it goes down it can leave the page panned, so fixed bars (the tab bar) sit
 * out of place until the next scroll. This keeps, on <html>:
 *   --vvh / --vvt  the height and top of what is actually visible (above the keyboard)
 *   .kb-open       while the keyboard is up
 * so sheets fit above the keyboard (index.css), and puts the page back once the keyboard is down.
 */
import { Keyboard } from '@capacitor/keyboard'
import { isNative } from './native'

export function watchKeyboard() {
  if (isNative) return watchNativeKeyboard()
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  let open = false

  // scrolling to where the page already is (kept in range) makes iOS lay fixed bars out again
  const settle = () => {
    const max = Math.max(0, root.scrollHeight - window.innerHeight)
    window.scrollTo(window.scrollX, Math.min(window.scrollY, max))
  }

  const update = () => {
    root.style.setProperty('--vvh', `${Math.round(vv.height)}px`)
    root.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`)
    const now = window.innerHeight - vv.height > 120
    if (now === open) return
    open = now
    root.classList.toggle('kb-open', open)
    if (!open) {
      settle()
      // iOS finishes its own scroll-back after the resize: settle again once it has
      setTimeout(settle, 350)
    }
  }

  update()
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
  // the keyboard can go without a resize event reaching here (e.g. the app sent to the background)
  document.addEventListener('focusout', () => setTimeout(update, 400))
}

/**
 * In the app: the keyboard plugin shrinks the web view to what is above the keyboard (resize "native",
 * capacitor.config.ts), so nothing is panned and 100% is what is visible. No ⌃ ⌄ ✓ bar above it either,
 * as in Instagram. .kb-open comes from the keyboard's own events: the page height alone can't tell.
 */
function watchNativeKeyboard() {
  const root = document.documentElement
  const update = () => {
    root.style.setProperty('--vvh', `${window.innerHeight}px`)
    root.style.setProperty('--vvt', '0px')
  }
  update()
  window.addEventListener('resize', update)
  Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => {})
  Keyboard.addListener('keyboardWillShow', () => root.classList.add('kb-open'))
  Keyboard.addListener('keyboardWillHide', () => root.classList.remove('kb-open'))
}
