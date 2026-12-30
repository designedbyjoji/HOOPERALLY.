import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { rememberReturn, peekReturn, clearReturn } from './lib/returnTo'
import { HashRouter, Link, matchPath, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { StoreProvider, useStore } from './lib/store'
import { resumeLine, setAuthError, shouldResumeLine } from './lib/auth'
import { AppNav, UIProvider } from './components/ui'
import { CourtIntro, lessMotion, RallyOverlay } from './components/Loader'
import { playRally, useRally } from './lib/rally'
import { fontsReady } from './lib/fonts'
import { MessageBanner } from './components/MessageBanner'
import { GuideHint } from './components/GuideHint'
import { guideHintSeen } from './lib/guides'
import { Guide } from './pages/Guide'
import { RatingPrompts } from './components/RatingPrompts'
import { Login, Splash, Welcome } from './pages/Auth'
import { hideLaunchScreen } from './lib/native'
import { Home } from './pages/Home'
import { About } from './pages/About'
import { Explore } from './pages/Explore'
import { GameDetail } from './pages/GameDetail'
import { PublicGame } from './pages/PublicGame'
import { GameForm } from './pages/GameForm'
import { EditProfile, Friends, MyProfile, UserProfile } from './pages/Profile'
import { Records } from './pages/Records'
import { Chat, ChatList } from './pages/Chat'
import { Scoreboard } from './pages/Scoreboard'
import { Clipboard } from './pages/Clipboard'
import { GameCam } from './pages/GameCam'
import { GameEdit } from './pages/GameEdit'
import { TeamSplit } from './pages/TeamSplit'
import { PlayerCard } from './pages/PlayerCard'
import { CardShelf } from './pages/CardShelf'
import { StatTable } from './pages/StatTable'
import { Notifications } from './pages/Notifications'
import { FavoriteCourts } from './pages/FavoriteCourts'
import { ShoeCabinet } from './pages/ShoeCabinet'
import { Admin } from './pages/Admin'
import { Feedback } from './pages/Feedback'
import { EventSubmit } from './pages/EventSubmit'
import { MyEvents } from './pages/MyEvents'
import { useTransitionLocation } from './lib/pageTransition'
import { showsTabBar } from './lib/tabBar'
import { fitOrientation } from './lib/orientation'
import { endLiveScore } from './lib/liveScore'

/** 場邊工具 that work without an account (they keep everything on the device). */
const OPEN_TOOLS = ['/scoreboard', '/clipboard', '/teams']

function RequireAuth() {
  const { me } = useStore()
  const { pathname, search } = useLocation()
  if (!me) {
    // a shared game can be viewed without an account; joining asks to sign in
    const shared = matchPath('/game/:id', pathname)
    if (shared?.params.id) return <PublicGame id={shared.params.id} />
    if (OPEN_TOOLS.includes(pathname)) return <Outlet />
    rememberReturn(pathname + search)
    return <Navigate to="/login" replace />
  }
  if (!me.profileComplete && pathname !== '/welcome') return <Navigate to="/welcome" replace />
  if (peekReturn() === pathname + search) clearReturn() // arrived where the login was headed
  return <Outlet />
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { me } = useStore()
  if (!me) return <>{children}</>
  // signed in: back to the page that sent them here (a shared game), else home
  const next = peekReturn()
  return <Navigate to={next && me.profileComplete ? next : '/'} replace />
}

function Shell() {
  const { pathname } = useLocation()
  const { me } = useStore()
  const isTab = showsTabBar(pathname)
  // 使用說明 on the first visit; the other cards wait until it's answered
  const [hint, setHint] = useState(() => !guideHintSeen())
  const endHint = useCallback(() => setHint(false), [])
  return (
    <div className="shell">
      <AppNav hideOnPhone={!isTab} />
      <MessageBanner />
      {/* 球局評分 / 評價我們: cards the app puts up by itself */}
      {me && me.profileComplete && (hint ? <GuideHint onDone={endHint} /> : <RatingPrompts />)}
      <main className={'shell-main' + (isTab ? ' has-tabbar' : '')}>
        {/* 停權 after a report (管理後台): said once, on every page, with the way to appeal */}
        {me?.suspended && (
          <p className="suspended-note" role="status">
            你的帳號因違反服務條款已被停權，暫時無法發起或加入球局、傳送訊息與加好友。如有疑問，請到「<Link to="/me/feedback">聯繫開發者</Link>」申訴。
          </p>
        )}
        {/* keyed by page so each page plays its slide-in (index.css, "page transitions") */}
        <div key={pathname} className="page-enter">
          <Outlet />
        </div>
      </main>
    </div>
  )
}

/** Finishes a LINE login when LINE redirects back here (or when opened inside the LINE app). */
function useLineResume(): boolean {
  const { refresh } = useStore()
  const [pending, setPending] = useState(shouldResumeLine)
  useEffect(() => {
    if (!pending) return
    resumeLine()
      .then((signedIn) => {
        if (!signedIn) return
        setPending(false) // the app draws underneath while the court plays (RallyHost)
        return playRally({ working: '登入中', failed: '登入失敗' }, async () => {
          const u = await refresh()
          return u && { done: u.profileComplete ? '歡迎回來' : '歡迎加入', go: () => (location.hash = u.profileComplete ? '#/' : '#/welcome') }
        }).then((ok) => {
          if (!ok) setAuthError('LINE 登入失敗，請稍後再試')
        })
      })
      .catch((e: Error) => setAuthError(e.message || 'LINE 登入失敗，請稍後再試'))
      .finally(() => setPending(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return pending
}

function Root() {
  const [splash, setSplash] = useState(() => !sessionStorage.getItem('hooperally.splashed'))
  // after the cover, the court animation plays once over the app (already drawn underneath)
  const [intro, setIntro] = useState(false)
  const endSplash = useCallback(() => {
    sessionStorage.setItem('hooperally.splashed', '1')
    setSplash(false)
    if (!lessMotion()) setIntro(true)
  }, [])
  const endIntro = useCallback(() => setIntro(false), [])
  const resumingLine = useLineResume()
  const { loading, loadError } = useStore()
  // the app is only drawn once the brand fonts are in (lib/fonts), so its text doesn't jump size
  const [fonts, setFonts] = useState(false)
  useEffect(() => {
    fontsReady.then(() => setFonts(true))
  }, [])
  // in the app: the cover takes the launch screen down itself (Splash); any other first page does it here
  const cover = resumingLine || loading || !fonts || (splash && !loadError)
  useEffect(() => {
    if (!cover) requestAnimationFrame(hideLaunchScreen)
  }, [cover])

  if (resumingLine || loading || !fonts) return <Splash />
  if (loadError) {
    return (
      <div className="screen narrow">
        <p className="form-error" role="alert">{loadError}</p>
        <button className="btn btn-primary btn-block" onClick={() => location.reload()}>重新整理</button>
      </div>
    )
  }
  if (splash) return <Splash onDone={endSplash} />

  return (
    <>
      <HashRouter>
        <AppRoutes />
      </HashRouter>
      {intro && <CourtIntro onDone={endIntro} />}
      <RallyHost />
    </>
  )
}

/** The court animation for signing in (lib/rally), above whatever page is underneath. */
function RallyHost() {
  const r = useRally()
  return r && <RallyOverlay phase={r.phase} working={r.working} done={r.done} failed={r.failed} />
}

/** The routes, rendered at a location that trails the real one so page changes can animate. */
function AppRoutes() {
  const location = useTransitionLocation()
  // the real page, not the trailing one: the screen turns (or locks upright) as the page changes
  const { pathname } = useLocation()
  useEffect(() => fitOrientation(pathname), [pathname])
  // the app opened somewhere other than 計分版 (it was closed with the scoreboard on the Lock Screen):
  // take the Live Activity down. Not when the app is only woken in the background by its buttons.
  useEffect(() => {
    if (pathname !== '/scoreboard' && document.visibilityState === 'visible') endLiveScore()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <Routes location={location}>
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route element={<RequireAuth />}>
        <Route path="/welcome" element={<Welcome />} />
        {/* full screen camera: no nav. The box is what the page slide moves the camera out of (lib/pageTransition.ts) */}
        <Route path="/gamecam" element={<div key="cam" className="cam-route"><GameCam /></div>} />
        {/* each its own box (key): the slide moves the old page's nodes out, so React mustn't reuse the box */}
        <Route path="/gamecam/edit" element={<div key="edit" className="cam-route"><GameEdit /></div>} />
        <Route element={<Shell />}>
          <Route path="/" element={<Home />} />
          <Route path="/explore" element={<Explore />} />
          <Route path="/create" element={<GameForm />} />
          <Route path="/me" element={<MyProfile />} />
          <Route path="/game/:id" element={<GameDetail />} />
          <Route path="/game/:id/edit" element={<GameForm />} />
          <Route path="/me/edit" element={<EditProfile />} />
          <Route path="/me/friends" element={<Friends />} />
          <Route path="/me/records" element={<Records />} />
          <Route path="/me/playlists" element={<Navigate to="/me" replace state={{ shelf: 'playlists' }} />} />
          <Route path="/me/courts" element={<FavoriteCourts />} />
          <Route path="/me/shoes" element={<ShoeCabinet />} />
          <Route path="/me/cards" element={<CardShelf />} />
          <Route path="/me/feedback" element={<Feedback />} />
          <Route path="/events/new" element={<EventSubmit />} />
          <Route path="/me/events" element={<MyEvents />} />
          <Route path="/me/events/:id/edit" element={<EventSubmit key="edit" />} />
          <Route path="/user/:id" element={<UserProfile />} />
          <Route path="/chats" element={<ChatList />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/guide" element={<Guide />} />
          <Route path="/about" element={<About />} />
          <Route path="/scoreboard" element={<Scoreboard />} />
          <Route path="/clipboard" element={<Clipboard />} />
          <Route path="/teams" element={<TeamSplit />} />
          <Route path="/card" element={<PlayerCard />} />
          <Route path="/stats" element={<StatTable />} />
          <Route path="/chat/:userId" element={<Chat />} />
          <Route path="/admin" element={<Admin />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <UIProvider>
        <Root />
      </UIProvider>
    </StoreProvider>
  )
}
