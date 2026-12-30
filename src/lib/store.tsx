/**
 * Client data layer. Data lives in Postgres behind /api (see api/); this keeps a copy of
 * what the signed-in user can see, in the `DB` shape the pages and selectors use.
 * Reads: GET /api/state (on load, after sign-in, every few seconds).
 * Writes: POST /api/action, whose response carries the fresh state.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { forgetLastAccount, rememberLastAccount } from './lastAccount'
import type { ReactNode } from 'react'
import type { CardReportReason, DB, Game, Gender, Intensity, Message, Position, Result, User, UserReportReason } from '../types'
import { forgetProvider, providerSignOut } from './auth'
import { fetchAccounts, postSwitch } from './accounts'
import { ALL_DISTRICTS } from './districts'
import type { PlaceDetails } from './places'
import { existingSubscription, handleTappedPush, isPushOn, subscribePush, unsubscribePush } from './push'
import { apiUrl } from './native'
import { useLiveGame } from './liveGame'

const LOCATION_KEY = 'hooperally.location'

export interface UserLocation {
  label: string
  lat: number
  lng: number
}

/** All of Taipei and New Taipei's districts (see districts.ts). The first is not the default: 大安區 is. */
export const PRESET_LOCATIONS: UserLocation[] = ALL_DISTRICTS
const DEFAULT_LOCATION = ALL_DISTRICTS.find((l) => l.label.startsWith('大安區'))!

