/**
 * Sheets and dialogs (.sheet-backdrop) slide away when they close, instead of vanishing.
 *
 * Every sheet in the app is drawn only while it is open ({open && <div className="sheet-backdrop">…}),
 * so React takes it out of the page the moment it closes. Rather than teach each of them to wait,
 * this watches the page: a .sheet-backdrop that React has just removed (the observer runs before the
 * browser paints, so it never leaves the screen) is put back as a still copy of itself, marked
 * .closing for its exit animation (index.css, "dialogs"), and removed when that ends.
 *
 * Only a backdrop removed on its own is kept: one that leaves with its whole page (going to another
 * page) goes with the page's own slide. The copy can't be tapped, and React no longer knows of it.
 */
const EXIT_MS = 400 // longer than the exit animation, in case animationend never comes

export function animateSheetExits() {
  if (typeof MutationObserver === 'undefined') return
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

  new MutationObserver((records) => {
    for (const r of records) {
      r.removedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement) || node.isConnected) return
        if (!node.classList.contains('sheet-backdrop') || node.classList.contains('closing')) return
        // back where it was, so the styles of the page around it still apply
        const parent = r.target instanceof HTMLElement && r.target.isConnected ? r.target : document.body
        const next = r.nextSibling?.parentNode === parent ? r.nextSibling : null
        node.classList.add('closing')
        node.inert = true
        node.setAttribute('aria-hidden', 'true')
        parent.insertBefore(node, next)
        let done = false
        const remove = () => {
          if (done) return
          done = true
          node.remove()
        }
        node.addEventListener('animationend', (e) => e.target === node && remove())
        setTimeout(remove, EXIT_MS)
      })
    }
  }).observe(document.body, { childList: true, subtree: true })
}
