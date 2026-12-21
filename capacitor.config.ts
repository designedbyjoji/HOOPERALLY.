import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.hooperally.app',
  appName: 'HOOPERALLY.',
  webDir: 'dist',
  plugins: {
    // Send fetch() through the phone's native HTTP stack: the app's page lives on capacitor://localhost,
    // so calls to https://hooperally.com/api would otherwise be cross-origin (CORS, blocked cookies).
    CapacitorHttp: { enabled: true },
    // Keep the HttpOnly session cookie from hooperally.com in the native cookie store.
    CapacitorCookies: { enabled: true },
  },
}

export default config
