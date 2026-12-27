import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { classifyIngestFailure } from '@electron/lib/echo/ingest-error'
import * as localSherpa from '@electron/lib/echo/local-sherpa-asr'
import { prepareLocalAsrModel } from '@electron/lib/echo/local-sherpa-asr'
import { ensureTeamSeed, listAgents, ensureAgentDirs } from '@electron/lib/echo/team/agent-store'
import { MAIN_AGENT_ID } from '@electron/lib/echo/team/paths'
import { LocalSearchService } from '@electron/lib/echo/local-search/service'
import type { EchoAgentProfile } from '@shared/echo'

const { ipcHandlers } = vi.hoisted(() => ({ ipcHandlers: new Map<string, (...args: any[]) => any>() }))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...args: any[]) => any) => { ipcHandlers.set(ch, fn) }, on: () => {} },
  app: { getAppPath: () => process.cwd(), on: () => {} },
  dialog: { showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) },
  shell: { openPath: vi.fn(async () => '') },
  protocol: { handle: vi.fn(), registerSchemesAsPrivileged: vi.fn() },
  net: { fetch: vi.fn() },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(s),
    decryptString: (b: Buffer) => b.toString(),
  },
}))

vi.mock('@electron/ipc/state', () => ({
  getCurrentState: () => ({ llmConfigs: [], activeLlmConfigId: null }),
  patchState: vi.fn(),
}))

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('R2 classifyIngestFailure 错误归类与原始细节隔离', () => {
  it('ffmpeg 损坏封装 stderr：message 无内存地址与绝对路径，detail 保留原始 stderr 并截断 2000 字', () => {
    const raw = [
      'ffmpeg 转码失败（code=1）：ffmpeg version 7.1',
      '[in#0 @ 000001cb2a3f0040] Error opening input: Invalid data found when processing input',
      'Error opening input file C:\\Users\\alice\\AppData\\Local\\Temp\\broken-clip.m4a.',
    ].join('\n')
    const f = classifyIngestFailure(new Error(raw))
    expect(f.message).toContain('转码失败')
    expect(f.message).toMatch(/MP3|M4A|WAV/)
    expect(f.message).not.toContain('000001cb')
    expect(f.message).not.toContain('C:\\')
    expect(f.message).not.toContain('Error opening')
    expect(f.detail).toContain('000001cb')
    expect(f.detail).toContain('Invalid data found')
    expect(f.detail).toContain('C:\\Users\\alice')

    const long = classifyIngestFailure('ffmpeg Invalid data found ' + 'x'.repeat(5000))
    expect(long.detail.length).toBe(2000)
  })

  it('401 / 403 / 429 / 超时 / 大小上限 / 未知错误 分类保留关键词且不泄露原始串', () => {
    const e401 = classifyIngestFailure(new Error('HTTP 401 Unauthorized: invalid api key sk-secret-123'))
    expect(e401.message).toContain('401')
    expect(e401.message).toContain('Key')
    expect(e401.message).not.toContain('sk-secret-123')
    expect(e401.detail).toContain('sk-secret-123')

    expect(classifyIngestFailure('403 Forbidden').message).toContain('403')
    const e429 = classifyIngestFailure('Error 429: rate limit / 余额不足 quota exceeded')
    expect(e429.message).toMatch(/额度|频繁/)
    expect(e429.message).not.toContain('quota')

    const timeout = classifyIngestFailure(new Error('request ETIMEDOUT timed out after 180000ms'))
    expect(timeout.message).toContain('超时')
    expect(classifyIngestFailure(new Error('ASR 网络超时')).message).toContain('网络超时')

    const size = classifyIngestFailure(new Error('文件超过 60MB 上限（当前文件 88.0MB），建议先切分成较短片段再导入'))
    expect(size.message).toContain('超过 60MB')
    expect(size.message).not.toContain('\n')

    const generic = classifyIngestFailure({ message: 'socket write EPIPE at C:\\tmp\\pipe.sock' })
    expect(generic.message).toContain('转写失败')
    expect(generic.message).not.toContain('C:\\')
    expect(generic.detail).toContain('EPIPE')
  })

  it('引擎转码失败写干净 errorMessage 与原始 errorDetail，重试清空 errorDetail 并在成功后保持干净', async () => {
    const lib = makeTempDir('echo-r3-d_lib-')
    const srcDir = makeTempDir('echo-r3-d_src-')
    const src = path.join(srcDir, 'bad.m4a')
    fs.writeFileSync(src, Buffer.from('fake-audio'))
    const stderr = 'ffmpeg 转码失败（code=1）：[in#0 @ 00007ff123] Invalid data found\nError opening input file C:\\Temp\\bad.m4a'
    const convert = vi.fn(async () => { throw new Error(stderr) })
    const engine = new IngestEngine({
      libraryPath: lib,
      convert,
      transcribe: vi.fn(async () => ({ text: '恢复后的转写。', segments: [], durationSec: 2, estimatedTimestamps: true })),
      summarize: vi.fn(async () => ({ title: '恢复', summary: '恢复后的转写。', tags: [] })),
    })
    engine.enqueuePaths([src], 'pick')
    await engine.waitForIdle()
    const failed = engine.listMaterials()[0]
    expect(failed.status).toBe('failed')
    expect(failed.errorMessage).toContain('转码失败')
    expect(failed.errorMessage).not.toContain('00007ff123')
    expect(failed.errorMessage).not.toContain('C:\\Temp')
    expect(failed.errorDetail).toContain('00007ff123')

    convert.mockImplementation(async (_i: string, out: string) => { fs.copyFileSync(src, out); return out })
    engine.retry(failed.id)
    await engine.waitForIdle()
    const ready = engine.listMaterials().find(m => m.id === failed.id)!
    expect(ready.status).toBe('ready')
    expect(ready.errorMessage).toBeUndefined()
    expect(ready.errorDetail).toBeUndefined()
    expect('errorDetail' in ready).toBe(false)
  })

  it('引擎 ASR 401 失败归类为鉴权提示，原始响应只进 errorDetail', async () => {
    const lib = makeTempDir('echo-r3-d_lib401-')
    const srcDir = makeTempDir('echo-r3-d_src401-')
    const src = path.join(srcDir, 'a.mp3')
    fs.writeFileSync(src, Buffer.from('audio'))
    const engine = new IngestEngine({
      libraryPath: lib,
      convert: vi.fn(async (_i: string, out: string) => { fs.copyFileSync(src, out); return out }),
      transcribe: vi.fn(async () => { throw new Error('ASR HTTP 401 Unauthorized invalid api key sk-live-999') }),
      summarize: vi.fn(),
    })
    engine.enqueuePaths([src])
    await engine.waitForIdle()
    const [m] = engine.listMaterials()
    expect(m.status).toBe('failed')
    expect(m.errorMessage).toContain('401')
    expect(m.errorMessage).not.toContain('sk-live-999')
    expect(m.errorDetail).toContain('sk-live-999')
  })
})

