import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@shared': resolve(__dirname, 'src/shared'), '@main': resolve(__dirname, 'src/main'), '@pro': resolve(__dirname, 'src/main/pro-stub.ts') } },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
})
