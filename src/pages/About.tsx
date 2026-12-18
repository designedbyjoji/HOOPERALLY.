import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FigmaPerson, IconArrowUpRight, IconBack, IconBallPlus, IconMapSolid, IconMusic } from '../components/Icons'
import { MUSIC_SERVICE } from '../lib/playlists'
import type { Playlist, Shoe, User } from '../types'
import { ShoeCard } from './ShoeCabinet'
import { INTENSITY_SCALE, PlayerCard } from './Profile'
import { Court } from './Clipboard'
import { MiniCardMaker, MiniGameCam, MiniStatTable, MiniTeamSplit } from './AboutDemos'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import courtImg from '../assets/court.webp'
import dbjSvg from '../assets/DBJ.svg'
import modelAvatar from '../assets/model-avatar.png'

/* The staircase of courts behind the page: two offset layers of one tile.
   Width is set here; the height follows the image (840 × 447). */
const TILE_W = 150
const TILE_H = (TILE_W * 447) / 840

/** The example player on the 球員卡 preview (not the signed-in user). */
const SAMPLE_PLAYER: User = {
  id: 'about-sample',
  handle: 'hooper',
  displayName: 'Hooper George',
  provider: 'line',
  providerId: '',
  avatarUrl: modelAvatar,
  profileComplete: true,
  gender: 'male',
  height: 196,
  weight: 95,
  positions: ['F', 'C'],
  intensity: 'high',
  showBasicInfo: true,
  showShoes: false,
  avatarHue: 0,
  createdAt: 0,
}

/** The example 球局歌單 and pair of shoes on the 05 preview. */
const SAMPLE_PLAYLIST: Pick<Playlist, 'title' | 'service'> = { title: 'Game Night Warm-Up', service: 'spotify' }
const SAMPLE_SHOE: Shoe = { id: 'about-sample', brand: 'HOOPERALLY.', model: 'Rally 01', isDefault: true, createdAt: 0 }

/* the five T1 pieces on the 戰術板 preview, as % of the court */
const PIECES = [
  { n: 1, x: 25, y: 15 },
  { n: 2, x: 9, y: 34 },
  { n: 5, x: 21, y: 50 },
  { n: 4, x: 12, y: 73 },
  { n: 3, x: 22, y: 89 },
]

function FeatureHead({ no, kicker }: { no: string; kicker: string }) {
  return (
    <div className="bento-top">
      <span className="bento-no">{no}</span>
      <span className="bento-kicker">{kicker}</span>
    </div>
  )
}

function Go({ children }: { children: ReactNode }) {
  return (
    <span className="bento-go">
      {children}
      <IconArrowUpRight width={16} height={16} />
    </span>
  )
}

/** Points a basket is worth in the demo: mostly twos, now and then a three or a free throw. */
const DEMO_POINTS = [2, 2, 2, 3, 1]
const CLOCK_START = 15 * 60
/** the demo starts a new game once a team gets here, so the scores stay two digits */
const GAME_TO = 60
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

