import { Capacitor, registerPlugin } from '@capacitor/core'
import type { NativeClip } from './gameClip'

/**
 * 賽事錄影's camera in the app (ios/App/App/GameCam.swift): the phone's own camera, shown behind the
 * page, recording HD or 4K at 30 or 60 fps with the scorebug the page sends laid over each frame. In a
 * browser the page keeps its own camera (getUserMedia drawn onto a canvas).
 */

/** The recording's size and frame rate. */
export interface Quality {
  res: 'hd' | '4k'
  fps: 30 | 60
}
/** the quality the camera is at: its pixels too, and the qualities it can give ('hd30', '4k60'…) */
export interface QualityState extends Quality {
  width: number
  height: number
  supported: string[]
}

interface GameCam {
  start(o: { keep?: string } & Quality): Promise<{ min: number; max: number; presets: number[]; audio: boolean } & QualityState>
  setQuality(o: Quality): Promise<QualityState>
  stop(): Promise<void>
  pause(): Promise<void>
  resume(): Promise<void>
  layout(o: { x: number; y: number; w: number; h: number; vw: number }): Promise<void>
  zoom(o: { z: number }): Promise<{ z: number }>
  brand(o: { png: string; x: number; y: number; frameH: number }): Promise<void>
  overlay(o: { png: string; x: number; y: number; frameH: number }): Promise<void>
  record(): Promise<{ path: string }>
  finish(): Promise<NativeClip>
  probe(o: { path: string }): Promise<{ duration: number }>
  remove(o: { path: string }): Promise<void>
}

export const camPlugin = registerPlugin<GameCam>('GameCam')

export const hasGameCam = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('GameCam')

const QUALITY_KEY = 'hooperally.gamecam.quality'

/** The quality last picked (HD 30 at first). */
export function loadQuality(): Quality {
  try {
    const q = JSON.parse(localStorage.getItem(QUALITY_KEY) ?? 'null') as Partial<Quality> | null
    return { res: q?.res === '4k' ? '4k' : 'hd', fps: q?.fps === 60 ? 60 : 30 }
  } catch {
    return { res: 'hd', fps: 30 }
  }
}
export const saveQuality = (q: Quality) => localStorage.setItem(QUALITY_KEY, JSON.stringify({ res: q.res, fps: q.fps }))

/** A quality's name, as the phone's camera writes it. */
export const qualityName = (q: Quality) => `${q.res === '4k' ? '4K' : 'HD'} ${q.fps}fps`
/** about how much an hour of it takes (GB), at the bitrates GameCam.swift records at */
export const gbPerHour = (q: Quality) => ({ hd30: 5.4, hd60: 7.2, '4k30': 13.5, '4k60': 22.5 })[`${q.res}${q.fps}`] ?? 5.4

/** The recording under way (or cut short), kept so a visit that ended without saving can offer it back. */
const REC_KEY = 'hooperally.gamecam.rec'

export interface RecState {
  path: string
  startedAt: number
  /** 精華: seconds in */
  marks: number[]
}

export function loadRec(): RecState | null {
  try {
    const r = JSON.parse(localStorage.getItem(REC_KEY) ?? 'null') as RecState | null
    return r?.path ? { ...r, marks: r.marks ?? [] } : null
  } catch {
    return null
  }
}
export const saveRec = (r: RecState) => localStorage.setItem(REC_KEY, JSON.stringify(r))
export const dropRec = () => localStorage.removeItem(REC_KEY)
