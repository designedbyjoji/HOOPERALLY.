import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { startServiceWorker } from './lib/push'
import { watchInstallPrompt } from './lib/install'

startServiceWorker()
watchInstallPrompt()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