/** 計分板 preview: once in view the clock runs and the two teams take turns scoring. */
function MiniScoreboard() {
  const ref = useRef<HTMLAnchorElement>(null)
  const [running, setRunning] = useState(false)
  const [left, setLeft] = useState(CLOCK_START)
  const [score, setScore] = useState({ away: 0, home: 0 })
  const [bump, setBump] = useState({ away: 0, home: 0 })

  // run only while on screen (and not at all with reduced motion)
  useEffect(() => {
    const el = ref.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let start = 0
    const io = new IntersectionObserver(([e]) => {
      clearTimeout(start)
      if (e.isIntersecting) start = window.setTimeout(() => setRunning(true), 700) // a beat, then "press play"
      else setRunning(false)
    }, { threshold: 0.4 })
    io.observe(el)
    return () => {
      clearTimeout(start)
      io.disconnect()
    }
  }, [])

  // the clock; at 0:00 the game starts over
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      setLeft((l) => {
        if (l > 1) return l - 1
        setScore({ away: 0, home: 0 })
        return CLOCK_START
      })
    }, 1000)
    return () => clearInterval(id)
  }, [running])

  // baskets, alternating sides
  useEffect(() => {
    if (!running) return
    let team: 'away' | 'home' = Math.random() < 0.5 ? 'away' : 'home'
    let id = 0
    const next = () => {
      id = window.setTimeout(() => {
        const t = team
        const pts = DEMO_POINTS[Math.floor(Math.random() * DEMO_POINTS.length)]
        setScore((s) => (s.away >= GAME_TO || s.home >= GAME_TO ? { away: 0, home: 0 } : { ...s, [t]: s[t] + pts }))
        setBump((b) => ({ ...b, [t]: b[t] + 1 }))
        team = t === 'away' ? 'home' : 'away'
        next()
      }, 1600 + Math.random() * 1600)
    }
    next()
    return () => clearTimeout(id)
  }, [running])

  return (
    <Link ref={ref} to="/scoreboard" className="bento-art art-sb" aria-label="計分板">
      <span className="msb-team away" aria-hidden>AWAY</span>
      <span className="msb-pill" aria-hidden>
        {(['away', 'home'] as const).map((t) => (
          <span key={t} className="msb-score">
            <b key={bump[t]} className={bump[t] ? 'bump' : undefined}>{score[t]}</b>
          </span>
        ))}
        <span className="msb-clock">
          <span className="msb-time">{clock(left)}</span>
          <svg viewBox="0 0 56 56">
            <circle cx="28" cy="28" r="28" fill="currentColor" />
            {running ? (
              <>
                <rect x="19.5" y="17.5" width="6" height="21" rx="1.5" fill="#fff" />
                <rect x="30.5" y="17.5" width="6" height="21" rx="1.5" fill="#fff" />
              </>
            ) : (
              <path d="M22 17.5v21l17-10.5z" fill="#fff" />
            )}
          </svg>
        </span>
      </span>
      <span className="msb-team home" aria-hidden>HOME</span>
    </Link>
  )
}

