/**
 * A short tap felt in the hand (the account switcher's long press). The app uses the phone's own
 * haptics (Taptic Engine on iPhone); browsers only have navigator.vibrate, which iOS Safari lacks.
 */
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { isNative } from './native'

export function haptic(): void {
  if (isNative) Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {})
  else navigator.vibrate?.(12)
}
