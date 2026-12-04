import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    allowedHosts: true,
    proxy: {
      '/auth': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/radiologists': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/mri': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/ct': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/xray': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/users': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})
