/**
 * 点亮灯火：无语音 API Key 时用本机 Whisper（OpenAI 兼容服务）跑真实录音全链路验证脚本。
 * 用法（在 worktree 根目录）：
 *   npx vite-node --config vitest.config.ts scripts/echo-run-local-audio-test.ts ingest
 *   npx vite-node --config vitest.config.ts scripts/echo-run-local-audio-test.ts agent
 * 只写 <学习库>/点亮灯火/ 目录。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import dotenv from 'dotenv'
import { IngestEngine } from '../electron/lib/echo/ingest'
import { convertAudioToMp3, defaultFindFfmpeg, transcribeWithProvider } from '../electron/lib/echo/asr'
import { executeEchoTool } from '../electron/lib/echo/tools'
import { runEchoTurn } from '../electron/lib/echo/loop'
import { createSession, saveSession } from '../electron/lib/echo/session-store'
import type { AgentMessage, EchoSession, EchoToolCall } from '../src/types/echo'
import type { LlmCreds } from '../electron/lib/echo/echo-llm'

const ENV_FILE = process.env.ENV_FILE || '/Users/yuhaoyang/Desktop/study-parlor/.env'
const envResult = dotenv.config({ path: ENV_FILE, override: false })
void envResult

const LIB = process.env.ECHO_LIB || process.env.STUDY_LIBRARY_PATH || '/Users/yuhaoyang/Desktop/学习库'
const ASR_BASE = process.env.LOCAL_ASR_BASE_URL || 'http://127.0.0.1:18765/v1'
const KIMI_KEY = process.env.KIMI_API_KEY || ''
const KIMI_BASE = (process.env.KIMI_BASE_URL || 'https://api.kimi.com/coding/v1').replace(/\/+$/, '')
const KIMI_MODEL = process.env.KIMI_MODEL || 'kimi-k2.6'
const SEGMENT_SEC = Number(process.env.CHUNK_SEC || 600)

const DEFAULT_FILES = [
  '/Users/yuhaoyang/Desktop/2026年12月23日 12点08分.m4a',
  '/Users/yuhaoyang/Desktop/2026年12月23日 21点11分.m4a',
]
const FILES = process.env.AUDIO_FILES ? process.env.AUDIO_FILES.split(',') : DEFAULT_FILES

function log(msg: string): void {
  console.log(`[${new Date().toISOString()}] ${msg}`)
}

async function runIngest(): Promise<void> {
  const ffmpeg = defaultFindFfmpeg()
  log(`ffmpeg resolved: ${ffmpeg}`)
  log(`target library: ${LIB}, ASR endpoint: ${ASR_BASE}`)
  const chunkDirs: string[] = []
  let lastProgress = ''
  const pollTimer = setInterval(() => {
    try {
      const cur = engine.listMaterials().map(m => `${m.title.slice(0, 14)}: ${m.status} ${m.progressText || ''}`).join(' | ')
      if (cur !== lastProgress) {
        lastProgress = cur
        log(`progress -> ${cur}`)
      }
    } catch { /* ignore */ }
  }, 5000)

  const engine = new IngestEngine({
    libraryPath: LIB,
    convert: (src, dst, signal) => convertAudioToMp3(src, dst, signal),
    sizeThresholdBytes: 8 * 1024 * 1024,
    summaryTimeoutMs: 45_000,
    audioLimits: () => ({ maxInputBytes: 2 * 1024 * 1024 * 1024, splitLongAudio: true, stepTimeoutMs: 30 * 60_000 }),
    splitAsr: async (mp3Path, signal) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-chunks-'))
      chunkDirs.push(dir)
      const pattern = path.join(dir, 'chunk-%03d.mp3')
      log(`splitting ${mp3Path} into ${SEGMENT_SEC}s mp3 chunks -> ${dir}`)
      const r = spawnSync(ffmpeg!, [
        '-hide_banner', '-y', '-i', mp3Path, '-f', 'segment', '-segment_time', String(SEGMENT_SEC),
        '-reset_timestamps', '1', '-c:a', 'libmp3lame', '-b:a', '64k', '-ac', '1', '-ar', '16000', pattern,
      ], { encoding: 'utf8' })
      if (signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
      if (r.status !== 0) throw new Error(`ffmpeg 切片失败：${(r.stderr || '').slice(-400)}`)
      const files = fs.readdirSync(dir).filter(f => f.endsWith('.mp3')).sort().map(f => ({ path: path.join(dir, f) }))
      log(`split produced ${files.length} chunks`)
      return files
    },
    transcribe: async (filePath, signal) => {
      const r = await transcribeWithProvider({
        filePath, baseUrl: ASR_BASE, model: 'mlx-whisper-large-v3-turbo-local', apiKey: 'local-no-key', signal,
      })
      return { ...r, provider: 'local-whisper-mlx' }
    },
    summarize: async (text) => {
      const res = await fetch(`${KIMI_BASE}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${KIMI_KEY}`, 'Content-Type': 'application/json', 'User-Agent': 'claude-code/0.1.0' },
        body: JSON.stringify({
          model: KIMI_MODEL,
          temperature: 0.2,
          messages: [
            { role: 'system', content: '你是简洁的录音概览助手。只输出一个 JSON 对象，不要任何其他文字或代码围栏。字段：title（不超过16字的标题）、summary（不超过80字的核心概览，突出人名、决定、书单或灵感）、tags（2到4个简短中文标签的数组）。' },
            { role: 'user', content: text },
          ],
        }),
      })
      if (!res.ok) throw new Error(`Kimi summary HTTP ${res.status}`)
      const data = await res.json() as { choices?: { message?: { content?: string } }[] }
      const raw = String(data.choices?.[0]?.message?.content || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
      const start = raw.indexOf('{')
      const end = raw.lastIndexOf('}')
      const obj = JSON.parse(raw.slice(start, end + 1)) as { title?: string; summary?: string; tags?: string[] }
      log(`Kimi summary produced title=${obj.title} tags=${JSON.stringify(obj.tags)}`)
      return { title: obj.title || '', summary: obj.summary || '', tags: obj.tags || [] }
    },
  })

  try {
    const created = engine.enqueuePaths(FILES, 'pick')
    log(`enqueued material ids: ${created.map(m => m.id).join(', ')}`)
    fs.writeFileSync('/tmp/echo-ingest-material-ids.json', JSON.stringify(created.map(m => m.id)))
    await engine.waitForIdle()
  } finally {
    clearInterval(pollTimer)
    for (const d of chunkDirs) fs.rmSync(d, { recursive: true, force: true })
  }

  const mats = engine.listMaterials()
  const summary = mats.filter(m => createdIds().includes(m.id)).map(m => {
    const tr = engine.getTranscript(m.id)
    return {
      id: m.id, fileName: m.fileName, status: m.status, title: m.title, summary: m.summary, tags: m.tags,
      durationSec: m.durationSec, errorMessage: m.errorMessage, provider: m.provider, model: m.model,
      segments: tr?.segments.length || 0, estimatedTimestamps: tr?.estimatedTimestamps,
      firstSeg: tr?.segments[0], lastSeg: tr?.segments[tr.segments.length - 1],
      transcriptMd: path.join(LIB, '点亮灯火', 'transcripts', `${m.id}.md`),
    }
  })
  fs.writeFileSync('/tmp/echo-ingest-result.json', JSON.stringify(summary, null, 2), 'utf8')
  log(`INGEST SUMMARY: ${JSON.stringify(summary, null, 2)}`)

  function createdIds(): string[] {
    return JSON.parse(fs.readFileSync('/tmp/echo-ingest-material-ids.json', 'utf8')) as string[]
  }
}

