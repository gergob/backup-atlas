import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { licenses } from './licenses/licenses.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), licenses('licenses.md')],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // The libraries in the bundle ask for their licence to come along; licenses() adds what Vite misses.
  build: { license: { fileName: 'licenses.md' } },
  server: {
    // In dev, forward API calls to the Hono server (API_URL to point elsewhere).
    proxy: {
      '/api': process.env.API_URL ?? 'http://localhost:3000',
    },
  },
})
