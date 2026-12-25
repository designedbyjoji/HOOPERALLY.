import { registerPlugin } from '@capacitor/core'
import { isNative } from './native'
import { storyLayers } from './storyLayers'

/**
 * 發限動 in the app: opens Instagram's story editor with the picture already in it, instead of going
 * through the phone's share menu. Native code: ios/App/App/InstagramStories.swift and
 * android/.../InstagramStoriesPlugin.java.
 */

/** HOOPERALLY.'s Meta App ID (developers.facebook.com): Instagram only takes stories that name one. Not a secret. */
export const META_APP_ID = '1683371489919543'

interface InstagramStories {
  share(options: {
    appId: string
    backgroundImage?: string
    stickerImage?: string
    topColor?: string
    bottomColor?: string
  }): Promise<{ opened: boolean }>
}

const plugin = registerPlugin<InstagramStories>('InstagramStories')

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/**
 * The story opened in Instagram's story editor: its backdrop as the background and the card as a sticker
 * people can move (storyLayers.ts), or the whole picture as the background when it has no layers.
 * false: not in the app, Instagram isn't installed, or it didn't open: share some other way.
 */
export async function shareToIgStory(image: File): Promise<boolean> {
  if (!isNative) return false
  try {
    const layers = storyLayers(image)
    const [backgroundImage, stickerImage] = await Promise.all([
      toBase64(layers?.background ?? image),
      layers ? toBase64(layers.sticker) : undefined,
    ])
    const { opened } = await plugin.share({ appId: META_APP_ID, backgroundImage, stickerImage })
    return opened
  } catch {
    return false
  }
}
