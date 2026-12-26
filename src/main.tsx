import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { startServiceWorker } from './lib/push'
import { watchInstallPrompt } from './lib/install'
import { hideLaunchScreen, isNative } from './lib/native'
import { animateSheetExits } from './lib/sheetExit'
import { watchKeyboard } from './lib/keyboard'
import { fitOrientation, hashPath } from './lib/orientation'

startServiceWorker()
// <html class="native"> in the iOS / Android app, for what should feel like an app there (see index.css)
if (isNative) document.documentElement.classList.add('native')
// on a phone in the app: upright, except the pages made for lying sideways (lib/orientation; App keeps it per page)
fitOrientation(hashPath())
watchInstallPrompt()
// sheets and dialogs slide away when they close (lib/sheetExit)
animateSheetExits()
// the phone keyboard: sheets fit above it, the page is put back once it's down (lib/keyboard)
watchKeyboard()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// The cover (or Root, for any other first page) takes the launch screen down once it's drawn;
// whatever happens, it goes after 3 seconds.
if (isNative) setTimeout(hideLaunchScreen, 3000)