/** 核心功能一覽: each card shows the feature's own UI and opens its page. */
function Features() {
  return (
    <div className="ab-bento">
      <Link to="/explore" className="bento" data-reveal data-replay style={{ '--i': 0 } as CSSProperties}>
        <FeatureHead no="01" kicker="MAP & LEVELS" />
        <div className="bento-art art-scale" aria-hidden>
          <div className="set-scale">
            <span className="set-scale-line" />
            {INTENSITY_SCALE.map((it) => (
              <span key={it.id} className={`set-level lv-${it.id}` + (SAMPLE_PLAYER.intensity === it.id ? ' on' : '')}>
                <span className="set-dot">{it.dot}</span>
                <span className="set-desc">{it.text}</span>
              </span>
            ))}
          </div>
        </div>
        <h3 className="bento-title">球局地圖與精準分級</h3>
        <p className="bento-body">透過地圖與 LO / M / HI 三級競技強度篩選，無論你想輕鬆流汗還是全場高強度對決，都能找到節奏最合拍的場次。</p>
        <Go>打開球局地圖</Go>
      </Link>

      <Link to="/create" className="bento" data-reveal data-replay style={{ '--i': 1 } as CSSProperties}>
        <FeatureHead no="02" kicker="ONE-TAP RALLY" />
        <div className="bento-art art-seats" aria-hidden>
          <div className="sum-row">
            <div>
              <h4 className="sum-label">人數限制</h4>
              <div className="sum-value">
                <span className="num">6</span>
                <span className="unit">人</span>
              </div>
            </div>
            <div className="art-seats-side">
              <span className="people seats">
                {Array.from({ length: 6 }, (_, i) => (
                  <span key={i} className={'seat' + (i > 0 ? ' fill' : '')} style={{ '--i': 5 - i } as CSSProperties}>
                    <FigmaPerson />
                  </span>
                ))}
              </span>
              <span className="gd-people-count">5人已加入 ›</span>
            </div>
          </div>
        </div>
        <h3 className="bento-title">一鍵開局與自動候補</h3>
        <p className="bento-body">主揪建立球局後，名額進度即時更新；遇到臨時取消時，系統自動通知候補球友遞補，告別群組接龍算錯人的混亂。</p>
        <Go>建立球局</Go>
      </Link>

      <article className="bento bento-wide" data-reveal data-replay style={{ '--i': 0 } as CSSProperties}>
        <FeatureHead no="03" kicker="COURTSIDE KIT" />
        <div className="art-kit art-tools">
          <MiniScoreboard />
          <Link to="/clipboard" className="bento-art art-cb" aria-label="戰術板">
            <span className="mcb-court" aria-hidden>
              <Court wide />
              <span className="mcb-logo">
                HOOPER.
                <br />
                RALLY.
              </span>
              {PIECES.map((p, i) => (
                <span key={p.n} className="mcb-piece" style={{ left: `${p.x}%`, top: `${p.y}%`, '--i': i } as CSSProperties}>
                  {p.n}
                </span>
              ))}
            </span>
          </Link>
          <MiniTeamSplit />
          <MiniStatTable />
          <MiniGameCam />
        </div>
        <h3 className="bento-title">場邊實戰工具箱</h3>
        <p className="bento-body">內建高對比現場計分板與戰術板，分隊器一鍵隨機分好隊伍，紀錄台即時記下每位球員的完整數據，賽事錄影還能把計分條直接錄進影片裡。從賽前分隊、場上調度到賽後結算，一支手機搞定整晚比賽。</p>
        <nav className="bento-links" aria-label="場邊工具">
          <Link to="/scoreboard"><Go>計分板</Go></Link>
          <Link to="/clipboard"><Go>戰術板</Go></Link>
          <Link to="/teams"><Go>分隊器</Go></Link>
          <Link to="/stats"><Go>紀錄台</Go></Link>
          <Link to="/gamecam"><Go>賽事錄影</Go></Link>
        </nav>
      </article>

      <article className="bento bento-wide bento-me" data-reveal style={{ '--i': 0 } as CSSProperties}>
        <FeatureHead no="04" kicker="HOOPER CARD" />
        <div className="art-me" aria-hidden>
          <PlayerCard user={SAMPLE_PLAYER} own={false} />
        </div>
        <MiniCardMaker />
        <div className="bento-me-text">
          <h3 className="bento-title">專屬 HOOPER 檔案</h3>
          <p className="bento-body">自動累積個人實戰勝率、出賽場次與「實戰球鞋櫃」輪替紀錄，把每一場揮汗的足跡，都變成屬於你的籃球履歷。還能用球員卡生成器，放上自己的實戰照片、球隊配色與賽季數據，做一張正反兩面的專屬球卡，收進休息室的「球員卡收藏」。</p>
          <nav className="bento-links" aria-label="HOOPER 檔案">
            <Link to="/me"><Go>查看我的檔案</Go></Link>
            <Link to="/card"><Go>球員卡生成器</Go></Link>
          </nav>
        </div>
      </article>

      <article className="bento bento-wide" data-reveal style={{ '--i': 0 } as CSSProperties}>
        <FeatureHead no="05" kicker="BEAT & SHOES" />
        <div className="art-kit art-gear">
          <Link to="/me/playlists" className="bento-art art-pl" aria-label="球局歌單">
            {/* the card of /me/playlists */}
            <span className="pl-card" aria-hidden>
              <span className="pl-cover pl-cover-empty"><IconMusic width={26} height={26} /></span>
              <span className="pl-text">
                <b>{SAMPLE_PLAYLIST.title}</b>
                <span>{MUSIC_SERVICE[SAMPLE_PLAYLIST.service].name}</span>
              </span>
              <span className={'spotify-btn pl-open ' + MUSIC_SERVICE[SAMPLE_PLAYLIST.service].className}>
                在 {MUSIC_SERVICE[SAMPLE_PLAYLIST.service].name} 打開 <IconArrowUpRight width={14} height={14} />
              </span>
            </span>
          </Link>
          <Link to="/me/shoes" className="bento-art art-sh" aria-label="實戰球鞋櫃">
            <span aria-hidden>
              <ShoeCard s={SAMPLE_SHOE} />
            </span>
          </Link>
        </div>
        <h3 className="bento-title">球局歌單與實戰球鞋櫃</h3>
        <p className="bento-body">把熱身到收操的節奏存成球局歌單，一鍵在 Spotify、Apple Music 或 YouTube Music 打開；實戰球鞋櫃則收好你輪替上場的每一雙鞋，主戰球鞋排在最前面，也能選擇要不要展示在個人檔案上。</p>
        <nav className="bento-links" aria-label="歌單與球鞋">
          <Link to="/me/playlists"><Go>球局歌單</Go></Link>
          <Link to="/me/shoes"><Go>實戰球鞋櫃</Go></Link>
        </nav>
      </article>
    </div>
  )
}

