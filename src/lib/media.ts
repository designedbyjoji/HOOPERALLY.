/**
 * A video player done with: paused and emptied, so the phone's video decoder is let go at once rather
 * than whenever the page is cleaned up. Kept on hand, one video gone slowed the next one down (its
 * seeking lagged, showing a moment it had left). `after`: ms to wait (a page sliding away still shows it).
 */
export function releaseVideo(v: HTMLVideoElement | null | undefined, after = 0) {
  if (!v) return
  v.pause()
  const go = () => {
    v.removeAttribute('src')
    v.load()
  }
  if (after) window.setTimeout(go, after)
  else go()
}
