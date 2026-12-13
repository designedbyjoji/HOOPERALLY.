import type { MusicService } from '../types'

/** How each service is named and coloured on 球局歌單 cards (the 「在 … 打開」 button). */
export const MUSIC_SERVICE: Record<MusicService, { name: string; className: string }> = {
  spotify: { name: 'Spotify', className: 'svc-spotify' },
  apple: { name: 'Apple Music', className: 'svc-apple' },
  youtube: { name: 'YouTube Music', className: 'svc-youtube' },
}
