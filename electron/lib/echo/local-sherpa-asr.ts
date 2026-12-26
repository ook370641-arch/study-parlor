/**
 * 本地离线语音识别（跨平台、无 API Key、无 Python 依赖）。
 * 引擎：sherpa-onnx-node（Apache-2.0，官方预编译 N-API 原生扩展，Windows x64/arm64、macOS arm64/x64 通用）
 * 模型：SenseVoiceSmall INT8（228MB，随安装包 extraResources 内嵌）+ Silero VAD 停顿切句（629KB）。
 * 解码：macOS 优先系统自带 /usr/bin/afconvert；Windows 使用随包内置的 LGPL ffmpeg（或 FFMPEG_PATH）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import type { OfflineRecognizer, Vad } from 'sherpa-onnx-node'
import type { EchoLocalAsrStatus, TranscriptSegment } from '../../../src/types/echo'
import { defaultFindFfmpeg } from './asr'
import type { RawAsrResult } from './asr'

export const LOCAL_ASR_PROVIDER_ID = 'local'
export const LOCAL_ASR_ENGINE_PROVIDER = 'local-sherpa'
export const LOCAL_ASR_MODEL_LABEL = 'SenseVoiceSmall-int8 (sherpa-onnx)'
export const LOCAL_ASR_LICENSE_URL = 'https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE'

const SAMPLE_RATE = 16000
const VAD_WINDOW = 512
const READ_FRAMES = SAMPLE_RATE * 2 // 每次读 2 秒音频进内存
const MODEL_FILES = ['model.int8.onnx', 'tokens.txt', 'silero_vad.onnx'] as const

type SherpaModule = typeof import('sherpa-onnx-node')

export type LocalSherpaDeps = {
  sherpaModule?: SherpaModule
  decodeToWav16k?: (inputPath: string, outputPath: string, signal: AbortSignal) => Promise<string>
  tempDir?: string
}

let cachedRecognizer: { key: string; recognizer: OfflineRecognizer } | null = null
let cachedSherpaModule: SherpaModule | null = null

function loadSherpaModule(injected?: SherpaModule): SherpaModule {
  if (injected) return injected
  if (cachedSherpaModule) return cachedSherpaModule
  // 惰性动态 require：原生库若在某台机器缺运行库而加载失败，只影响本地识别功能，绝不影响应用启动。
  const req = createRequire(typeof __dirname === 'string' ? path.join(__dirname, 'noop.js') : path.join(process.cwd(), 'package.json'))
  cachedSherpaModule = req('sherpa-onnx-node') as SherpaModule
  return cachedSherpaModule
}

function getCachedRecognizer(sherpa: SherpaModule, modelDir: string): OfflineRecognizer {
  const key = path.join(modelDir, 'model.int8.onnx')
  if (cachedRecognizer && cachedRecognizer.key === key) return cachedRecognizer.recognizer
  const recognizer = new sherpa.OfflineRecognizer({
    modelConfig: {
      senseVoice: { model: path.join(modelDir, 'model.int8.onnx'), language: 'zh', useInverseTextNormalization: 1 },
      tokens: path.join(modelDir, 'tokens.txt'),
      numThreads: 4,
      provider: 'cpu',
    },
  })
  cachedRecognizer = { key, recognizer }
  return recognizer
}

function modelDirCandidates(): string[] {
  const out: string[] = []
  if (process.env.ECHO_LOCAL_ASR_MODEL_DIR) out.push(process.env.ECHO_LOCAL_ASR_MODEL_DIR)
  if (process.resourcesPath) out.push(path.join(process.resourcesPath, 'models', 'local-asr'))
  // electron-vite 打包产物在 out/main 或 .e2e-out/main，向上两级即项目根目录
  out.push(path.resolve(__dirname, '..', '..', 'resources', 'models', 'local-asr'))
  // 单测/脚本未打包直跑 TS 时 __dirname 在 electron/lib/echo，向上三级即项目根目录
  out.push(path.resolve(__dirname, '..', '..', '..', 'resources', 'models', 'local-asr'))
  out.push(path.resolve(process.cwd(), 'resources', 'models', 'local-asr'))
  return [...new Set(out)]
}

export function getLocalAsrModelDir(explicitDir?: string): string {
  if (explicitDir) return explicitDir
  const candidates = modelDirCandidates()
  for (const dir of candidates) {
    if (MODEL_FILES.every(f => fs.existsSync(path.join(dir, f)))) return dir
  }
  const existing = candidates.find(d => fs.existsSync(d))
  return existing || candidates[candidates.length - 1]
}

export function getLocalAsrStatus(opts: { modelDir?: string; sherpaModule?: SherpaModule } = {}): EchoLocalAsrStatus {
  const modelDir = getLocalAsrModelDir(opts.modelDir)
  const missing = MODEL_FILES.filter(f => !fs.existsSync(path.join(modelDir, f)))
  if (missing.length) {
    return {
      ready: false,
      modelDir,
      missing,
      modelName: LOCAL_ASR_MODEL_LABEL,
      license: 'SenseVoice 模型权重遵循 FunASR 模型开源协议 v1.1（免费使用，保留模型名与阿里达摩院出处）',
      nativeAddonLoaded: false,
      detail: `本地模型文件不完整（缺 ${missing.join('、')}）。安装包正式版已内置模型；当前环境可点击「安装本地模型」自动准备。`,
    }
  }
  try {
    const sherpa = loadSherpaModule(opts.sherpaModule)
    const ok = Boolean(sherpa && sherpa.OfflineRecognizer && sherpa.Vad)
    return {
      ready: ok,
      modelDir,
      missing: [],
      modelName: LOCAL_ASR_MODEL_LABEL,
      license: 'SenseVoice 模型权重遵循 FunASR 模型开源协议 v1.1（免费使用，保留模型名与阿里达摩院出处）',
      nativeAddonLoaded: ok,
      detail: ok ? '本地离线模型与原生推理组件已就绪（免费、免 Key、音频不出电脑）' : '本地推理组件不可用',
    }
  } catch (err) {
    return {
      ready: false,
      modelDir,
      missing: [],
      modelName: LOCAL_ASR_MODEL_LABEL,
      license: 'SenseVoice 模型权重遵循 FunASR 模型开源协议 v1.1',
      nativeAddonLoaded: false,
      detail: '本地推理组件加载失败，请确认应用已完整安装并重启后重试',
    }
  }
}

type PrepareLocalAsrResult = { ok: boolean; status?: EchoLocalAsrStatus; error?: string }
let inflightPrepareLocalAsr: Promise<PrepareLocalAsrResult> | null = null

function runLocalAsrPrepareScript(script: string, modelDir?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [script], {
      env: {
        ...process.env,
        ...(modelDir ? { ECHO_LOCAL_ASR_MODEL_DIR: modelDir } : {}),
        ELECTRON_RUN_AS_NODE: '1',
      },
      timeout: 15 * 60 * 1000,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    }, err => { if (err) reject(err); else resolve() })
  })
}

function cleanPrepareError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  const firstLine = (raw.split(/\r?\n/)[0] || '')
    .replace(/[a-z]:\\[^\s，。；;）)]*/gi, '[本地路径]')
    .replace(/\/(?:users|private|tmp|var)\/[^\s，。；;）)]*/gi, '[本地路径]')
    .replace(/0x[0-9a-f]+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110)
  return `本地模型准备未完成：${firstLine || '执行模型准备脚本失败'}`.slice(0, 140)
}

