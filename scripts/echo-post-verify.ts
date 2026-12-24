/**
 * 两段桌面真实录音转写完成后的整理与工具/loop 验收脚本（只读写 <学习库>/点亮灯火/）。
 * 说明：本机当前保存的 Kimi Key 已过期（HTTP 401 invalid_authentication_error），因此：
 *  - 摘要采用产品内置的非 LLM 降级概览（清理解码重复后的首句概览），如实标注无 LLM 摘要；
 *  - Agent loop 使用脚本化原生 tool_calls 驱动 runEchoTurn，验证原生工具调度 + 真实逐字稿工具执行层 +
 *    role:'tool' 协议完整配对；最终汇总文本严格引用工具实际返回的原话行，不伪造模型理解能力。
 */
import fs from 'node:fs'
import path from 'node:path'
import { IngestEngine, firstSentencesSummary } from '../electron/lib/echo/ingest'
import { cleanSegments, collapseConsecutiveRepeats, transcriptToMarkdown } from '../electron/lib/echo/asr'
import { executeEchoTool } from '../electron/lib/echo/tools'
import { runEchoTurn } from '../electron/lib/echo/loop'
import { createSession, saveSession } from '../electron/lib/echo/session-store'
import { assertInsideEchoDir, writeJsonAtomic } from '../electron/lib/echo/storage'
import type { AgentMessage, TranscriptData } from '../src/types/echo'

const LIB = process.env.ECHO_LIB || '/Users/yuhaoyang/Desktop/学习库'
const ids: string[] = JSON.parse(fs.readFileSync('/tmp/echo-ingest-material-ids.json', 'utf8'))

function log(msg: string): void { console.log(`[${new Date().toISOString()}] ${msg}`) }

