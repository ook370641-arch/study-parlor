import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'

let lib: string
let srcDir: string
beforeEach(() => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-ev-lib-'))
  srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-ev-src-'))
})
afterEach(() => {
  fs.rmSync(lib, { recursive: true, force: true })
  fs.rmSync(srcDir, { recursive: true, force: true })
})

it('录音 ready 后触发一次 onMaterialReady 并持久化 agentEventAt 防重复触发', async () => {
  const audio = path.join(srcDir, 'meeting.wav')
  fs.writeFileSync(audio, Buffer.from('wav-bytes'))
  const onMaterialReady = vi.fn()
  const engine = new IngestEngine({
    libraryPath: lib,
    transcribe: async () => ({ text: '会议决定周三交方案。', segments: [{ index: 0, startSec: 0, endSec: 2, text: '会议决定周三交方案。' }], durationSec: 2, estimatedTimestamps: true }),
    convert: async s => s,
    summarize: async () => ({ title: '周三交方案', summary: '会议决定周三交方案', tags: ['会议'] }),
    onMaterialReady,
  })
  engine.enqueuePaths([audio], 'pick')
  await engine.waitForIdle()
  await new Promise(r => setTimeout(r, 20))
  expect(onMaterialReady).toHaveBeenCalledTimes(1)
  expect(onMaterialReady.mock.calls[0][0]).toMatchObject({ status: 'ready', title: '周三交方案' })
  expect(onMaterialReady.mock.calls[0][0].agentEventAt).toBeTruthy()
})
