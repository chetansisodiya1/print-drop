import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/theme.css'
import './styles/base.css'
import './styles/customer.css'
import './styles/print-order.css'
import './styles/shop.css'
import './styles/dialog.css'
import './styles/settings.css'
import './styles/queue.css'
import './styles/forms.css'
import './styles/tools.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
