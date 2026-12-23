// @vitest-environment node
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'
import { convertAudioToMp3, defaultFindFfmpeg, transcribeWithProvider } from '@electron/lib/echo/asr'
import { makeTestWavBuffer } from '@electron/lib/echo/creds'

const hasFfmpeg = Boolean(defaultFindFfmpeg())

describe('录音引擎真实链路：真 WAV → 真 ffmpeg 转 mp3 → 真 HTTP multipart ASR 接口', () => {
  let lib: string
  let srcDir: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-live-pipe-lib-'))
    srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-live-pipe-src-'))
    ensureEchoWorkspace(lib)
  })
  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
    fs.rmSync(srcDir, { recursive: true, force: true })
  })

  it.runIf(hasFfmpeg)('本地模拟 ASR HTTP 服务收到 ffmpeg 转出的真实 mp3 并返回转写，引擎完整落盘', async () => {
    let receivedContentType = ''
    let receivedAuth = ''
    let receivedSize = 0
    const server = http.createServer((req, res) => {
      receivedContentType = String(req.headers['content-type'] || '')
      receivedAuth = String(req.headers.authorization || '')
      const chunks: Buffer[] = []
      req.on('data', c => chunks.push(c))
      req.on('end', () => {
        receivedSize = Buffer.concat(chunks).length
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          text: '真实引擎链路测试通过。',
          segments: [{ start: 0, end: 1.5, text: '真实引擎链路测试通过。' }],
        }))
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0

    try {
      const wavPath = path.join(srcDir, 'meeting-clip.wav')
      fs.writeFileSync(wavPath, makeTestWavBuffer(2.5, 330))
      const engine = new IngestEngine({
        libraryPath: lib,
        convert: (input, output, sig) => convertAudioToMp3(input, output, sig),
        transcribe: (filePath, sig) => transcribeWithProvider({
          filePath, baseUrl: `http://127.0.0.1:${port}/v1`, model: 'sensevoice-test', apiKey: 'sk-pipeline-test', signal: sig,
        }),
        summarize: async () => ({ title: '测试录音片段', summary: '真实引擎链路测试通过。', tags: ['测试'] }),
      })
      engine.enqueuePaths([wavPath], 'pick')
      await engine.waitForIdle()

      const [m] = engine.listMaterials()
      expect(m.status).toBe('ready')
      expect(receivedContentType).toContain('multipart/form-data')
      expect(receivedAuth).toBe('Bearer sk-pipeline-test')
      expect(receivedSize).toBeGreaterThan(500)
      const tr = engine.getTranscript(m.id)!
      expect(tr.provider).toBe('openai-compatible')
      expect(tr.segments[0].text).toBe('真实引擎链路测试通过。')
      const mdPath = path.join(lib, '点亮灯火', 'transcripts', m.id + '.md')
      expect(fs.readFileSync(mdPath, 'utf8')).toContain('真实引擎链路测试通过。')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }, 60000)
})