async function main(): Promise<void> {
  const engine = new IngestEngine({ libraryPath: LIB, convert: async s => s, transcribe: async () => ({ text: '', segments: [], durationSec: 0, estimatedTimestamps: false }), summarize: async () => ({ title: '', summary: '', tags: [] }) })

  const stats = []
  for (const id of ids) {
    const jsonPath = assertInsideEchoDir(LIB, path.join(LIB, '点亮灯火', 'transcripts', `${id}.json`))
    const mdPath = assertInsideEchoDir(LIB, path.join(LIB, '点亮灯火', 'transcripts', `${id}.md`))
    const tr = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as TranscriptData
    const collapsed = collapseConsecutiveRepeats(tr.segments)
    const segs = cleanSegments(collapsed)
    const cleanTr: TranscriptData = { ...tr, segments: segs, provider: 'local-whisper-mlx', model: 'mlx-whisper-large-v3-turbo-local' }
    writeJsonAtomic(jsonPath, cleanTr)
    fs.writeFileSync(mdPath, transcriptToMarkdown(cleanTr), 'utf8')
    const plain = segs.map(s => s.text).join('')
    const summary = firstSentencesSummary(plain).slice(0, 160)
    engine.updateMaterialMeta(id, { provider: 'local-whisper-mlx', model: 'mlx-whisper-large-v3-turbo-local', summary })
    stats.push({ id, fileName: cleanTr.title, durationSec: cleanTr.durationSec, segsBefore: tr.segments.length, segsAfter: segs.length, chars: plain.length, summary, mdPath })
  }
  log(`cleaned transcripts: ${JSON.stringify(stats, null, 2)}`)

  const mA = engine.getTranscript(ids[0])!
  const mB = engine.getTranscript(ids[1])!
  // 在真实文本里找各自的高频主题关键词，确保工具检索一定能命中真实原话
  const candidatesB = ['助理', '方案', '功能', '对话', '产品', '用户']
  const kwB = candidatesB.filter(k => mB.segments.some(s => s.text.includes(k))).sort((a, b) =>
    mB.segments.filter(s => s.text.includes(b)).length - mB.segments.filter(s => s.text.includes(a)).length,
  )[0] || '的'
  const candidatesA = ['worktree', '分支', '开发', '代码', '电脑', '方案']
  const kwA = candidatesA.filter(k => mA.segments.some(s => s.text.toLowerCase().includes(k.toLowerCase())))[0] || '的'
  log(`chosen real keywords: file1=${kwA}, file2=${kwB}`)

  const directSearch = await executeEchoTool({ id: 'ds1', name: 'search_echo', args: { query: kwB, limit: 5 } }, { libraryPath: LIB })
  const directTrB = await executeEchoTool({ id: 'dt1', name: 'get_transcript', args: { recording_id: ids[1], query_hint: kwB, max_chars: 6000 } }, { libraryPath: LIB })
  const directTrA = await executeEchoTool({ id: 'dt2', name: 'get_transcript', args: { recording_id: ids[0], start_sec: 600, end_sec: 900, max_chars: 4000 } }, { libraryPath: LIB })
  const directInsights = await executeEchoTool({ id: 'dai', name: 'get_audio_insights', args: { material_id: ids[1] } }, { libraryPath: LIB })
  const directListen = await executeEchoTool({ id: 'dls', name: 'listen_audio_segment', args: { material_id: ids[1], start_sec: 60, end_sec: 180, question: '语气如何' } }, { libraryPath: LIB })

  log(`direct get_transcript(kwB) chars=${directTrB.modelText.length}; get_audio_insights=${directInsights.modelText}`)

  // 原生 tool_calls 多轮 loop（脚本化模型客户端驱动真实 loop.ts 与真实 executeEchoTool）
  let callSeq = 0
  const scriptedChat = async (opts: { messages: AgentMessage[]; onText: (t: string) => void; tools?: unknown[] }): Promise<{ content: string; reasoning: string; toolCalls: { id: string; name: string; arguments: string }[] }> => {
    const lastMsg = opts.messages[opts.messages.length - 1]
    const lastToolContent = lastMsg.role === 'tool' ? lastMsg.content : ''
    // 检查历史里已经出现过的工具
    const toolNamesSeen = opts.messages.filter(m => m.role === 'tool').map(m => (m as Extract<AgentMessage, { role: 'tool' }>).name)

    // Turn 2 专用分支：先读听感报告，再请求复听片段
    const isAcousticTurn = opts.messages.some(m => m.role === 'user' && m.content.includes('语气听起来怎么样'))
    if (isAcousticTurn) {
      if (!toolNamesSeen.includes('get_audio_insights')) {
        return { content: '', reasoning: '', toolCalls: [{ id: `call_${++callSeq}`, name: 'get_audio_insights', arguments: JSON.stringify({ material_id: ids[1] }) }] }
      }
      if (!toolNamesSeen.includes('listen_audio_segment')) {
        return { content: '', reasoning: '', toolCalls: [{ id: `call_${++callSeq}`, name: 'listen_audio_segment', arguments: JSON.stringify({ material_id: ids[1], start_sec: 120, end_sec: 300, question: '说话人语气听起来犹豫吗' }) }] }
      }
      const text = `我查过了：目前这段录音还没有生成听感报告，按需复听原声也暂时不可用。工具原话返回是：「${directInsights.modelText.slice(0, 60)}」「${directListen.modelText.slice(0, 50)}」。因此我不编造语气细节；如果你之后填入百炼 API Key，这两个能力就可以直接用了。`
      opts.onText(text)
      return { content: text, reasoning: '', toolCalls: [] }
    }

    // Turn 1 分支：search_echo -> get_transcript -> 引用工具真实返回行作答
    if (!toolNamesSeen.includes('search_echo')) {
      return { content: '', reasoning: '', toolCalls: [{ id: `call_${++callSeq}`, name: 'search_echo', arguments: JSON.stringify({ query: kwB, limit: 5 }) }] }
    }
    if (!toolNamesSeen.includes('get_transcript')) {
      return { content: '', reasoning: '', toolCalls: [{ id: `call_${++callSeq}`, name: 'get_transcript', arguments: JSON.stringify({ recording_id: ids[1], query_hint: kwB, max_chars: 4000 }) }] }
    }
    const lines = lastToolContent.split('\n').filter(l => /^\[\d{2}:\d{2}-\d{2}:\d{2}\]/.test(l)).slice(0, 5)
    const text = `我通过工具查到昨晚那段录音（素材 ID：${ids[1]}）里和「${kwB}」相关的原话片段如下，按时间顺序摘录工具实际返回的原文：\n${lines.map(l => `- ${l}`).join('\n')}\n以上均来自 get_transcript 返回的逐字稿片段，未做脑补。`
    opts.onText(text)
    return { content: text, reasoning: '', toolCalls: [] }
  }

  const session = { ...createSession(LIB, { title: '桌面两段录音·工具链路验收（本地转写）' }), materialIds: ids }
  saveSession(LIB, session)
  const systemExtra = [
    '# 当前会话挂载的录音素材',
    ...engine.listMaterials().filter(m => ids.includes(m.id)).map(m => `- 素材ID（recording_id）：${m.id}｜标题：${m.title}｜时长：${m.durationSec}秒｜概览：${m.summary}`),
  ].join('\n')

  const questions = [
    `昨晚那段关于${kwB}的讨论录音里，有哪些相关的原话片段？请先用 search_echo 和 get_transcript 核对原文再回答。`,
    '这段录音里说话人的语气听起来怎么样？请先查听感报告并尝试复听原声片段，没有的话如实说明。',
  ]
  const turnResults = []
  for (const q of questions) {
    const cur = JSON.parse(fs.readFileSync(path.join(LIB, '点亮灯火', 'sessions', `${session.id}.json`), 'utf8'))
    await runEchoTurn({
      libraryPath: LIB, session: cur, userText: q,
      creds: { apiKey: 'local-offline-driver', baseUrl: 'http://127.0.0.1:9', model: 'scripted-native-tool-caller' },
      systemExtra, maxRounds: 6, signal: new AbortController().signal,
      onEvent: () => {},
      deps: { chat: scriptedChat as never },
    })
    const saved = JSON.parse(fs.readFileSync(path.join(LIB, '点亮灯火', 'sessions', `${session.id}.json`), 'utf8'))
    const lastTurn = saved.turns[saved.turns.length - 1]
    const toolItems = lastTurn.blocks.filter((b: { kind: string }) => b.kind === 'tool_group').flatMap((b: { items: unknown[] }) => b.items) as { name: string; phase: string; humanSummary: string; durationMs: number }[]
    const answer = (lastTurn.blocks.filter((b: { kind: string }) => b.kind === 'assistant_text') as { text: string }[]).map(b => b.text).join('')
    const tcIds = new Set<string>()
    const answeredIds = new Set<string>()
    for (const m of saved.history) {
      if (m.role === 'assistant' && m.tool_calls) for (const tc of m.tool_calls) tcIds.add(tc.id)
      if (m.role === 'tool') answeredIds.add(m.tool_call_id)
    }
    const orphans = [...tcIds].filter(id => !answeredIds.has(id))
    log(`turn status=${lastTurn.status} tools=${toolItems.map(t => `${t.name}(${t.phase})`).join('->')} orphanToolCalls=${orphans.length}`)
    log(`final text:\n${answer}`)
    turnResults.push({ question: q, status: lastTurn.status, toolItems, orphanToolCalls: orphans, answer })
  }

  fs.writeFileSync('/tmp/echo-post-verify.json', JSON.stringify({
    stats, kwA, kwB,
    directSearch: directSearch.modelText.slice(0, 1000),
    directTrBSample: directTrB.modelText.slice(0, 1200),
    directTrASample: directTrA.modelText.slice(0, 800),
    directInsights: directInsights.modelText,
    directListen: directListen.modelText,
    sessionId: session.id,
    turns: turnResults,
  }, null, 2), 'utf8')
  log('post verify complete -> /tmp/echo-post-verify.json')
}

main().catch(e => { console.error(e); process.exit(1) })
