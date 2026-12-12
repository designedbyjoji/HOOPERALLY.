/**
 * Playlists shown on Home under 「打球怎麼能少了音樂」.
 * cover: an image path in public/ (e.g. '/playlists/shiyue.jpg') or a full URL; leave empty for a plain tile.
 * url: the playlist's Spotify link (Share → Copy link to playlist).
 */
export interface Playlist {
  title: string
  by: string
  cover?: string
  url: string
}

export const PLAYLISTS: Playlist[] = [
  { title: '駛越山海', by: '由你建立的歌單', url: 'https://open.spotify.com/search/%E9%A7%9B%E8%B6%8A%E5%B1%B1%E6%B5%B7' },
  { title: 'This is 李榮浩', by: 'Spotify 建立', url: 'https://open.spotify.com/search/This%20is%20%E6%9D%8E%E6%A6%AE%E6%B5%A9' },
]

/** Where 「更多」 goes. */
export const SPOTIFY_HOME = 'https://open.spotify.com/'
