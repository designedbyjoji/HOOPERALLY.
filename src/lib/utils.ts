import type { Gender, Intensity, Position } from '../types'

export const uid = () =>
  Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)

const pad = (n: number) => String(n).padStart(2, '0')

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function dayOffset(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return toISODate(d)
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六']

/** "12/07（日）" */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return `${pad(m)}/${pad(d)}（${WEEK[date.getDay()]}）`
}

export function gameStart(g: { date: string; startTime: string }): Date {
  return new Date(`${g.date}T${g.startTime}:00`)
}

export function gameEnd(g: { date: string; endTime: string; startTime: string }): Date {
  const end = new Date(`${g.date}T${g.endTime}:00`)
  // a game that ends after midnight (e.g. 22:00–00:30)
  if (g.endTime <= g.startTime) end.setDate(end.getDate() + 1)
  return end
}

export function isPast(g: { date: string; endTime: string; startTime: string }): boolean {
  return gameEnd(g).getTime() < Date.now()
}

export function formatTime(t: number): string {
  const d = new Date(t)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371
  const toRad = (x: number) => (x * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

export function formatKm(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`
}

export const INTENSITY_LABEL: Record<Intensity, string> = {
  high: '高強度',
  mid: '中強度',
  low: '低強度',
}

export const INTENSITY_HINT: Record<Intensity, string> = {
  high: '全程跑動、認真攻守',
  mid: '有強度但不拚命',
  low: '輕鬆流汗、新手友善',
}

export const POSITION_LABEL: Record<Position, string> = {
  G: '後衛',
  F: '前鋒',
  C: '中鋒',
}

export const GENDER_LABEL: Record<Gender, string> = {
  male: '男',
  female: '女',
  other: '不透露',
}

export const threadKeyOf = (a: string, b: string) => [a, b].sort().join('|')

/** "2026.12.31" */
export function formatDotDate(iso: string): string {
  return iso.replaceAll('-', '.')
}

/**
 * Time until a game, for the big countdown on Home:
 * days (calendar days) when it is on a later day, hours when it is today, or "live".
 */
export function countdown(g: { date: string; startTime: string; endTime: string }, now = new Date()):
  | { kind: 'days' | 'hours'; n: number }
  | { kind: 'live' } {
  const start = gameStart(g)
  if (start.getTime() <= now.getTime()) return { kind: 'live' }
  const [y, m, d] = g.date.split('-').map(Number)
  const days = Math.round((new Date(y, m - 1, d).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)
  if (days >= 1) return { kind: 'days', n: days }
  return { kind: 'hours', n: Math.max(1, Math.ceil((start.getTime() - now.getTime()) / 3_600_000)) }
}

export const INTENSITY_EN: Record<Intensity, string> = {
  high: 'HI-Intensity',
  mid: 'MID-Intensity',
  low: 'LOW-Intensity',
}

/** The glass chip on a game card someone could join: still recruiting, or full. */
export const gameChip = (g: { playerIds: string[]; capacity: number; date: string; startTime: string; endTime: string }) =>
  isPast(g) ? '已結束' : g.playerIds.length >= g.capacity ? '已額滿' : '邀請中'

/** "Just now" / "5m ago" / "1h ago" / "3d. ago" / "1w. ago", then the date, for chat lists. */
export function timeAgo(at: number, now = Date.now()): string {
  const min = Math.floor((now - at) / 60_000)
  if (min < 1) return 'Just now'
  if (min < 60) return `${min}m ago`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}d. ago`
  const w = Math.floor(d / 7)
  if (w < 9) return `${w}w. ago`
  return formatDotDate(toISODate(new Date(at)))
}

/** The server's player limit. "不限人數" is stored as this. */
export const MAX_PLAYERS = 30
