import { Capacitor, registerPlugin } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'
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
  latest(o: { ask?: boolean }): Promise<{ status: 'ok' | 'ask' | 'denied'; image?: string }>
  pick(): Promise<Picked | { cancelled: true }>
  frames(o: { job?: string; frames: BugFrame[] }): Promise<{ job: string }>
  burn(o: { path: string; start: number; end: number; job: string; brand?: string }): Promise<NativeClip>
  clean(o: { keep: string[] }): Promise<{ removed: number }>
  addListener(event: 'importProgress' | 'burnProgress', fn: (e: { done: number }) => void): Promise<PluginListenerHandle>
}

/** A video picked from the library, copied into the app. */
export interface Picked extends NativeClip {
  /** the picture as it is seen (turned upright), in pixels */
  width: number
  height: number
}

/** A picture of the scorebug, shown from `at` (seconds into the video) at x, y (pixels from the top left). */
export interface BugFrame {
  at: number
  x: number
  y: number
  /** base64 PNG */
  png: string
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

/** Clips left over from earlier visits (cuts, imports) removed, all but `keep`. */
export const cleanClips = (keep: string[]) => (hasGameClip ? plugin.clean({ keep }).catch(() => undefined) : Promise.resolve(undefined))

export const removeClip = (c: NativeClip) => plugin.remove({ path: c.path }).catch(() => undefined)

/** A clip's file as something a <video> can play. */
export const clipSrc = (c: NativeClip) => Capacitor.convertFileSrc(c.path)

/**
 * The newest video in the library, as a small picture (a data URL) for the button by the record button.
 * `ask`: ask for access to the library if it never was. null: no access, no video, or no app.
 */
export async function latestVideo(ask = false): Promise<{ image: string | null; status: 'ok' | 'ask' | 'denied' }> {
  if (!hasGameClip) return { image: null, status: 'denied' }
  const r = await plugin.latest({ ask })
  return { image: r.image ? `data:image/jpeg;base64,${r.image}` : null, status: r.status }
}

/** iOS's picker, videos only; null if nothing was picked. `onProgress`: copying it in (0–1). */
export async function pickVideo(onProgress?: (done: number) => void): Promise<Picked | null> {
  const h = onProgress ? await plugin.addListener('importProgress', (e) => onProgress(e.done)) : null
  try {
    const r = await plugin.pick()
    return 'cancelled' in r ? null : r
  } finally {
    void h?.remove()
  }
}

/** Pictures sent over per call: a few MB at most. */
const FRAMES_PER_CALL = 24

/**
 * start–end of `c` with the scorebug's pictures over it (and `brand`, a picture the frame's size, over all).
 * `onProgress`: how far the making of it is (0–1).
 */
export async function burnClip(c: NativeClip, start: number, end: number, frames: BugFrame[], brand?: string, onProgress?: (done: number) => void): Promise<NativeClip> {
  let job: string | undefined
  for (let i = 0; i < frames.length || job === undefined; i += FRAMES_PER_CALL) {
    job = (await plugin.frames({ job, frames: frames.slice(i, i + FRAMES_PER_CALL) })).job
  }
  const h = onProgress ? await plugin.addListener('burnProgress', (e) => onProgress(e.done)) : null
  try {
    return await plugin.burn({ path: c.path, start, end, job, brand })
  } finally {
    void h?.remove()
  }
}
