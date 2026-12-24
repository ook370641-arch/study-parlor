import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react-swc'
import path from 'node:path'
import fs from 'node:fs'

// Isolated build config for Echo E2E (and any E2E run that must not touch out/).
// Outputs to .e2e-out (gitignored; must NOT be inside e2e-results which Playwright
// wipes at startup) and omits paintingsPlugin so build never rewrites
// src/assets/painting-manifest.json or out/renderer/paintings.
const repoRoot = path.resolve(__dirname, '..')
const outRoot = path.join(repoRoot, '.e2e-out')

if (!fs.existsSync(path.join(repoRoot, 'electron', 'main.ts'))) {
  throw new Error(`[e2e-config] cannot locate repo root from ${__dirname}`)
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: path.join(outRoot, 'main'),
      rollupOptions: {
        input: {
          index: path.join(repoRoot, 'electron/main.ts'),
          'echo-mcp-server': path.join(repoRoot, 'electron/echo-mcp-server.ts'),
        },
        output: { entryFileNames: '[name].js' },
        external: ['electron'],
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: path.join(outRoot, 'preload'),
      rollupOptions: {
        input: path.join(repoRoot, 'electron/preload.ts'),
        output: { entryFileNames: 'index.js' },
      },
    },
  },
  renderer: {
    root: repoRoot,
    build: {
      outDir: path.join(outRoot, 'renderer'),
      rollupOptions: { input: path.join(repoRoot, 'index.html') },
    },
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.join(repoRoot, 'src'),
        '@shared': path.join(repoRoot, 'src/types'),
        '@electron': path.join(repoRoot, 'electron'),
      },
    },
  },
})
