import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { handleEchoAvatarRequest } from '@electron/lib/echo-avatar-protocol'
import { MAIN_AGENT_ID } from '@electron/lib/echo/team/paths'
import { buildDashScopeExtraParameters, submitDashScopeAsrTask } from '@electron/lib/echo/asr-dashscope'
import { echoAvatarDisplayUrl } from '@/components/echo/EchoAvatar'

const tempDirs: string[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

describe('sp-echo-avatar 自定义头像协议安全', () => {
  it('只放行 agents/<合法agentId>/avatar.webp，拒绝 ..、反斜杠与跨目录请求并带 CORS/Cache-Control', () => {
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-av-proto-'))
    tempDirs.push(lib)
    const dir = path.join(lib, '点亮灯火', 'agents', MAIN_AGENT_ID)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'avatar.webp'), Buffer.from('RIFFwebp'))

    const ok = handleEchoAvatarRequest(`sp-echo-avatar://local/${MAIN_AGENT_ID}/avatar.webp`, lib)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('Content-Type')).toBe('image/webp')
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBeTruthy()
    expect(ok.headers.get('Cache-Control')).toBeTruthy()

    for (const bad of [
      `sp-echo-avatar://local/${MAIN_AGENT_ID}/../avatar.webp`,
      'sp-echo-avatar://local/..%2F..%2Fsecret/avatar.webp',
      'sp-echo-avatar://local/main-assistant/not-avatar.png',
      'sp-echo-avatar://local/main-assistant%5C..%5C..%5Csecret/avatar.webp',
      'sp-echo-avatar://other/main-assistant/avatar.webp',
      `sp-echo-avatar://local/${MAIN_AGENT_ID}/avatar.webp?x=1`,
    ]) {
      expect(handleEchoAvatarRequest(bad, lib).status, bad).toBe(404)
    }
    expect(echoAvatarDisplayUrl(path.join(dir, 'avatar.webp'))).toBe(`sp-echo-avatar://local/${MAIN_AGENT_ID}/avatar.webp`)
    expect(echoAvatarDisplayUrl(path.join(lib, 'secret.webp'))).toBeUndefined()
  })
})

describe('百炼即时热词 vocabulary 参数', () => {
  it('dashscope 未配置 vocabulary_id 时前 50 个非空 name 权重 4；有 vocabulary_id 或 local 不传', () => {
    const people = Array.from({ length: 60 }, (_, i) => ({ name: ` 人${i} `, updatedAt: '1' }))
    people.push({ name: '   ', updatedAt: '1' } as never)
    const v = buildDashScopeExtraParameters({ asrProvider: 'dashscope' }, people)
    expect(v.vocabulary_id).toBeUndefined()
    const vocab = v.vocabulary as Record<string, number>
    expect(Object.keys(vocab)).toHaveLength(50)
    expect(vocab['人0']).toBe(4)
    expect(vocab['人49']).toBe(4)
    expect(vocab['人50']).toBeUndefined()

    expect(buildDashScopeExtraParameters({ asrProvider: 'dashscope', asrVocabularyId: ' vocab-123 ' }, people)).toEqual({ vocabulary_id: 'vocab-123' })
    expect(buildDashScopeExtraParameters({ asrProvider: 'local' }, people)).toEqual({})
    expect(buildDashScopeExtraParameters({ asrProvider: 'dashscope' }, [])).toEqual({})
  })

  it('submitDashScopeAsrTask POST 请求体 parameters 带上即时热词 vocabulary', async () => {
    const requests: Record<string, unknown>[] = []
    const fetchImpl = vi.fn(async (_url: unknown, init?: { body?: string }) => {
      requests.push(JSON.parse(String(init?.body || '{}')))
      return new Response(JSON.stringify({ output: { task_id: 'task-vocab-1', task_status: 'PENDING' } }), { status: 200 })
    }) as unknown as typeof fetch
    const extraParameters = buildDashScopeExtraParameters({ asrProvider: 'dashscope' }, [{ name: '洛柯', updatedAt: '1' }, { name: '方笛', updatedAt: '1' }])
    const tid = await submitDashScopeAsrTask({
      fileUrls: ['https://oss.example.com/a.mp3'], model: 'qwen-audio-3.1-asr-flash-filetrans',
      apiKey: 'test-dummy-key', extraParameters, fetchImpl, signal: new AbortController().signal,
    })
    expect(tid).toBe('task-vocab-1')
    expect(requests[0].parameters).toMatchObject({ vocabulary: { 洛柯: 4, 方笛: 4 } })
  })
})
