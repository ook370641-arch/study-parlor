#!/usr/bin/env node
/**
 * 构建 Echo E2E 专用隔离产物到 .e2e-out/（不碰主工作区 out/ 与 painting-manifest.json）。
 * 用法：node scripts/e2e-echo-build.cjs
 * 跑测试时传环境变量 E2E_APP_ENTRY=<repoRoot>/.e2e-out（绝对路径）。
 */
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const repoRoot = path.resolve(__dirname, '..')
const outRoot = path.join(repoRoot, '.e2e-out')

execFileSync(process.execPath, [
  path.join(repoRoot, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js'),
  'build',
  '--config',
  path.join(repoRoot, 'e2e', 'electron.vite.e2e.config.ts'),
], { cwd: repoRoot, stdio: 'inherit' })

fs.mkdirSync(outRoot, { recursive: true })
fs.writeFileSync(path.join(outRoot, 'package.json'), JSON.stringify({
  name: 'study-parlor-e2e-isolated',
  version: '0.0.0',
  main: 'main/index.js',
}, null, 2))

// 让 app.getAppPath() 下的资源/node_modules/画作路径与主仓库布局一致（junction 无需管理员权限）。
function ensureJunction(linkPath, targetPath) {
  if (!fs.existsSync(targetPath)) return
  if (fs.existsSync(linkPath)) {
    const st = fs.lstatSync(linkPath)
    if (st.isSymbolicLink() || st.isDirectory()) return
  }
  fs.symlinkSync(targetPath, linkPath, 'junction')
}

ensureJunction(path.join(outRoot, 'resources'), path.join(repoRoot, 'resources'))
ensureJunction(path.join(outRoot, 'node_modules'), path.join(repoRoot, 'node_modules'))
ensureJunction(path.join(outRoot, 'renderer', 'paintings'), path.join(repoRoot, 'Pictures'))

const constTpl = path.join(process.env.USERPROFILE || '', '.claude', 'skills', 'deconstruct-report', 'templates', 'constitution')
if (fs.existsSync(path.join(constTpl, 'index.html'))) {
  fs.cpSync(constTpl, path.join(outRoot, 'main', 'constitution'), { recursive: true })
}

console.log(`[e2e-echo-build] isolated app ready at ${outRoot}`)
