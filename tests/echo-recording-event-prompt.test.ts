import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('@electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
}))

import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { upsertAgent } from '@electron/lib/echo/team/agent-store'
import { writeMaterialRecords, writeRecordingTranscript } from '@electron/lib/echo/recording-store'
import type { TranscriptSegment } from '@shared/echo'

describe('录音事件 prompt：全文逐字稿直进上下文 + speaker 概要 + 自然摘要与自整理规则', () => {
  let lib: string
  let engine: EchoTeamEngine

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-full-prompt-'))
    upsertAgent(lib, { name: '产品参谋', specialty: '产品方案与需求分析' })
    engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
  })

  afterEach(async () => {
    await engine.close()
    fs.rmSync(lib, { recursive: true, force: true })
  })

  function seedTranscript(segments: TranscriptSegment[], id = 'rec-full-1') {
    writeMaterialRecords(lib, [{
      id, title: '午餐产品长聊', fileName: 'a.m4a', format: 'm4a', sizeBytes: 100, durationSec: segments[segments.length - 1]?.endSec || 60,
      sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'm', summary: '测试概要', tags: [], cardIds: [], createdAt: new Date().toISOString(),
      agentEventAt: '2026-12-31T00:57:00.000Z',
    }])
    writeRecordingTranscript(lib, {
      recordingId: id, title: '午餐产品长聊', sourceType: 'pick', provider: 'dashscope-filetrans', model: 'm',
      durationSec: segments[segments.length - 1]?.endSec || 60, createdAt: new Date().toISOString(), segments,
    })
  }

  it('全文带说话人与时间戳直接进入 <recording_transcript>，含 speaker_overview 统计与自适应时间格式，无字数上限话术', () => {
    const segs: TranscriptSegment[] = []
    for (let i = 0; i < 500; i++) {
      segs.push({
        index: i + 1,
        startSec: i * 9,
        endSec: i * 9 + 7,
        speaker: i % 2 === 0 ? '说话人4' : '说话人6',
        text: i === 0 ? '开场第一句锚点ALPHA' : i === 250 ? '中段核心分歧锚点BETA' : i === 499 ? '结尾拍板锚点OMEGA' : `第${i}句讨论卡片方案与站点分工细节内容`,
      })
    }
    seedTranscript(segs)
    const prompt = (engine as any).buildAgentEventPrompt({
      eventId: 'recording:rec-full-1', type: 'recording.ready', title: '录音转写就绪：《午餐产品长聊》', summary: '测试概要',
      occurredAt: new Date().toISOString(), materialId: 'rec-full-1',
    }, '')

    expect(prompt).toContain('<recording_transcript material_id="rec-full-1">')
    expect(prompt).toContain('</recording_transcript>')
    expect(prompt).toContain('开场第一句锚点ALPHA')
    expect(prompt).toContain('中段核心分歧锚点BETA')
    expect(prompt).toContain('结尾拍板锚点OMEGA')
    expect(prompt).toContain('<speaker_overview>')
    expect(prompt).toContain('说话人4')
    expect(prompt).toContain('句')
    // 4491s = 01:14:51，应出现 HH:MM:SS 而非 74:51
    expect(prompt).toContain('01:14:')
    expect(prompt).not.toContain('74:51')
    // 无旧僵硬字数话术
    expect(prompt).not.toContain('400 字')
    expect(prompt).not.toContain('≤400')
    expect(prompt).not.toContain('不限制字数')
    expect(prompt).not.toContain('4500')

    // 核心内联提取与护栏规则
    for (const kw of [
      'needs_user', 'in_progress', 'done', 'daily_echo', 'ignoredSummary',
      'save_event_card', 'brief', 'oneLiner', 'keyPoints', 'memory_candidates', 'evidenceQuote',
      'ownerAgentId', 'ownerName', '待定', '邦迪', '音译', '编造',
    ]) {
      expect(prompt, kw).toContain(kw)
    }
    // 负面约束：不再要求单独 save_todos / 本轮 propose_agent / 建团队
    expect(prompt).toMatch(/不要[^\n]{0,20}save_todos/)
    expect(prompt).toMatch(/不要[^\n]{0,30}propose_agent/)
    expect(prompt).not.toContain('批准创建并接手')
  })

  it('极端超大逐字稿（>120 万字符）分段完整附在同一 prompt 中，绝不丢中段或尾部', () => {
    const bigChunk = '这是一句用来填满超大录音测试的连续文本内容，验证全量不丢。'.repeat(160) // ~4000+ 字
    const segs: TranscriptSegment[] = []
    for (let i = 0; i < 330; i++) {
      segs.push({ index: i + 1, startSec: i * 20, endSec: i * 20 + 18, speaker: '说话人1', text: `S${i}-START ${bigChunk} S${i}-END` })
    }
    seedTranscript(segs, 'rec-huge-1')
    const prompt = (engine as any).buildAgentEventPrompt({
      eventId: 'recording:rec-huge-1', type: 'recording.ready', title: '长录音', summary: 's', occurredAt: new Date().toISOString(), materialId: 'rec-huge-1',
    }, '')
    const blockCount = (prompt.match(/<recording_transcript\b/g) || []).length
    expect(blockCount).toBeGreaterThanOrEqual(2)
    expect(prompt).toContain('S0-START')
    expect(prompt).toContain('S165-START')
    expect(prompt).toContain('S165-END')
    expect(prompt).toContain('S329-END')
  })
})
