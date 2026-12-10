export type Position = 'G' | 'F' | 'C'
export type Intensity = 'high' | 'mid' | 'low'
export type Gender = 'male' | 'female' | 'other'
export type Result = 'win' | 'loss'

export type AuthProvider = 'line' | 'google' | 'demo'

export interface User {
  id: string
  handle: string
  displayName: string
  /** Which login the account belongs to, and that provider's stable user id ("sub"). */
  provider: AuthProvider
  providerId: string
  email?: string
  /** Profile photo from LINE / Google. Falls back to a coloured initial. */
  avatarUrl?: string
  /** False until the basketball profile (height, position…) has been filled in after first login. */
  profileComplete: boolean
  gender: Gender
  height: number
  weight: number
  positions: Position[]
  intensity: Intensity
  showBasicInfo: boolean
  avatarHue: number
  createdAt: number
}

export interface Court {
  id: string
  name: string
  address: string
  lat: number
  lng: number
  indoor: boolean
  hue: number
}

export interface Game {
  id: string
  title: string
  hostId: string
  courtId: string
  /** ISO date, YYYY-MM-DD */
  date: string
  /** HH:mm */
  startTime: string
  endTime: string
  intensity: Intensity
  capacity: number
  /** 0 = free. Fee per person in NTD. The platform shows it but does not handle payment. */
  fee: number
  notes: string
  playerIds: string[]
  createdAt: number
}

export interface Friendship {
  /** sorted pair key "a|b" */
  key: string
  from: string
  to: string
  status: 'pending' | 'accepted'
}

export type MessageKind = 'text' | 'game'

export interface Message {
  id: string
  threadKey: string
  fromId: string
  kind: MessageKind
  text: string
  gameId?: string
  at: number
}

export interface GameResult {
  userId: string
  gameId: string
  result: Result
}

export interface DB {
  version: number
  users: User[]
  courts: Court[]
  games: Game[]
  friendships: Friendship[]
  messages: Message[]
  results: GameResult[]
}
