import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { startServiceWorker } from './lib/push'
import { watchInstallPrompt } from './lib/install'
import { hideLaunchScreen, isNative } from './lib/native'

startServiceWorker()
// <html class="native"> in the iOS / Android app, for what should feel like an app there (see index.css)
if (isNative) document.documentElement.classList.add('native')
watchInstallPrompt()

// a VITE_MOTION_DEMO=1 build opens on 動畫預覽 once per launch (its 回到 App button reloads into the app)
if (import.meta.env.VITE_MOTION_DEMO && !sessionStorage.getItem('hooperally.motion')) {
  sessionStorage.setItem('hooperally.motion', '1')
  location.hash = '#/motion'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// The cover (or Root, for any other first page) takes the launch screen down once it's drawn;
// whatever happens, it goes after 3 seconds.
if (isNative) setTimeout(hideLaunchScreen, 3000)
