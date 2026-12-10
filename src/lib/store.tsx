import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { DB, Game, Gender, Intensity, Message, Position, Result, User } from '../types'
import { createSeed, DB_VERSION, DEMO_USER_ID } from './seed'
import { threadKeyOf, uid } from './utils'
import { providerSignOut } from './auth'
import type { Identity } from './auth'

const DB_KEY = 'hooperally.db'
const SESSION_KEY = 'hooperally.session'
const LOCATION_KEY = 'hooperally.location'

export interface UserLocation {
  label: string
  lat: number
  lng: number
}

export const PRESET_LOCATIONS: UserLocation[] = [
  { label: '大安區, 台北市', lat: 25.0264, lng: 121.5434 },
  { label: '信義區, 台北市', lat: 25.033, lng: 121.5654 },
  { label: '中山區, 台北市', lat: 25.0642, lng: 121.5332 },
  { label: '萬華區, 台北市', lat: 25.0345, lng: 121.4997 },
  { label: '文山區, 台北市', lat: 24.9896, lng: 121.5701 },
  { label: '南港區, 台北市', lat: 25.0548, lng: 121.6066 },
]

function loadDB(): DB {
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as DB
      if (parsed.version === DB_VERSION) return parsed
    }
  } catch {
    /* fall through to a fresh seed */
  }
  return createSeed()
}

function loadLocation(): UserLocation {
  try {
    const raw = localStorage.getItem(LOCATION_KEY)
    if (raw) return JSON.parse(raw) as UserLocation
  } catch {
    /* ignore */
  }
  return PRESET_LOCATIONS[0]
}

export interface ProfileInput {
  displayName: string
  gender: Gender
  height: number
  weight: number
  positions: Position[]
  intensity: Intensity
}

export type GameInput = Omit<Game, 'id' | 'hostId' | 'playerIds' | 'createdAt'>

type Ok<T = undefined> = { ok: true; value: T } | { ok: false; error: string }

const CANNED_REPLIES = [
  '收到！有其他問題再跟我說 🙌',
  '可以喔，直接按加入就好～',
  '場地我已經借好了，準時到就行',
  '沒問題，到時候見！',
]

interface Store {
  db: DB
  me: User | null
  location: UserLocation
  setLocation: (l: UserLocation) => void
  /** Sign in with a LINE / Google identity; creates the account on first login. */
  signIn: (identity: Identity) => User
  signInDemo: () => void
  /** Basketball profile filled in once, right after the first login. */
  completeProfile: (input: ProfileInput) => void
  logout: () => Promise<void>
  isHandleTaken: (handle: string) => boolean
  updateMe: (patch: Partial<Omit<User, 'id' | 'provider' | 'providerId' | 'createdAt'>>) => Ok
  createGame: (input: GameInput) => Game
  updateGame: (id: string, input: GameInput) => Ok
  cancelGame: (id: string) => void
  joinGame: (id: string) => Ok
  leaveGame: (id: string) => void
  setResult: (gameId: string, result: Result | null) => void
  sendFriendRequest: (toId: string) => void
  acceptFriend: (fromId: string) => void
  removeFriend: (otherId: string) => void
  sendMessage: (toId: string, msg: Pick<Message, 'kind' | 'text' | 'gameId'>) => void
  resetDemo: () => void
}

