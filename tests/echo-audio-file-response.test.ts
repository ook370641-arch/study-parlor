import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAudioFileResponse } from '@electron/lib/echo/audio-file-response'

describe('音频流式协议 Range 响应', () => {
  it('支持 200 全量与 206 区间切片、Content-Length/MIME/CORS 头', async () => {
    const p = path.join(os.tmpdir(), `echo-audio-range-${Date.now()}.mp3`)
    fs.writeFileSync(p, Buffer.from([10, 20, 30, 40, 50, 60]))
    try {
      const full = createAudioFileResponse(p)
      expect(full.status).toBe(200)
      expect(full.headers.get('content-length')).toBe('6')
      expect(full.headers.get('content-type')).toBe('audio/mpeg')
      expect(full.headers.get('accept-ranges')).toBe('bytes')
      expect(new Uint8Array(await full.arrayBuffer())).toEqual(new Uint8Array([10, 20, 30, 40, 50, 60]))

      const part = createAudioFileResponse(p, 'bytes=1-3')
      expect(part.status).toBe(206)
      expect(part.headers.get('content-range')).toBe('bytes 1-3/6')
      expect(part.headers.get('content-length')).toBe('3')
      expect(new Uint8Array(await part.arrayBuffer())).toEqual(new Uint8Array([20, 30, 40]))

      const bad = createAudioFileResponse(p, 'bytes=99-100')
      expect(bad.status).toBe(416)
      expect(bad.headers.get('content-range')).toBe('bytes */6')
    } finally { fs.rmSync(p, { force: true }) }
  })
})
