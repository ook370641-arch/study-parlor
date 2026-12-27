import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import http from 'node:http'
import type { ServerResponse } from 'node:http'
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createMockServer, type MockServer } from './mock-server'

/** 每个 spec 文件一个独立临时 HOME，确保 ASR Key / 搜索 Key 绝不读写真实 ~/.studyparlor。 */
export function makeTempHome() {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-e2e-echo-home-'))
  return {
    homeDir,
    env: { USERPROFILE: homeDir, HOME: homeDir, TAVILY_API_KEY: '' } as Record<string, string>,
    cleanup: () => {
      try { fs.rmSync(homeDir, { recursive: true, force: true }) } catch { /* 进程句柄释放延迟时留给系统清理 */ }
    },
  }
}

export function makeWavBuffer(durationSec = 1.5, freq = 440): Buffer {
  const sampleRate = 16000
  const samples = Math.floor(durationSec * sampleRate)
  const dataSize = samples * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples; i++) {
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 12000), 44 + i * 2)
  }
  return buf
}

export async function sseStream(res: ServerResponse, payloads: Record<string, unknown>[], opts: { initialDelayMs?: number; chunkDelayMs?: number } = {}) {
  let closed = false
  res.on('close', () => { closed = true })
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  if (opts.initialDelayMs) await new Promise(r => setTimeout(r, opts.initialDelayMs))
  for (const p of payloads) {
    if (closed || res.destroyed) return
    res.write(`data: ${JSON.stringify(p)}\n\n`)
    if (opts.chunkDelayMs) await new Promise(r => setTimeout(r, opts.chunkDelayMs))
  }
  if (closed || res.destroyed) return
  res.write('data: [DONE]\n\n')
  res.end()
}

export function textPayloads(text: string, parts = 2): Record<string, unknown>[] {
  const size = Math.max(1, Math.ceil(text.length / parts))
  const out: Record<string, unknown>[] = []
  for (let i = 0; i < text.length; i += size) {
    out.push({ choices: [{ delta: { content: text.slice(i, i + size) }, ...(i + size >= text.length ? { finish_reason: 'stop' } : {}) }] })
  }
  return out
}

export function toolPayloads(calls: { id: string; name: string; args: unknown; rawArgs?: string }[], preamble?: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  if (preamble) out.push({ choices: [{ delta: { content: preamble } }] })
  calls.forEach((c, idx) => {
    out.push({
      choices: [{
        delta: { tool_calls: [{ index: idx, id: c.id, type: 'function', function: { name: c.name, arguments: c.rawArgs ?? JSON.stringify(c.args ?? {}) } }] },
        finish_reason: 'tool_calls',
      }],
    })
  })
  return out
}

export type EchoMockCtx = {
  body: { stream?: boolean; model?: string; messages?: { role: string; content?: string | null; tool_call_id?: string }[]; tools?: { function: { name: string } }[]; reasoning_effort?: string; temperature?: number }
  systemText: string
  user: string
  tools: { name?: string; content: string }[]
  round: number
}

export type EchoMockReply =
  | { kind: 'text'; text: string; initialDelayMs?: number; chunkDelayMs?: number }
  | { kind: 'tools'; calls: { id: string; name: string; args?: unknown; rawArgs?: string }[]; preamble?: string }
  | { kind: 'http'; status: number; message?: string }

