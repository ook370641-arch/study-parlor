import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { executeEchoTool } from '@electron/lib/echo/tools'

let lib: string
let srcDir: string
beforeEach(() => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-store-lib-'))
  srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-store-src-'))
})
afterEach(() => {
  fs.rmSync(lib, { recursive: true, force: true })
  fs.rmSync(srcDir, { recursive: true, force: true })
})

function makeDeps(overrides: Record<string, unknown> = {}) {
  return {
    libraryPath: lib,
    resolveAsrProvider: () => 'dashscope' as const,
    convert: async (src: string, dst: string, _s: AbortSignal, provider?: string) => {
      if (provider === 'local') return src
      fs.writeFileSync(dst, Buffer.from('fake-mp3'))
      return dst
    },
    transcribe: async (_f: string, _s: AbortSignal, _p?: (t: string) => void, provider?: string) => ({
      text: '今天我们把项目方案和周末安排都聊一下。',
      segments: [
        { index: 1, startSec: 0, endSec: 3, speaker: '说话人1', text: '今天我们把项目方案聊一下。' },
        { index: 2, startSec: 3, endSec: 6, speaker: '说话人2', text: '周末去爬山。' },
      ],
      durationSec: 6, estimatedTimestamps: false,
      provider: provider === 'local' ? 'local-sherpa' : 'dashscope-filetrans',
      model: provider === 'local' ? 'SenseVoiceSmall-int8 (sherpa-onnx)' : 'qwen-audio-test',
    }),
    summarize: async () => ({ title: '方案与爬山', summary: '聊项目方案与周末安排', tags: ['方案', '生活'] }),
    ...overrides,
  }
}

it('原始录音与解析产物写入独立 recordings/<id>/ 目录并保存技术、说话人与解析历史', async () => {
  const audio = path.join(srcDir, 'chat.wav')
  fs.writeFileSync(audio, Buffer.from('real-audio-bytes'))
  const onMaterialReady = vi.fn()
  const engine = new IngestEngine(makeDeps({ onMaterialReady }))
  const m = engine.enqueuePaths([audio], 'pick')[0]
  await engine.waitForIdle()
  await new Promise(r => setTimeout(r, 20))

  const after = engine.listMaterials().find(x => x.id === m.id)!
  const recDir = path.join(lib, '点亮灯火', 'recordings', m.id)
  expect(fs.existsSync(path.join(recDir, 'original.wav'))).toBe(true)
  expect(fs.existsSync(path.join(recDir, 'transcript.json'))).toBe(true)
  expect(fs.existsSync(path.join(recDir, 'transcript.md'))).toBe(true)
  expect(fs.existsSync(path.join(recDir, 'runs.json'))).toBe(true)
  expect(after.asrProvider).toBe('dashscope')
  expect(after.audioPath).toBe(path.join(recDir, 'original.wav'))
  expect(after.parseRuns).toHaveLength(1)
  expect(after.parseRuns![0]).toMatchObject({ status: 'ready', asrProvider: 'dashscope', speakerCount: 2 })
  expect(onMaterialReady).toHaveBeenCalledTimes(1)

  const tr = engine.getTranscript(m.id)!
  expect(tr.audioPath).toBe(after.audioPath)
  expect(tr.segments[0].speaker).toBe('说话人1')

  // 重启后新引擎实例没有内存 job，仍能从已存原始录音换本地引擎重跑，并追加解析流水
  const restarted = new IngestEngine(makeDeps({ onMaterialReady, resolveAsrProvider: () => 'local' as const }))
  restarted.retry(m.id, 'local')
  await restarted.waitForIdle()
  await new Promise(r => setTimeout(r, 20))
  const retried = restarted.listMaterials().find(x => x.id === m.id)!
  expect(retried.status).toBe('ready')
  expect(retried.asrProvider).toBe('local')
  expect(retried.parseRuns).toHaveLength(2)
  expect(retried.parseRuns![1].asrProvider).toBe('local')
  expect(retried.agentEventAt).toBeTruthy()
  expect(onMaterialReady).toHaveBeenCalledTimes(2)

  const tag = await executeEchoTool({ id: 't1', name: 'tag_recording_areas', args: { material_id: m.id, primary_area: '生活', secondary_areas: ['工作'], reason: '方案与爬山都提到' } }, { libraryPath: lib })
  expect(tag.isError).toBe(false)
  expect(restarted.listMaterials()[0]).toMatchObject({ primaryArea: '生活', areas: ['生活', '工作'] })
  // 契约变更（Worker B）：tag_recording_areas 不再限定四分区枚举（primary_area 改为可选自由标签），改为校验 owner_agent_id 必须属于现有成员
  const badTag = await executeEchoTool({ id: 't2', name: 'tag_recording_areas', args: { material_id: m.id, owner_agent_id: 'no-such-agent-999' } }, { libraryPath: lib })
  expect(badTag.isError).toBe(true)

  expect(engine.deleteMaterial(m.id).ok).toBe(true)
  expect(fs.existsSync(recDir)).toBe(false)
  expect(fs.existsSync(path.join(lib, '点亮灯火', 'transcripts', `${m.id}.json`))).toBe(false)
})
