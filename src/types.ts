export type Position = 'G' | 'F' | 'C'
export type Intensity = 'high' | 'mid' | 'low'
export type Gender = 'male' | 'female' | 'other'
export type Result = 'win' | 'loss'

export type AuthProvider = 'line' | 'google' | 'apple'

export interface User {
  id: string
  handle: string
  displayName: string
  /** Which login the account belongs to, and that provider's stable user id ("sub"). */
  provider: AuthProvider
  providerId: string
  email?: string
  /** Profile photo: one the player uploaded (a Vercel Blob URL) or LINE / Google's. Falls back to a coloured initial. */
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
  /**
   * What a profile shows, counted by the server: the app only has the signed-in player's own
   * friendships, games and results, not everyone's.
   */
  stats?: UserStats
  /** 停權 by an admin after a report: only ever set on the signed-in player's own row */
  suspended?: boolean
}

export interface UserStats {
  friends: number
  games: number
  wins: number
  losses: number
  /** 球局評分: the average score (1–5, one decimal) other players gave the games this player hosted; null when none */
  rating?: number | null
  /** how many scores that average is of (shown from 3 on) */
  ratings?: number
}

export interface Court {
  id: string
  name: string
  address: string
  lat: number
  lng: number
  indoor: boolean
  hue: number
  /** Set for courts a player added from Google Maps. */
  placeId?: string
  /** How many players saved it in 收藏球場 (any user). */
  saves?: number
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
  /**
   * 私人球局: on 球局地圖 only for the host's friends (and those who joined). Anyone with a shared link,
   * QR code or chat invite can still open and join it. Missing on older data = public.
   */
  isPrivate?: boolean
  playerIds: string[]
  /** When each of playerIds joined (same order), for 通知. */
  joinedAt?: number[]
  createdAt: number
}

export interface Friendship {
  /** sorted pair key "a|b" */
  key: string
  from: string
  to: string
  status: 'pending' | 'accepted'
  /** When the request was sent. */
  at?: number
  /** When it was accepted (null for friendships accepted before this was recorded). */
  acceptedAt?: number | null
}

export type MessageKind = 'text' | 'game' | 'card'

export interface Message {
  id: string
  threadKey: string
  fromId: string
  kind: MessageKind
  text: string
  gameId?: string
  /** kind 'card': the shared card; missing once it's deleted or taken down */
  card?: SharedCard
  /** 回覆: the message this one answers, as it was (missing when not a reply, or once that one is 收回) */
  replyTo?: RepliedMessage
  at: number
}

/** 回覆: what a reply quotes of the message it answers. */
export interface RepliedMessage {
  id: string
  fromId: string
  kind: MessageKind
  text: string
  gameId?: string
  cardName?: string
}

/** 分享球員卡: what a chat message shows of a 球員卡收藏 card. */
export interface SharedCard {
  id: string
  name: string
  team: string
  number: string
  front: string
  back: string
}

export interface GameResult {
  userId: string
  gameId: string
  result: Result
}

export type MusicService = 'spotify' | 'apple' | 'youtube'

/** 球局歌單: a playlist or album the signed-in user imported by pasting its link. */
export interface Playlist {
  id: string
  service: MusicService
  kind: 'playlist' | 'album'
  /** Link to open it in the service. */
  url: string
  title: string
  coverUrl?: string
  isDefault: boolean
  /** shown on the player's HOOPER 檔案 */
  isPublic: boolean
  createdAt: number
}

/** 收藏球場: a court the signed-in user saved. */
export interface FavoriteCourt {
  courtId: string
  isDefault: boolean
  createdAt: number
}

/** 實戰球鞋櫃: a pair of shoes the signed-in user plays in. */
export interface Shoe {
  id: string
  /** As the player picked or typed it, e.g. "Nike". */
  brand: string
  /** The model / colourway name, e.g. "Book 2 EP". */
  model: string
  /** The player's own photo of the pair (a Vercel Blob URL). */
  photoUrl?: string
  /** The photo is a cut-out (transparent background), so it sits straight on the card. */
  photoCut?: boolean
  /** The 主戰球鞋, shown first. */
  isDefault: boolean
  /** shown on the player's HOOPER 檔案 */
  isPublic: boolean
  createdAt: number
}

