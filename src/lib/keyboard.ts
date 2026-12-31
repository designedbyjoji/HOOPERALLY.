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
 * In the app: the keyboard plugin leaves the web view alone (resize "none", capacitor.config.ts) and stops
 * iOS panning the page; the keyboard's height, as it starts to rise, sets --vvh at once, so the chat and
 * sheets shrink to what is above it along with it (html.native-kb animates that, index.css). No ⌃ ⌄ ✓
 * bar above the keyboard either, as in Instagram. Each change fires "kbchange" on window.
 */
function watchNativeKeyboard() {
  const root = document.documentElement
  root.classList.add('native-kb')
  let kb = 0
  const update = () => {
    root.style.setProperty('--vvh', `${window.innerHeight - kb}px`)
    root.style.setProperty('--vvt', '0px')
    root.style.setProperty('--kbh', `${kb}px`)
    root.classList.toggle('kb-open', kb > 0)
    window.dispatchEvent(new Event('kbchange'))
  }
  update()
  window.addEventListener('resize', update)
  Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => {})
  Keyboard.addListener('keyboardWillShow', (info) => {
    kb = info.keyboardHeight
    update()
    // iOS no longer scrolls the field being typed in into view: do it, if the keyboard still covers it once
    // the page has settled (the chat shrinks over .32 s, index.css). Not in the chat or a sheet: they already
    // sit above the keyboard, and scrolling the page there would push the chat's header off and leave a gap.
    setTimeout(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.isContentEditable) return
      if (el.closest('.chat-main, .sheet-backdrop, .share-backdrop')) return
      const r = el.getBoundingClientRect()
      if (r.bottom > window.innerHeight - kb - 12) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }, 380)
  })
  Keyboard.addListener('keyboardWillHide', () => {
    kb = 0
    update()
  })
  // the page never stays pushed up in an open conversation (a stray scroll there leaves a gap above the
  // keyboard). Only there: the chat list also holds an (empty, hidden) .chat-main, and scrolls the page.
  window.addEventListener('scroll', () => {
    if (window.scrollY && document.querySelector('.chat-shell.has-thread')) window.scrollTo(0, 0)
  }, { passive: true })
}
