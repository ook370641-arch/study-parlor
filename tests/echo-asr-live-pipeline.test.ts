// @vitest-environment node
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'
import { convertAudioToMp3, defaultFindFfmpeg } from '@electron/lib/echo/asr'
import { transcribeDashScopeFile } from '@electron/lib/echo/asr-dashscope'
import { makeTestWavBuffer } from '@electron/lib/echo/creds'

const hasFfmpeg = Boolean(defaultFindFfmpeg())

describe('录音引擎真实链路：真 WAV → 真 ffmpeg 转 mp3 → 百炼协议（上传/提交/轮询/结果）完整落盘', () => {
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

  it.runIf(hasFfmpeg)('百炼说话人转写协议链路跑通并落独立录音目录、说话人标签与转写副本', async () => {
    let uploadedBytes = 0
    let authHeader = ''
    let origin = ''
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', origin || 'http://127.0.0.1')
      res.setHeader('Content-Type', 'application/json')
      if (req.method === 'GET' && url.pathname === '/api/v1/uploads') {
        res.writeHead(200)
        res.end(JSON.stringify({
          data: { policy: 'p', signature: 's', oss_access_key_id: 'ak', upload_host: origin, upload_dir: 'asr-upload', 'x-oss-object-acl': 'private', 'x-oss-forbid-overwrite': 'false' },
        }))
        return
      }
      if (req.method === 'POST' && (url.pathname === '/' || url.pathname.startsWith('/asr-upload'))) {
        req.on('data', () => {})
        req.on('end', () => { uploadedBytes++; res.writeHead(200); res.end('') })
        return
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/services/audio/asr/transcription') {
        authHeader = String(req.headers.authorization || '')
        res.writeHead(200)
        res.end(JSON.stringify({ output: { task_id: 'task-1', task_status: 'PENDING' } }))
        return
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/tasks/task-1') {
        res.writeHead(200)
        res.end(JSON.stringify({ output: { task_status: 'SUCCEEDED', results: [{ transcription_url: `${origin}/transcript.json`, subtask_status: 'SUCCEEDED' }] } }))
        return
      }
      if (req.method === 'GET' && url.pathname === '/transcript.json') {
        res.writeHead(200)
        res.end(JSON.stringify({ transcripts: [{ content_duration_in_milliseconds: 2500, sentences: [{ begin_time: 0, end_time: 1800, text: '真实引擎链路测试通过。', speaker_id: 0 }] }] }))
        return
      }
      res.writeHead(404)
      res.end('{}')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    origin = `http://127.0.0.1:${port}`

    try {
      const wavPath = path.join(srcDir, 'meeting-clip.wav')
      fs.writeFileSync(wavPath, makeTestWavBuffer(2.5, 330))
      const engine = new IngestEngine({
        libraryPath: lib,
        resolveAsrProvider: () => 'dashscope',
        convert: (input, output, sig) => convertAudioToMp3(input, output, sig),
        transcribe: (filePath, sig, _progress, provider) => transcribeDashScopeFile({
          filePath, baseUrl: `${origin}/api/v1`, model: 'qwen-audio-3.1-asr-flash-filetrans', apiKey: 'sk-pipeline-test', signal: sig, pollIntervalMs: 20,
        }),
        summarize: async () => ({ title: '测试录音片段', summary: '真实链路验证', tags: ['测试'] }),
      })
      const m = engine.enqueuePaths([wavPath])[0]
      await engine.waitForIdle()
      const after = engine.listMaterials().find(x => x.id === m.id)!
      expect(after.status).toBe('ready')
      expect(uploadedBytes).toBe(1)
      expect(authHeader).toBe('Bearer sk-pipeline-test')
      const tr = engine.getTranscript(m.id)!
      expect(tr.provider).toBe('dashscope-filetrans')
      expect(tr.segments[0].text).toContain('真实引擎链路测试通过')
      expect(tr.segments[0].speaker).toBe('说话人1')
      expect(after.audioPath && fs.existsSync(after.audioPath)).toBe(true)
      expect(fs.existsSync(path.join(lib, '点亮灯火', 'recordings', m.id, 'transcript.md'))).toBe(true)
      expect(fs.existsSync(path.join(lib, '点亮灯火', 'recordings', m.id, 'runs.json'))).toBe(true)
      expect(fs.existsSync(path.join(lib, '点亮灯火', 'transcripts', `${m.id}.md`))).toBe(true)
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }, 60000)
})
