import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const alias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@main': resolve(__dirname, 'src/main'),
}

export default defineConfig({
  main: {
    // axe-core is inlined as a string (?raw) and injected into pages, so it must be bundled.
    plugins: [externalizeDepsPlugin({ exclude: ['axe-core'] })],
    resolve: { alias },
    define: { 'import.meta.env.MAIN_VITE_BUILD': JSON.stringify('pro') },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: {
      alias: {
        '@shared': alias['@shared'],
        '@': resolve(__dirname, 'src/renderer/src'),
        // onnxruntime-web runtime files for local speech-to-text, shipped with the app (no CDN).
        '@ort': resolve(__dirname, 'node_modules/onnxruntime-web/dist'),
      },
    },
    worker: { format: 'es' },
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') },
    },
  },
})
