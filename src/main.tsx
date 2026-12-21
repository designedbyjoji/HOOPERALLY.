import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { startServiceWorker } from './lib/push'
import { watchInstallPrompt } from './lib/install'
import { isNative } from './lib/native'

startServiceWorker()
// <html class="native"> in the iOS / Android app, for what should feel like an app there (see index.css)
if (isNative) document.documentElement.classList.add('native')
watchInstallPrompt()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
