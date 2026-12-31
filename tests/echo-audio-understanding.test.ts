import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildOmniAudioBody, resolveOmniChatUrl, callOmniAudio } from '@electron/lib/echo/audio-llm'
import { generateAudioInsightsReport, audioInsightsToMarkdown, parseInsightsChunkJson } from '@electron/lib/echo/audio-insights'
import { listenAudioSegment, MAX_LISTEN_SEGMENT_SEC } from '@electron/lib/echo/listen-segment'
import { assertSafeMaterialId, writeAudioInsights, readAudioInsights, findMaterialAudioPath } from '@electron/lib/echo/audio-service'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'

describe('语音大模型理解（声学报告 + 按需复听）与语音侧存储接口', () => {
  it('Omni 请求体强制关闭思考省钱、仅输出文本并带 Base64 input_audio', () => {
    const body: any = buildOmniAudioBody({ model: 'qwen3.8-omni-flash', prompt: '分析', audioBase64: 'QUJD', jsonMode: true })
    expect(body.reasoning_effort).toBe('none')
    expect(body.modalities).toEqual(['text'])
    expect(body.stream).toBe(false)
    expect(body.response_format).toEqual({ type: 'json_object' })
    const audioPart = body.messages[0].content.find((c: any) => c.type === 'input_audio')
    expect(audioPart.input_audio.data).toBe('data:audio/mpeg;base64,QUJD')
    expect(audioPart.input_audio.format).toBe('mp3')

    expect(resolveOmniChatUrl({ baseUrl: 'https://dashscope.aliyuncs.com/api/v1' })).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
    expect(resolveOmniChatUrl({ workspaceId: 'ws-9' })).toBe('https://ws-9.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions')
  })

  it('callOmniAudio 解析文本内容并对 401 给出中文错误', async () => {
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '语气明显兴奋，语速加快。' } }] }), { status: 200 })) as unknown as typeof fetch
    const text = await callOmniAudio({ prompt: '听一下', audioBase64: 'QUJD', apiKey: 'sk-x', fetchImpl: mockFetch })
    expect(text).toContain('兴奋')
    const errFetch = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'invalid api key' } }), { status: 401 })) as unknown as typeof fetch
    await expect(callOmniAudio({ prompt: '听', audioBase64: 'QUJD', apiKey: 'sk-bad', fetchImpl: errFetch })).rejects.toThrow(/401/)
  })

  it('声学报告多片合并：相对偏移正确平移为绝对秒数、speaker 特征合并并渲染时间线 Markdown', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-test-chunks-'))
    const f1 = path.join(tmp, 'p0.mp3')
    const f2 = path.join(tmp, 'p1.mp3')
    fs.writeFileSync(f1, Buffer.from('chunk0'))
    fs.writeFileSync(f2, Buffer.from('chunk1'))
    const analyzeFn = vi.fn(async (_file: string, prompt: string) => {
      if (prompt.includes('第 0 秒开始')) {
        return '```json\n' + JSON.stringify({
          summary: '前段氛围轻松愉快', speakers: [{ label: '说话人1', traits: '低沉男声' }],
          events: [{ startOffsetSec: 30, endOffsetSec: 40, kind: 'laugh', detail: '两人同时笑起来' }],
        }) + '\n```'
      }
      return JSON.stringify({
        summary: '后段转入谨慎讨论', speakers: [{ label: '说话人1', traits: '语速变慢' }, { label: '说话人2', traits: '声音清亮' }],
        events: [{ startOffsetSec: 10, endOffsetSec: 25, kind: 'hesitation', detail: '多次停顿改口' }],
      })
    })
    const report = await generateAudioInsightsReport({
      recordingId: 'mat-1', mp3Path: 'ignored.mp3', segmentSec: 600, durationSec: 1250,
      segments: [
        { index: 1, startSec: 10, endSec: 20, speaker: '说话人1', text: '开场白' },
        { index: 2, startSec: 615, endSec: 625, speaker: '说话人2', text: '我有个想法' },
      ],
      apiKey: 'sk-test',
      splitFn: async () => ({ dir: tmp, files: [f1, f2] }),
      analyzeFn,
    })
    expect(report.events.map(e => e.startSec)).toEqual([30, 610])
    expect(report.speakers.find(s => s.label === '说话人1')?.traits).toBe('低沉男声；语速变慢')
    expect(report.overview).toContain('前段氛围轻松愉快')
    // 默认只给说话人统计辅助定位，不再把逐字原句拼进文本 prompt
    expect(analyzeFn.mock.calls[0][1]).toContain('说话人1')
    expect(analyzeFn.mock.calls[0][1]).not.toContain('开场白')
    expect(analyzeFn.mock.calls[1][1]).toContain('说话人2')
    expect(analyzeFn.mock.calls[1][1]).not.toContain('我有个想法')
    const md = audioInsightsToMarkdown(report, '测试录音')
    expect(md).toContain('[00:10:10 - 00:10:25]')
    expect(md).toContain('笑声掌声')
    // 外部注入 splitFn 时目录由调用方管理，不被删除
    expect(fs.existsSync(tmp)).toBe(true)
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('parseInsightsChunkJson 对脏数据做类型清洗', () => {
    const p = parseInsightsChunkJson('{"summary":"ok","events":[{"startOffsetSec":"abc","detail":"bad"},{"startOffsetSec":5,"endOffsetSec":3,"kind":"unknown","detail":"ok"}]}')
    expect(p.events).toHaveLength(1)
    expect(p.events[0].kind).toBe('other')
  })

  it('按需复听：校验时间范围、单次最长 600 秒截断、仅切片目标区间并清理临时目录', async () => {
    const fakeSource = path.join(os.tmpdir(), 'fake-source.mp3')
    fs.writeFileSync(fakeSource, Buffer.from('mp3data'))
    let usedStart = -1
    let usedEnd = -1
    let clipDir = ''
    const extractClipFn = vi.fn(async (_in: string, out: string, s: number, e: number) => {
      usedStart = s; usedEnd = e
      clipDir = path.dirname(out)
      fs.writeFileSync(out, Buffer.from('clip'))
      return out
    })
    const mockFetch = vi.fn(async (_url: any, init: any) => {
      const body = JSON.parse(init.body)
      const prompt = body.messages[0].content[0].text
      expect(prompt).toContain('在撒谎？')
      expect(body.reasoning_effort).toBe('none')
      return new Response(JSON.stringify({ choices: [{ message: { content: '说话人2在回答前沉默了 3 秒，语气发虚。' } }] }), { status: 200 })
    }) as unknown as typeof fetch
    try {
      await expect(listenAudioSegment({ mp3Path: fakeSource, materialId: 'm1', startSec: 50, endSec: 40, apiKey: 'k', extractClipFn })).rejects.toThrow(/时间范围不合法/)
      expect(extractClipFn).not.toHaveBeenCalled()

      const r = await listenAudioSegment({
        mp3Path: fakeSource, materialId: 'm1', startSec: 100, endSec: 100 + MAX_LISTEN_SEGMENT_SEC + 200,
        question: '他在这段里是不是在撒谎？',
        segments: [{ index: 1, startSec: 105, endSec: 120, speaker: '说话人2', text: '我保证这是真的' }, { index: 2, startSec: 5000, endSec: 5010, text: '无关后段' }],
        apiKey: 'k', extractClipFn, fetchImpl: mockFetch,
      })
      expect(usedStart).toBe(100)
      expect(usedEnd).toBe(100 + MAX_LISTEN_SEGMENT_SEC)
      expect(r.endSec).toBe(usedEnd)
      expect(r.answer).toContain('沉默')
      expect(r.transcriptExcerpt).toContain('我保证这是真的')
      expect(r.transcriptExcerpt).not.toContain('无关后段')
      expect(fs.existsSync(clipDir)).toBe(false)
    } finally {
      fs.rmSync(fakeSource, { force: true })
    }
  })

  it('存储隔离：路径穿越拦截、声学报告存到 audio-insights 子目录不影响 transcripts 计数', () => {
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-audio-svc-'))
    try {
      const before = ensureEchoWorkspace(lib)
      expect(before.counts.transcripts).toBe(0)
      expect(() => assertSafeMaterialId('../../outside')).toThrow(/素材 ID/)
      expect(() => readAudioInsights(lib, '../escape')).toThrow(/素材 ID/)
      const report = { recordingId: 'abc-123', model: 'qwen3.8-omni-flash', generatedAt: new Date().toISOString(), overview: '整体平和', speakers: [], events: [] }
      writeAudioInsights(lib, report, '测试标题')
      expect(readAudioInsights(lib, 'abc-123')?.overview).toBe('整体平和')
      expect(fs.existsSync(path.join(lib, '点亮灯火', 'audio-insights', 'abc-123.md'))).toBe(true)
      const after = ensureEchoWorkspace(lib)
      expect(after.counts.transcripts).toBe(0)

      const audioDir = path.join(lib, '点亮灯火', 'audio')
      fs.writeFileSync(path.join(audioDir, 'abc-123.mp3'), 'orig')
      const material: any = { id: 'abc-123', fileName: 'abc.mp3' }
      expect(findMaterialAudioPath(lib, material)).toContain('abc-123.mp3')
      fs.writeFileSync(path.join(audioDir, 'abc-123-16k.mp3'), 'conv')
      expect(findMaterialAudioPath(lib, material)).toContain('abc-123-16k.mp3')
    } finally {
      fs.rmSync(lib, { recursive: true, force: true })
    }
  })

  it('音色报告 prompt 不含逐字稿粗口/敏感原句；遇 HTTP 400 自动做一次纯音频精简 prompt 重试', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-insights-pure-'))
    const f1 = path.join(tmp, 'p0.mp3')
    fs.writeFileSync(f1, Buffer.from('audio'))
    const prompts: string[] = []
    let call = 0
    const analyzeFn = vi.fn(async (_file: string, prompt: string) => {
      prompts.push(prompt)
      call++
      if (call === 1) throw new Error('语音理解接口返回 HTTP 400：Input text data may contain inappropriate content.')
      return JSON.stringify({
        summary: '两位说话人语速适中，氛围平和',
        speakers: [{ label: '说话人1', traits: '低沉男声' }],
        events: [{ startOffsetSec: 5, endOffsetSec: 10, kind: 'pause', detail: '短暂停顿' }],
      })
    })
    try {
      const report = await generateAudioInsightsReport({
        recordingId: 'rec-prof', mp3Path: 'ignored.mp3', durationSec: 120,
        segments: [
          { index: 1, startSec: 1, endSec: 5, speaker: '说话人1', text: '我操他妈的这个传闻太离谱了' },
          { index: 2, startSec: 6, endSec: 12, speaker: '说话人2', text: '低调点别乱说那个敏感传闻' },
        ],
        apiKey: 'sk-x',
        splitFn: async () => ({ dir: tmp, files: [f1] }),
        analyzeFn,
      })
      expect(call).toBe(2)
      for (const p of prompts) {
        expect(p).not.toContain('我操')
        expect(p).not.toContain('他妈的')
        expect(p).not.toContain('传闻')
        expect(p).not.toContain('敏感')
      }
      expect(report.overview).toContain('语速适中')
      expect(report.speakers[0].label).toBe('说话人1')
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
