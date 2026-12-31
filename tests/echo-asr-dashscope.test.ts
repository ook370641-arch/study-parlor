import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  resolveDashScopeEndpoints, buildOssObjectKey, uploadToDashScopeTempOss,
  submitDashScopeAsrTask, transcribeDashScopeFile, parseDashScopeTranscriptJson,
  speakerIdToLabel, probeDashScopeApiKey,
} from '@electron/lib/echo/asr-dashscope'

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const policyBody = {
  data: {
    policy: 'pol-base64',
    signature: 'sig-123',
    oss_access_key_id: 'STS.AKID',
    upload_host: 'https://dashscope-instant.oss-cn-beijing.aliyuncs.com',
    upload_dir: 'dashscope-instant/20261224/uuid-dir',
    expire_time: 9999999999,
  },
}

describe('阿里云百炼说话人转写适配器', () => {
  it('接口地址解析：默认北京经典域名、兼容模式转换、WorkspaceId 专属域名与非法字符校验', () => {
    expect(resolveDashScopeEndpoints().apiBase).toBe('https://dashscope.aliyuncs.com/api/v1')
    expect(resolveDashScopeEndpoints({ baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/' }).apiBase).toBe('https://dashscope.aliyuncs.com/api/v1')
    expect(resolveDashScopeEndpoints({ workspaceId: 'ws-abc123' }).apiBase).toBe('https://ws-abc123.cn-beijing.maas.aliyuncs.com/api/v1')
    expect(() => resolveDashScopeEndpoints({ workspaceId: 'bad/ws' })).toThrow(/WorkspaceId/)
    expect(buildOssObjectKey('dir/sub', '/tmp/a.mp3', 'fixed-id')).toBe('dir/sub/fixed-id.mp3')
  })

  it('临时 OSS 上传：携带官方 policy 表单字段，返回 oss://key 格式而非自拼桶名', async () => {
    const tmp = path.join(os.tmpdir(), `echo-ds-upload-${Date.now()}.mp3`)
    fs.writeFileSync(tmp, Buffer.alloc(1024, 7))
    const calls: { url: string; init: any }[] = []
    const mockFetch = vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), init })
      if (String(url).includes('/uploads?action=getPolicy')) return jsonRes(policyBody)
      if (String(url) === policyBody.data.upload_host) return new Response('', { status: 200 })
      throw new Error('unexpected url ' + url)
    }) as unknown as typeof fetch
    try {
      const url = await uploadToDashScopeTempOss({ filePath: tmp, model: 'qwen-audio-3.1-asr-flash-filetrans', apiKey: 'sk-test', signal: new AbortController().signal, fetchImpl: mockFetch })
      expect(url.startsWith('oss://dashscope-instant/20261224/uuid-dir/')).toBe(true)
      expect(url.endsWith('.mp3')).toBe(true)
      expect(url).not.toContain('oss-cn-beijing.aliyuncs.com/')
      const form = calls[1].init.body as FormData
      expect(form.get('policy')).toBe('pol-base64')
      expect(form.get('signature')).toBe('sig-123')
      expect(form.get('OSSAccessKeyId')).toBe('STS.AKID')
      expect(form.get('success_action_status')).toBe('200')
      expect(form.get('key')).toBe(url.slice('oss://'.length))
      expect(form.get('file')).toBeInstanceOf(Blob)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
  })

  it('OSS Policy 条件基准：从签名 policy base64 解析 eq 条件，x-oss-forbid-overwrite 用 true 而非错误默认 false', async () => {
    const tmp = path.join(os.tmpdir(), `echo-ds-upload-pol-${Date.now()}.mp3`)
    fs.writeFileSync(tmp, Buffer.alloc(512, 1))
    const policyB64 = Buffer.from(JSON.stringify({
      expiration: '2027-01-01T00:00:00Z',
      conditions: [
        ['starts-with', '$key', 'dashscope-instant/dir'],
        ['eq', '$x-oss-object-acl', 'private'],
        ['eq', '$x-oss-forbid-overwrite', 'true'],
      ],
    }), 'utf8').toString('base64')
    let posted: FormData | null = null
    const mockFetch = vi.fn(async (url: any, init: any) => {
      if (String(url).includes('/uploads?action=getPolicy')) {
        return jsonRes({ data: { policy: policyB64, signature: 'sig', oss_access_key_id: 'ak', upload_host: 'https://oss.example.com', upload_dir: 'dashscope-instant/dir' } })
      }
      posted = init.body as FormData
      return new Response('', { status: 200 })
    }) as unknown as typeof fetch
    try {
      await uploadToDashScopeTempOss({ filePath: tmp, model: 'm', apiKey: 'k', signal: new AbortController().signal, fetchImpl: mockFetch })
      expect(posted!.get('x-oss-forbid-overwrite')).toBe('true')
      expect(posted!.get('x-oss-object-acl')).toBe('private')
    } finally { fs.rmSync(tmp, { force: true }) }
  })

  it('提交任务：异步头、OSS 解析头、file_urls 数组与 diarization_enabled=true 参数', async () => {
    const mockFetch = vi.fn(async () => jsonRes({ output: { task_id: 'task-xyz', task_status: 'PENDING' } })) as unknown as typeof fetch
    const taskId = await submitDashScopeAsrTask({
      fileUrls: ['oss://dashscope-instant/abc/a.mp3'], model: 'm', apiKey: 'sk-k', signal: new AbortController().signal, fetchImpl: mockFetch,
    })
    expect(taskId).toBe('task-xyz')
    const init = (mockFetch as any).mock.calls[0][1]
    expect(init.headers['X-DashScope-Async']).toBe('enable')
    expect(init.headers['X-DashScope-OssResourceResolve']).toBe('enable')
    const body = JSON.parse(init.body)
    expect(body.input.file_urls).toEqual(['oss://dashscope-instant/abc/a.mp3'])
    expect(body.parameters.diarization_enabled).toBe(true)
  })

  it('端到端（Mock）：PENDING → RUNNING → SUCCEEDED → 下载结果 JSON，speaker_id 0/1 映射为说话人1/2 且时间戳精确', async () => {
    let pollCount = 0
    const calls: string[] = []
    const mockFetch = vi.fn(async (url: any, init: any) => {
      const u = String(url)
      calls.push(`${init?.method || 'GET'} ${u}`)
      if (u.endsWith('/services/audio/asr/transcription')) return jsonRes({ output: { task_id: 't-1', task_status: 'PENDING' } })
      if (u.endsWith('/tasks/t-1')) {
        pollCount++
        if (pollCount === 1) return jsonRes({ output: { task_status: 'RUNNING' } })
        return jsonRes({
          output: { task_status: 'SUCCEEDED', results: [{ subtask_status: 'SUCCEEDED', transcription_url: 'https://result.example.com/out.json' }] },
        })
      }
      if (u === 'https://result.example.com/out.json') {
        return jsonRes({
          file_url: 'oss://x',
          transcripts: [{
            channel_id: 0,
            content_duration_in_milliseconds: 65000,
            text: '今天我们来讨论选题。我觉得方向不太对，嗯……',
            sentences: [
              { sentence_id: 1, begin_time: 0, end_time: 3400, text: '今天我们来讨论选题。', speaker_id: 0 },
              { sentence_id: 2, begin_time: 3600, end_time: 7200, text: '我觉得方向不太对，嗯……', speaker_id: 1 },
            ],
          }],
        })
      }
      throw new Error('unexpected ' + u)
    }) as unknown as typeof fetch

    const r = await transcribeDashScopeFile({
      fileUrl: 'oss://dashscope-instant/abc/a.mp3', apiKey: 'sk-k', model: 'qwen-audio-3.1-asr-flash-filetrans',
      pollIntervalMs: 1, signal: new AbortController().signal, fetchImpl: mockFetch,
    })
    expect(pollCount).toBe(2)
    expect(r.provider).toBe('dashscope-filetrans')
    expect(r.estimatedTimestamps).toBe(false)
    expect(r.durationSec).toBe(65)
    expect(r.segments).toHaveLength(2)
    expect(r.segments[0]).toEqual({ index: 1, startSec: 0, endSec: 3.4, text: '今天我们来讨论选题。', speaker: '说话人1', sentenceId: '1' })
    expect(r.segments[1].speaker).toBe('说话人2')
    expect(calls[0]).toContain('POST')
  })

  it('任务失败、子任务失败与 401 鉴权失败均返回清晰中文错误', async () => {
    const failedTask = vi.fn(async (url: any) => String(url).endsWith('/tasks/t-fail')
      ? jsonRes({ output: { task_status: 'FAILED', message: '音频解码失败' } })
      : jsonRes({ output: { task_id: 't-fail', task_status: 'PENDING' } })) as unknown as typeof fetch
    await expect(transcribeDashScopeFile({
      fileUrl: 'https://x/a.mp3', apiKey: 'k', pollIntervalMs: 1, signal: new AbortController().signal, fetchImpl: failedTask,
    })).rejects.toThrow(/百炼转写失败（FAILED）：音频解码失败/)

    const subFail = vi.fn(async (url: any) => String(url).endsWith('/tasks/t-sub')
      ? jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ subtask_status: 'FAILED', code: 'AUDIO_SILENT', message: 'no speech' }] } })
      : jsonRes({ output: { task_id: 't-sub', task_status: 'PENDING' } })) as unknown as typeof fetch
    await expect(transcribeDashScopeFile({
      fileUrl: 'https://x/a.mp3', apiKey: 'k', pollIntervalMs: 1, signal: new AbortController().signal, fetchImpl: subFail,
    })).rejects.toThrow(/AUDIO_SILENT/)

    const r401 = vi.fn(async () => jsonRes({ code: 'InvalidApiKey', message: 'invalid key' }, 401)) as unknown as typeof fetch
    await expect(submitDashScopeAsrTask({ fileUrls: ['https://x/a.mp3'], model: 'm', apiKey: 'bad', signal: new AbortController().signal, fetchImpl: r401 }))
      .rejects.toThrow(/401.*API Key 无效/)
  })

  it('speaker_id 标签转换、无分句降级与 Key 探针', async () => {
    expect(speakerIdToLabel(0)).toBe('说话人1')
    expect(speakerIdToLabel('2')).toBe('说话人3')
    expect(speakerIdToLabel(undefined)).toBeUndefined()
    const fallback = parseDashScopeTranscriptJson({ transcripts: [{ content_duration_in_milliseconds: 20000, text: '只有整段文字。没有分句。', sentences: [] }] })
    expect(fallback.estimatedTimestamps).toBe(true)
    expect(fallback.segments.length).toBeGreaterThan(0)

    const okFetch = vi.fn(async () => jsonRes(policyBody)) as unknown as typeof fetch
    const okProbe = await probeDashScopeApiKey({ apiKey: 'sk-good', fetchImpl: okFetch })
    expect(okProbe.ok).toBe(true)
    const badFetch = vi.fn(async () => jsonRes({ message: 'bad' }, 401)) as unknown as typeof fetch
    const badProbe = await probeDashScopeApiKey({ apiKey: 'sk-bad', fetchImpl: badFetch })
    expect(badProbe.ok).toBe(false)
    expect(badProbe.message).toContain('API Key 无效')
  })

  it('保留 words 词级数组（毫秒 ms）与 sentence_id；无 words 时不产出 words 字段', () => {
    const r = parseDashScopeTranscriptJson({
      transcripts: [{
        channel_id: 0,
        content_duration_in_milliseconds: 5000,
        sentences: [
          {
            sentence_id: 7, begin_time: 100, end_time: 2000, text: '漆远项目。', speaker_id: 0,
            words: [
              { begin_time: 100, end_time: 600, text: '漆远', punctuation: '' },
              { begin_time: 600, end_time: 2000, text: '项目', punctuation: '。' },
            ],
          },
          { sentence_id: 8, begin_time: 2100, end_time: 3000, text: '下一句没有词级。', speaker_id: 1 },
        ],
      }],
    })
    expect(r.segments[0].sentenceId).toBe('7')
    expect(r.segments[0].words).toEqual([
      { beginTime: 100, endTime: 600, text: '漆远' },
      { beginTime: 600, endTime: 2000, text: '项目' },
    ])
    expect(r.segments[1].words).toBeUndefined()
    expect(r.segments[1].sentenceId).toBe('8')
  })

  it('extraParameters（vocabulary_id）进 parameters、extraInput（context）进 input，绝不传 language', async () => {
    const mockFetch = vi.fn(async () => jsonRes({ output: { task_id: 'task-vocab', task_status: 'PENDING' } })) as unknown as typeof fetch
    await submitDashScopeAsrTask({
      fileUrls: ['https://x/a.mp3'], model: 'qwen-audio-3.1-asr-flash-filetrans', apiKey: 'sk-k',
      extraParameters: { vocabulary_id: 'vocab-123' },
      extraInput: { context: [{ role: 'user', content: [{ type: 'input_text', text: '同事叫邦迪，项目叫 PDE' }] }] },
      signal: new AbortController().signal, fetchImpl: mockFetch,
    })
    const body = JSON.parse((mockFetch as any).mock.calls[0][1].body)
    expect(body.parameters.vocabulary_id).toBe('vocab-123')
    expect(body.input.context[0].content[0].text).toContain('邦迪')
    expect(body.input.file_urls).toEqual(['https://x/a.mp3'])
    expect('language' in body.parameters).toBe(false)
    expect('language' in body.input).toBe(false)
    expect('context' in body.parameters).toBe(false)
  })

  it('transcribeDashScopeFile 透传原始响应 rawAsrJson 供落盘 asr-raw.json', async () => {
    const rawData = {
      file_url: 'oss://x',
      transcripts: [{
        channel_id: 0, content_duration_in_milliseconds: 3000,
        sentences: [{ sentence_id: 1, begin_time: 0, end_time: 2800, text: '原始句。', speaker_id: 0, words: [{ begin_time: 0, end_time: 500, text: '原始' }] }],
        extra_unknown_field: { confidence: 0.91 },
      }],
    }
    const mockFetch = vi.fn(async (url: any) => {
      const u = String(url)
      if (u.endsWith('/services/audio/asr/transcription')) return jsonRes({ output: { task_id: 't-raw', task_status: 'PENDING' } })
      if (u.endsWith('/tasks/t-raw')) return jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ transcription_url: 'https://res.example/raw.json' }] } })
      if (u === 'https://res.example/raw.json') return jsonRes(rawData)
      throw new Error('unexpected ' + u)
    }) as unknown as typeof fetch
    const r = await transcribeDashScopeFile({ fileUrl: 'https://x/a.mp3', apiKey: 'k', pollIntervalMs: 1, signal: new AbortController().signal, fetchImpl: mockFetch })
    expect((r as any).rawAsrJson).toEqual(rawData)
  })
})
