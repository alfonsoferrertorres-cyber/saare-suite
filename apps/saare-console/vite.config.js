// saare-console/vite.config.js — Configuración SPA optimizada para Vite y Cloudflare Pages
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/',
  server: {
    port: 3000,
    strictPort: true
  },
  preview: {
    port: 4173,
    strictPort: true
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/')

          if (!normalizedId.includes('/node_modules/')) {
            return undefined
          }

          // Núcleo de React aislado en su propio chunk estable
          if (
            normalizedId.includes('/node_modules/react/') ||
            normalizedId.includes('/node_modules/react-dom/') ||
            normalizedId.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react'
          }

          // Iconografía ligera separada
          if (normalizedId.includes('/node_modules/lucide-react/')) {
            return 'vendor-icons'
          }

          // Resto de librerías de terceros (mejor cargar jspdf/html2canvas con dynamic import en el código)
          return 'vendor-deps'
        }
      }
    }
  }
})