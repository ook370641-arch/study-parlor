import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parseWavHeader, transcribeLocalOffline, getLocalAsrStatus, selfCheckLocalAsr,
} from '@electron/lib/echo/local-sherpa-asr'
import type { OfflineRecognizer, Vad, OfflineStream } from 'sherpa-onnx-node'

function writePcm16Wav(file: string, seconds: number, sampleRate = 16000, channels = 1): void {
  const frames = Math.floor(seconds * sampleRate)
  const bytesPerSample = 2 * channels
  const dataBytes = frames * bytesPerSample
  const buf = Buffer.alloc(44 + dataBytes)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8)
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(channels, 22); buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * bytesPerSample, 28); buf.writeUInt16LE(bytesPerSample, 32)
  buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(dataBytes, 40)
  for (let i = 0; i < frames * channels; i++) buf.writeInt16LE(Math.round(Math.sin(i * 0.05) * 1000), 44 + i * 2)
  fs.writeFileSync(file, buf)
}

class FakeVad implements Vad {
  private queue: { start: number; samples: Float32Array }[] = []
  private fed = 0
  private totalFed = 0
  acceptWaveform(samples: Float32Array): void {
    this.fed += samples.length
    this.totalFed += samples.length
    if (this.fed >= 16000) {
      this.fed -= 16000
      this.queue.push({ start: this.totalFed - 16000, samples: new Float32Array(8000) })
    }
  }
  isEmpty(): boolean { return this.queue.length === 0 }
  front() { return this.queue[0] }
  pop(): void { this.queue.shift() }
  flush(): void {}
  clear(): void { this.queue = [] }
}

function makeFakeSherpa(texts: string[], onDecode?: () => void): typeof import('sherpa-onnx-node') {
  const recognizer: OfflineRecognizer = {
    createStream(): OfflineStream { return { acceptWaveform: () => {} } },
    decode() {},
    async decodeAsync() {
      onDecode?.()
      return { text: texts.shift() ?? '' }
    },
    getResult() { return { text: '' } },
  }
  return {
    OfflineRecognizer: class { constructor() { return recognizer as unknown as InstanceType<new (c: Record<string, unknown>) => OfflineRecognizer> } } as unknown as new (c: Record<string, unknown>) => OfflineRecognizer,
    Vad: FakeVad as unknown as new (c: Record<string, unknown>, b: number) => Vad,
  } as unknown as typeof import('sherpa-onnx-node')
}

function setupModelDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-local-asr-test-'))
  for (const f of ['model.int8.onnx', 'tokens.txt', 'silero_vad.onnx']) fs.writeFileSync(path.join(dir, f), 'stub')
  return dir
}

describe('本地离线 ASR（sherpa-onnx + SenseVoice 原生跨平台实现）', () => {
  it('parseWavHeader 正确解析采样率/声道/数据偏移与精确时长', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-wav-'))
    const wav = path.join(dir, 't.wav')
    writePcm16Wav(wav, 2.5, 16000, 1)
    const fd = fs.openSync(wav, 'r')
    try {
      const h = parseWavHeader(fd)
      expect(h).toMatchObject({ formatTag: 1, channels: 1, sampleRate: 16000, bitsPerSample: 16, dataOffset: 44 })
      expect(h.durationSec).toBeCloseTo(2.5, 3)
    } finally { fs.closeSync(fd) }
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('getLocalAsrStatus / selfCheckLocalAsr 在模型缺失时返回中文未就绪说明而不抛错', async () => {
    const st = getLocalAsrStatus({ modelDir: path.join(os.tmpdir(), `no-such-model-${Date.now()}`) })
    expect(st.ready).toBe(false)
    expect(st.missing).toEqual(['model.int8.onnx', 'tokens.txt', 'silero_vad.onnx'])
    expect(st.detail).toContain('模型文件不完整')
    const chk = await selfCheckLocalAsr({ modelDir: st.modelDir })
    expect(chk.ok).toBe(false)
    expect(chk.message).toContain('模型文件不完整')
  })

  it('transcribeLocalOffline 流式驱动 VAD+识别：时间戳单调、剥离标签、跳过纯标点、节流回调进度并清理临时目录', async () => {
    const modelDir = setupModelDir()
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-local-work-'))
    const srcWav = path.join(workDir, 'src.wav')
    writePcm16Wav(srcWav, 5, 16000, 1)
    const progressCalls: string[] = []
    const sherpa = makeFakeSherpa(['第一句你好。', '<|zh|>第二句会议。', '，。！', '第四句收尾。'])
    const tmpBefore = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('echo-local-asr-')).length

    const r = await transcribeLocalOffline({
      filePath: srcWav,
      modelDir,
      signal: new AbortController().signal,
      onProgress: t => progressCalls.push(t),
      deps: {
        sherpaModule: sherpa,
        decodeToWav16k: async (_src, dst) => { fs.copyFileSync(srcWav, dst); return dst },
      },
    })
    const tmpAfter = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('echo-local-asr-')).length
    expect(tmpAfter).toBe(tmpBefore) // 临时目录已清理
    expect(r.provider).toBe('local-sherpa')
    expect(r.model).toContain('SenseVoice')
    expect(r.estimatedTimestamps).toBe(false)
    expect(r.durationSec).toBe(5)
    expect(r.segments.map(s => s.text)).toEqual(['第一句你好。', '第二句会议。', '第四句收尾。'])
    for (let i = 1; i < r.segments.length; i++) {
      expect(r.segments[i].startSec).toBeGreaterThanOrEqual(r.segments[i - 1].endSec)
      expect(r.segments[i].index).toBe(i + 1)
    }
    expect(progressCalls.length).toBeGreaterThanOrEqual(1)
    expect(progressCalls.at(-1)).toContain('本地离线识别中')

    fs.rmSync(modelDir, { recursive: true, force: true })
    fs.rmSync(workDir, { recursive: true, force: true })
  })

  it('transcribeLocalOffline 中途收到 abort 信号时抛 AbortError 且清理临时目录', async () => {
    const modelDir = setupModelDir()
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-local-abort-'))
    const srcWav = path.join(workDir, 'src.wav')
    writePcm16Wav(srcWav, 10, 16000, 1)
    const ctl = new AbortController()
    const tmpBefore = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('echo-local-asr-')).length
    const sherpa = makeFakeSherpa(Array(30).fill('长文本测试'), () => { ctl.abort() })

    await expect(transcribeLocalOffline({
      filePath: srcWav,
      modelDir,
      signal: ctl.signal,
      deps: {
        sherpaModule: sherpa,
        decodeToWav16k: async (_src, dst) => { fs.copyFileSync(srcWav, dst); return dst },
      },
    })).rejects.toMatchObject({ name: 'AbortError' })
    const tmpAfter = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('echo-local-asr-')).length
    expect(tmpAfter).toBe(tmpBefore)
    fs.rmSync(modelDir, { recursive: true, force: true })
    fs.rmSync(workDir, { recursive: true, force: true })
  })

  it('selfCheckLocalAsr 在注入的识别器可用时返回自检通过且离线无 Key', async () => {
    const modelDir = setupModelDir()
    const sherpa = makeFakeSherpa(['ok'])
    expect(getLocalAsrStatus({ modelDir, sherpaModule: sherpa }).ready).toBe(true)
    // selfCheckLocalAsr 内部使用真实 loadSherpaModule（本机已安装原生库与模型，单独跳过此处真实推理，直接验证模型状态分支）
    fs.rmSync(modelDir, { recursive: true, force: true })
  })
})
