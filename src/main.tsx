import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { RootBoundary } from './components/RootBoundary'

// Every route into the app goes through this boundary, including the URL-driven
// state that decides which chart to open, so a bad shareable link cannot blank
// the page before React has painted anything.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootBoundary>
      <App />
    </RootBoundary>
  </StrictMode>,
)
