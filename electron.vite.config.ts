import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Vite у режимі розробки вставляє вбудований скрипт і WebSocket; у зібраній програмі вони заборонені. */
const devCsp: Plugin = {
  name: 'dev-csp',
  apply: 'serve',
  transformIndexHtml: (html) =>
    html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' ws:")
}

export default defineConfig({
  main: { build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), 'vosk-worker': resolve('src/main/vosk-worker.ts') } } } },
  preload: {},
  renderer: {
    plugins: [react(), devCsp],
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          output: resolve('src/renderer/output.html')
        }
      }
    }
  }
})
