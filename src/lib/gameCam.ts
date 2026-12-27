import { Capacitor, registerPlugin } from '@capacitor/core'
import type { NativeClip } from './gameClip'

/**
 * 賽事錄影's camera in the app (ios/App/App/GameCam.swift): the phone's own camera, shown behind the
 * page, recording 1920 × 1080 with the scorebug the page sends laid over each frame. In a browser the
 * page keeps its own camera (getUserMedia drawn onto a canvas).
 */
interface GameCam {
  start(o: { keep?: string }): Promise<{ min: number; max: number; presets: number[]; audio: boolean }>
  stop(): Promise<void>
  pause(): Promise<void>
  resume(): Promise<void>
  layout(o: { x: number; y: number; w: number; h: number; vw: number }): Promise<void>
  zoom(o: { z: number }): Promise<{ z: number }>
  brand(o: { png: string }): Promise<void>
  overlay(o: { png: string; x: number; y: number }): Promise<void>
  record(): Promise<{ path: string }>
  finish(): Promise<NativeClip>
  probe(o: { path: string }): Promise<{ duration: number }>
  remove(o: { path: string }): Promise<void>
}

export const camPlugin = registerPlugin<GameCam>('GameCam')

export const hasGameCam = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('GameCam')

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
