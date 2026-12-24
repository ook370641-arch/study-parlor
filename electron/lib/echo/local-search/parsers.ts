import fs from 'node:fs'
import path from 'node:path'
import { decompress } from 'fzstd'
import type { EchoLocalSearchSource, EchoLocalSearchPreviewMessage } from '@shared/echo'

export type ParsedLocalSession = {
  key: string
  source: EchoLocalSearchSource
  sessionId: string
  title: string
  cwd?: string
  filePath: string
  updatedAt?: string
  mtimeMs: number
  isSubagent?: boolean
  subagentLabel?: string
  parentSessionId?: string
  messages: EchoLocalSearchPreviewMessage[]
}

const CAP_MSG_CHARS = 16_000

function str(v: unknown): string { return typeof v === 'string' ? v : '' }

function blocksText(content: unknown, allowedTypes?: string[]): string {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  const out: string[] = []
  for (const b of content) {
    if (typeof b === 'string') { out.push(b); continue }
    if (!b || typeof b !== 'object') continue
    const o = b as Record<string, unknown>
    const type = str(o.type)
    if (allowedTypes && !allowedTypes.includes(type)) continue
    if (type === 'tool_result' || type === 'tool_use') continue
    if (typeof o.text === 'string') out.push(o.text)
  }
  return out.join('\n').trim()
}

export function isCodexNoiseUserText(text: string): boolean {
  const t = text.trimStart()
  return t.startsWith('<environment_context') ||
    t.startsWith('<user_instructions>') ||
    t.startsWith('# AGENTS.md instructions') ||
    t.startsWith('<permissions') ||
    t.startsWith('<app-context>') ||
    t.startsWith('Current runtime context.')
}

function pushMsg(list: EchoLocalSearchPreviewMessage[], role: EchoLocalSearchPreviewMessage['role'], text: string, ts?: string, cap = CAP_MSG_CHARS) {
  const clean = text.trim()
  if (!clean) return
  list.push({ role, text: clean.length > cap ? clean.slice(0, cap) : clean, ...(ts ? { ts } : {}) })
}

export function parseCodexJsonl(text: string, filePath: string, mtimeMs: number): ParsedLocalSession {
  const lines = text.split(/\r?\n/)
  let sessionId = path.basename(filePath).replace(/^rollout-/, '').replace(/\.jsonl$/, '')
  let cwd: string | undefined
  let isSubagent = false
  let subagentLabel: string | undefined
  let parentSessionId: string | undefined
  let title = ''
  let updatedAt = new Date(mtimeMs).toISOString()
  const messages: EchoLocalSearchPreviewMessage[] = []

  for (const line of lines) {
    if (!line || line[0] !== '{') continue
    let j: any
    try { j = JSON.parse(line) } catch { continue }
    const ts = str(j.timestamp)
    if (j.type === 'session_meta' && j.payload && typeof j.payload === 'object') {
      const p = j.payload
      sessionId = str(p.id) || sessionId
      cwd = str(p.cwd) || cwd
      if (str(p.thread_name) || str(p.title)) title = str(p.thread_name) || str(p.title)
      const src = p.source
      if (src && typeof src === 'object') {
        if ('subagent' in src) {
          isSubagent = true
          const sub = (src as any).subagent
          if (sub && typeof sub === 'object') {
            if (sub.thread_spawn) {
              const tsObj = sub.thread_spawn
              parentSessionId = str(tsObj.parent_thread_id) || undefined
              subagentLabel = str(tsObj.agent_nickname) || str(tsObj.agent_role) || 'thread_spawn'
            } else if (sub.other) subagentLabel = String(sub.other)
            else subagentLabel = Object.keys(sub)[0] || 'subagent'
          } else subagentLabel = String(sub || 'subagent')
        } else if ('internal' in src) isSubagent = true
      } else if (typeof src === 'string' && src.startsWith('internal_')) isSubagent = true
      if (ts) updatedAt = ts
      continue
    }
    if (j.type === 'thread_name' && typeof j.payload?.thread_name === 'string') {
      title = j.payload.thread_name.trim()
      continue
    }
    if (j.type === 'response_item' && j.payload?.type === 'message') {
      const p = j.payload
      const role = p.role === 'user' ? 'user' : p.role === 'assistant' ? 'assistant' : null
      if (!role) continue
      const txt = blocksText(p.content, ['input_text', 'output_text', 'text'])
      if (role === 'user' && isCodexNoiseUserText(txt)) continue
      pushMsg(messages, role, txt, ts || undefined)
      if (role === 'user' && !title) title = txt.replace(/\s+/g, ' ').slice(0, 60)
    }
  }

  if (!messages.length) {
    // 兼容只写 event_msg 的导出格式
    for (const line of lines) {
      if (!line) continue
      try {
        const j = JSON.parse(line)
        if (j.type === 'event_msg' && j.payload?.type === 'user_message') {
          const t = str(j.payload.message)
          if (!isCodexNoiseUserText(t)) pushMsg(messages, 'user', t, str(j.timestamp) || undefined)
        }
      } catch { /* skip */ }
    }
  }

  return {
    key: `codex:${filePath}`, source: 'codex', sessionId,
    title: title || path.basename(filePath), ...(cwd ? { cwd } : {}), filePath,
    updatedAt, mtimeMs, ...(isSubagent ? { isSubagent: true, subagentLabel: subagentLabel || 'subagent' } : {}),
    ...(parentSessionId ? { parentSessionId } : {}), messages,
  }
}

