import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.hooperally.app',
  appName: 'HOOPERALLY.',
  webDir: 'dist',
  // The app's red behind the page while it loads, instead of a white flash before the cover.
  backgroundColor: '#641919',
  plugins: {
    // Send fetch() through the phone's native HTTP stack: the app's page lives on capacitor://localhost,
    // so calls to https://hooperally.com/api would otherwise be cross-origin (CORS, blocked cookies).
    CapacitorHttp: { enabled: true },
    // Keep the HttpOnly session cookie from hooperally.com in the native cookie store.
    CapacitorCookies: { enabled: true },
    // Sign in with Apple only. Google and LINE use the plugin's openAuthSession (system login sheet),
    // which needs no provider SDK, so the Google / Facebook / Twitter SDKs stay out of the app.
    // The launch screen (LaunchScreen.storyboard / drawable splash.png) stays up until the app's own cover,
    // which looks the same, is ready (hideLaunchScreen in src/lib/native.ts), so there's no blank in between.
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#641919',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    // Chat pushes are skipped while the app is on screen (it shows its own banner); the few that still
    // arrive then (e.g. feedback for admins) show as a banner too.
    PushNotifications: { presentationOptions: ['alert', 'sound'] },
    // The web view shrinks to what is above the keyboard, instead of the page being panned under it
    // (src/lib/keyboard.ts hides the ⌃ ⌄ ✓ bar and keeps .kb-open).
    Keyboard: { resize: 'native', resizeOnFullScreen: true },
    SocialLogin: {
      providers: { apple: true, google: false, facebook: false, twitter: false },
    },
  },
}

export default config
