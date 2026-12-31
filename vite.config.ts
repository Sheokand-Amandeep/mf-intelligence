import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: ['test.amandeep.top'],
    proxy: {
      '/api/imfi': {
        target: 'http://127.0.0.1:8788',
        changeOrigin: true,
      },
    },
  },
})