/** How long the longest in-place animation (strike-through, scale, seats, pieces) takes. */
const REPLAY_ANIM_MS = 2000
/** The pause after it ends before it plays again. */
const REPLAY_PAUSE_MS = 10_000

/** Scroll-linked motion: the court field drifts, [data-scrub] sections get --t (0 → 1)
    while they pass through the viewport, and [data-reveal] blocks fade in once seen.
    Inside those, [data-replay] blocks get .anim for their own animation, which plays again
    10 s after it ends for as long as the block stays on screen. */
function useScrollMotion(root: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = root.current
    if (!el) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const field = el.querySelector<HTMLElement>('.ab-field')
    const scrubs = [...el.querySelectorAll<HTMLElement>('[data-scrub]')]

    let raf = 0
    const update = () => {
      raf = 0
      const vh = window.innerHeight
      const sy = window.scrollY
      if (field && !reduce) {
        // drift up the staircase; the modulo keeps the tiled layer seamless
        const x = (sy * 0.16) % TILE_W
        const y = (sy * 0.4) % TILE_H
        field.style.transform = `translate3d(${-x}px, ${-y}px, 0)`
      }
      for (const s of scrubs) {
        const r = s.getBoundingClientRect()
        const span = r.height - vh
        const t = reduce ? 1 : span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0
        s.style.setProperty('--t', t.toFixed(4))
      }
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)

    const visible = new Set<Element>()
    const timers = new Map<Element, number>()
    // back to the start with transitions off, then .anim again so it all plays once more
    const replay = (n: Element) => {
      if (visible.has(n)) {
        n.classList.add('anim-reset')
        n.classList.remove('anim')
        void (n as HTMLElement).offsetWidth
        n.classList.remove('anim-reset')
        n.classList.add('anim')
      }
      timers.set(n, window.setTimeout(() => replay(n), REPLAY_ANIM_MS + REPLAY_PAUSE_MS))
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const n = e.target
          if (!e.isIntersecting) {
            visible.delete(n)
            continue
          }
          visible.add(n)
          if (n.classList.contains('in')) continue
          n.classList.add('in')
          if (!n.hasAttribute('data-replay')) {
            io.unobserve(n)
            continue
          }
          n.classList.add('anim')
          if (!reduce) timers.set(n, window.setTimeout(() => replay(n), REPLAY_ANIM_MS + REPLAY_PAUSE_MS))
        }
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.15 },
    )
    el.querySelectorAll('[data-reveal]').forEach((n) => io.observe(n))

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      io.disconnect()
      timers.forEach((t) => clearTimeout(t))
    }
  }, [root])
}

