#!/usr/bin/env node
/**
 * 准备随安装包内嵌的本地离线语音识别模型（SenseVoice INT8 + Silero VAD）与 Windows LGPL ffmpeg。
 * - 模型文件按 resources/models/local-asr/MODEL_MANIFEST.json 中的固定 SHA-256 校验；已存在且哈希一致则跳过。
 * - Windows 构建目标额外准备 LGPL 版 ffmpeg（从 BtbN 官方 Release 下载并用其 checksums.sha256 校验，不含 nonfree 组件）。
 * - 用法：node scripts/prepare-local-asr.cjs [--win-ffmpeg] [--force]
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')

const repoRoot = path.resolve(__dirname, '..')
const modelDir = path.join(repoRoot, 'resources', 'models', 'local-asr')
const manifest = JSON.parse(fs.readFileSync(path.join(modelDir, 'MODEL_MANIFEST.json'), 'utf8'))
const args = process.argv.slice(2)
const force = args.includes('--force')
const wantWinFfmpeg = process.platform === 'win32' || args.includes('--win-ffmpeg')

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
}

async function downloadWithFallback(urls, destTmp, label) {
  let lastErr = null
  for (const url of urls) {
    try {
      const res = await fetch(url, { redirect: 'follow' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const total = Number(res.headers.get('content-length') || 0)
      let received = 0
      const out = fs.createWriteStream(destTmp)
      const reader = res.body.getReader()
      let lastLog = 0
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          out.write(Buffer.from(value))
          received += value.byteLength
          const now = Date.now()
          if (now - lastLog > 2000) {
            lastLog = now
            console.log(`[local-asr-prepare] ${label}: ${(received / 1024 / 1024).toFixed(1)}MB${total ? ` / ${(total / 1024 / 1024).toFixed(1)}MB` : ''}`)
          }
        }
      } finally {
        await new Promise(resolve => out.end(resolve))
      }
      return
    } catch (e) {
      lastErr = e
      console.warn(`[local-asr-prepare] 下载源失败（将尝试下一源）：${url} -> ${(e && e.message) || e}`)
    }
  }
  throw lastErr || new Error(`${label} 下载失败`)
}

async function ensureModelFiles() {
  fs.mkdirSync(modelDir, { recursive: true })
  for (const f of manifest.files) {
    const dest = path.join(modelDir, f.name)
    if (!force && fs.existsSync(dest) && sha256File(dest) === f.sha256) {
      console.log(`[local-asr-prepare] 已就绪（SHA-256 校验通过）：${f.name}`)
      continue
    }
    const tmp = `${dest}.download-${process.pid}.tmp`
    console.log(`[local-asr-prepare] 下载 ${f.name} …`)
    try {
      await downloadWithFallback(f.urls, tmp, f.name)
      const hash = sha256File(tmp)
      if (hash !== f.sha256) throw new Error(`${f.name} SHA-256 不匹配：期望 ${f.sha256}，实际 ${hash}`)
      if (fs.existsSync(dest)) fs.rmSync(dest, { force: true })
      fs.renameSync(tmp, dest)
      console.log(`[local-asr-prepare] 下载并校验完成：${f.name}`)
    } finally {
      if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true })
    }
  }
}

async function ensureWinFfmpeg() {
  const dir = path.join(repoRoot, 'resources', 'asr-bin', 'win-x64')
  const exe = path.join(dir, 'ffmpeg.exe')
  const lic = path.join(dir, 'LICENSE-LGPL.txt')
  if (!force && fs.existsSync(exe) && fs.existsSync(lic)) {
    console.log('[local-asr-prepare] Windows LGPL ffmpeg 已存在，跳过')
    return
  }
  fs.mkdirSync(dir, { recursive: true })
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-lgpl-ffmpeg-'))
  try {
    const base = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest'
    const zipName = 'ffmpeg-master-latest-win64-lgpl.zip'
    const zipPath = path.join(tmpDir, zipName)
    console.log('[local-asr-prepare] 下载 Windows LGPL ffmpeg …')
    await downloadWithFallback([`${base}/${zipName}`], zipPath, zipName)
    const sumsRes = await fetch(`${base}/checksums.sha256`)
    if (sumsRes.ok) {
      const sumsText = await sumsRes.text()
      const line = sumsText.split(/\r?\n/).find(l => l.trim().endsWith(zipName))
      const expected = line ? line.trim().split(/\s+/)[0].toLowerCase() : ''
      if (expected) {
        const actual = sha256File(zipPath)
        if (actual !== expected) throw new Error(`ffmpeg zip SHA-256 校验失败：期望 ${expected}，实际 ${actual}`)
      }
    }
    const r = spawnSync('tar', ['-xf', zipPath, '-C', tmpDir], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`解压 ffmpeg zip 失败：${(r.stderr || '').slice(-200)}`)
    const sub = fs.readdirSync(tmpDir).find(n => n.startsWith('ffmpeg-') && fs.statSync(path.join(tmpDir, n)).isDirectory())
    if (!sub) throw new Error('ffmpeg zip 内未找到目录')
    const binDir = path.join(tmpDir, sub, 'bin')
    fs.copyFileSync(path.join(binDir, 'ffmpeg.exe'), exe)
    const rootDir = path.join(tmpDir, sub)
    const licName = fs.readdirSync(rootDir).find(n => /^LICENSE/i.test(n))
    if (licName) fs.copyFileSync(path.join(rootDir, licName), lic)
    else fs.writeFileSync(lic, 'FFmpeg is licensed under LGPL v2.1 or later (non-GPL, non-free components disabled). See https://ffmpeg.org/legal.html\n')
    console.log('[local-asr-prepare] Windows LGPL ffmpeg 准备完成')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

;(async () => {
  await ensureModelFiles()
  if (wantWinFfmpeg) await ensureWinFfmpeg()
})().catch(e => { console.error(`[local-asr-prepare] 失败：${(e && e.message) || e}`); process.exit(1) })