export function prepareLocalAsrModel(opts: {
  appPath?: string
  scriptPath?: string
  runner?: (script: string) => Promise<void>
  modelDir?: string
} = {}): Promise<PrepareLocalAsrResult> {
  if (inflightPrepareLocalAsr) return inflightPrepareLocalAsr
  const task = (async (): Promise<PrepareLocalAsrResult> => {
    const currentStatus = () => getLocalAsrStatus({ modelDir: opts.modelDir })
    const initial = currentStatus()
    if (initial.ready) return { ok: true, status: initial }
    let script: string | null = null
    if (opts.scriptPath) {
      script = fs.existsSync(opts.scriptPath) ? opts.scriptPath : null
    } else {
      const candidates = [
        ...(opts.appPath ? [path.join(opts.appPath, 'scripts', 'prepare-local-asr.cjs')] : []),
        path.resolve(process.cwd(), 'scripts', 'prepare-local-asr.cjs'),
      ]
      script = candidates.find(p => fs.existsSync(p)) || null
    }
    if (!script) {
      return { ok: false, status: initial, error: '当前安装包未附带模型准备脚本，请从完整安装包重新安装或手动放置模型文件' }
    }
    try {
      const runner = opts.runner || ((s: string) => runLocalAsrPrepareScript(s, opts.modelDir))
      await runner(script)
      const status = currentStatus()
      return status.ready ? { ok: true, status } : { ok: false, status, error: status.detail }
    } catch (err) {
      return { ok: false, status: currentStatus(), error: cleanPrepareError(err) }
    }
  })()
  const shared = task.finally(() => {
    if (inflightPrepareLocalAsr === shared) inflightPrepareLocalAsr = null
  })
  inflightPrepareLocalAsr = shared
  return shared
}