function loadLocation(): UserLocation {
  try {
    const raw = localStorage.getItem(LOCATION_KEY)
    if (raw) {
      const l = JSON.parse(raw) as UserLocation
      // older saves spelled the city 台北市
      return { ...l, label: l.label.replace('台北市', '臺北市') }
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_LOCATION
}

export interface ProfileInput {
  displayName: string
  gender: Gender
  /** 選填: null when not filled in */
  height: number | null
  weight: number | null
  positions: Position[]
  intensity: Intensity
  handle?: string
  /** A photo picked on the device (JPEG data URL). */
  avatarUrl?: string
  avatarHue?: number
  showBasicInfo?: boolean
}

export type GameInput = Omit<Game, 'id' | 'hostId' | 'playerIds' | 'createdAt'>

export type Ok<T = undefined> = { ok: true; value: T } | { ok: false; error: string }

const EMPTY_DB: DB = { users: [], courts: [], games: [], friendships: [], messages: [], results: [], playlists: [], favoriteCourts: [], shoes: [], shoeModels: [], cards: [], events: [], myEvents: [], blocked: [] }

/**
 * How often to pull fresh data (new players, messages…) while the page is visible. Every open app polls,
 * so this sets most of the database's load: keep it slow, and fast only where it matters (an open chat).
 */
const POLL_MS = 15_000
const FAST_POLL_MS = 5_000

interface Store {
  db: DB
  me: User | null
  /** True until the first load has finished (signed in or not). */
  loading: boolean
  /** Set when the first load failed for a reason other than being signed out. */
  loadError: string | null
  location: UserLocation
  setLocation: (l: UserLocation) => void
  /** Reload from the server, e.g. right after signing in. Resolves to the signed-in user, if any. */
  refresh: () => Promise<User | null>
  /** Basketball profile filled in once, right after the first login. */
  completeProfile: (input: ProfileInput) => Promise<Ok>
  /**
   * Sign the active account out of this device. When other accounts are signed in here (多帳號), the
   * next one takes over: resolves to it, or to null when none is left (then show the login page).
   */
  logout: () => Promise<User | null>
  /** 切換帳號 to another account signed in on this device. */
  switchAccount: (userId: string) => Promise<Ok>
  /** 新增帳號: leave the active account signed in, but step out of it so the login page can add another. */
  addAccount: () => Promise<Ok>
  /** 刪除帳號: deletes the account and everything in it on the server, then signs out here. */
  deleteAccount: () => Promise<Ok>
  isHandleTaken: (handle: string) => boolean
  /**
   * A player outside what /api/state sends (it carries only those who concern the signed-in user):
   * fetched and then kept in db.users. Resolves to null when there is no such player.
   */
  loadUser: (id: string) => Promise<User | null>
  /** Search every player by name or handle (up to 40). The results are kept in db.users too. */
  searchUsers: (q: string) => Promise<User[]>
  /** Poll every few seconds instead of every 15 until the returned function is called (an open chat). */
  pollFast: () => () => void
  updateMe: (patch: Partial<Omit<User, 'id' | 'provider' | 'providerId' | 'createdAt' | 'email' | 'profileComplete' | 'height' | 'weight'> & { height: number | null; weight: number | null }>) => Promise<Ok>
  /** Resolves to the new game's id. */
  createGame: (input: GameInput) => Promise<Ok<string>>
  updateGame: (id: string, input: GameInput) => Promise<Ok>
  cancelGame: (id: string) => Promise<Ok>
  joinGame: (id: string) => Promise<Ok>
  leaveGame: (id: string) => Promise<Ok>
  setResult: (gameId: string, result: Result | null) => Promise<Ok>
  sendFriendRequest: (toId: string) => Promise<Ok>
  acceptFriend: (fromId: string) => Promise<Ok>
  removeFriend: (otherId: string) => Promise<Ok>
  blockUser: (userId: string) => Promise<Ok>
  unblockUser: (userId: string) => Promise<Ok>
  sendMessage: (toId: string, msg: Pick<Message, 'kind' | 'text' | 'gameId'> & { replyToId?: string }) => Promise<Ok>
  /** 轉傳: a copy of one message of my conversations to several players */
  forwardMessage: (messageId: string, toIds: string[]) => Promise<Ok>
  /** 收回: one of my messages, gone for both */
  unsendMessage: (messageId: string) => Promise<Ok>
  /** 為自己刪除: hidden for me only */
  hideMessage: (messageId: string) => Promise<Ok>
  /** 刪除對話: the whole conversation so far, for me only */
  deleteThread: (otherId: string) => Promise<Ok>
  setThreadPinned: (otherId: string, pinned: boolean) => Promise<Ok>
  /** 靜音: no push for this conversation */
  setThreadMuted: (otherId: string, muted: boolean) => Promise<Ok>
  shareGame: (gameId: string, toIds: string[]) => Promise<Ok>
  /** 分享球員卡: one of your own kept cards, to several players in chat */
  shareCard: (cardId: string, toIds: string[]) => Promise<Ok>
  /** Import a Spotify / Apple Music / YouTube Music playlist or album from its link. Resolves to the new playlist's id. */
  addPlaylist: (url: string, isPublic: boolean) => Promise<Ok<string>>
  setPlaylistPublic: (id: string, isPublic: boolean) => Promise<Ok>
  setDefaultPlaylist: (id: string) => Promise<Ok>
  removePlaylist: (id: string) => Promise<Ok>
  /** Save a Google Maps place as a court (or find the one already saved). Resolves to its court id. */
  addPlace: (place: PlaceDetails) => Promise<Ok<string>>
  addFavoriteCourt: (courtId: string) => Promise<Ok>
  setDefaultFavoriteCourt: (courtId: string) => Promise<Ok>
  removeFavoriteCourt: (courtId: string) => Promise<Ok>
  /** Add a pair to 實戰球鞋櫃. photo is a JPEG data URL. Resolves to the new shoe's id. */
  addShoe: (shoe: ShoeInput) => Promise<Ok<string>>
  /** photo: a new data URL, null to remove it, or left out to keep it. */
  updateShoe: (id: string, shoe: { brand: string; model: string; photo?: string | null }) => Promise<Ok>
  setDefaultShoe: (id: string) => Promise<Ok>
  setShoePublic: (id: string, isPublic: boolean) => Promise<Ok>
  removeShoe: (id: string) => Promise<Ok>
  /** 球員卡收藏: keep a finished card (its two pictures as JPEG data URLs). Resolves to its id. */
  addCard: (card: { name: string; team: string; number: string; front: string; back: string; isPublic: boolean }) => Promise<Ok<string>>
  setCardPublic: (id: string, isPublic: boolean) => Promise<Ok>
  setCardInfo: (id: string, info: { name: string; team: string; number: string }) => Promise<Ok>
  removeCard: (id: string) => Promise<Ok>
  /** 檢舉 another player's public card */
  reportCard: (id: string, reason: CardReportReason) => Promise<Ok>
  /** 檢舉 a player, or one of their messages to me (messageId). */
  reportUser: (userId: string, reason: UserReportReason, note: string, messageId?: string) => Promise<Ok>
  /** 聯繫開發者: send a suggestion or bug report (read in 管理後台) */
  sendFeedback: (kind: 'idea' | 'bug' | 'other' | 'app', body: string) => Promise<Ok>
  /** 球局評分: 1–5 for a game that ended, or null for closing it without rating (not asked again). */
  rateGame: (gameId: string, score: number | null) => Promise<Ok>
  /** 認識新球友: friend these players of a game at once (accepts their requests). Resolves to how many were sent or accepted. */
  addGameFriends: (gameId: string, toIds: string[]) => Promise<Ok<number>>
  /** 評價我們: up (likes the app), down, or dismiss (closed). */
  answerAppReview: (answer: 'up' | 'down' | 'dismiss') => Promise<Ok>
  /** 賽事刊登: ask for a card on Home (an admin reviews it). image is a JPEG data URL. Resolves to its id. */
  submitEvent: (input: EventSubmission) => Promise<Ok<string>>
  /** Change one of your own 賽事刊登 (waiting for review, or 退回修改) and send it for review again. image: only a new one. */
  updateEvent: (id: string, input: EventSubmission) => Promise<Ok>
  /** Take back one of your own 賽事刊登 (waiting for review, or on Home). */
  withdrawEvent: (id: string) => Promise<Ok>
  /** Chat notifications on this device (see lib/push.ts). */
  pushOn: boolean
  enablePush: () => Promise<Ok>
  disablePush: () => Promise<Ok>
}

export interface ShoeInput {
  brand: string
  model: string
  photo?: string
  isPublic: boolean
}

/** What the 賽事刊登 form sends (api/action.ts submitEvent). */
export interface EventSubmission {
  title: string
  subtitle: string
  tagline1: string
  tagline2: string
  /** the 主視覺, a JPEG data URL (src/lib/events.ts); when editing, empty keeps the current one */
  image: string
  url: string
  organizer: string
  contact: string
  startsOn: string
  endsOn: string
  note: string
  /** agreed to the 刊登授權 */
  consent: boolean
}

interface ServerState extends Omit<DB, 'shoeModels'> {
  me: string
  /** Only in the first load's response. */
  shoeModels?: DB['shoeModels']
}

const StoreContext = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [serverDb, setDb] = useState<DB>(EMPTY_DB)
  // Players fetched on demand (search, a profile opened from a link), by id.
  const [extraUsers, setExtraUsers] = useState<Record<string, User>>({})
  const [meId, setMeId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [location, setLocationState] = useState<UserLocation>(loadLocation)

  // Responses can arrive out of order (a slow poll after an action). Only apply the newest request's.
  const seq = useRef(0)
  const applied = useRef(0)
  // shoeModels are asked for until a response carries them (the first load), then kept
  const modelsLoaded = useRef(false)
  const lastRefresh = useRef(0)
  const apply = useCallback((n: number, state: ServerState | null) => {
    if (n < applied.current) return
    applied.current = n
    if (state) {
      const { me, ...rest } = state
      // shoeModels only come with the first load (see refresh): keep them
      setDb((prev) => ({ ...rest, shoeModels: rest.shoeModels ?? prev.shoeModels }))
      setMeId(me)
    } else {
      setDb(EMPTY_DB)
      setExtraUsers({})
      setMeId(null)
      modelsLoaded.current = false
    }
  }, [])

  const refresh = useCallback(async (): Promise<User | null> => {
    const n = ++seq.current
    lastRefresh.current = Date.now()
    const withModels = !modelsLoaded.current
    const res = await fetch(apiUrl(withModels ? '/api/state?models=1' : '/api/state'), { credentials: 'same-origin' })
    if (res.status === 401) {
      apply(n, null)
      return null
    }
    if (!res.ok) throw new Error('讀取資料失敗，請稍後再試')
    const state = (await res.json()) as ServerState
    apply(n, state)
    if (withModels && state.shoeModels) modelsLoaded.current = true
    return state.users.find((u) => u.id === state.me) ?? null
  }, [apply])

  // First load decides whether we're signed in.
  useEffect(() => {
    // Data from the old browser-only version; everything is on the server now.
    localStorage.removeItem('hooperally.db')
    localStorage.removeItem('hooperally.session')
    refresh()
      .then(() => setLoadError(null))
      .catch((e: Error) => setLoadError(e.message))
      .finally(() => setLoading(false))
  }, [refresh])

  // Keep data fresh while signed in and the tab is visible: every 15 s, or every 5 s while a page asks (pollFast).
  const fast = useRef(0)
  useEffect(() => {
    if (!meId) return
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      const every = fast.current > 0 ? FAST_POLL_MS : POLL_MS
      if (Date.now() - lastRefresh.current >= every - 500) refresh().catch(() => {})
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh().catch(() => {})
      // Leaving the screen: tell the server now, so chat messages are pushed at once rather than ~50 s later
      // (it counts the app as open until then, api/_lib/push.ts). keepalive lets it finish as the page hides.
      else
        fetch(apiUrl('/api/action'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ type: 'away' }),
          keepalive: true,
        }).catch(() => {})
    }
    const timer = window.setInterval(tick, FAST_POLL_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [meId, refresh])

  const pollFast = useCallback(() => {
    fast.current++
    let done = false
    return () => {
      if (!done) fast.current--
      done = true
    }
  }, [])

  const keepUsers = useCallback((users: User[]) => {
    if (!users.length) return
    setExtraUsers((prev) => {
      const next = { ...prev }
      for (const u of users) next[u.id] = u
      return next
    })
  }, [])

  const loadUser = useCallback(
    async (id: string): Promise<User | null> => {
      const res = await fetch(apiUrl(`/api/users?id=${encodeURIComponent(id)}`), { credentials: 'same-origin' })
      if (!res.ok) throw new Error('讀取球友失敗，請稍後再試')
      const { users } = (await res.json()) as { users: User[] }
      keepUsers(users)
      return users[0] ?? null
    },
    [keepUsers],
  )

  const searchUsers = useCallback(
    async (q: string): Promise<User[]> => {
      const res = await fetch(apiUrl(`/api/users?q=${encodeURIComponent(q.trim())}`), { credentials: 'same-origin' })
      if (!res.ok) throw new Error('搜尋失敗，請稍後再試')
      const { users } = (await res.json()) as { users: User[] }
      keepUsers(users)
      return users
    },
    [keepUsers],
  )

  // What /api/state sent wins over an older copy fetched on demand.
  const db = useMemo<DB>(() => {
    const extra = Object.values(extraUsers).filter((u) => !serverDb.users.some((s) => s.id === u.id))
    return extra.length ? { ...serverDb, users: [...serverDb.users, ...extra] } : serverDb
  }, [serverDb, extraUsers])

  const act = useCallback(
    async <T = undefined,>(type: string, args: Record<string, unknown> = {}): Promise<Ok<T>> => {
      const n = ++seq.current
      try {
        const res = await fetch(apiUrl('/api/action'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ type, ...args }),
        })
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; value?: T; error?: string; state?: ServerState }
        if (res.status === 401) {
          apply(n, null)
          return { ok: false, error: '登入已過期，請重新登入' }
        }
        // 429: the Vercel Firewall rate limit (`vercel firewall rules list`) stopped this request
        if (res.status === 429) return { ok: false, error: '操作太頻繁，請稍等一分鐘再試' }
        if (!res.ok || !data.ok) return { ok: false, error: data.error || '操作失敗，請稍後再試' }
        if (data.state) apply(n, data.state)
        return { ok: true, value: data.value as T }
      } catch {
        return { ok: false, error: '網路連線失敗，請稍後再試' }
      }
    },
    [apply],
  )

  const me = useMemo(() => db.users.find((u) => u.id === meId) ?? null, [db.users, meId])
  // 上次登入的帳號 on the login page (lib/lastAccount.ts)
  useEffect(() => {
    if (me) rememberLastAccount(me)
  }, [me])

  // 球局倒數 on the iPhone's Lock Screen and Dynamic Island (lib/liveGame.ts)
  useLiveGame(db, meId, !loading, (gameId, token) => void act('saveLiveActivity', { gameId, token }))

  // Notifications: after signing in, tie this browser's subscription (if it has one) to the account.
  const [pushOn, setPushOn] = useState(false)
  useEffect(() => {
    if (!meId) return
    let live = true
    isPushOn().then((on) => live && setPushOn(on)).catch(() => {})
    existingSubscription()
      .then((sub) => sub && act('savePushSubscription', { ...sub }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [meId, act])

  const enablePush = async (): Promise<Ok> => {
    const sub = await subscribePush()
    if (!sub.ok) return sub
    const saved = await act('savePushSubscription', { ...sub.value })
    if (saved.ok) setPushOn(true)
    return saved
  }

  const disablePush = async (): Promise<Ok> => {
    const endpoint = await unsubscribePush()
    setPushOn(false)
    return endpoint ? act('removePushSubscription', { endpoint }) : { ok: true, value: undefined }
  }

  // A tapped notification (iOS app): it may be for another account signed in here (多帳號), so switch to it first.
  const switchRef = useRef<(id: string) => Promise<Ok>>(async () => ({ ok: true, value: undefined }))
  useEffect(() => {
    if (!meId) return
    handleTappedPush((t) => {
      const go = () => {
        window.location.hash = t.hash
      }
      if (t.account && t.account !== meId) switchRef.current(t.account).then((r) => r.ok && go())
      else go()
    })
    return () => handleTappedPush(null)
  }, [meId])

  const setLocation = useCallback((l: UserLocation) => {
    setLocationState(l)
    localStorage.setItem(LOCATION_KEY, JSON.stringify(l))
  }, [])

  const isHandleTaken = useCallback(
    (handle: string) => db.users.some((u) => u.id !== meId && u.handle.toLowerCase() === handle.trim().toLowerCase()),
    [db.users, meId],
  )

  const logout = async (): Promise<User | null> => {
    const provider = me?.provider
    const others = (await fetchAccounts().catch(() => null))?.accounts.filter((a) => a.id !== meId) ?? []
    if (!others.length) {
      // Whoever signs in next on this device must not get this account's messages.
      const endpoint = await unsubscribePush().catch(() => null)
      if (endpoint) await act('removePushSubscription', { endpoint })
      setPushOn(false)
      seq.current++
      apply(seq.current, null)
    }
    // With other accounts here, this device's notifications move to the next one (the effect above, on meId).
    const next = provider ? await providerSignOut(provider) : null
    if (!next) {
      seq.current++
      apply(seq.current, null)
      return null
    }
    setExtraUsers({})
    return refresh().catch(() => null)
  }

  const switchAccount = async (userId: string): Promise<Ok> => {
    if (userId === meId) return { ok: true, value: undefined }
    try {
      await postSwitch(userId)
      setExtraUsers({})
      const u = await refresh()
      if (!u) return { ok: false, error: '這個帳號已登出，請重新登入' }
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  }
  switchRef.current = switchAccount

  const addAccount = async (): Promise<Ok> => {
    const provider = me?.provider
    try {
      await postSwitch(null)
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
    if (provider) await forgetProvider(provider)
    seq.current++
    apply(seq.current, null)
    return { ok: true, value: undefined }
  }

  const deleteAccount = async (): Promise<Ok> => {
    const provider = me?.provider
    let res: Response | null
    try {
      res = await fetch(apiUrl('/api/auth/delete'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ confirm: true }),
      })
    } catch {
      return { ok: false, error: '無法連線，請檢查網路後再試' }
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!res.ok || !data.ok) return { ok: false, error: data.error || '刪除帳號失敗，請稍後再試' }
    // the login page must not offer the deleted account again (its name and photo stay on the device otherwise)
    forgetLastAccount()
    // The server already dropped this device's push subscription with the account; stop it here too.
    await unsubscribePush().catch(() => null)
    setPushOn(false)
    seq.current++
    apply(seq.current, null)
    if (provider) await forgetProvider(provider)
    return { ok: true, value: undefined }
  }

  const value: Store = {
    db,
    me,
    loading,
    loadError,
    location,
    setLocation,
    refresh,
    completeProfile: (input) => act('completeProfile', { ...input }),
    logout,
    switchAccount,
    addAccount,
    deleteAccount,
    isHandleTaken,
    loadUser,
    searchUsers,
    pollFast,
    updateMe: (patch) => act('updateMe', patch),
    createGame: (input) => act<string>('createGame', { ...input }),
    updateGame: (id, input) => act('updateGame', { id, ...input }),
    cancelGame: (id) => act('cancelGame', { id }),
    joinGame: (id) => act('joinGame', { id }),
    leaveGame: (id) => act('leaveGame', { id }),
    setResult: (gameId, result) => act('setResult', { gameId, result }),
    sendFriendRequest: (toId) => act('sendFriendRequest', { toId }),
    acceptFriend: (fromId) => act('acceptFriend', { fromId }),
    removeFriend: (otherId) => act('removeFriend', { otherId }),
    blockUser: (userId) => act('blockUser', { userId }),
    unblockUser: (userId) => act('unblockUser', { userId }),
    sendMessage: (toId, msg) => act('sendMessage', { toId, ...msg }),
    forwardMessage: (messageId, toIds) => act('forwardMessage', { messageId, toIds }),
    unsendMessage: (messageId) => act('unsendMessage', { messageId }),
    hideMessage: (messageId) => act('hideMessage', { messageId }),
    deleteThread: (otherId) => act('deleteThread', { otherId }),
    setThreadPinned: (otherId, pinned) => act('setThreadPinned', { otherId, pinned }),
    setThreadMuted: (otherId, muted) => act('setThreadMuted', { otherId, muted }),
    shareGame: (gameId, toIds) => act('shareGame', { gameId, toIds }),
    shareCard: (cardId, toIds) => act('shareCard', { cardId, toIds }),
    addPlaylist: (url, isPublic) => act<string>('addPlaylist', { url, isPublic }),
    setPlaylistPublic: (id, isPublic) => act('setPlaylistPublic', { id, isPublic }),
    setDefaultPlaylist: (id) => act('setDefaultPlaylist', { id }),
    removePlaylist: (id) => act('removePlaylist', { id }),
    addPlace: (place) => act<string>('addPlace', { ...place }),
    addFavoriteCourt: (courtId) => act('addFavoriteCourt', { courtId }),
    setDefaultFavoriteCourt: (courtId) => act('setDefaultFavoriteCourt', { courtId }),
    removeFavoriteCourt: (courtId) => act('removeFavoriteCourt', { courtId }),
    addShoe: (shoe) => act<string>('addShoe', { ...shoe }),
    updateShoe: (id, shoe) => act('updateShoe', { id, ...shoe }),
    setDefaultShoe: (id) => act('setDefaultShoe', { id }),
    setShoePublic: (id, isPublic) => act('setShoePublic', { id, isPublic }),
    removeShoe: (id) => act('removeShoe', { id }),
    addCard: (card) => act<string>('addCard', { ...card }),
    setCardPublic: (id, isPublic) => act('setCardPublic', { id, isPublic }),
    setCardInfo: (id, info) => act('setCardInfo', { id, ...info }),
    removeCard: (id) => act('removeCard', { id }),
    reportCard: (id, reason) => act('reportCard', { id, reason }),
    reportUser: (userId, reason, note, messageId) => act('reportUser', { userId, reason, note, ...(messageId ? { messageId } : {}) }),
    sendFeedback: (kind, body) => act('sendFeedback', { kind, body, device: navigator.userAgent }),
    rateGame: (gameId, score) => act('rateGame', { gameId, score }),
    addGameFriends: (gameId, toIds) => act<number>('addGameFriends', { gameId, toIds }),
    answerAppReview: (answer) => act('answerAppReview', { answer }),
    submitEvent: (input) => act<string>('submitEvent', { ...input }),
    updateEvent: (id, input) => act('updateEvent', { id, ...input }),
    withdrawEvent: (id) => act('withdrawEvent', { id }),
    pushOn,
    enablePush,
    disablePush,
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}
export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error('useStore must be used inside <StoreProvider>')
  return s
}

/**
 * A player by id, fetched when /api/state did not send them (e.g. a profile opened from a link).
 * loading is true while that fetch runs.
 */
export function useUser(id: string | undefined): { user: User | undefined; loading: boolean } {
  const { db, loadUser } = useStore()
  const user = id ? db.users.find((u) => u.id === id) : undefined
  const [tried, setTried] = useState<string | null>(null)
  useEffect(() => {
    if (!id || user || tried === id) return
    let live = true
    loadUser(id)
      .catch(() => null)
      .finally(() => live && setTried(id))
    return () => {
      live = false
    }
  }, [id, user, tried, loadUser])
  return { user, loading: !!id && !user && tried !== id }
}

/**
 * Players matching a search (name or handle) across all of HOOPERALLY., asked of the server a moment
 * after typing stops. null while there is no query or the answer has not come yet.
 */
export function useUserSearch(q: string): User[] | null {
  const { searchUsers } = useStore()
  const query = q.trim()
  const [found, setFound] = useState<{ q: string; users: User[] } | null>(null)
  useEffect(() => {
    if (!query) return
    let live = true
    const t = window.setTimeout(() => {
      searchUsers(query)
        .then((users) => live && setFound({ q: query, users }))
        .catch(() => live && setFound({ q: query, users: [] }))
    }, 300)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [query, searchUsers])
  return query && found?.q === query ? found.users : null
}

/** The longest a page waits for the newest data before showing what's here. */
const FRESH_WAIT_MS = 2500

/**
 * A page that shows the newest data (a conversation, 好友, 聊天室): asks the server once when it opens
 * and is false until the answer is in (or FRESH_WAIT_MS has passed), for a skeleton till then.
 * Pass false to skip waiting.
 */
export function useFresh(wanted = true): boolean {
  const { refresh } = useStore()
  const [fresh, setFresh] = useState(!wanted)
  useEffect(() => {
    if (!wanted) return
    let live = true
    const done = () => live && setFresh(true)
    const t = setTimeout(done, FRESH_WAIT_MS)
    refresh().catch(() => null).finally(done)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [refresh, wanted])
  return fresh
}

/** Signed-in user; only call on routes guarded by RequireAuth. */
export function useMe(): User {
  const { me } = useStore()
  if (!me) throw new Error('useMe called while signed out')
  return me
}