const StoreContext = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(loadDB)
  const [meId, setMeId] = useState<string | null>(() => localStorage.getItem(SESSION_KEY))
  const [location, setLocationState] = useState<UserLocation>(loadLocation)
  const timers = useRef<number[]>([])

  useEffect(() => {
    localStorage.setItem(DB_KEY, JSON.stringify(db))
  }, [db])

  useEffect(() => {
    if (meId) localStorage.setItem(SESSION_KEY, meId)
    else localStorage.removeItem(SESSION_KEY)
  }, [meId])

  useEffect(() => () => timers.current.forEach((t) => clearTimeout(t)), [])

  const later = useCallback((ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, ms))
  }, [])

  const me = useMemo(() => db.users.find((u) => u.id === meId) ?? null, [db.users, meId])

  const setLocation = useCallback((l: UserLocation) => {
    setLocationState(l)
    localStorage.setItem(LOCATION_KEY, JSON.stringify(l))
  }, [])

  const isHandleTaken = useCallback(
    (handle: string) => db.users.some((u) => u.handle.toLowerCase() === handle.trim().toLowerCase()),
    [db.users],
  )

  const uniqueHandle = (base: string) => {
    const clean = base.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 14) || 'hooper'
    let h = clean.length >= 3 ? clean : 'hooper_' + clean
    while (db.users.some((u) => u.handle === h)) h = `${clean}_${Math.floor(Math.random() * 9000 + 1000)}`
    return h
  }

  const signIn: Store['signIn'] = (identity) => {
    const existing = db.users.find((u) => u.provider === identity.provider && u.providerId === identity.subject)
    if (existing) {
      // Keep the photo / email in step with the provider.
      const patch = { avatarUrl: identity.picture ?? existing.avatarUrl, email: identity.email ?? existing.email }
      setDb((d) => ({ ...d, users: d.users.map((u) => (u.id === existing.id ? { ...u, ...patch } : u)) }))
      setMeId(existing.id)
      return existing
    }
    const user: User = {
      id: 'u-' + uid(),
      handle: uniqueHandle(identity.email?.split('@')[0] ?? ''),
      displayName: identity.name.slice(0, 20),
      provider: identity.provider,
      providerId: identity.subject,
      email: identity.email,
      avatarUrl: identity.picture,
      profileComplete: false,
      gender: 'other',
      height: 175,
      weight: 70,
      positions: [],
      intensity: 'mid',
      showBasicInfo: true,
      avatarHue: Math.floor(Math.random() * 360),
      createdAt: Date.now(),
    }
    setDb((d) => ({ ...d, users: [...d.users, user] }))
    setMeId(user.id)
    return user
  }

  const signInDemo = () => setMeId(DEMO_USER_ID)

  const completeProfile: Store['completeProfile'] = (input) => {
    if (!me) return
    setDb((d) => ({
      ...d,
      users: d.users.map((u) => (u.id === me.id ? { ...u, ...input, displayName: input.displayName.trim(), profileComplete: true } : u)),
    }))
  }

  const logout = async () => {
    const provider = me?.provider
    setMeId(null)
    if (provider) await providerSignOut(provider)
  }

  const updateMe: Store['updateMe'] = (patch) => {
    if (!me) return { ok: false, error: '尚未登入' }
    if (patch.handle && patch.handle.trim().toLowerCase() !== me.handle.toLowerCase() && isHandleTaken(patch.handle)) {
      return { ok: false, error: '這個用戶帳號已經有人使用' }
    }
    setDb((d) => ({ ...d, users: d.users.map((u) => (u.id === me.id ? { ...u, ...patch } : u)) }))
    return { ok: true, value: undefined }
  }

  const createGame: Store['createGame'] = (input) => {
    const g: Game = { ...input, id: 'g-' + uid(), hostId: me!.id, playerIds: [me!.id], createdAt: Date.now() }
    setDb((d) => ({ ...d, games: [...d.games, g] }))
    return g
  }

  const updateGame: Store['updateGame'] = (id, input) => {
    const g = db.games.find((x) => x.id === id)
    if (!g) return { ok: false, error: '找不到這個球局' }
    if (input.capacity < g.playerIds.length) {
      return { ok: false, error: `目前已有 ${g.playerIds.length} 人報名，人數上限不能更少` }
    }
    setDb((d) => ({ ...d, games: d.games.map((x) => (x.id === id ? { ...x, ...input } : x)) }))
    return { ok: true, value: undefined }
  }

  const cancelGame = (id: string) =>
    setDb((d) => ({ ...d, games: d.games.filter((g) => g.id !== id) }))

  const joinGame: Store['joinGame'] = (id) => {
    const g = db.games.find((x) => x.id === id)
    if (!g || !me) return { ok: false, error: '找不到這個球局' }
    if (g.playerIds.includes(me.id)) return { ok: true, value: undefined }
    if (g.playerIds.length >= g.capacity) return { ok: false, error: '球局已額滿' }
    setDb((d) => ({
      ...d,
      games: d.games.map((x) => (x.id === id ? { ...x, playerIds: [...x.playerIds, me.id] } : x)),
    }))
    return { ok: true, value: undefined }
  }

  const leaveGame = (id: string) => {
    if (!me) return
    setDb((d) => ({
      ...d,
      games: d.games.map((x) => (x.id === id ? { ...x, playerIds: x.playerIds.filter((p) => p !== me.id) } : x)),
    }))
  }

  const setResult: Store['setResult'] = (gameId, result) => {
    if (!me) return
    setDb((d) => {
      const rest = d.results.filter((r) => !(r.userId === me.id && r.gameId === gameId))
      return { ...d, results: result ? [...rest, { userId: me.id, gameId, result }] : rest }
    })
  }

  const sendFriendRequest = (toId: string) => {
    if (!me) return
    const key = threadKeyOf(me.id, toId)
    setDb((d) =>
      d.friendships.some((f) => f.key === key)
        ? d
        : { ...d, friendships: [...d.friendships, { key, from: me.id, to: toId, status: 'pending' }] },
    )
    // Demo players accept after a moment so the whole flow can be tried.
    later(1800, () =>
      setDb((d) => ({
        ...d,
        friendships: d.friendships.map((f) => (f.key === key ? { ...f, status: 'accepted' } : f)),
      })),
    )
  }

  const acceptFriend = (fromId: string) => {
    if (!me) return
    const key = threadKeyOf(me.id, fromId)
    setDb((d) => ({
      ...d,
      friendships: d.friendships.map((f) => (f.key === key ? { ...f, status: 'accepted' } : f)),
    }))
  }

  const removeFriend = (otherId: string) => {
    if (!me) return
    const key = threadKeyOf(me.id, otherId)
    setDb((d) => ({ ...d, friendships: d.friendships.filter((f) => f.key !== key) }))
  }

  const sendMessage: Store['sendMessage'] = (toId, msg) => {
    if (!me) return
    const threadKey = threadKeyOf(me.id, toId)
    const m: Message = { id: uid(), threadKey, fromId: me.id, at: Date.now(), ...msg }
    setDb((d) => ({ ...d, messages: [...d.messages, m] }))
    if (msg.kind === 'text') {
      later(1500 + Math.random() * 1500, () => {
        const reply: Message = {
          id: uid(),
          threadKey,
          fromId: toId,
          kind: 'text',
          text: CANNED_REPLIES[Math.floor(Math.random() * CANNED_REPLIES.length)],
          at: Date.now(),
        }
        setDb((d) => ({ ...d, messages: [...d.messages, reply] }))
      })
    }
  }

  const resetDemo = () => {
    localStorage.removeItem(DB_KEY)
    setDb(createSeed())
    setMeId(null)
  }

  const value: Store = {
    db,
    me,
    location,
    setLocation,
    signIn,
    signInDemo,
    completeProfile,
    logout,
    isHandleTaken,
    updateMe,
    createGame,
    updateGame,
    cancelGame,
    joinGame,
    leaveGame,
    setResult,
    sendFriendRequest,
    acceptFriend,
    removeFriend,
    sendMessage,
    resetDemo,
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
