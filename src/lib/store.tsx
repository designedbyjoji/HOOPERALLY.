/**
 * Client data layer. Data lives in Postgres behind /api (see api/); this keeps a copy of
 * what the signed-in user can see, in the `DB` shape the pages and selectors use.
 * Reads: GET /api/state (on load, after sign-in, every few seconds).
 * Writes: POST /api/action, whose response carries the fresh state.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { DB, Game, Gender, Intensity, Message, Position, Result, User } from '../types'
import { providerSignOut } from './auth'
import { ALL_DISTRICTS } from './districts'
import type { PlaceDetails } from './places'
import { existingSubscription, isPushOn, subscribePush, unsubscribePush } from './push'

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
  height: number
  weight: number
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

const EMPTY_DB: DB = { users: [], courts: [], games: [], friendships: [], messages: [], results: [], playlists: [], favoriteCourts: [], shoes: [], shoeModels: [] }

/** How often to pull fresh data (new players, messages…) while the page is visible. */
const POLL_MS = 5000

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
  logout: () => Promise<void>
  isHandleTaken: (handle: string) => boolean
  updateMe: (patch: Partial<Omit<User, 'id' | 'provider' | 'providerId' | 'createdAt' | 'email' | 'profileComplete'>>) => Promise<Ok>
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
  sendMessage: (toId: string, msg: Pick<Message, 'kind' | 'text' | 'gameId'>) => Promise<Ok>
  shareGame: (gameId: string, toIds: string[]) => Promise<Ok>
  /** Import a Spotify / Apple Music / YouTube Music playlist or album from its link. Resolves to the new playlist's id. */
  addPlaylist: (url: string) => Promise<Ok<string>>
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
  removeShoe: (id: string) => Promise<Ok>
  /** Chat notifications on this device (see lib/push.ts). */
  pushOn: boolean
  enablePush: () => Promise<Ok>
  disablePush: () => Promise<Ok>
}

export interface ShoeInput {
  brand: string
  model: string
  photo?: string
}

interface ServerState extends DB {
  me: string
}

const StoreContext = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(EMPTY_DB)
  const [meId, setMeId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [location, setLocationState] = useState<UserLocation>(loadLocation)

  // Responses can arrive out of order (a slow poll after an action). Only apply the newest request's.
  const seq = useRef(0)
  const applied = useRef(0)
  const apply = useCallback((n: number, state: ServerState | null) => {
    if (n < applied.current) return
    applied.current = n
    if (state) {
      const { me, ...rest } = state
      setDb(rest)
      setMeId(me)
    } else {
      setDb(EMPTY_DB)
      setMeId(null)
    }
  }, [])

  const refresh = useCallback(async (): Promise<User | null> => {
    const n = ++seq.current
    const res = await fetch('/api/state', { credentials: 'same-origin' })
    if (res.status === 401) {
      apply(n, null)
      return null
    }
    if (!res.ok) throw new Error('讀取資料失敗，請稍後再試')
    const state = (await res.json()) as ServerState
    apply(n, state)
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

  // Keep data fresh while signed in and the tab is visible.
  useEffect(() => {
    if (!meId) return
    const tick = () => {
      if (document.visibilityState === 'visible') refresh().catch(() => {})
    }
    const timer = window.setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [meId, refresh])

  const act = useCallback(
    async <T = undefined,>(type: string, args: Record<string, unknown> = {}): Promise<Ok<T>> => {
      const n = ++seq.current
      try {
        const res = await fetch('/api/action', {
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

  const setLocation = useCallback((l: UserLocation) => {
    setLocationState(l)
    localStorage.setItem(LOCATION_KEY, JSON.stringify(l))
  }, [])

  const isHandleTaken = useCallback(
    (handle: string) => db.users.some((u) => u.id !== meId && u.handle.toLowerCase() === handle.trim().toLowerCase()),
    [db.users, meId],
  )

  const logout = async () => {
    const provider = me?.provider
    // Whoever signs in next on this device must not get this account's messages.
    const endpoint = await unsubscribePush().catch(() => null)
    if (endpoint) await act('removePushSubscription', { endpoint })
    setPushOn(false)
    seq.current++
    apply(seq.current, null)
    if (provider) await providerSignOut(provider)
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
    isHandleTaken,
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
    sendMessage: (toId, msg) => act('sendMessage', { toId, ...msg }),
    shareGame: (gameId, toIds) => act('shareGame', { gameId, toIds }),
    addPlaylist: (url) => act<string>('addPlaylist', { url }),
    setDefaultPlaylist: (id) => act('setDefaultPlaylist', { id }),
    removePlaylist: (id) => act('removePlaylist', { id }),
    addPlace: (place) => act<string>('addPlace', { ...place }),
    addFavoriteCourt: (courtId) => act('addFavoriteCourt', { courtId }),
    setDefaultFavoriteCourt: (courtId) => act('setDefaultFavoriteCourt', { courtId }),
    removeFavoriteCourt: (courtId) => act('removeFavoriteCourt', { courtId }),
    addShoe: (shoe) => act<string>('addShoe', { ...shoe }),
    updateShoe: (id, shoe) => act('updateShoe', { id, ...shoe }),
    setDefaultShoe: (id) => act('setDefaultShoe', { id }),
    removeShoe: (id) => act('removeShoe', { id }),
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

/** Signed-in user; only call on routes guarded by RequireAuth. */
export function useMe(): User {
  const { me } = useStore()
  if (!me) throw new Error('useMe called while signed out')
  return me
}