/** A brand + model some player has already added: suggestions when adding shoes. */
export interface ShoeModel {
  brand: string
  model: string
}

/** A card kept in 球員卡收藏: the two finished pictures (Vercel Blob URLs), never the photos it was made from. */
export interface KeptCard {
  id: string
  /** the player's name on the card */
  name: string
  /** 隊名 and 背號 on the card: '' on cards kept before these were saved */
  team: string
  number: string
  front: string
  back: string
  /** shown on the player's HOOPER 檔案 */
  isPublic: boolean
  /** taken down by an admin after a 檢舉: private, and can't be made public again */
  hidden: boolean
  createdAt: number
}

export type CardReportReason = 'portrait' | 'inappropriate' | 'impersonation' | 'other'

/** 檢舉 a player or one of their messages (api/action.ts reportUser) */
export type UserReportReason = 'harassment' | 'inappropriate' | 'impersonation' | 'scam' | 'other'

/** A tournament's card on Home's「打個比賽？」: 主標題, 附標題, the two-line Slogan, the 主視覺 and where 了解更多 goes. */
export interface EventCardData {
  title: string
  subtitle: string
  tagline1: string
  tagline2: string
  /** the 主視覺 (a Blob URL, or a bundled picture) */
  image: string
  url: string
}

/** A 賽事刊登 approved for Home (db.events). */
export interface EventListing extends EventCardData {
  id: string
}

export type EventStatus = 'pending' | 'approved' | 'rejected' | 'ended'

/** One of the signed-in user's own 賽事刊登 (db.myEvents). */
export interface MyEventListing extends EventListing {
  organizer: string
  contact: string
  startsOn: string | null
  endsOn: string | null
  note: string
  status: EventStatus
  /** the admin's reason, when rejected or taken down */
  adminNote: string
  createdAt: number
  /** when an admin last approved, rejected or took it down (shown in 通知) */
  reviewedAt: number | null
}

export interface DB {
  users: User[]
  courts: Court[]
  games: Game[]
  friendships: Friendship[]
  messages: Message[]
  results: GameResult[]
  /** Only the signed-in user's own. */
  playlists: Playlist[]
  /** Only the signed-in user's own, the default first. */
  favoriteCourts: FavoriteCourt[]
  /** Only the signed-in user's own, the default first. */
  shoes: Shoe[]
  /** Models players have added, most common first. */
  shoeModels: ShoeModel[]
  /** Only the signed-in user's own 球員卡收藏, newest first. */
  cards: KeptCard[]
  /** 賽事刊登 approved for Home and not yet over. */
  events: EventListing[]
  /** The signed-in user's own 賽事刊登, any status, newest first. */
  myEvents: MyEventListing[]
  /** Players the signed-in user blocked, latest first (missing from servers older than 封鎖). */
  blocked?: BlockedUser[]
  /** 聊天室設定 the signed-in user changed (missing from servers older than 置頂 / 靜音). */
  threadSettings?: ThreadSetting[]
  /** 球局評分: games the signed-in user rated or closed without rating (missing from servers older than 球局評分). */
  ratedGames?: string[]
  /** 評價我們: whether to ask the signed-in user now. */
  appReviewDue?: boolean
  /** 通知 of games that changed or were cancelled, newest first (missing from servers older than these). */
  gameNotices?: GameNotice[]
}

/** 球局異動 / 球局已取消 (by the host, or as the host deleted their account), kept by the server for 通知. */
export interface GameNotice {
  id: string
  gameId: string
  kind: 'changed' | 'cancelled' | 'host_deleted'
  /** the game's title then */
  title: string
  /** 異動: its new 日期與時間 (M/D HH:MM–HH:MM); 取消: when it was (M/D HH:MM) */
  detail: string
  at: number
}

/** 置頂 / 靜音 of one conversation, for the signed-in user. */
export interface ThreadSetting {
  /** the other player */
  otherId: string
  /** when it was pinned; missing when it isn't */
  pinnedAt?: number
  muted: boolean
}

/** 已封鎖的用戶: someone you blocked. Neither of you sees the other, messages, friends or joins the other. */
export interface BlockedUser {
  id: string
  handle: string
  displayName: string
  avatarUrl?: string
  avatarHue: number
  /** when you blocked them */
  at: number
}