async function kimiChat(opts: {
  creds?: LlmCreds
  messages: AgentMessage[]
  tools?: { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }[]
  signal: AbortSignal
  onText: (t: string) => void
}): Promise<{ content: string; reasoning: string; toolCalls: EchoToolCall[] }> {
  // Kimi OpenAI 兼容消息格式：role:'tool' 的 tool_call_id 协议对齐，assistant tool_calls 序列化为 OpenAI wire 格式
  const wireMessages = opts.messages.map(m => {
    if (m.role === 'assistant') {
      return {
        role: 'assistant',
        content: m.content || null,
        ...(m.tool_calls?.length ? { tool_calls: m.tool_calls.map(tc => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.arguments } })) } : {}),
      }
    }
    return m
  })
  const res = await fetch(`${KIMI_BASE}/chat/completions`, {
    method: 'POST',
    signal: opts.signal,
    headers: { Authorization: `Bearer ${KIMI_KEY}`, 'Content-Type': 'application/json', 'User-Agent': 'claude-code/0.1.0' },
    body: JSON.stringify({
      model: KIMI_MODEL,
      messages: wireMessages,
      ...(opts.tools ? { tools: opts.tools, tool_choice: 'auto' } : {}),
      temperature: 0.2,
    }),
  })
  const raw = await res.text()
  if (!res.ok) throw new Error(`Kimi chat HTTP ${res.status}: ${raw.slice(0, 300)}`)
  const j = JSON.parse(raw) as { choices?: { message?: { content?: string | null; reasoning_content?: string; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] }
  const msg = j.choices?.[0]?.message || {}
  const content = msg.content || ''
  if (content) opts.onText(content)
  return {
    content,
    reasoning: msg.reasoning_content || '',
    toolCalls: (msg.tool_calls || []).map(tc => ({ id: tc.id, name: tc.function.name, arguments: tc.function.arguments })),
  }
}