export type ParsedWavHeader = {
  formatTag: number
  channels: number
  sampleRate: number
  bitsPerSample: number
  dataOffset: number
  dataBytes: number
  durationSec: number
}

export function parseWavHeader(fd: number, fileSize?: number): ParsedWavHeader {
  const size = fileSize ?? fs.fstatSync(fd).size
  const headBuf = Buffer.alloc(Math.min(65536, size))
  fs.readSync(fd, headBuf, 0, headBuf.length, 0)
  if (headBuf.length < 44 || headBuf.toString('ascii', 0, 4) !== 'RIFF' || headBuf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('不是有效的 RIFF/WAVE 音频文件')
  }
  let pos = 12
  let fmt: Omit<ParsedWavHeader, 'dataOffset' | 'dataBytes' | 'durationSec'> | null = null
  while (pos + 8 <= headBuf.length) {
    const id = headBuf.toString('ascii', pos, pos + 4)
    const chunkSize = headBuf.readUInt32LE(pos + 4)
    if (id === 'fmt ' && chunkSize >= 16 && pos + 24 <= headBuf.length) {
      fmt = {
        formatTag: headBuf.readUInt16LE(pos + 8),
        channels: headBuf.readUInt16LE(pos + 10),
        sampleRate: headBuf.readUInt32LE(pos + 12),
        bitsPerSample: headBuf.readUInt16LE(pos + 22),
      }
    }
    if (id === 'data' && fmt) {
      const available = Math.max(0, size - (pos + 8))
      const dataBytes = Math.min(chunkSize || available, available)
      const bytesPerSec = fmt.sampleRate * fmt.channels * (fmt.bitsPerSample / 8)
      return { ...fmt, dataOffset: pos + 8, dataBytes, durationSec: bytesPerSec > 0 ? dataBytes / bytesPerSec : 0 }
    }
    pos += 8 + chunkSize + (chunkSize % 2)
  }
  throw new Error('WAV 文件缺少有效的 fmt 或 data 数据块')
}

export function readWavFloat32Mono(filePath: string): { samples: Float32Array; sampleRate: number } {
  const fd = fs.openSync(filePath, 'r')
  try {
    const h = parseWavHeader(fd)
    if (h.channels < 1 || h.channels > 2) throw new Error(`暂不支持的 WAV 声道数：${h.channels}`)
    if (h.bitsPerSample !== 16 || (h.formatTag !== 1 && h.formatTag !== 0xfffe)) throw new Error(`本地 WAV 直读仅支持 16-bit PCM（当前 ${h.bitsPerSample} bit）`)
    const raw = Buffer.alloc(h.dataBytes)
    fs.readSync(fd, raw, 0, raw.length, h.dataOffset)
    const frames = Math.floor(h.dataBytes / (2 * h.channels))
    const out = new Float32Array(frames)
    for (let i = 0; i < frames; i++) {
      let sum = 0
      for (let c = 0; c < h.channels; c++) sum += raw.readInt16LE((i * h.channels + c) * 2)
      out[i] = sum / (h.channels * 32768)
    }
    return { samples: out, sampleRate: h.sampleRate }
  } finally {
    fs.closeSync(fd)
  }
}

function runSpawnToCompletion(bin: string, args: string[], signal: AbortSignal, timeoutMs: number, label: string): Promise<void> {
  if (signal.aborted) return Promise.reject(Object.assign(new Error('已取消'), { name: 'AbortError' }))
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', d => { stderr = (stderr + String(d)).slice(-2000) })
    const onAbort = () => { try { child.kill('SIGKILL') } catch { /* ignore */ } }
    signal.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* ignore */ }
      reject(new Error(`${label}超时（${Math.round(timeoutMs / 1000)}秒）`))
    }, timeoutMs)
    const done = (err?: Error) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      if (err) reject(err)
      else resolve()
    }
    child.on('error', err => done(err))
    child.on('close', code => {
      if (signal.aborted) return done(Object.assign(new Error('已取消'), { name: 'AbortError' }))
      if (code !== 0) return done(new Error(`${label}失败（code=${code}）：${stderr.slice(-240)}`))
      done()
    })
  })
}

