#!/usr/bin/env node
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

if (process.platform !== 'win32') {
  throw new Error('桌面开发启动器仅支持 Windows。')
}

const repoRoot = path.resolve(__dirname, '../../../..')
const projectDirArgIndex = process.argv.indexOf('--project-dir')
const projectDir = path.resolve(projectDirArgIndex >= 0
  ? process.argv[projectDirArgIndex + 1]
  : repoRoot)
const binaryPath = path.join(repoRoot, 'resources', 'dev-launcher', 'StudyParlorDev.exe')

if (!fs.existsSync(path.join(projectDir, 'package.json'))) {
  throw new Error(`找不到项目 package.json：${projectDir}`)
}
if (!fs.existsSync(binaryPath)) {
  throw new Error(`找不到启动器：${binaryPath}`)
}

const desktop = execFileSync('powershell.exe', [
  '-NoProfile',
  '-NonInteractive',
  '-Command',
  "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')"
], { encoding: 'utf8' }).trim()
const npmPath = execFileSync('where.exe', ['npm.cmd'], { encoding: 'utf8' })
  .split(/\r?\n/)
  .map(line => line.trim())
  .find(Boolean)
if (!desktop || !npmPath) {
  throw new Error('无法定位 Windows 桌面或 npm.cmd。')
}

const configDir = path.join(os.homedir(), '.studyparlor', 'dev-launcher')
const desktopExe = path.join(desktop, '学者夜话（开发）.exe')
fs.mkdirSync(configDir, { recursive: true })
try {
  fs.copyFileSync(binaryPath, desktopExe)
} catch (error) {
  if (error.code === 'EBUSY' || error.code === 'EPERM') {
    throw new Error('桌面启动器正在运行。请关闭学者夜话并结束旧启动器后重试。')
  }
  throw error
}
fs.writeFileSync(
  path.join(configDir, 'launcher.ini'),
  `ProjectDir=${projectDir}\r\nNpmPath=${npmPath}\r\n`,
  'utf8'
)
console.log(JSON.stringify({ desktopExe, projectDir, npmPath }, null, 2))