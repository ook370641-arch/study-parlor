import fs from 'node:fs'
import { DASHSCOPE_DEFAULT_COMPAT_BASE, DASHSCOPE_DEFAULT_AUDIO_MODEL } from '../../../src/types/echo'

type FetchLike = typeof fetch

export function resolveOmniChatUrl(opts: { baseUrl?: string; workspaceId?: string } = {}): string {
  const ws = opts.workspaceId?.trim()
  if (ws) {
    if (!/^[a-zA-Z0-9-]+$/.test(ws)) throw new Error('业务空间 ID（WorkspaceId）格式不正确')
    return `https://${ws}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions`
  }
  let base = (opts.baseUrl || DASHSCOPE_DEFAULT_COMPAT_BASE).trim().replace(/\/+$/, '')
  if (base.endsWith('/chat/completions')) return base
  if (base.endsWith('/api/v1')) base = base.replace(/\/api\/v1$/, '/compatible-mode/v1')
  else if (/\/compatible-mode$/.test(base)) base = `${base}/v1`
  return `${base}/chat/completions`
}

export function buildOmniAudioBody(opts: {
  model: string
  prompt: string
  audioBase64: string
  format?: string
  jsonMode?: boolean
}): Record<string, unknown> {
  const format = opts.format || 'mp3'
  return {
    model: opts.model,
    modalities: ['text'],
    reasoning_effort: 'none',
    stream: false,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: opts.prompt },
          { type: 'input_audio', input_audio: { data: `data:audio/${format === 'wav' ? 'wav' : 'mpeg'};base64,${opts.audioBase64}`, format } },
        ],
      },
    ],
    ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {}),
  }
}

export async function callOmniAudio(opts: {
  prompt: string
  audioPath?: string
  audioBase64?: string
  format?: string
  apiKey: string
  model?: string
  baseUrl?: string
  workspaceId?: string
  jsonMode?: boolean
  signal?: AbortSignal
  fetchImpl?: FetchLike
  timeoutMs?: number
}): Promise<string> {
  const model = opts.model?.trim() || DASHSCOPE_DEFAULT_AUDIO_MODEL
  const b64 = opts.audioBase64 || (opts.audioPath ? fs.readFileSync(opts.audioPath).toString('base64') : '')
  if (!b64) throw new Error('音频理解缺少输入音频数据')
  const url = resolveOmniChatUrl({ baseUrl: opts.baseUrl, workspaceId: opts.workspaceId })
  const ctl = new AbortController()
  const parent = opts.signal
  const onAbort = () => ctl.abort()
  if (parent) {
    if (parent.aborted) ctl.abort()
    else parent.addEventListener('abort', onAbort, { once: true })
  }
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 180_000)
  try {
    const res = await (opts.fetchImpl ?? fetch)(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildOmniAudioBody({ model, prompt: opts.prompt, audioBase64: b64, format: opts.format, jsonMode: opts.jsonMode })),
      signal: ctl.signal,
    })
    const raw = await res.text()
    if (!res.ok) {
      let msg = raw.slice(0, 200)
      try { msg = String(JSON.parse(raw)?.error?.message || JSON.parse(raw)?.message || msg) } catch { /* keep raw */ }
      if (res.status === 401) throw new Error('语音理解鉴权失败（401）：百炼 API Key 无效或已停用')
      if (res.status === 403) throw new Error(`语音理解模型权限失败（403）：未开通 ${model} 或地域不匹配`)
      throw new Error(`语音理解接口返回 HTTP ${res.status}：${msg}`)
    }
    let j: any
    try { j = JSON.parse(raw) } catch { throw new Error('语音理解接口返回了非 JSON 数据') }
    const c = j?.choices?.[0]?.message?.content
    const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((x: any) => x?.text || '').join('') : ''
    if (!text.trim()) throw new Error('语音理解模型未返回有效文本')
    return text.trim()
  } catch (err) {
    if (parent?.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
    if ((err as Error)?.name === 'AbortError') throw new Error(`语音理解模型响应超时（${opts.timeoutMs ?? 180_000}ms）`)
    throw err
  } finally {
    clearTimeout(timer)
    parent?.removeEventListener('abort', onAbort)
  }
}
