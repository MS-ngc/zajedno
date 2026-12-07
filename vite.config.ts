import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { localDb } from './scripts/local-db.ts'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const useLocal = !env.VITE_SUPABASE_URL
  return {
    plugins: [
      react(),
      ...(useLocal ? [localDb()] : []),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg'],
        manifest: {
          name: 'Zajedno',
          short_name: 'Zajedno',
          lang: 'hr',
          start_url: '/',
          display: 'standalone',
          background_color: '#F3F5F9',
          theme_color: '#12456B',
          icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
        },
      }),
    ],
    define: useLocal ? { 'import.meta.env.VITE_LOCAL_DB': JSON.stringify('1') } : {},
  }
})