export function parseClaudeJsonl(text: string, filePath: string, mtimeMs: number): ParsedLocalSession {
  const lines = text.split(/\r?\n/)
  let sessionId = path.basename(filePath, '.jsonl')
  let cwd: string | undefined
  let title = ''
  let isSubagent = filePath.split(/[\\/]/).includes('subagents')
  const messages: EchoLocalSearchPreviewMessage[] = []
  let lastTs = new Date(mtimeMs).toISOString()

  for (const line of lines) {
    if (!line || line[0] !== '{') continue
    let j: any
    try { j = JSON.parse(line) } catch { continue }
    if (j.isSidechain === true) isSubagent = true
    if (j.sessionId) sessionId = str(j.sessionId) || sessionId
    if (j.cwd) cwd = str(j.cwd)
    if (j.timestamp) lastTs = str(j.timestamp)
    if ((j.type === 'custom-title' || j.type === 'ai-title') && j.customTitle) title = str(j.customTitle)
    if (j.type === 'summary' && str(j.summary) && !title) title = str(j.summary)
    if (j.type !== 'user' && j.type !== 'assistant') continue
    if (j.isMeta === true) continue
    const content = j.message?.content
    if (Array.isArray(content) && content.some((b: any) => b?.type === 'tool_result')) continue
    const txt = blocksText(content, ['text'])
    const trimmed = txt.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('<command-name>') || trimmed.startsWith('<local-command-stdout>') || trimmed === 'No response requested.' || trimmed.startsWith('<bash-')) continue
    pushMsg(messages, j.type, trimmed, str(j.timestamp) || undefined)
    if (j.type === 'user' && !title) title = trimmed.replace(/\s+/g, ' ').slice(0, 60)
  }

  return {
    key: `claude:${filePath}`, source: 'claude', sessionId, title: title || sessionId,
    ...(cwd ? { cwd } : {}), filePath, updatedAt: lastTs, mtimeMs,
    ...(isSubagent ? { isSubagent: true, subagentLabel: '子代理' } : {}), messages,
  }
}

export function parseDshSessionText(text: string, filePath: string, mtimeMs: number): ParsedLocalSession | null {
  const lines = text.split(/\r?\n/)
  let sessionId = path.basename(path.dirname(filePath))
  let cwd: string | undefined
  let title = ''
  let fallbackTitle = ''
  let isSubagent = false
  let versionOk = true
  let headerSeen = false
  const messages: EchoLocalSearchPreviewMessage[] = []
  let lastTs = new Date(mtimeMs).toISOString()

  for (const line of lines) {
    if (!line || line[0] !== '{') continue
    let j: any
    try { j = JSON.parse(line) } catch { continue }
    const time = typeof j.time === 'number' ? new Date(j.time).toISOString() : ''
    if (j.type === 'session') {
      headerSeen = true
      const ver = Number(j.version)
      if (!Number.isFinite(ver) || ver > 4) { versionOk = false; break }
      sessionId = str(j.id) || sessionId
      cwd = str(j.cwd) || cwd
      if (time) lastTs = time
      if (j.subagent === true || j.origin === 'subagent' || (typeof j.delegationDepth === 'number' && j.delegationDepth > 0)) {
        isSubagent = true
      }
      continue
    }
    if (!headerSeen) continue
    if (time) lastTs = time
    if (j.type === 'session/title') {
      const t = str(j.data?.title).trim()
      if (t) {
        if (j.data?.source?.kind === 'fallback') fallbackTitle = fallbackTitle || t
        else title = title || t
      }
      continue
    }
    if (j.type === 'user/message') {
      const d = j.data || {}
      const kind = d.source?.kind
      if (kind !== null && kind !== undefined && kind !== 'user') continue
      const txt = blocksText(d.content, ['text', 'output_text', 'input_text'])
      if (txt.startsWith('Current runtime context.')) continue
      pushMsg(messages, 'user', txt, time || undefined)
      if (!fallbackTitle && txt) fallbackTitle = txt.replace(/\s+/g, ' ').slice(0, 60)
    } else if (j.type === 'assistant/message') {
      const msg = j.data?.message || {}
      const txt = blocksText(msg.content, ['text', 'output_text'])
      pushMsg(messages, 'assistant', txt, time || undefined)
    }
  }
  if (!versionOk) return null
  const finalTitle = title || fallbackTitle || sessionId
  return {
    key: `dsh:${filePath}`, source: 'dsh', sessionId, title: finalTitle,
    ...(cwd ? { cwd } : {}), filePath, updatedAt: lastTs, mtimeMs,
    ...(isSubagent ? { isSubagent: true, subagentLabel: '子代理' } : {}), messages,
  }
}