describe('R16 本地模型自动准备 prepareLocalAsrModel 与缺失提示', () => {
  function writeModelFiles(dir: string): void {
    fs.mkdirSync(dir, { recursive: true })
    for (const f of ['model.int8.onnx', 'tokens.txt', 'silero_vad.onnx']) fs.writeFileSync(path.join(dir, f), 'stub')
  }

  it('缺失 detail 为干净用户文案（保留「模型文件不完整」但不含脚本命令）', () => {
    const st = localSherpa.getLocalAsrStatus({ modelDir: path.join(makeTempDir('echo-r3-d-missing-'), 'nope') })
    expect(st.ready).toBe(false)
    expect(st.detail).toContain('模型文件不完整')
    expect(st.detail).toContain('安装本地模型')
    expect(st.detail).not.toContain('prepare-local-asr.cjs')
    expect(st.detail).not.toContain('node scripts/')
  })

  it('模型已就绪时短路返回 ok:true，不执行 runner', async () => {
    const modelDir = makeTempDir('echo-r3-d-ready-')
    writeModelFiles(modelDir)
    const runner = vi.fn(async () => {})
    const res = await prepareLocalAsrModel({ modelDir, scriptPath: __filename, runner })
    expect(res.ok).toBe(true)
    expect(res.status?.ready).toBe(true)
    expect(runner).not.toHaveBeenCalled()
  })

  it('并发调用共享同一 inflight，runner 只执行一次', async () => {
    const modelDir = makeTempDir('echo-r3-d-concurrent-')
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const runner = vi.fn(async () => {
      await gate
      writeModelFiles(modelDir)
    })
    const p1 = prepareLocalAsrModel({ modelDir, scriptPath: __filename, runner })
    const p2 = prepareLocalAsrModel({ modelDir, scriptPath: __filename, runner })
    await new Promise(r => setTimeout(r, 20))
    release()
    const [r1, r2] = await Promise.all([p1, p2])
    expect(runner).toHaveBeenCalledTimes(1)
    expect(r1.ok).toBe(true)
    expect(r2.ok).toBe(true)
  })

  it('runner 抛错返回干净短 error（无多行栈/路径），finally 清空 inflight 允许后续重试', async () => {
    const modelDir = makeTempDir('echo-r3-d-retry-')
    const longPath = 'C:\\Users\\someone\\AppData\\Local\\Temp\\very-long-download-cache-dir\\partial-file.onnx'
    const failingRunner = vi.fn(async () => {
      throw new Error(`网络连接被重置 at ${longPath}\n    at downloadWithFallback (C:\\repo\\scripts\\prepare-local-asr.cjs:45:11)\n    at main (C:\\repo\\scripts\\prepare-local-asr.cjs:120:5)`)
    })
    const r1 = await prepareLocalAsrModel({ modelDir, scriptPath: __filename, runner: failingRunner })
    expect(r1.ok).toBe(false)
    expect(r1.error).toContain('本地模型准备未完成')
    expect(r1.error).not.toContain('\n')
    expect(r1.error).not.toContain('C:\\')
    expect(r1.error!.length).toBeLessThanOrEqual(140)

    const retryRunner = vi.fn(async () => { writeModelFiles(modelDir) })
    const r2 = await prepareLocalAsrModel({ modelDir, scriptPath: __filename, runner: retryRunner })
    expect(retryRunner).toHaveBeenCalledTimes(1)
    expect(r2.ok).toBe(true)
  })

  it('runner 完成但模型仍缺失时返回 ok:false 与当前 status', async () => {
    const modelDir = makeTempDir('echo-r3-d-incomplete-')
    const runner = vi.fn(async () => { fs.writeFileSync(path.join(modelDir, 'tokens.txt'), 'only-one') })
    const res = await prepareLocalAsrModel({ modelDir, scriptPath: __filename, runner })
    expect(res.ok).toBe(false)
    expect(res.status?.ready).toBe(false)
    expect(res.error).toContain('模型文件不完整')
  })

  it('scriptPath 优先于 appPath 候选；显式 scriptPath 不存在时返回缺少准备脚本的干净错误', async () => {
    const root = makeTempDir('echo-r3-d-scripts-')
    const explicitScript = path.join(root, 'custom-prepare.cjs')
    fs.writeFileSync(explicitScript, '// fake')
    const appPath = path.join(root, 'app')
    fs.mkdirSync(path.join(appPath, 'scripts'), { recursive: true })
    fs.writeFileSync(path.join(appPath, 'scripts', 'prepare-local-asr.cjs'), '// app script')

    const modelDir = makeTempDir('echo-r3-d-script-model-')
    const seenScripts: string[] = []
    await prepareLocalAsrModel({
      modelDir, scriptPath: explicitScript, appPath,
      runner: async script => { seenScripts.push(script); writeModelFiles(modelDir) },
    })
    expect(seenScripts).toEqual([explicitScript])

    const missing = await prepareLocalAsrModel({
      modelDir: path.join(root, 'other-model'), scriptPath: path.join(root, 'does-not-exist.cjs'), appPath,
      runner: vi.fn(async () => {}),
    })
    expect(missing.ok).toBe(false)
    expect(missing.error).toContain('未附带模型准备脚本')
    expect(missing.error).not.toContain('does-not-exist')
  })
})

