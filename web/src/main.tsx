import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/space-grotesk'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import { Workbench } from './Workbench.tsx'
import './workbench.css'

createRoot(document.getElementById('root')!).render(<React.StrictMode><Workbench /></React.StrictMode>)
