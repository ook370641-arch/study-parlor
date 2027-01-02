import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react-swc'
import { createLogger, type Logger } from 'vite'
import path from 'node:path'
import { createRequire } from 'node:module'
// createRequire: this config is ESM; the plugin is CJS. Static `import` would inline the
// module and break its internal `require('node:fs')` calls under esbuild's ESM bundling.
const paintingsPlugin = createRequire(import.meta.url)('./scripts/vite-paintings-plugin.cjs')
const { createCssPostcssPlugin } = createRequire(import.meta.url)('./scripts/vite-css-plugins.cjs')

// The key signals of startup trouble ("new dependencies optimized",
// "Re-optimizing") used to flash by as ordinary log lines. Wrap the logger so
// those messages come with remediation guidance attached, letting the next
// investigation start from the conclusion. English/ASCII only — see
// startup-watchdog.ts for why. See the startup tracking doc, Task 11.
function createWatchdogLogger(): Logger {
  const logger = createLogger()
  const info = logger.info.bind(logger)
  logger.info = (msg, opts) => {
    info(msg, opts)
    if (msg.includes('new dependencies optimized')) {
      logger.warn(
        '[startup-watchdog] new dependency discovered mid-session. If a full page reload follows ' +
        '(brown flash + loading screen twice), add the dependency to optimizeDeps.include ' +
        'in electron.vite.config.ts (rules build-dev §10)'
      )
    } else if (msg.includes('Re-optimizing dependencies')) {
      logger.warn(
        '[startup-watchdog] deps cache invalidated and rebuilt (one-time cost). If this appears on ' +
        'every startup, check whether node_modules/.vite is being deleted by a cleanup script'
      )
    }
  }
  return logger
}

export default defineConfig(({ command }) => ({
  main: {
    // dev 模式下把 node_modules 依赖（gray-matter/turndown/dotenv）外部化，
    // 主进程 SSR 构建从 ~15s 降到 ~1s。打包构建（command === 'build'）保持
    // 全量内联 —— asar 内资源解析已按现状验证，不动。
    plugins: command === 'serve' ? [externalizeDepsPlugin()] : [],
    build: {
      rollupOptions: {
        input: {
          index: path.resolve(__dirname, 'electron/main.ts'),
          'echo-mcp-server': path.resolve(__dirname, 'electron/echo-mcp-server.ts'),
        },
        output: { entryFileNames: '[name].js' },
        // pdfjs-dist 不在 external 列表：file-preview.ts 用「运行时计算路径」的动态
        // import（import(变量)），rollup 无法静态解析从而不会打包它——worker/cmaps
        // 相邻文件保留在 node_modules，随包进入 asar（asar 内 ESM import 已验证）。
        external: ['electron', '@napi-rs/canvas', 'sherpa-onnx-node']
      },
      outDir: 'out/main'
    }
  },
  preload: {
    build: {
      rollupOptions: {
        input: path.resolve(__dirname, 'electron/preload.ts'),
        output: { entryFileNames: 'index.js' }
      },
      outDir: 'out/preload'
    }
  },
  renderer: {
    root: '.',
    customLogger: createWatchdogLogger(),
    // 默认仍为 node_modules/.vite（npm run dev 零变化）；隔离 E2E 通过 STUDY_VITE_CACHE_DIR 指定独立缓存目录，
    // 避免测试写脏/触发主仓共享 node_modules 的重优化。
    ...(process.env.STUDY_VITE_CACHE_DIR ? { cacheDir: process.env.STUDY_VITE_CACHE_DIR } : {}),
    server: {
      port: Number(process.env.STUDY_DEV_PORT) || 5173,
      host: '127.0.0.1',
      // 避免每次 transform 递归后台预转换全部静态 import 形成 60+ 模块队列风暴；浏览器 module script 本身即并行请求。
      preTransformRequests: false,
      watch: {
        ignored: [
          '**/e2e/.test-library/**',
          '**/e2e/.test-config/**',
          '**/e2e-results/**',
          '**/playwright-report/**',
          '**/test-results/**',
          '**/coverage/**',
          // 防御性排除：当 .electron-cache 因旧代码/手动操作落在项目根时，
          // 避免 Vite 监控其中的 Chromium 锁文件（Code Cache/temp-index）。
          // 正常路径在 node_modules/ 下，已被 Vite 默认排除。
          '**/.electron-cache/**',
          // 启动提速（CPU profile + 实测定位）：排除非源码大目录与静态图片，避免 chokidar 逐文件 fs.watch 上千个
          // 图片/文档句柄阻塞 Node 主线程（实测排除后 HTML 首包从 ~2.1s 降到 ~0.06–0.24s、Tailwind 冷编译从 ~5s 降到 ~0.6s）。
          // 画作经 vite-paintings-plugin 的 /paintings 中间件直接读盘，不依赖 HMR watcher。
          '**/Pictures/**',
          '**/docs/**',
          '**/out/**',
          '**/release/**',
          '**/resources/**',
          '**/e2e/**',
          '**/*.jpg',
          '**/*.jpeg',
          '**/*.png',
          '**/*.webp',
        ],
      },
      // 预转换入口模块图：dev server 启动后立即并行转换 main.tsx
      // 及其全部 eager import 依赖链。避免浏览器串行请求→发现→再请求
      // 的级联延迟。Windows 上 esbuild 管线慢 3-5×，预转换收益尤为明显。
      // 仅预热首屏轻量入口链路，不在启动瞬间预热 Briefing/Settings 等重型懒加载页抢占 esbuild。
      warmup: {
        clientFiles: [
          './src/main.tsx',
          './src/App.tsx',
          './src/components/LoadingScreen.tsx',
          './src/components/PageLoadSkeleton.tsx',
          './src/pages/Cover.tsx',
          './src/components/boot-variants/VariantLoadingStage.tsx',
        ],
      },
    },
    // 懒加载页面（React.lazy）独有的裸依赖不在 index.html 初始扫描路径上。
    // 运行时才被发现（如 ArticleAnnotations 的 `react-dom`）会触发
    // "new dependencies optimized" → 整页 reload，表现为加载动画结束后
    // 棕色闪屏 + 二次加载。显式 include 在 server 启动时一次打包，彻底杜绝。
    optimizeDeps: {
      // 冷扫描未爬完依赖树时也立即放行 HTML 与模块请求，避免首屏 index.html 排在扫描队列后
      holdUntilCrawlEnd: false,
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'zustand',
        'react-markdown',
        'remark-gfm',
        'unified',
        'unist-util-visit',
        '@milkdown/core',
        '@milkdown/ctx',
        '@milkdown/react',
        '@milkdown/preset-commonmark',
        '@milkdown/preset-gfm',
        '@milkdown/plugin-listener',
        '@milkdown/plugin-history',
        '@milkdown/plugin-clipboard',
        '@milkdown/utils',
        '@milkdown/prose/state',
        '@milkdown/prose/keymap',
      ],
      // 只扫描 index.html 首屏依赖；全量扫描 src/pages/**/*.tsx 会在冷启动抢占 esbuild 与磁盘 IO 导致加载卡顿，
      // 上方 include 已显式覆盖 Milkdown 等懒加载重型裸依赖。
      entries: ['index.html'],
    },
    build: {
      rollupOptions: { input: 'index.html' },
      outDir: 'out/renderer'
    },
    plugins: [
      react(),
      paintingsPlugin(),
    ],
    css: {
      postcss: {
        plugins: [createCssPostcssPlugin()],
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
        '@shared': path.resolve(__dirname, 'src/types'),
        '@electron': path.resolve(__dirname, 'electron')
      }
    }
  }
}))