function findBundledFfmpeg(): string | null {
  const exeName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  const candidates: string[] = []
  if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH)
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'asr-bin', 'win-x64', exeName))
  candidates.push(path.resolve(__dirname, '..', '..', 'resources', 'asr-bin', 'win-x64', exeName))
  candidates.push(path.resolve(__dirname, '..', '..', '..', 'resources', 'asr-bin', 'win-x64', exeName))
  candidates.push(path.resolve(process.cwd(), 'resources', 'asr-bin', 'win-x64', exeName))
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p } catch { /* ignore */ }
  }
  return defaultFindFfmpeg()
}

export async function decodeToWav16kMono(inputPath: string, outputPath: string, signal: AbortSignal): Promise<string> {
  if (path.extname(inputPath).toLowerCase() === '.wav') {
    try {
      const fd = fs.openSync(inputPath, 'r')
      try {
        const h = parseWavHeader(fd)
        if (h.formatTag === 1 && h.channels === 1 && h.sampleRate === SAMPLE_RATE && h.bitsPerSample === 16) return inputPath
      } finally {
        fs.closeSync(fd)
      }
    } catch { /* 交给解码器处理 */ }
  }
  // 1) macOS 系统自带 afconvert（原生解码 AAC/M4A/MP3/CAF/AIFF 等，零第三方二进制依赖）
  if (process.platform === 'darwin' && fs.existsSync('/usr/bin/afconvert')) {
    try {
      await runSpawnToCompletion('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', inputPath, outputPath], signal, 120_000, '音频转码（afconvert）')
      if (fs.existsSync(outputPath)) return outputPath
    } catch (err) {
      if (signal.aborted || (err as Error)?.name === 'AbortError') throw err
      // afconvert 不支持如 webm/opus 等容器时回退 ffmpeg（若存在）
    }
  }
  // 2) Windows 内置 LGPL ffmpeg（或开发机 FFMPEG_PATH / PATH 中的 ffmpeg）
  const ffmpeg = findBundledFfmpeg()
  if (!ffmpeg) {
    throw new Error(`本地离线转写无法解码 ${path.extname(inputPath)} 音频：未找到可用的音频解码器（macOS 请确认系统 afconvert 可用，Windows 请确认安装包内资源完整或设置 FFMPEG_PATH）`)
  }
  await runSpawnToCompletion(ffmpeg, ['-hide_banner', '-y', '-i', inputPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outputPath], signal, 120_000, '音频转码（ffmpeg）')
  return outputPath
}

