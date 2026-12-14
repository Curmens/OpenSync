import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { applyAppearance, loadAppearance } from './theme'
import './styles.css'

applyAppearance(document.documentElement, loadAppearance(localStorage), matchMedia('(prefers-color-scheme: dark)').matches)

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
