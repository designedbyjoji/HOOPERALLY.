import { Capacitor, registerPlugin } from '@capacitor/core'
import { META_APP_ID } from './igStory'
import { STORY_H, STORY_VIDEO, STORY_W } from './highlightStory'

/**
 * 賽事錄影 in the app (ios/App/App/GameClip.swift): 存到相簿, 剪片段 with iOS's own trimmer, 精華 cut out
 * by time, the phone's share menu and Instagram 限時動態. Only where the app has it (iOS so far):
 * elsewhere the page shares the file through the browser as before.
 */

export interface NativeClip {
  /** the file on the phone, for the other calls */
  path: string
  /** seconds */
  duration: number
}

interface GameClip {
  begin(o: { ext: string }): Promise<{ id: string }>
  append(o: { id: string; data: string }): Promise<void>
  finish(o: { id: string; remux?: boolean }): Promise<NativeClip>
  saveToPhotos(o: { path: string }): Promise<void>
  trim(o: { path: string; maxDuration?: number }): Promise<NativeClip | { cancelled: true }>
  cut(o: { path: string; start: number; end: number }): Promise<NativeClip>
  share(o: { path: string }): Promise<{ completed: boolean }>
  igStory(o: { path: string; appId: string }): Promise<{ opened: boolean }>
  story(o: { path: string; overlay: string; width: number; height: number; x: number; y: number; w: number; h: number }): Promise<NativeClip>
  remove(o: { path: string }): Promise<void>
}

const plugin = registerPlugin<GameClip>('GameClip')

export const hasGameClip = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('GameClip')

/** Instagram 限時動態 takes a video of 20 seconds at most (Meta's Sharing to Stories). */
export const IG_STORY_MAX = 20

/** 精華: this long before the moment it was marked, and after it. */
export const HIGHLIGHT_BEFORE = 8
export const HIGHLIGHT_AFTER = 3

/** Bytes per piece sent to the app: small enough for its bridge, big enough to be quick. */
const PIECE = 4 * 1024 * 1024

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/**
 * The recording as a file in the app, in pieces (a whole game is hundreds of MB), rewrapped there as a
 * plain MP4 that plays smoothly. `onProgress`: 0–1.
 */
export async function toNativeClip(blob: Blob, ext: string, onProgress?: (done: number) => void): Promise<NativeClip> {
  const { id } = await plugin.begin({ ext })
  for (let at = 0; at < blob.size; at += PIECE) {
    await plugin.append({ id, data: await base64(blob.slice(at, at + PIECE)) })
    onProgress?.(Math.min(1, (at + PIECE) / blob.size))
  }
  return plugin.finish({ id, remux: true })
}

export const saveToPhotos = (c: NativeClip) => plugin.saveToPhotos({ path: c.path })

/** iOS's trimmer; null if cancelled. `maxDuration`: seconds, 0 for no limit. */
export async function trimClip(c: NativeClip, maxDuration = 0): Promise<NativeClip | null> {
  const r = await plugin.trim({ path: c.path, maxDuration })
  return 'cancelled' in r ? null : r
}

export const cutClip = (c: NativeClip, start: number, end: number) => plugin.cut({ path: c.path, start, end })

export const shareClip = (c: NativeClip) => plugin.share({ path: c.path })

/** Straight into Instagram's story editor. false: Instagram isn't installed. */
export const clipToIgStory = (c: NativeClip) => plugin.igStory({ path: c.path, appId: META_APP_ID }).then((r) => r.opened)

/** The sideways clip as an upright story: laid under `overlay` (highlightStory.ts) in its hole. */
export const storyClip = (c: NativeClip, overlay: string) =>
  plugin.story({ path: c.path, overlay, width: STORY_W, height: STORY_H, ...STORY_VIDEO })

export const removeClip = (c: NativeClip) => plugin.remove({ path: c.path }).catch(() => undefined)

/** A clip's file as something a <video> can play. */
export const clipSrc = (c: NativeClip) => Capacitor.convertFileSrc(c.path)