export async function transcribeLocalOffline(opts: {
  filePath: string
  signal: AbortSignal
  onProgress?: (progressText: string) => void
  modelDir?: string
  deps?: LocalSherpaDeps
}): Promise<RawAsrResult> {
  const { filePath, signal, onProgress } = opts
  if (signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
  const status = getLocalAsrStatus({ modelDir: opts.modelDir, sherpaModule: opts.deps?.sherpaModule })
  if (!status.ready) throw new Error(status.detail)

  const modelDir = getLocalAsrModelDir(opts.modelDir)
  const sherpa = loadSherpaModule(opts.deps?.sherpaModule)
  const decodeFn = opts.deps?.decodeToWav16k ?? decodeToWav16kMono
  const tmpDir = opts.deps?.tempDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'echo-local-asr-'))
  const ownsTempDir = !opts.deps?.tempDir

  try {
    const wavOut = path.join(tmpDir, 'decoded-16k.wav')
    const wavPath = await decodeFn(filePath, wavOut, signal)
    if (signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })

    const fd = fs.openSync(wavPath, 'r')
    let header: ParsedWavHeader
    try { header = parseWavHeader(fd) } finally { /* keep fd open for streaming */ }
    if (header.bitsPerSample !== 16 || (header.formatTag !== 1 && header.formatTag !== 0xfffe)) {
      fs.closeSync(fd)
      throw new Error(`解码后 WAV 格式异常：${header.bitsPerSample}bit format=${header.formatTag}`)
    }
    const totalDuration = header.durationSec
    const bytesPerFrame = 2 * header.channels
    const recognizer = getCachedRecognizer(sherpa, modelDir)
    const vad = new sherpa.Vad({
      sileroVad: {
        model: path.join(modelDir, 'silero_vad.onnx'),
        threshold: 0.5,
        minSpeechDuration: 0.25,
        minSilenceDuration: 0.5,
        maxSpeechDuration: 20,
        windowSize: VAD_WINDOW,
      },
      sampleRate: SAMPLE_RATE,
      numThreads: 1,
      provider: 'cpu',
    }, 120)

    const segments: TranscriptSegment[] = []
    const chBuf = Buffer.allocUnsafe(READ_FRAMES * bytesPerFrame)
    let posBytes = 0
    let lastProgressAt = 0

    const emitProgress = (processedSec: number, force = false) => {
      if (!onProgress) return
      const now = Date.now()
      if (!force && now - lastProgressAt < 1000) return
      lastProgressAt = now
      onProgress(`本地离线识别中（已处理 ${Math.round(Math.min(processedSec, totalDuration))}s / ${Math.round(totalDuration)}s）`)
    }

    const drainSegment = async () => {
      while (!vad.isEmpty()) {
        if (signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
        // Electron V8 沙箱禁止外部 backing store，必须传 enableExternalBuffer=false 并拷贝为 V8 原生 TypedArray
        const seg = vad.front(false)
        vad.pop()
        const segSamples = new Float32Array(seg.samples)
        const sampleCount = segSamples.length
        if (sampleCount <= 0) continue
        const startSec = Math.max(0, seg.start / SAMPLE_RATE)
        const endSec = Math.min(totalDuration || startSec + sampleCount / SAMPLE_RATE, startSec + sampleCount / SAMPLE_RATE)
        const stream = recognizer.createStream()
        stream.acceptWaveform({ samples: segSamples, sampleRate: SAMPLE_RATE })
        const r = await recognizer.decodeAsync(stream)
        const text = String(r?.text || '').replace(/<\|[^|]*\|>/g, '').replace(/\s+/g, ' ').trim()
        if (!text || !/[一-龥a-zA-Z0-9]/.test(text)) continue
        const prev = segments[segments.length - 1]
        const st = Math.round((prev ? Math.max(startSec, prev.endSec) : startSec) * 10) / 10
        const en = Math.round(Math.max(endSec, st + 0.1) * 10) / 10
        segments.push({ index: segments.length + 1, startSec: st, endSec: en, text })
      }
    }

    try {
      while (posBytes < header.dataBytes) {
        if (signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
        const toRead = Math.min(chBuf.length, header.dataBytes - posBytes)
        const readBytes = fs.readSync(fd, chBuf, 0, toRead, header.dataOffset + posBytes)
        if (readBytes <= 0) break
        const frames = Math.floor(readBytes / bytesPerFrame)
        const all = new Float32Array(frames)
        for (let i = 0; i < frames; i++) {
          let sum = 0
          for (let c = 0; c < header.channels; c++) sum += chBuf.readInt16LE((i * header.channels + c) * 2)
          all[i] = sum / (header.channels * 32768)
        }
        for (let off = 0; off < all.length; off += VAD_WINDOW) {
          vad.acceptWaveform(all.subarray(off, Math.min(off + VAD_WINDOW, all.length)))
        }
        posBytes += readBytes
        emitProgress(posBytes / (SAMPLE_RATE * bytesPerFrame))
        await drainSegment()
      }
      vad.flush()
      await drainSegment()
    } finally {
      fs.closeSync(fd)
    }

    emitProgress(totalDuration, true)
    const plainText = segments.map(s => s.text).join('')
    return {
      text: plainText,
      segments,
      durationSec: Math.round(totalDuration) || (segments.length ? Math.round(segments[segments.length - 1].endSec) : 0),
      estimatedTimestamps: false,
      provider: LOCAL_ASR_ENGINE_PROVIDER,
      model: LOCAL_ASR_MODEL_LABEL,
    }
  } finally {
    if (ownsTempDir) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch { /* 清理失败不覆盖原结果 */ }
    }
  }
}

export async function selfCheckLocalAsr(opts: { modelDir?: string } = {}): Promise<{ ok: boolean; message: string }> {
  const status = getLocalAsrStatus(opts)
  if (!status.ready) return { ok: false, message: status.detail }
  try {
    const modelDir = getLocalAsrModelDir(opts.modelDir)
    const sherpa = loadSherpaModule()
    const recognizer = getCachedRecognizer(sherpa, modelDir)
    // 用 0.5 秒合成静音验证模型与原生推理链路可加载执行（不访问网络、不需要任何 Key）
    const samples = new Float32Array(SAMPLE_RATE / 2)
    const stream = recognizer.createStream()
    stream.acceptWaveform({ samples, sampleRate: SAMPLE_RATE })
    await recognizer.decodeAsync(stream)
    return { ok: true, message: '本地离线语音组件自检通过（SenseVoice 已就绪，无需 API Key，完全离线可用）' }
  } catch (err) {
    return { ok: false, message: `本地离线语音组件自检失败：${(err as Error)?.message || '未知原因'}` }
  }
}
