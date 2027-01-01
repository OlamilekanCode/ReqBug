import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const apiOrigin = 'http://127.0.0.1:8787'

export default defineConfig({
  plugins: [react()],
  server: {
    // The dashboard and the API share one origin, as they will in production.
    proxy: {
      '/api/': { target: apiOrigin, ws: true },
      '/h/': apiOrigin,
    },
  },
})