async function runAgentTests(): Promise<void> {
  const mats = JSON.parse(fs.readFileSync(path.join(LIB, '点亮灯火', 'materials.json'), 'utf8')) as { id: string; title: string; summary: string; durationSec: number; provider: string; status: string }[]
  const readyMats = mats.filter(m => m.status === 'ready')
  log(`ready materials: ${readyMats.map(m => `${m.id} ${m.title} (${m.durationSec}s, ${m.provider})`).join(' | ')}`)
  const allIds = readyMats.map(m => m.id)

  // 1. 直接工具层验证（读真实落盘的 transcripts）
  const directSearch = await executeEchoTool({ id: 't-search', name: 'search_echo', args: { query: 'worktree 助理 分支', limit: 5 } }, { libraryPath: LIB })
  log(`direct search_echo: ${directSearch.modelText.slice(0, 500)}`)
  const segCheck = await executeEchoTool({ id: 't-tr', name: 'get_transcript', args: { recording_id: allIds[allIds.length - 1], start_sec: 0, end_sec: 180, max_chars: 3000 } }, { libraryPath: LIB })
  log(`direct get_transcript (0-180s) sample: ${segCheck.modelText.slice(0, 400)}`)
  const insightCheck = await executeEchoTool({ id: 't-ai', name: 'get_audio_insights', args: { material_id: allIds[0] } }, { libraryPath: LIB })
  log(`direct get_audio_insights (no key): ${insightCheck.modelText}`)

  // 2. 原生 tool_calls loop + Kimi 真机对话（两个提问：逐字事实核对 + 听感报告降级）
  const session: EchoSession = { ...createSession(LIB, { title: '桌面两段录音·本地转写链路验证' }), materialIds: allIds }
  saveSession(LIB, session)

  const systemExtra = [
    '# 当前会话挂载的录音素材',
    '用户可能围绕以下素材提问；回答具体原话与细节前请调用 get_transcript（recording_id 用下面给出的 ID）查询原文，不要只凭概览编造：',
    ...readyMats.map(m => `- 素材ID（recording_id）：${m.id}｜标题：${m.title}｜时长：${m.durationSec}秒｜概览：${m.summary || '（暂无概览）'}`),
    '本素材若已生成声学洞察（听感）报告，可调用 get_audio_insights 获取语气情绪等非文字信息；需要直接听原声时用 listen_audio_segment 切指定秒数片段。',
  ].join('\n')

  const questions = [
    '昨晚 21:11 那段讨论「助理」的录音里，大家具体在改什么、讨论助理时提到了哪些要点？请先用工具核对原文，引用至少 2 句带时间戳的原话回答。',
    '今天中午 12:08 那段录音里，开场几分钟大家在聊什么？另外他们的说话语气听起来如何——如果工具里没有现成听感报告，请如实告诉我听感分析暂时不可用，不要编造语气细节，但可以基于逐字稿文字告诉我字面内容。',
  ]
  const results = []
  for (const q of questions) {
    const curSession = session && (JSON.parse(fs.readFileSync(path.join(LIB, '点亮灯火', 'sessions', `${session.id}.json`), 'utf8')) as EchoSession)
    log(`asking Kimi via runEchoTurn: ${q}`)
    await runEchoTurn({
      libraryPath: LIB,
      session: curSession,
      userText: q,
      creds: { apiKey: KIMI_KEY, baseUrl: KIMI_BASE, model: KIMI_MODEL },
      systemExtra,
      maxRounds: 8,
      signal: new AbortController().signal,
      onEvent: e => {
        if (e.type === 'turn_done') log('turn_done')
        if (e.type === 'turn_error') log(`turn_error: ${e.error}`)
      },
      deps: { chat: kimiChat },
    })
    const saved = JSON.parse(fs.readFileSync(path.join(LIB, '点亮灯火', 'sessions', `${session.id}.json`), 'utf8')) as EchoSession
    const lastTurn = saved.turns[saved.turns.length - 1]
    const toolItems = lastTurn.blocks.filter(b => b.kind === 'tool_group').flatMap(b => (b as Extract<EchoSession['turns'][number]['blocks'][number], { kind: 'tool_group' }>).items)
      .map(it => ({ name: it.name, args: it.args, phase: it.phase, humanSummary: it.humanSummary, durationMs: it.durationMs }))
    const assistantText = lastTurn.blocks.filter(b => b.kind === 'assistant_text').map(b => (b as { kind: 'assistant_text'; text: string }).text).join('')
    // 校验 role:'tool' 与 tool_calls 配对完整性
    const tcIds = new Set<string>()
    const answeredIds = new Set<string>()
    for (const m of saved.history) {
      if (m.role === 'assistant' && m.tool_calls) for (const tc of m.tool_calls) tcIds.add(tc.id)
      if (m.role === 'tool') answeredIds.add(m.tool_call_id)
    }
    const orphans = [...tcIds].filter(id => !answeredIds.has(id))
    log(`turn status=${lastTurn.status} tools=${JSON.stringify(toolItems.map(t => t.name))} orphans=${orphans.length} answerChars=${assistantText.length}`)
    log(`Kimi answer preview:\n${assistantText}`)
    results.push({ question: q, status: lastTurn.status, toolItems, orphanToolCalls: orphans, answer: assistantText })
  }
  fs.writeFileSync('/tmp/echo-agent-test-result.json', JSON.stringify({
    directSearchSample: directSearch.modelText.slice(0, 800),
    directTranscriptSample: segCheck.modelText.slice(0, 800),
    directInsightNoKey: insightCheck.modelText,
    sessionId: session.id,
    turns: results,
  }, null, 2), 'utf8')
}

const stage = process.argv[2] || 'all'
if (stage === 'ingest' || stage === 'all') await runIngest()
if (stage === 'agent' || stage === 'all') await runAgentTests()