export function parsePiJsonl(text: string, filePath: string, mtimeMs: number): ParsedLocalSession {
  const lines = text.split(/\r?\n/)
  let sessionId = path.basename(filePath, '.jsonl')
  let cwd: string | undefined
  let title = ''
  const messages: EchoLocalSearchPreviewMessage[] = []
  let lastTs = new Date(mtimeMs).toISOString()
  let ompDetected = false

  for (const line of lines) {
    if (!line || line[0] !== '{') continue
    let j: any
    try { j = JSON.parse(line) } catch { continue }
    if ((j.type === 'title' && j.v === 1) || (j.runtime && typeof j.runtime === 'object') || (j.type === 'model_change' && j.modelId === undefined && typeof j.model === 'string')) ompDetected = true
    if (j.timestamp) lastTs = str(j.timestamp)
    if (j.type === 'session') { sessionId = str(j.id) || sessionId; cwd = str(j.cwd) || cwd }
    else if (j.type === 'session_info' && str(j.name).trim()) title = str(j.name).trim()
    else if (j.type === 'message') {
      const m = j.message || {}
      if (m.role !== 'user' && m.role !== 'assistant') continue
      const txt = blocksText(m.content, ['text', 'input_text', 'output_text'])
      pushMsg(messages, m.role, txt, str(j.timestamp) || undefined)
      if (m.role === 'user' && !title) title = txt.replace(/\s+/g, ' ').slice(0, 60)
    }
  }
  void ompDetected
  return {
    key: `pi:${filePath}`, source: 'pi', sessionId, title: title || sessionId,
    ...(cwd ? { cwd } : {}), filePath, updatedAt: lastTs, mtimeMs, messages,
  }
}

export function readDecompressedUtf8(filePath: string, maxBytes = 128 * 1024 * 1024): string {
  const buf = fs.readFileSync(filePath)
  if (filePath.endsWith('.zstd') || filePath.endsWith('.zst')) {
    const out = Buffer.from(decompress(buf))
    if (out.length > maxBytes) throw new Error('解压后的会话文件超过大小上限')
    return out.toString('utf8')
  }
  return buf.toString('utf8')
}

export function parseSessionFile(filePath: string, source: EchoLocalSearchSource): ParsedLocalSession | null {
  const st = fs.statSync(filePath)
  const text = readDecompressedUtf8(filePath)
  switch (source) {
    case 'codex': return parseCodexJsonl(text, filePath, st.mtimeMs)
    case 'claude': return parseClaudeJsonl(text, filePath, st.mtimeMs)
    case 'dsh': return parseDshSessionText(text, filePath, st.mtimeMs)
    case 'pi': return parsePiJsonl(text, filePath, st.mtimeMs)
  }
}

export function parseSessionFileForPreview(text: string, filePath: string, source: EchoLocalSearchSource): ParsedLocalSession | null {
  const st = fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : Date.now()
  switch (source) {
    case 'codex': return parseCodexJsonl(text, filePath, st)
    case 'claude': return parseClaudeJsonl(text, filePath, st)
    case 'dsh': return parseDshSessionText(text, filePath, st)
    case 'pi': return parsePiJsonl(text, filePath, st)
  }
}