/** 關於 HOOPERALLY. 球聚 — opened from the card on Home. */
export function About() {
  const nav = useNavigate()
  const root = useRef<HTMLDivElement>(null)
  // The app keeps the window's scroll between pages, so this would open partway down (mid-animation).
  // A layout effect runs before the first paint and before useScrollMotion reads scrollY.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [])
  useScrollMotion(root)

  return (
    <div
      ref={root}
      className="about"
      style={{ '--court': `url("${courtImg}")`, '--tw': `${TILE_W}px`, '--th': `${TILE_H}px` } as CSSProperties}
    >
      <div className="ab-bg" aria-hidden>
        <div className="ab-tilt">
          <div className="ab-field" />
        </div>
      </div>

      <div className="ab-top">
        <button type="button" className="ab-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
          <IconBack width={24} height={24} />
        </button>
      </div>

      {/* the splash: the court flies toward you as you scroll */}
      <section className="ab-hero" data-scrub>
        <div className="ab-stage">
          <h1 className="ab-hero-mark">
            <img src={wordmarkSvg} alt="HOOPERALLY." />
          </h1>
          <img className="ab-hero-court" src={courtImg} alt="" />
          <img className="ab-hero-credit" src={dbjSvg} alt="Designed by Joji Co., Ltd presents" />
          <p className="ab-hint" aria-hidden>
            SCROLL
            <span />
          </p>
        </div>
      </section>

      {/* 01 the name: HOOPER + RALLY slide together, then become the wordmark */}
      <section className="ab-name" data-scrub aria-label="品牌名稱">
        <div className="ab-stage">
          <p className="ab-kicker">01 · ORIGIN</p>
          <div className="ab-eq">
            <span className="eq-word eq-l">
              <b>HOOPER</b>
              <small>(n.) 打籃球的人</small>
            </span>
            <span className="eq-plus">+</span>
            <span className="eq-word eq-r">
              <b>RALLY</b>
              <small>(v.) 聚集；集結</small>
            </span>
          </div>
          <div className="ab-eq-result">
            {/* the white wordmark SVG, filled with the accent through a mask */}
            <span className="eq-mark" role="img" aria-label="HOOPERALLY." style={{ '--mark': `url("${wordmarkSvg}")` } as CSSProperties} />
            <span className="eq-zh">球聚</span>
          </div>
        </div>
      </section>

      <div className="ab-col">
        <section className="ab-story">
          <h2 className="ab-headline" data-reveal>
            讓找球打這件事，
            <br />
            回歸純粹與簡單。
          </h2>
          <p className="ab-p" data-reveal>
            每次下班下課想打場室內球，總要在十幾個 FB 社團和 LINE 群組裡大海撈針——
          </p>
          <ul className="ab-frictions">
            {['貼文洗得太快', '不知道場地還缺幾個人', '報了名到現場才發現強度落差太大'].map((f, i) => (
              <li key={f} data-reveal data-replay style={{ '--i': i } as CSSProperties}>
                <span className="fr-no">{String(i + 1).padStart(2, '0')}</span>
                <span className="fr-text">{f}</span>
              </li>
            ))}
          </ul>
          <p className="ab-p" data-reveal>
            <strong>HOOPERALLY. 球聚</strong>
            就是為了解決這些「打球前的摩擦」而生。我們把零散的約球資訊標準化，讓時間、地點、費用與強度一目了然，一鍵卡位就能直接上場打球。
          </p>
        </section>

        <section className="ab-features" aria-labelledby="ab-features-title">
          <header className="ab-sec-head" data-reveal>
            <p className="ab-kicker">02 · FEATURES</p>
            <h2 id="ab-features-title" className="ab-sec-title">
              核心功能一覽
            </h2>
          </header>
          <Features />
        </section>

        <section className="ab-thanks" data-reveal aria-label="特別致謝">
          <p className="ab-kicker">03 · SPECIAL THANKS</p>
          <p className="thanks-name">
            特別感謝 <strong>H.Y. Lee</strong> 先生。
          </p>
          <p className="thanks-body">
            這個平台的最初靈感源自於 Lee 先生的發想與拋磚引玉，讓「做一個真正懂台灣球友痛點的約球工具」從一句閒聊，一步步變成眼前這個能實際運作的產品。
          </p>
        </section>

        <section className="ab-next" data-reveal aria-labelledby="ab-next-title">
          <p className="ab-kicker">YOU. NEXT UP.</p>
          <h2 id="ab-next-title" className="ab-sec-title">
            下一場球，輪到你了
          </h2>
          <div className="next-links">
            <Link to="/create" className="next-link next-link-primary">
              <IconBallPlus width={30} height={26} />
              <span>發起球局</span>
              <IconArrowUpRight width={18} height={18} />
            </Link>
            <Link to="/explore" className="next-link">
              <IconMapSolid width={26} height={26} />
              <span>球局地圖</span>
              <IconArrowUpRight width={18} height={18} />
            </Link>
          </div>
        </section>

        <footer className="ab-credits" data-reveal>
          <div className="hf-marks">
            <img className="hf-wordmark" src={wordmarkSvg} alt="HOOPERALLY." />
            <span className="hf-divider" aria-hidden />
            <img className="hf-credit" src={dbjSvg} alt="Designed by Joji Co., Ltd presents" />
          </div>
          <p className="hf-copy">© 2026 Designed by Joji Co., Ltd. All Rights Reserved.</p>
        </footer>
      </div>
    </div>
  )
}
