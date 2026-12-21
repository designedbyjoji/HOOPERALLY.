/**
 * Where to go after signing in: someone who opens a shared game (e.g. scans its QR code) while signed out
 * is sent to /login; once they are in, they land on that game instead of the home page.
 * sessionStorage survives the LINE login redirect in the same tab.
 */
import { shareOrigin } from './native'
const KEY = 'hooperally.returnTo'

export function rememberReturn(path: string) {
  if (path && path !== '/' && !path.startsWith('/login') && !path.startsWith('/welcome')) sessionStorage.setItem(KEY, path)
}

export function peekReturn(): string | null {
  return sessionStorage.getItem(KEY)
}

export function clearReturn() {
  sessionStorage.removeItem(KEY)
}

/** The full link to a game, as put in its QR code and shared links. */
export const gameUrl = (id: string) => `${shareOrigin()}/#/game/${id}`

/** The full link to a player's profile, as put in the player card's QR code and shared links. */
export const profileUrl = (id: string) => `${shareOrigin()}/#/user/${id}`
