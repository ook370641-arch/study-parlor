import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildSegmentsFromText, cleanSegments, formatTimestamp, transcriptToMarkdown, convertAudioToMp3, defaultFindFfmpeg } from '@electron/lib/echo/asr'
import type { TranscriptSegment } from '@shared/echo'

describe('ASR 转写适配与清洗', () => {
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

  it('Markdown 导出包含时间戳与说话人标签', () => {
    const md = transcriptToMarkdown({
      title: '访谈', durationSec: 65, provider: 'dashscope-filetrans', model: 'qwen-test', createdAt: '2026-12-27T00:00:00.000Z',
      segments: [{ index: 1, startSec: 5, endSec: 12, speaker: '说话人1', text: '你好。' }],
    })
    expect(md).toContain('00:00:05 - 00:00:12')
    expect(md).toContain('说话人1：你好。')
    expect(formatTimestamp(3661)).toBe('01:01:01')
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