describe('IPC 桥接与透传、R13 主助理 soul 标签模板', () => {
  it('echo:local-asr-prepare 已注册，echo:local-search-preview 透传 query', async () => {
    ipcHandlers.clear()
    const { registerEchoIpc } = await import('@electron/ipc/echo')
    const lib = makeTempDir('echo-r3-d-ipc-')
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as any, () => null)
    expect(typeof ipcHandlers.get('echo:local-asr-prepare')).toBe('function')

    const previewSpy = vi.spyOn(LocalSearchService.prototype, 'preview').mockReturnValue({ messages: [], title: '预览', hitIndex: 4 } as any)
    const handler = ipcHandlers.get('echo:local-search-preview')!
    await handler({} as any, { filePath: 'C:\\lib\\notes\\a.md', source: 'note', query: '夜航' })
    expect(previewSpy).toHaveBeenCalledWith('C:\\lib\\notes\\a.md', 'note', '夜航')
  })

  it('主助理 soul 标题为「主助理 · 掌管」，自定义名字为「小烛 · 掌管」，不出现「主助理 · 主助理」', () => {
    const lib = makeTempDir('echo-r3-d-soul-')
    ensureTeamSeed(lib)
    const main = listAgents(lib).find(a => a.isMain)!
    expect(main.soul).toContain('# 主助理 · 掌管')
    expect(main.soul).not.toContain('主助理 · 主助理')

    const now = new Date().toISOString()
    const custom: EchoAgentProfile = {
      id: MAIN_AGENT_ID, name: '小烛', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
      harness: 'codex', model: null, reasoningEffort: null, soul: '',
      skillNames: [], permissionPreset: 'workspace', includeGlobalProfile: true, createdAt: now, updatedAt: now,
    }
    ensureAgentDirs(lib, custom)
    const reloaded = listAgents(lib).find(a => a.id === MAIN_AGENT_ID)!
    expect(reloaded.soul).toContain('# 小烛 · 掌管')
    expect(reloaded.soul).not.toContain('主助理 · 主助理')
  })
})