/** 通用 Echo LLM 本地 mock：自动处理非流式概览摘要与上下文压缩摘要，其余交给业务分支。 */
export async function startEchoLlmMock(
  handler: (ctx: EchoMockCtx) => Promise<EchoMockReply> | EchoMockReply,
  opts: { summary?: { title: string; summary: string; tags: string[] }; catalogModels?: Record<string, unknown>[] } = {},
): Promise<MockServer> {
  const summary = opts.summary ?? { title: '体验会概览（mock）', summary: '定了周日下午召开体验会，预算五万元。', tags: ['会议', '排期'] }
  return createMockServer([
    {
      method: 'GET',
      path: /\/models$/,
      handler: async (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        const defaultModels = [
          { id: 'k3.2-flash', type: 'model', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' } },
          { id: 'k3.1-pro', type: 'model', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' } },
          { id: 'kimi-for-coding-highspeed', type: 'model', reasoning: { type: 'only' } },
          ...['mock-echo-model', 'model-alpha', 'model-beta'].map(id => ({ id, object: 'model', type: 'model' })),
        ]
        res.end(JSON.stringify({ object: 'list', data: opts.catalogModels ?? defaultModels }))
      },
    },
    {
      method: 'POST',
      path: /\/chat\/completions$/,
      handler: async (_req, res, rawBody) => {
        const body = JSON.parse(rawBody || '{}') as EchoMockCtx['body']
        if (body.stream === false) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(summary) } }] }))
          return
        }
        const msgs = body.messages ?? []
        const systemText = String(msgs[0]?.content ?? '')
        if (systemText.includes('会话上下文压缩器')) {
          await sseStream(res, textPayloads('压缩摘要：保留关键标识与排期结论。'), { chunkDelayMs: 5 })
          return
        }
        let lastUserIdx = -1
        for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user') { lastUserIdx = i; break }
        const user = String(msgs[lastUserIdx]?.content ?? '')
        const tail = lastUserIdx >= 0 ? msgs.slice(lastUserIdx + 1) : msgs
        const tools = tail.filter(m => m.role === 'tool').map(m => ({ name: (m as { name?: string }).name, content: String(m.content ?? '') }))
        const reply = await handler({ body, systemText, user, tools, round: tools.length })
        if (reply.kind === 'http') {
          res.writeHead(reply.status, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: { message: reply.message || `mock http ${reply.status}` } }))
          return
        }
        if (reply.kind === 'tools') {
          await sseStream(res, toolPayloads(reply.calls, reply.preamble), { chunkDelayMs: 8 })
          return
        }
        await sseStream(res, textPayloads(reply.text, 3), { initialDelayMs: reply.initialDelayMs ?? 15, chunkDelayMs: reply.chunkDelayMs ?? 8 })
      },
    },
  ])
}

export function chatRequestsOf(mock: MockServer) {
  return mock.requests.filter(r => r.path.endsWith('/chat/completions')).map(r => JSON.parse(r.body) as NonNullable<EchoMockCtx['body']>)
}

/** 进入 Echo 并绑定本地 mock LLM 为全局激活模型（不触发任何真实外网请求）。 */
export async function enterEchoWithMock(window: Page, mockUrl: string, opts: { model?: string } = {}) {
  const model = opts.model ?? 'mock-echo-model'
  await window.evaluate(async ({ baseUrl, model }) => {
    const api = (window as any).api
    const res = await api.llmConfigSave(null, { apiKey: 'mock-e2e-key', baseUrl, model, models: [model, 'k3.1-pro', 'k3.2-flash'] })
    if (res?.ok && res.id) await api.llmConfigSetActive(res.id)
    // 把测试配置目录里从 .env 迁移来的预置模型配置也全部改指到本地 mock：
    // 防止模型列表里的同名模型属于预置外部配置，导致测试误点 .first() 时把请求打到真实外网。
    const list = await api.llmConfigList()
    for (const c of list.configs) {
      if (String(c.baseUrl || '').replace(/\/+$/, '') === baseUrl) continue
      await api.llmConfigSave(c.id, { apiKey: 'mock-e2e-key', baseUrl, model: c.model || model })
    }
  }, { baseUrl: `${mockUrl}/v1`, model })

  await window.waitForLoadState('domcontentloaded')
  const nameInput = window.locator('[data-testid="cover-name-input"]')
  const lightBtn = window.locator('[data-testid="cover-light-button"]')
  await nameInput.or(lightBtn).first().waitFor({ state: 'visible', timeout: 30000 })
  if (await nameInput.isVisible().catch(() => false)) {
    await nameInput.fill('灯火E2E用户')
    await window.locator('[data-testid="cover-enter-button"]').click()
    await expect(window.getByTestId('briefing-page')).toBeVisible({ timeout: 20000 })
    await window.reload()
    await window.waitForLoadState('domcontentloaded')
  }
  await lightBtn.waitFor({ state: 'visible', timeout: 15000 })
  await lightBtn.click()
  await expect(window.getByTestId('echo-page')).toBeVisible({ timeout: 15000 })
  await expect(window.getByTestId('echo-team-composer-input')).toBeVisible({ timeout: 15000 })
}

