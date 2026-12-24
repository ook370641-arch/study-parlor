import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildSegmentsFromText, cleanSegments, transcribeWithProvider, convertAudioToMp3, defaultFindFfmpeg, collapseConsecutiveRepeats } from '@electron/lib/echo/asr'
import type { TranscriptSegment } from '@shared/echo'

describe('ASR 转写适配与清洗', () => {
  it('collapseConsecutiveRepeats 折叠连续 3+ 句幻觉重复为首次原时间戳，保留正常双重复', () => {
    const mk = (i: number, text: string): TranscriptSegment => ({ index: i, startSec: i, endSec: i + 0.8, text })
    const segs = [mk(0, '大家好'), mk(1, '谢谢'), mk(2, '谢谢'), ...Array.from({ length: 12 }, (_, k) => mk(3 + k, '我可以去找他')), mk(20, '结束了')]
    const out = collapseConsecutiveRepeats(segs)
    expect(out.map(s => s.text)).toEqual(['大家好', '谢谢', '谢谢', '我可以去找他', '结束了'])
    expect(out[3].startSec).toBe(3)
    expect(out[3].endSec).toBe(3.8)
    expect(out.map(s => s.index)).toEqual([1, 2, 3, 4, 5])
  })

  it('defaultFindFfmpeg 在 PATH 与 FFMPEG_PATH 均无时回退 ~/.studyparlor/bin/ffmpeg', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-fake-home-'))
    const binDir = path.join(home, '.studyparlor', 'bin')
    fs.mkdirSync(binDir, { recursive: true })
    const bin = path.join(binDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
    fs.writeFileSync(bin, '#!/bin/sh\n')
    const spy = vi.spyOn(os, 'homedir').mockReturnValue(home)
    const prevFfmpeg = process.env.FFMPEG_PATH
    const prevPath = process.env.PATH
    try {
      delete process.env.FFMPEG_PATH
      process.env.PATH = path.join(home, 'empty-path')
      expect(defaultFindFfmpeg()).toBe(bin)
    } finally {
      spy.mockRestore()
      if (prevFfmpeg !== undefined) process.env.FFMPEG_PATH = prevFfmpeg
      process.env.PATH = prevPath ?? ''
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  it('verbose_json 返回带时间戳的 segments', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-asr-'))
    const file = path.join(dir, 'a.mp3')
    fs.writeFileSync(file, Buffer.from('fake'))
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      text: '你好。我们聊聊排期。',
      segments: [{ start: 0.5, end: 2.1, text: '你好。' }, { start: 2.2, end: 5.8, text: '我们聊聊排期。' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch
    try {
      const res = await transcribeWithProvider({ filePath: file, baseUrl: 'https://api.example.com/v1/', model: 'm1', apiKey: 'sk-x', signal: new AbortController().signal, fetchImpl: fetchMock })
      expect(res.segments).toHaveLength(2)
      expect(res.segments[0].startSec).toBe(0.5)
      expect(res.estimatedTimestamps).toBe(false)
      const call = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
      expect(String(call[0])).toBe('https://api.example.com/v1/audio/transcriptions')
      expect((call[1].headers as Record<string, string>).Authorization).toBe('Bearer sk-x')
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })

  it('只返回纯文本时按句切分并标 estimatedTimestamps', () => {
    const segs = buildSegmentsFromText('第一句话说明结论。第二句话安排待办！', 20)
    expect(segs.length).toBe(2)
    expect(segs[1].endSec).toBe(20)
    const cleaned = cleanSegments([
      { index: 0, startSec: 0, endSec: 1, text: '[音乐]' },
      ...segs,
    ])
    expect(cleaned).toHaveLength(2)
    expect(cleaned[0].text).toContain('第一句话')
    expect(cleaned.map(s => s.index)).toEqual([1, 2])
  })

  it('ASR 非 200 抛出含状态码的可读错误', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-asr-'))
    const file = path.join(dir, 'a.mp3')
    fs.writeFileSync(file, Buffer.from('fake'))
    const fetchMock = vi.fn(async () => new Response('invalid api key', { status: 401 })) as unknown as typeof fetch
    try {
      await expect(transcribeWithProvider({ filePath: file, baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'bad', signal: new AbortController().signal, fetchImpl: fetchMock })).rejects.toThrow(/401/)
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })

  it('找不到 ffmpeg 时给出明确安装提示', async () => {
    await expect(convertAudioToMp3('in.m4a', 'out.mp3', new AbortController().signal, () => null)).rejects.toThrow(/ffmpeg/)
  })

  it('连续重复短语气词超过 3 次时折叠为 1 条但保留正常对白', () => {
    const input: TranscriptSegment[] = [
      { index: 1, startSec: 0, endSec: 1, text: '嗯' },
      { index: 2, startSec: 1, endSec: 2, text: '嗯' },
      { index: 3, startSec: 2, endSec: 3, text: '嗯' },
      { index: 4, startSec: 3, endSec: 4, text: '嗯' },
      { index: 5, startSec: 4, endSec: 6, text: '我们定周六下午。' },
    ]
    const out = cleanSegments(input)
    expect(out.filter(s => s.text === '嗯')).toHaveLength(1)
    expect(out[out.length - 1].text).toBe('我们定周六下午。')
  })
})