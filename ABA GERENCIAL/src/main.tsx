import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { configurarPdf } from './drxmev/pdf'

// o leitor de PDF dos relatórios de MEV roda num worker
configurarPdf(new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString())

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
