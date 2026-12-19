import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const host = process.env.TAURI_DEV_HOST

export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      '@lavagna': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    host: host || 'localhost',
    port: 5175,
    strictPort: true,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 5176,
        }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
})
