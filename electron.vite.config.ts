import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Community build (default when ./pro is absent, or TRACEWISE_BUILD=community): `@pro` is a stub.
 * Pro build: ./pro is the private commercial package (its own repository, checked out here).
 */
const proEntry = resolve(__dirname, 'pro/main/index.ts')
export const isPro = process.env.TRACEWISE_BUILD !== 'community' && existsSync(proEntry)

const alias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@main': resolve(__dirname, 'src/main'),
  '@pro': isPro ? proEntry : resolve(__dirname, 'src/main/pro-stub.ts'),
}

export default defineConfig({
  main: {
    // axe-core is inlined as a string (?raw) and injected into pages, so it must be bundled.
    plugins: [externalizeDepsPlugin({ exclude: ['axe-core'] })],
    resolve: { alias },
    define: { 'import.meta.env.MAIN_VITE_BUILD': JSON.stringify(isPro ? 'pro' : 'community') },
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
