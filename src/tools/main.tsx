/**
 * The /tools pages (written by scripts/tool-pages.mjs; their text is plain HTML so search engines read it).
 * This script only adds the moving parts: each [data-demo] gets the tool's live preview from the About page,
 * and the overview's gallery gets its dots, autoplay and play / pause button.
 */
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import type { ComponentType } from 'react'
import { MiniCardMaker, MiniClipboard, MiniGameCam, MiniScoreboard, MiniStatTable, MiniTeamSplit } from '../pages/AboutDemos'
import '../index.css'
import './tools.css'

const DEMOS: Record<string, ComponentType> = {
  scoreboard: MiniScoreboard,
  'tactics-board': MiniClipboard,
  'team-picker': MiniTeamSplit,
  'stat-sheet': MiniStatTable,
  'game-recorder': MiniGameCam,
  'player-card': MiniCardMaker,
}

// The previews link into the app with react-router; here they only play (the stage is inert),
// so a memory router is enough to give them a context.
for (const el of document.querySelectorAll<HTMLElement>('[data-demo]')) {
  const Demo = DEMOS[el.dataset.demo ?? '']
  if (!Demo) continue
  el.replaceChildren()
  createRoot(el).render(
    <MemoryRouter>
      <Demo />
    </MemoryRouter>,
  )
}

for (const g of document.querySelectorAll<HTMLElement>('[data-gallery]')) gallery(g)

/**
 * A row of slides that scrolls sideways (swipe, trackpad or the dots). While it is on screen it moves on
 * by itself every few seconds; the active dot stretches and fills up as that time runs out. Touching it
 * pauses; after the last slide it stops and the button offers to play it again.
 */
function gallery(root: HTMLElement) {
  const track = root.querySelector<HTMLElement>('.tg-track')!
  const slides = [...track.querySelectorAll<HTMLElement>('.tg-slide')]
  const dots = [...root.querySelectorAll<HTMLButtonElement>('.tg-dot')]
  const play = root.querySelector<HTMLButtonElement>('.tg-play')!
  const DWELL = 6000
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches

  let active = 0
  let playing = !still
  let ended = false
  let visible = false
  let timer = 0
  let programmatic = 0 // ignore our own scrolling when working out what the user did

  const setActive = (i: number) => {
    active = i
    slides.forEach((s, j) => s.classList.toggle('is-active', j === i))
    dots.forEach((d, j) => {
      d.classList.toggle('is-active', j === i)
      d.setAttribute('aria-current', j === i ? 'true' : 'false')
    })
    restartProgress()
  }

  const restartProgress = () => {
    clearTimeout(timer)
    root.classList.remove('is-running')
    void root.offsetWidth // restart the fill animation
    if (!playing || !visible || ended) return
    root.classList.add('is-running')
    timer = window.setTimeout(() => {
      if (active < slides.length - 1) go(active + 1)
      else {
        ended = true
        playing = false
        paintButton()
        restartProgress()
      }
    }, DWELL)
  }

  const paintButton = () => {
    const state = ended ? 'replay' : playing ? 'pause' : 'play'
    play.dataset.state = state
    play.setAttribute('aria-label', state === 'pause' ? '暫停自動播放' : state === 'replay' ? '重新播放' : '自動播放')
  }

  // the slides line up with the page's left edge (the track's scroll-padding)
  const leftOf = (s: HTMLElement) => s.offsetLeft - (parseFloat(getComputedStyle(track).scrollPaddingLeft) || 0)

  const go = (i: number) => {
    programmatic = Date.now()
    track.scrollTo({ left: leftOf(slides[i]), behavior: still ? 'auto' : 'smooth' })
    setActive(i)
  }

  // which slide is at the left edge, as the user scrolls
  let settle = 0
  track.addEventListener('scroll', () => {
    clearTimeout(settle)
    settle = window.setTimeout(() => {
      const x = track.scrollLeft
      let best = 0
      slides.forEach((s, j) => {
        if (Math.abs(leftOf(s) - x) < Math.abs(leftOf(slides[best]) - x)) best = j
      })
      if (best !== active) setActive(best)
    }, 90)
  }, { passive: true })

  // the user taking over pauses the autoplay
  const userTook = () => {
    if (Date.now() - programmatic < 900 || !playing) return
    playing = false
    paintButton()
    restartProgress()
  }
  track.addEventListener('pointerdown', userTook)
  track.addEventListener('wheel', (e) => Math.abs(e.deltaX) > Math.abs(e.deltaY) && userTook(), { passive: true })

  dots.forEach((d, i) =>
    d.addEventListener('click', () => {
      ended = false
      go(i)
    }),
  )
  slides.forEach((s, i) => s.addEventListener('click', (e) => {
    // a peeking neighbour comes to the middle (its own links still work once it is there)
    if (i === active) return
    e.preventDefault()
    userTook()
    go(i)
  }))

  play.addEventListener('click', () => {
    if (ended) {
      ended = false
      playing = true
      paintButton()
      go(0)
      return
    }
    playing = !playing
    paintButton()
    restartProgress()
  })

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const i = Math.min(slides.length - 1, Math.max(0, active + (e.key === 'ArrowRight' ? 1 : -1)))
    if (i === active) return
    e.preventDefault()
    userTook()
    go(i)
  })

  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
    restartProgress()
  }, { threshold: 0.5 }).observe(track)

  root.style.setProperty('--tg-dwell', `${DWELL}ms`)
  root.classList.add('is-ready')
  paintButton()
  setActive(0)
}