/** 不修改模型配置，仅完成首次引导并进入点亮灯火对话页（配合 ECHO_CODEX_COMMAND 假 harness）。 */
export async function enterEcho(window: Page) {
  await window.waitForLoadState('domcontentloaded')
  const nameInput = window.locator('[data-testid="cover-name-input"]')
  const lightBtn = window.locator('[data-testid="cover-light-button"]')
  await nameInput.or(lightBtn).first().waitFor({ state: 'visible', timeout: 30000 })
  if (await nameInput.isVisible().catch(() => false)) {
    await nameInput.fill('灯火E2E用户')
    await window.locator('[data-testid="cover-enter-button"]').click()
    await expect(window.getByTestId('briefing-page')).toBeVisible({ timeout: 20000 })
    await window.reload()
    await window.waitForLoadState('domcontentloaded')
  }
  await lightBtn.waitFor({ state: 'visible', timeout: 15000 })
  await lightBtn.click()
  await expect(window.getByTestId('echo-page')).toBeVisible({ timeout: 15000 })
  await expect(window.getByTestId('echo-team-composer-input')).toBeVisible({ timeout: 15000 })
}

export async function sendChat(window: Page, text: string) {
  const input = window.getByTestId('echo-team-composer-input')
  await input.fill(text)
  await input.press('Enter')
}

export type MockAsrState = {
  mode: 'ok' | 'fail500' | 'fail401' | 'slow'
  failCountdown: number
  delayMs: number
  replyText: string
  calls: { auth: string; bytes: number; hasModel: boolean; filename: string }[]
  activeCount: number
  activePeak: number
  abortedCount: number
}

export function createMockAsrState(): MockAsrState {
  return { mode: 'ok', failCountdown: 0, delayMs: 0, replyText: '我们决定周日下午召开体验会。预算定为五万元。', calls: [], activeCount: 0, activePeak: 0, abortedCount: 0 }
}

