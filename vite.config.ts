import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

const host = process.env.TAURI_DEV_HOST

function wasmOnlyRuntime(): Plugin {
  return {
    name: 'lavagna:wasm-only-runtime',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const file of Object.keys(bundle)) {
        if (/ort-wasm-simd-threaded-[^/]*\.wasm$/.test(file)) delete bundle[file]
      }
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [vue(), wasmOnlyRuntime()],
  resolve: {
    alias: {
      '@lavagna': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    host: host || '0.0.0.0',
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
