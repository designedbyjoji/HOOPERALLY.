/**
 * A short tap felt in the hand (the account switcher's long press). The app uses the phone's own
 * haptics (Taptic Engine on iPhone); browsers only have navigator.vibrate, which iOS Safari lacks.
 */
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { isNative } from './native'

export function haptic(): void {
  if (isNative) Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {})
  else navigator.vibrate?.(12)
}

/** Reporting a game's result: a win is the phone's light double "success" tap, a loss one heavy thud. */
export function hapticResult(win: boolean): void {
  if (isNative) {
    const p = win ? Haptics.notification({ type: NotificationType.Success }) : Haptics.impact({ style: ImpactStyle.Heavy })
    p.catch(() => {})
  } else navigator.vibrate?.(win ? [12, 70, 12] : 32)
}