export async function startMockAsrServer(state: MockAsrState): Promise<{ url: string; close: () => Promise<void> }> {
  let origin = ''
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', origin || 'http://127.0.0.1')
    const sendJson = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/uploads') {
      if (state.mode === 'fail401') { sendJson(401, { code: 'InvalidApiKey', message: 'invalid api key' }); return }
      sendJson(200, { data: { policy: 'p', signature: 's', oss_access_key_id: 'ak', upload_host: origin, upload_dir: 'mock-upload', 'x-oss-object-acl': 'private', 'x-oss-forbid-overwrite': 'false' } })
      return
    }
    if (req.method === 'POST' && url.pathname.startsWith('/mock-upload/')) {
      const chunks: Buffer[] = []
      req.on('data', c => chunks.push(Buffer.from(c)))
      await new Promise<void>(resolve => req.on('end', resolve))
      res.writeHead(200)
      res.end('')
      return
    }
    if (req.method !== 'POST' || url.pathname !== '/api/v1/services/audio/asr/transcription') {
      if (req.method === 'GET' && url.pathname.startsWith('/api/v1/tasks/')) {
        sendJson(200, { output: { task_status: 'SUCCEEDED', results: [{ transcription_url: `${origin}/mock-transcript.json`, subtask_status: 'SUCCEEDED' }] } })
        return
      }
      if (req.method === 'GET' && url.pathname === '/mock-transcript.json') {
        sendJson(200, { transcripts: [{ sentences: state.replyText.split('。').map(s => s.trim()).filter(Boolean).map((s, i) => ({ begin_time: i * 3000, end_time: i * 3000 + 2500, text: `${s}。` })) }] })
        return
      }
      sendJson(404, {})
      return
    }
    const chunks: Buffer[] = []
    req.on('data', c => chunks.push(Buffer.from(c)))
    await new Promise<void>(resolve => req.on('end', resolve))
    const raw = Buffer.concat(chunks)
    let parsed: any = {}
    try { parsed = JSON.parse(raw.toString('utf8')) } catch { /* keep {} */ }
    state.calls.push({
      auth: String(req.headers.authorization ?? ''),
      bytes: raw.length,
      hasModel: Boolean(parsed?.model),
      filename: String(parsed?.input?.file_urls?.[0] || ''),
    })
    state.activeCount++
    state.activePeak = Math.max(state.activePeak, state.activeCount)
    let finished = false
    let clientAborted = false
    const done = () => {
      if (finished) return
      finished = true
      state.activeCount--
    }
    res.on('close', () => {
      if (!res.writableEnded) clientAborted = true
      done()
    })

    if (state.mode === 'fail401') {
      sendJson(401, { code: 'InvalidApiKey', message: 'invalid api key' })
      return
    }
    if (state.failCountdown > 0) {
      state.failCountdown--
      sendJson(500, { code: 'MockOverload', message: 'mock asr overload' })
      return
    }
    const delay = state.mode === 'slow' ? 8000 : state.delayMs
    if (delay > 0 && !clientAborted) {
      await new Promise<void>(resolve => {
        const t = setTimeout(() => { resolve() }, delay)
        res.on('close', () => { clearTimeout(t); state.abortedCount++; resolve() })
      })
    }
    if (clientAborted || res.writableEnded) { done(); return }
    done()
    sendJson(200, { output: { task_id: `mock-${Date.now()}`, task_status: 'PENDING' } })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  origin = `http://127.0.0.1:${port}`
  return {
    url: `${origin}/api/v1`,
    close: () => new Promise<void>(resolve => { server.closeAllConnections?.(); server.close(() => resolve()) }),
  }
}

export async function configureMockAsr(window: Page, asrUrl: string) {
  return window.evaluate(async (baseUrl) => {
    const api = (window as any).api
    await api.echoAsrSettingsSave({ provider: 'dashscope', baseUrl, model: 'mock-asr-model', apiKey: 'e2e-mock-asr-key-123' })
    return api.echoAsrSettingsGet()
  }, asrUrl)
}

export async function waitMaterialStatus(window: Page, materialId: string, status: string, timeout = 45000) {
  await expect.poll(async () => {
    const list = await window.evaluate(async () => (window as any).api.echoListMaterials())
    return list.find((m: { id: string }) => m.id === materialId)?.status
  }, { timeout, intervals: [200, 300, 500, 1000] }).toBe(status)
}

export async function allMaterials(window: Page) {
  return window.evaluate(async () => (window as any).api.echoListMaterials())
}

/** 触发 Echo 根节点真实 DOM dragover/drop：验证投放浮层显隐与不崩溃。合成 File 无原生磁盘路径且 contextBridge 冻结，真实文件路径导入经 echoIngestPaths IPC 走真实引擎。 */
export async function dispatchDropOverlay(window: Page) {
  await window.evaluate(() => {
    const target = document.querySelector('[data-testid="echo-page"]')!
    const dt1 = new DataTransfer()
    dt1.items.add(new File([new Uint8Array([0, 1, 2])], 'probe-drop.wav'))
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt1 }))
  })
  await expect(window.getByTestId('echo-drop-overlay')).toBeVisible()
  await window.evaluate(() => {
    const target = document.querySelector('[data-testid="echo-page"]')!
    const dt2 = new DataTransfer()
    dt2.items.add(new File([new Uint8Array([0, 1, 2])], 'probe-drop.wav'))
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt2 }))
  })
  await expect(window.getByTestId('echo-drop-overlay')).toHaveCount(0)
}
