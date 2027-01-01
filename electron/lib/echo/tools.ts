import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { EchoEventCard, EchoTodo, RecordingMaterial, TranscriptData } from '@shared/echo'
import { DASHSCOPE_DEFAULT_AUDIO_MODEL } from '../../../src/types/echo'
import { assertInsideEchoDir, getEchoDir, readEchoSettings, readJsonSafe, writeJsonAtomic } from './storage'
import { searchParlorContext, readParlorItems } from './context-search'
import { listBriefingChanges, getBriefingDiff } from '../briefing/change-journal'
import { getSkillContent } from './skills'
import { getSearchApiKey, getAsrApiKey } from '../credentials'
import { searchWeb } from '../search'
import { readAudioInsights, runListenOnMaterial } from './audio-service'
import { patchMaterialRecord, readRecordingTranscript } from './recording-store'
import { listAgents } from './team/agent-store'
import { addPendingOwnerFactCandidates } from './owner-facts'
import { normalizeQuoteText, parseMemoryCandidates, validateQuotesAgainstTranscript } from './transcript-quote'
import { parseEchoPlanArgs } from '../../../src/lib/echo-context'
import { TOPIC_STATUS_MD_LABELS, formatTopicRange, isEchoTopicStatus } from '../../../src/lib/echo-topic-labels'
import { listPeople, getSpeakerMap } from './people-store'
import { normalizeCardPeopleForDisplay } from '../../../src/lib/echo-person-rename-text'

export type ToolRunResult = { modelText: string; humanSummary: string; isError: boolean; structured?: unknown }
export type ToolExecContext = {
  libraryPath: string
  signal?: AbortSignal
  disabledDomains?: string[]
  disabledTools?: string[]
  notifyOrganizedChanged?: (payload: { cardId?: string; recordingId?: string }) => void
  notifyMaterialsChanged?: (material?: RecordingMaterial) => void
}

/**
 * Codex MCP 工具结果实测会在约 6KB 处「截头留尾砍中段」（rollout 出现 …N chars truncated…）。
 * 用 UTF-8 字节预算把单次 modelText 控制在该通道上限之内，并给出精确 nextStartSec 游标顺序续读，
 * 避免工具层以为未截断、模型却拿到中间被挖空的残缺稿。
 */
export const TRANSCRIPT_MCP_SAFE_BYTES = 5600

/** 转写时间戳格式：1 小时内 MM:SS，超过 1 小时 HH:MM:SS（避免 70:27 这种非标准显示）。 */
export const formatTranscriptClock = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec))
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const hh = String(Math.floor(s / 3600)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return s >= 3600 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`
}

const cap = (s: string, max = 12000) => s.length > max ? s.slice(0, max) + `\n\n[已截断，共 ${s.length} 字，请缩小参数范围重取]` : s

function safeId(id: string): boolean {
  return /^[a-zA-Z0-9-]{4,64}$/.test(id)
}

function readMaterials(lib: string) {
  return readJsonSafe<Record<string, unknown>[]>(path.join(getEchoDir(lib), 'materials.json'), [])
}

function findRecordingMaterial(lib: string, id: string): RecordingMaterial | undefined {
  return (readMaterials(lib) as unknown as RecordingMaterial[]).find(m => m.id === id)
}

function readTranscriptData(lib: string, id: string): TranscriptData | null {
  return readRecordingTranscript(lib, id)
}

const fmtSec = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

/** 事件卡同名 .md 展示副本纯函数模板（save_event_card 与 GUI/MCP 改名共用，模板结构与字段顺序保持不变）。 */
export function buildEventCardMarkdown(card: EchoEventCard): string {
  const category = card.category
  const quoteRefs = card.quoteRefs || []
  return [
    `# ${card.title}`, '',
    `- 类型：${category === 'event' ? '事件卡' : '灵感卡'}`, `- 创建时间：${card.createdAt}`, '',
    card.summary, '',
    ...(card.brief ? [`## 概要速览`, `- ${card.brief.oneLiner}`, ...card.brief.keyPoints.map(k => `- ${k}`), '', ''] : []),
    ...(card.todos ?? []).map(x => `- 待办：${x.text}${x.due ? `（截止：${x.due}）` : ''}`),
    ...(card.todos?.length ? [''] : []),
    ...(card.topics ?? []).flatMap(t => {
      const range = formatTopicRange(t.startSec, t.endSec)
      const status = isEchoTopicStatus(t.status) ? TOPIC_STATUS_MD_LABELS[t.status] : ''
      const meta = [
        range ? `时间段：${range}` : '',
        status ? `状态：${status}` : '',
        t.ownerName ? `负责人：@${t.ownerName}` : '',
        t.collaboratorNames?.length ? `协作：${t.collaboratorNames.map(n => `@${n}`).join('、')}` : '',
      ].filter(Boolean)
      return [
        `## ${t.title}`,
        ...(meta.length ? [meta.join('｜')] : []),
        ...(t.conclusions ?? []).map(x => `- 已定结论：${x}`),
        ...(t.pending ?? []).map(x => `- 待确认：${x}`),
        ...(t.todos ?? []).map(x => `- 待办：${x.text}${x.due ? `（截止：${x.due}）` : ''}${x.owner ? `（负责人：${x.owner}）` : ''}`),
        '',
      ]
    }),
    ...(quoteRefs.length ? [`## 原话引用`, ...quoteRefs.map(q => `> ${q.quote}`), ''] : []),
    ...(card.ignoredSummary ? [`## 忽略说明\n${card.ignoredSummary}`] : []),
  ].join('\n')
}

type EchoSearchMatch = {
  field: string
  snippet: string
  start_sec?: number
  end_sec?: number
  time?: string
  speaker?: string
  source?: string
}

type EchoSearchResultItem = {
  id: string
  type: '录音材料' | '事件卡' | '待办'
  title: string
  createdAt: string
  summary?: string
  recording_id?: string
  material_id?: string
  done?: boolean
  source_recording_id?: string
  matched_in: string[]
  matches?: EchoSearchMatch[]
  next_step?: string
  note?: string
}

const countKeywordHits = (kws: string[], texts: string[]) => {
  const hay = texts.join('\n').toLowerCase()
  return kws.reduce((n, k) => n + (hay.includes(k) ? 1 : 0), 0)
}

function snippetAround(text: string, kws: string[], max = 160): string {
  const lower = text.toLowerCase()
  let first = -1
  for (const k of kws) {
    const i = lower.indexOf(k)
    if (i >= 0 && (first < 0 || i < first)) first = i
  }
  const start = Math.max(0, (first < 0 ? 0 : first) - 50)
  const slice = text.slice(start, start + max)
  return `${start > 0 ? '…' : ''}${slice}${start + max < text.length ? '…' : ''}`
}

export async function executeEchoTool(
  call: { id: string; name: string; args: Record<string, unknown> },
  ctx: ToolExecContext,
): Promise<ToolRunResult> {
  const lib = ctx.libraryPath
  ensureDirSafe(lib)
  try {
    const args = call.args || {}
    const disabledTools = ctx.disabledTools ?? readEchoSettings(lib).disabledTools ?? []
    if (disabledTools.includes(call.name)) {
      return {
        modelText: `工具 ${call.name} 已被用户在配置页停用，已拒绝执行。请改用其他工具或直接回答。`,
        humanSummary: '工具已停用，已拦截执行',
        isError: true,
      }
    }
    switch (call.name) {
      case 'get_transcript': {
        const rid = String(args.recording_id ?? '')
        if (!safeId(rid)) return { modelText: `recording_id 格式无效：${rid}，请先用 search_echo 查询真实素材 ID。`, humanSummary: '素材 ID 无效', isError: true }
        const data = readRecordingTranscript(lib, rid)
        if (!data?.segments) return { modelText: `没有找到 ID 为 ${rid} 的转写文件，请先用 search_echo 确认素材 ID 和转写是否已完成。`, humanSummary: '未找到该录音转写', isError: true }
        let segs = data.segments
        const hint = String(args.query_hint ?? '').trim()
        if (hint) {
          const kws = hint.split(/[\s/、,，]+/).filter(Boolean).map(k => k.toLowerCase())
          const keep = new Set<number>()
          segs.forEach((s, i) => {
            const lower = s.text.toLowerCase()
            if (kws.some(k => lower.includes(k))) { for (let j = Math.max(0, i - 2); j <= Math.min(segs.length - 1, i + 2); j++) keep.add(j) }
          })
          segs = segs.filter((_, i) => keep.has(i))
        }
        if (typeof args.start_sec === 'number' && Number.isFinite(args.start_sec)) {
          const startSec = Number(args.start_sec)
          // 游标续读语义：传 nextStartSec 续读时排除 endSec <= cursor 的已返回句，保证顺序读完不重不漏
          segs = startSec > 0 ? segs.filter(s => s.endSec > startSec) : segs
        }
        if (typeof args.end_sec === 'number' && Number.isFinite(args.end_sec)) segs = segs.filter(s => s.startSec <= Number(args.end_sec))
        const fmt = formatTranscriptClock
        if (!segs.length) return { modelText: `录音《${data.title}》在该筛选条件下没有命中片段。`, humanSummary: '未命中相关片段', isError: false }
        const rawMax = args.max_chars === undefined || args.max_chars === null ? NaN : Number(args.max_chars)
        const charLimit = Number.isFinite(rawMax) && rawMax > 0 ? Math.floor(rawMax) : Infinity
        const totalMatched = segs.length
        const allText = segs.map(s => s.text).join('')
        const lines = segs.map(s => `[${fmt(s.startSec)}-${fmt(s.endSec)}] ${s.speaker ? `${s.speaker}：` : ''}${s.text}`)
        const header = `《${data.title}》命中片段（时间范围 ${fmt(segs[0].startSec)} 起，共 ${totalMatched} 句）：\n`
        // 预留尾注字节空间（360B），确保加上续读尾注后仍不超通道安全阈值
        const bodyByteBudget = Math.max(1200, TRANSCRIPT_MCP_SAFE_BYTES - Buffer.byteLength(header, 'utf8') - 360)
        const returnedSegs: typeof segs = []
        const returnedLines: string[] = []
        let usedChars = 0
        let usedBytes = 0
        for (let i = 0; i < lines.length; i++) {
          const nextChars = usedChars + lines[i].length + (returnedLines.length ? 1 : 0)
          const nextBytes = usedBytes + Buffer.byteLength(lines[i], 'utf8') + (returnedLines.length ? 1 : 0)
          // 至少返回 1 句保证前进；其余句须在字数与通道字节预算之内
          if (returnedLines.length > 0 && (nextChars > charLimit || nextBytes > bodyByteBudget)) break
          returnedSegs.push(segs[i])
          returnedLines.push(lines[i])
          usedChars = nextChars
          usedBytes = nextBytes
        }
        const lastEndSec = returnedSegs[returnedSegs.length - 1]?.endSec ?? 0
        const truncated = returnedSegs.length < totalMatched
        const nextStartSec = segs[returnedSegs.length]?.startSec ?? lastEndSec
        const body = returnedLines.join('\n')
        const tail = truncated
          ? `\n\n[通道安全分页（避免 MCP 底层截断挖空中段，非内容删减）：本次返回 ${returnedSegs.length}/${totalMatched} 句（最后一段 endSec=${lastEndSec}，${fmt(lastEndSec)}），原文总字数 ${allText.length} 字。请续读剩余部分：调用 get_transcript 传 start_sec=${nextStartSec}（next_start_sec=${nextStartSec}），依此顺序读完。]`
          : ''
        const modelText = `${header}${body}${tail}`
        return {
          modelText,
          humanSummary: `在录音里找到 ${totalMatched} 句相关原话${truncated ? `（本次返回 ${returnedSegs.length} 句）` : ''}`,
          isError: false,
          structured: {
            text: modelText,
            recordingId: rid,
            title: data.title,
            truncated,
            nextStartSec: truncated ? nextStartSec : undefined,
            coverage: {
              returnedCount: returnedSegs.length,
              totalCount: totalMatched,
              totalMatched,
              lastEndSec,
              nextStartSec,
              recordingDurationSec: typeof data.durationSec === 'number' ? data.durationSec : lastEndSec,
            },
          },
        }
      }
      case 'get_audio_insights': {
        const mid = String(args.material_id ?? args.recording_id ?? '').trim()
        if (!safeId(mid)) return { modelText: `material_id 格式无效：${mid}，请先用 search_echo 查询真实素材 ID。`, humanSummary: '素材 ID 无效', isError: true }
        const mat = findRecordingMaterial(lib, mid)
        const report = readAudioInsights(lib, mid)
        if (!report) {
          const st = mat?.audioInsightsStatus
          const hint = st === 'pending'
            ? `素材《${mat?.title || mid}》的声学洞察报告正在后台生成中，请稍后再读取；若用户急着了解某段细节，可先用 listen_audio_segment 直接复听目标秒数区间。`
            : st === 'failed'
              ? `素材《${mat?.title || mid}》的声学洞察报告生成失败${mat?.audioInsightsError ? `（原因：${mat.audioInsightsError}）` : ''}。如需听感细节，建议改用 listen_audio_segment 切 1–3 分钟片段复听。`
              : `素材《${mat?.title || mid}》尚未生成声学洞察报告。如需了解特定时间段的语气/情绪/声音细节，请直接调用 listen_audio_segment 切目标片段复听（更快更省，不要向用户编造听感）。`
          return { modelText: hint, humanSummary: st === 'pending' ? '声学报告生成中' : '尚无声学报告', isError: false }
        }
        const lines = [
          `录音《${mat?.title || report.recordingId}》声学洞察报告（模型 ${report.model}，生成于 ${report.generatedAt}）：`,
          `【整体听感】${report.overview}`,
          report.speakers?.length ? `【说话人声线特征】\n${report.speakers.map(s => `- ${s.label}：${s.traits}`).join('\n')}` : '',
          report.events?.length
            ? `【声音事件时间线】\n${report.events.map(e => `- [${fmtSec(e.startSec)}–${fmtSec(e.endSec)}] (${e.kind}) ${e.detail}`).join('\n')}`
            : '',
          '（注：以上来自语音模型的听感分析，不等同于逐字原话；引用具体台词时请配合 get_transcript 核对。）',
        ].filter(Boolean).join('\n\n')
        return { modelText: cap(lines, 6000), humanSummary: `已读取声学洞察报告（${report.events?.length || 0} 条声音事件）`, isError: false, structured: report }
      }
      case 'listen_audio_segment': {
        const mid = String(args.material_id ?? args.recording_id ?? '').trim()
        if (!safeId(mid)) return { modelText: `material_id 格式无效：${mid}，请先用 search_echo 查询真实素材 ID。`, humanSummary: '素材 ID 无效', isError: true }
        const startSec = Number(args.start_sec)
        const endSec = Number(args.end_sec)
        if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
          return { modelText: `时间区间无效：start_sec=${args.start_sec}，end_sec=${args.end_sec}。要求 start_sec ≥ 0 且 end_sec > start_sec。`, humanSummary: '时间参数无效', isError: true }
        }
        const mat = findRecordingMaterial(lib, mid)
        if (!mat) return { modelText: `没有找到 ID 为 ${mid} 的录音素材，请先用 search_echo 查询真实素材 ID。`, humanSummary: '素材不存在', isError: true }
        const s = readEchoSettings(lib)
        const key = await getAsrApiKey()
        if (!key) {
          return {
            modelText: '按需复听用的是阿里云百炼语音理解模型（Omni），它与「本地离线转写 / 百炼转写」通道选择互不影响、可以并存。当前尚未保存百炼 Key，请到 设置 → 点亮灯火 填入并保存百炼 Key 后再试；在此之前可先调用 get_transcript 按逐字稿回答。',
            humanSummary: '未配置百炼 Key',
            isError: true,
          }
        }
        try {
          const res = await runListenOnMaterial({
            libraryPath: lib,
            material: mat,
            transcript: readTranscriptData(lib, mat.id),
            startSec,
            endSec,
            question: args.question ? String(args.question) : undefined,
            apiKey: key,
            model: s.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
            baseUrl: s.asrBaseUrl,
            workspaceId: s.dashscopeWorkspaceId || undefined,
            signal: ctx.signal,
          })
          const text = [
            `已复听录音《${mat.title}》原声片段（实际区间 ${fmtSec(res.startSec)}–${fmtSec(res.endSec)}，共 ${Math.round(res.durationSec)} 秒${endSec - startSec > 600 ? '，原请求超过 600 秒已自动截断' : ''}）。`,
            `【关注问题】${res.question}`,
            `【语音模型听感回答】\n${res.answer}`,
            `【同时间段参考逐字稿】（引用原话请以逐字稿为准，不要凭听感编造引号）\n${res.transcriptExcerpt?.trim() || '（该时间段无对应逐字稿）'}`,
          ].join('\n\n')
          return { modelText: cap(text, 10000), humanSummary: `已复听 ${fmtSec(res.startSec)}–${fmtSec(res.endSec)} 原声`, isError: false, structured: res }
        } catch (err) {
          const msg = (err as Error)?.message || '未知错误'
          return {
            modelText: `复听片段失败：${msg}。如果提示找不到原始音频文件，说明这是示例录音或纯文本导入素材，只能看文字、没有原声可听（改用 get_transcript）；如果是网络或服务报错，请稍后重试或先基于已有信息回答用户并说明原因。`,
            humanSummary: `复听失败：${msg.slice(0, 30)}`,
            isError: true,
          }
        }
      }
      case 'search_echo': {
        const q = String(args.query ?? '').trim().toLowerCase()
        const isBrowse = !q || q === '全部' || q === '*'
        const kws = Array.from(new Set(q.split(/[\s/、,，]+/).filter(Boolean)))
        const limit = Math.min(Math.max(1, Number(args.limit) || 8), 30)
        const datedMats = readMaterials(lib)
          .filter(m => !args.from_date || String(m.createdAt).slice(0, 10) >= String(args.from_date))
          .filter(m => !args.to_date || String(m.createdAt).slice(0, 10) <= String(args.to_date))
        const candidates: { item: EchoSearchResultItem; score: number }[] = []
        for (const m of datedMats) {
          const id = String(m.id)
          const title = String(m.title ?? '')
          const summary = String(m.summary ?? '')
          if (isBrowse) {
            candidates.push({
              score: 0,
              item: { id, type: '录音材料', title, summary, createdAt: String(m.createdAt), recording_id: id, material_id: id, matched_in: [] },
            })
            continue
          }
          const matchedIn: string[] = []
          const matches: EchoSearchMatch[] = []
          const hitKws = new Set<string>()
          const markHits = (text: string) => {
            const lower = text.toLowerCase()
            for (const k of kws) if (lower.includes(k)) hitKws.add(k)
          }
          if (countKeywordHits(kws, [title])) matchedIn.push('title')
          if (countKeywordHits(kws, [summary])) matchedIn.push('summary')
          markHits(title)
          markHits(summary)

          let transcriptTitle = ''
          try {
            const transcript = readRecordingTranscript(lib, id)
            transcriptTitle = String(transcript?.title ?? '')
            markHits(transcriptTitle)
            const matchedSegs = (transcript?.segments || []).filter(seg => kws.some(k => seg.text.toLowerCase().includes(k)))
            for (const seg of matchedSegs) markHits(seg.text)
            const segs = matchedSegs.slice(0, 3)
            if (segs.length) matchedIn.push('transcript')
            for (const seg of segs) {
              matches.push({
                field: 'transcript', start_sec: seg.startSec, end_sec: seg.endSec,
                time: `${fmtSec(seg.startSec)}–${fmtSec(seg.endSec)}`,
                ...(seg.speaker ? { speaker: seg.speaker } : {}), snippet: snippetAround(seg.text, kws),
              })
            }
          } catch { /* 单条转写损坏或目录名异常时跳过 */ }
          if (transcriptTitle && !matchedIn.includes('title') && countKeywordHits(kws, [transcriptTitle])) matchedIn.push('title')

          let insightHit = false
          try {
            const report = readAudioInsights(lib, id)
            const insightMatches: EchoSearchMatch[] = []
            if (report) {
              markHits(report.overview || '')
              for (const sp of (report.speakers || [])) markHits(`${sp.label} ${sp.traits}`)
              for (const ev of (report.events || [])) markHits(ev.detail)
              if (countKeywordHits(kws, [report.overview || ''])) {
                insightMatches.push({ field: 'overview', snippet: snippetAround(report.overview || '', kws) })
              }
              for (const sp of (report.speakers || [])) {
                if (insightMatches.length >= 4) break
                if (countKeywordHits(kws, [sp.label, sp.traits])) {
                  insightMatches.push({ field: 'speakers', snippet: snippetAround(`${sp.label}：${sp.traits}`, kws) })
                }
              }
              for (const ev of (report.events || [])) {
                if (insightMatches.length >= 4) break
                if (countKeywordHits(kws, [ev.detail])) {
                  insightMatches.push({
                    field: 'events', start_sec: ev.startSec, end_sec: ev.endSec,
                    time: `${fmtSec(ev.startSec)}–${fmtSec(ev.endSec)}`, snippet: snippetAround(ev.detail, kws),
                  })
                }
              }
            }
            if (insightMatches.length) {
              insightHit = true
              matchedIn.push('audio_insights')
              matches.push(...insightMatches.map(m => ({ ...m, source: '声学听感（非逐字原话）' })))
            }
          } catch { /* 单条声学报告读取失败时跳过 */ }

          if (!hitKws.size) continue
          candidates.push({
            score: hitKws.size,
            item: {
              id, type: '录音材料', title, summary, createdAt: String(m.createdAt),
              recording_id: id, material_id: id, matched_in: matchedIn,
              ...(matches.length ? { matches } : {}),
              ...(insightHit ? { note: '声学洞察来自听感分析（非逐字原话），可用 get_audio_insights 看全文或 listen_audio_segment 复核。' } : {}),
              next_step: '下一步：用 recording_id 调 get_transcript 核对逐字原话；听感线索用 get_audio_insights 或带 material_id+时间区间调 listen_audio_segment 复核。',
            },
          })
        }
        const cardsDir = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'cards'))
        const cards = (fs.existsSync(cardsDir) ? fs.readdirSync(cardsDir) : []).filter(f => f.endsWith('.json')).map(f => {
          const c = readJsonSafe<EchoEventCard | null>(path.join(cardsDir, f), null)
          return c || null
        }).filter((x): x is EchoEventCard => Boolean(x))
        for (const c of cards) {
          if (isBrowse) {
            candidates.push({
              score: 0,
              item: { id: c.id, type: '事件卡', title: c.title, summary: c.summary, createdAt: c.createdAt, ...(c.recordingId ? { recording_id: c.recordingId } : {}), matched_in: [] },
            })
            continue
          }
          const matchedIn: string[] = []
          const matches: EchoSearchMatch[] = []
          if (countKeywordHits(kws, [c.title])) matchedIn.push('title')
          if (countKeywordHits(kws, [c.summary])) matchedIn.push('summary')
          const cardTodos = (c.todos || []).map(t => t.text).filter(t => countKeywordHits(kws, [t]))
          if (cardTodos.length) {
            matchedIn.push('todos')
            matches.push(...cardTodos.slice(0, 3).map(text => ({ field: 'card_todos', snippet: snippetAround(text, kws) })))
          }
          const conclusions = (c.topics || []).flatMap(t => t.conclusions || []).filter(t => countKeywordHits(kws, [t]))
          if (conclusions.length) {
            matchedIn.push('topics')
            matches.push(...conclusions.slice(0, 3).map(text => ({ field: 'topic_conclusions', snippet: snippetAround(text, kws) })))
          }
          if (!matchedIn.length) continue
          candidates.push({
            score: countKeywordHits(kws, [c.title, c.summary, ...cardTodos, ...conclusions]),
            item: {
              id: c.id, type: '事件卡', title: c.title, summary: c.summary, createdAt: c.createdAt,
              ...(c.recordingId ? { recording_id: c.recordingId } : {}),
              matched_in: matchedIn, ...(matches.length ? { matches } : {}),
            },
          })
        }
        if (!isBrowse) {
          const todosPath = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'todos.json'))
          const rawTodos = readJsonSafe<EchoTodo[]>(todosPath, [])
          for (const t of (Array.isArray(rawTodos) ? rawTodos : [])) {
            if (!t || !countKeywordHits(kws, [String(t.text ?? '')])) continue
            candidates.push({
              score: countKeywordHits(kws, [String(t.text ?? '')]),
              item: {
                id: String(t.id), type: '待办', title: String(t.text), createdAt: String(t.created_at || ''),
                done: Boolean(t.done),
                ...(t.source_recording_id ? { source_recording_id: String(t.source_recording_id), recording_id: String(t.source_recording_id) } : {}),
                matched_in: ['text'],
              },
            })
          }
        }
        const all = candidates
          .sort((a, b) => b.score - a.score || b.item.createdAt.localeCompare(a.item.createdAt))
          .slice(0, limit)
          .map(x => x.item)
        return { modelText: cap(all.length ? JSON.stringify(all, null, 2) : '没有搜到匹配的录音、事件卡或待办。', 11000), humanSummary: `找到 ${all.length} 条相关记录`, isError: false, structured: all }
      }
      case 'save_event_card': {
        const title = String(args.title ?? '').trim()
        const summary = String(args.summary ?? '').trim()
        const category = args.category === 'inspiration' ? 'inspiration' : 'event'
        const quoteRefs = Array.isArray(args.quote_refs) ? args.quote_refs.filter((r): r is { quote: string; startSec?: number } => Boolean(r) && typeof (r as { quote?: unknown }).quote === 'string' && Boolean((r as { quote: string }).quote.trim())).map(r => ({ quote: r.quote, ...(typeof r.startSec === 'number' ? { startSec: r.startSec } : {}) })) : []
        if (!title || !summary) return { modelText: JSON.stringify({ ok: false, error: 'title 与 summary 不能为空。' }), humanSummary: '缺少标题或摘要', isError: true }
        if (category === 'event' && quoteRefs.length === 0) return { modelText: '保存失败：整理事件卡必须提供至少 1 条 quote_refs 逐字原话引用（从逐字稿原文中摘录），请补充后重试。', humanSummary: '缺少原话引用，已拦截保存', isError: true }

        const recordingId = args.recording_id ? String(args.recording_id).trim() : undefined
        const transcript = recordingId ? readRecordingTranscript(lib, recordingId) : null
        const memoryCandidatesProvided = Array.isArray(args.memory_candidates)
        const memoryCandidates = parseMemoryCandidates(args.memory_candidates)
        const quoteCheck = validateQuotesAgainstTranscript({
          quoteRefs, memoryCandidates, memoryCandidatesProvided, recordingId: recordingId || undefined, transcript,
        })
        if (!quoteCheck.ok) {
          return {
            modelText: JSON.stringify({ ok: false, error: quoteCheck.error }),
            humanSummary: '引文与逐字稿原文不符，已拦截保存',
            isError: true,
            structured: { ok: false, error: quoteCheck.error },
          }
        }

        // 同 recordingId 重跑幂等：默认更新该录音最新一张已有卡（复用 cardId 与原 createdAt），不堆重复卡
        const dir = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'cards'))
        const existingForRecording = recordingId
          ? (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
            .filter(f => f.endsWith('.json'))
            .map(f => {
              const c = readJsonSafe<EchoEventCard | null>(path.join(dir, f), null)
              const mtime = fs.existsSync(path.join(dir, f)) ? fs.statSync(path.join(dir, f)).mtimeMs : 0
              return c && c.recordingId === recordingId ? { card: c, mtime } : null
            })
            .filter((x): x is { card: EchoEventCard; mtime: number } => Boolean(x))
            .sort((a, b) => b.card.createdAt.localeCompare(a.card.createdAt) || b.mtime - a.mtime)[0]?.card
          : undefined

        const nowIso = new Date().toISOString()
        const rawBrief = args.brief && typeof args.brief === 'object' ? args.brief as Record<string, unknown> : null
        const brief = rawBrief && (rawBrief.oneLiner || Array.isArray(rawBrief.keyPoints))
          ? {
              oneLiner: String(rawBrief.oneLiner ?? '').trim(),
              keyPoints: Array.isArray(rawBrief.keyPoints) ? rawBrief.keyPoints.map(x => String(x).trim()).filter(Boolean) : [],
              ...(Array.isArray(rawBrief.decisionsNeeded) && rawBrief.decisionsNeeded.length ? { decisionsNeeded: rawBrief.decisionsNeeded.map(x => String(x).trim()).filter(Boolean) } : {}),
              ...(typeof rawBrief.suggestedNextStep === 'string' && rawBrief.suggestedNextStep.trim() ? { suggestedNextStep: rawBrief.suggestedNextStep.trim() } : {}),
            }
          : undefined

        const rawCard: EchoEventCard = {
          id: existingForRecording?.id || crypto.randomUUID(),
          title, summary, category,
          createdAt: existingForRecording?.createdAt || nowIso,
          ...(existingForRecording ? { updatedAt: nowIso } : {}),
          ...(brief ? { brief } : {}),
          quoteRefs,
          ...(recordingId ? { recordingId } : {}),
          ...(Array.isArray(args.topics) ? { topics: args.topics as EchoEventCard['topics'] } : {}),
          ...(Array.isArray(args.todos) ? { todos: args.todos as EchoEventCard['todos'] } : {}),
          ...(args.ignoredSummary ? { ignoredSummary: String(args.ignoredSummary) } : {}),
          ...(args.draftMarkdown ? { draftMarkdown: String(args.draftMarkdown) } : {}),
        }
        // 防退化归一：模型仍写说话人标签/已知误识别名时，展示字段（及下方 .md / todos.json）统一为显示名与规范名；quoteRefs 不动
        const card: EchoEventCard = normalizeCardPeopleForDisplay(
          rawCard,
          listPeople(lib),
          recordingId ? getSpeakerMap(lib, recordingId) : undefined,
        )
        writeJsonAtomic(path.join(dir, `${card.id}.json`), card)
        const md = buildEventCardMarkdown(card)
        fs.writeFileSync(assertInsideEchoDir(lib, path.join(dir, `${card.id}.md`)), md, 'utf8')
        if (card.draftMarkdown) {
          fs.mkdirSync(assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'drafts')), { recursive: true })
          fs.writeFileSync(assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'drafts', `${card.id}-draft.md`)), card.draftMarkdown, 'utf8')
        }

        // 服务端原子同步待办：模型只维护 topic.todos 一处文本，due/owner 独立字段保留不拼进 text
        const todosPath = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'todos.json'))
        const prevListRaw = readJsonSafe<EchoTodo[]>(todosPath, [])
        const prevList = Array.isArray(prevListRaw) ? prevListRaw : []
        const belongsToCard = (t: EchoTodo) => t && (t.card_id === card.id || (typeof t.source_key === 'string' && t.source_key.startsWith(`${card.id}:`)))
        const others = prevList.filter(t => !belongsToCard(t))
        const prevOfCard = prevList.filter(belongsToCard)
        const synced: EchoTodo[] = []
        const incoming: Array<{ text: string; due?: string; owner?: string; topicTitle?: string; sourceKey: string }> = []
        ;(card.topics || []).forEach((t, ti) => {
          ;(t.todos || []).forEach((td, tdi) => {
            if (td && String(td.text ?? '').trim()) incoming.push({ text: String(td.text).trim(), ...(td.due ? { due: td.due } : {}), ...(td.owner ? { owner: td.owner } : {}), ...(t.title ? { topicTitle: t.title } : {}), sourceKey: `${card.id}:topic:${ti}:${tdi}` })
          })
        })
        ;(card.todos || []).forEach((td, ci) => {
          if (td && String(td.text ?? '').trim()) incoming.push({ text: String(td.text).trim(), ...(td.due ? { due: td.due } : {}), ...(td.owner ? { owner: td.owner } : {}), sourceKey: `${card.id}:card:${ci}` })
        })
        for (const item of incoming) {
          const normText = normalizeQuoteText(item.text)
          const dup = [...others, ...synced].some(t => (recordingId ? t.source_recording_id === recordingId : true) && !t.done && normalizeQuoteText(t.text) === normText)
          if (dup) continue
          const prev = prevOfCard.find(p => p.source_key === item.sourceKey)
          synced.push({
            id: prev?.id || crypto.randomUUID(),
            text: item.text,
            done: Boolean(prev?.done),
            created_at: prev?.created_at || nowIso,
            ...(recordingId ? { source_recording_id: recordingId } : {}),
            card_id: card.id,
            source_key: item.sourceKey,
            ...(item.topicTitle ? { topic_title: item.topicTitle } : {}),
            ...(item.due ? { due: item.due } : {}),
            ...(item.owner ? { owner: item.owner } : {}),
          })
        }
        writeJsonAtomic(todosPath, [...others, ...synced])

        // 回写素材 cardIds 索引，并把一句话研判回填为素材简介（音频 ingest 本身不再单独调 LLM 起概览）
        if (recordingId) {
          const mat = findRecordingMaterial(lib, recordingId)
          if (mat) {
            const nextSummary = (card.brief?.oneLiner || '').trim() || card.summary.trim()
            const updated = patchMaterialRecord(lib, recordingId, {
              cardIds: Array.from(new Set([...(mat.cardIds || []), card.id])),
              ...(nextSummary ? { summary: nextSummary } : {}),
            })
            if (updated) ctx.notifyMaterialsChanged?.(updated)
          }
        }

        let addedFactCount = 0
        if (recordingId && memoryCandidates.length) {
          const res = addPendingOwnerFactCandidates(lib, recordingId, memoryCandidates)
          addedFactCount = res.added.length
        }
        ctx.notifyOrganizedChanged?.({ cardId: card.id, ...(recordingId ? { recordingId } : {}) })

        return {
          modelText: JSON.stringify({ ok: true, card_id: card.id, savedTo: `点亮灯火/cards/${card.id}.json`, syncedTodos: synced.length, addedOwnerFactCandidates: addedFactCount }),
          humanSummary: `已保存整理卡《${card.title}》`,
          isError: false,
          structured: card,
        }
      }
      case 'save_todos': {
        const rawItems = Array.isArray(args.items) ? args.items : []
        const texts = rawItems.map((it: unknown) => typeof it === 'string' ? it : String((it as { text?: unknown })?.text ?? '')).map(s => s.trim()).filter(Boolean)
        if (!texts.length) return { modelText: '保存待办失败：items 里没有有效的待办文本。', humanSummary: '待办为空', isError: true }
        const p = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'todos.json'))
        const list = readJsonSafe<EchoTodo[]>(p, [])
        const added: EchoTodo[] = texts.map(text => ({ id: crypto.randomUUID(), text, done: false, created_at: new Date().toISOString(), ...(args.source_recording_id ? { source_recording_id: String(args.source_recording_id) } : {}) }))
        writeJsonAtomic(p, [...list, ...added])
        ctx.notifyOrganizedChanged?.({ ...(args.source_recording_id ? { recordingId: String(args.source_recording_id) } : {}) })
        return { modelText: JSON.stringify({ ok: true, added: added.map(a => a.text) }), humanSummary: `新增了 ${added.length} 条待办（${added.map(a => a.text).slice(0, 2).join('、')}）`, isError: false, structured: added }
      }
      case 'update_plan': {
        const plan = parseEchoPlanArgs(args)
        if (!plan || !plan.items.length) return { modelText: '更新任务清单失败：plan 至少需要 1 条有效步骤。', humanSummary: '计划为空', isError: true }
        const done = plan.items.filter(i => i.status === 'completed').length
        const current = plan.items.find(i => i.status === 'in_progress')?.text
        return { modelText: JSON.stringify({ ok: true, completed: done, total: plan.items.length }), humanSummary: `已更新任务清单（${done}/${plan.items.length}）${current ? `，当前：${current}` : ''}`, isError: false, structured: plan }
      }
      case 'search_parlor_context': {
        const settings = readEchoSettings(lib)
        const res = searchParlorContext(lib, String(args.query ?? ''), { domains: Array.isArray(args.domains) ? args.domains.map(String) : undefined, disabledDomains: ctx.disabledDomains ?? settings.disabledDomains, limit: Number(args.limit) || 6 })
        const text = res.length ? res.map((r, i) => `${i + 1}. [item_id=${r.itemId}]《${r.title}》（域:${r.domain}）\n摘要：${r.summary}\n片段：${r.snippet}`).join('\n\n') : '夜航简报中没有搜到相关记录，可以换一个关键词再试，或如实告诉用户没找到。'
        return { modelText: cap(text, 10000), humanSummary: `在学习库里找到 ${res.length} 条相关笔记`, isError: false, structured: res }
      }
      case 'read_parlor_items': {
        const ids = Array.isArray(args.item_ids) ? args.item_ids.map(String) : []
        if (!ids.length) return { modelText: 'item_ids 不能为空数组。', humanSummary: '未指定读取条目', isError: true }
        const res = readParlorItems(lib, ids, Number(args.max_chars_per_item) || 6000, Number(args.offset) || 0)
        return { modelText: cap(res.map(r => `=== ${r.itemId} ===\n${r.content}`).join('\n\n'), 12000), humanSummary: `读取了 ${res.length} 篇笔记原文`, isError: false, structured: res }
      }
      case 'list_briefing_changes': {
        const out = listBriefingChanges(lib, {
          ...(args.since_seq != null ? { sinceSeq: Number(args.since_seq) } : {}),
          ...(args.batch_id ? { batchId: String(args.batch_id) } : {}),
          ...(args.item_id ? { itemId: String(args.item_id) } : {}),
          ...(args.domain ? { domain: String(args.domain) } : {}),
          ...(args.change_type ? { changeType: String(args.change_type) } : {}),
          ...(args.limit != null ? { limit: Number(args.limit) } : {}),
          ...(args.order === 'desc' || args.order === 'asc' ? { order: args.order as 'asc' | 'desc' } : {}),
        })
        const text = out.events.length
          ? out.events.map(e => `#${e.seq} [${e.changeType}] 《${e.title}》 item_id=${e.itemId} event_id=${e.eventId} batch=${e.batchId}\n原摘要：${e.summaryBefore || '（无）'}\n新摘要：${e.summaryAfter || '（已移除）'}`).join('\n\n') + `\n\nnext_cursor=${out.nextCursor ?? 'null'}`
          : '指定条件下没有变更记录（首次基线扫描只建档、不制造变更）。'
        return { modelText: cap(text, 14000), humanSummary: `查到 ${out.events.length} 条简报变更`, isError: false, structured: out }
      }
      case 'tag_recording_areas': {
        const mid = String(args.material_id || '').trim()
        if (!safeId(mid) || !findRecordingMaterial(lib, mid)) return { modelText: `素材 ${mid || '(空)'} 不存在。`, humanSummary: '录音不存在', isError: true }
        const primary = String(args.primary_area ?? '').trim().slice(0, 20)
        const secondary = Array.isArray(args.secondary_areas)
          ? Array.from(new Set(args.secondary_areas.map(x => String(x).trim().slice(0, 20)).filter(x => x && x !== primary))).slice(0, 2)
          : []
        const reason = String(args.reason || '').trim().slice(0, 200)

        const agents = listAgents(lib)
        const findMember = (raw: string) => {
          const key = raw.trim().toLowerCase()
          if (!key) return undefined
          return agents.find(a => a.id === raw.trim()) || agents.find(a => a.name.trim().toLowerCase() === key)
        }
        const rosterText = agents.map(a => `${a.id}（${a.name}）`).join('、') || '（暂无成员）'

        const ownerRaw = args.owner_agent_id !== undefined && args.owner_agent_id !== null ? String(args.owner_agent_id).trim() : ''
        let owner: ReturnType<typeof findMember>
        if (ownerRaw) {
          owner = findMember(ownerRaw)
          if (!owner) {
            return { modelText: `找不到 owner_agent_id 指定的成员「${ownerRaw}」。当前可选成员清单：${rosterText}。请改用成员 id 或精确名字重试。`, humanSummary: '负责人成员不存在', isError: true }
          }
        }

        let collabs: NonNullable<typeof owner>[] = []
        if (Array.isArray(args.collaborator_ids)) {
          const seen = new Set<string>(owner ? [owner.id] : [])
          for (const raw of args.collaborator_ids.map(String)) {
            const key = raw.trim()
            if (!key) continue
            const member = findMember(key)
            if (!member) {
              return { modelText: `找不到 collaborator_ids 指定的协作成员「${key}」。当前可选成员清单：${rosterText}。请改用成员 id 或精确名字重试。`, humanSummary: '协作成员不存在', isError: true }
            }
            if (!seen.has(member.id)) { seen.add(member.id); collabs.push(member) }
            if (collabs.length >= 4) break
          }
        }

        const patch: Partial<RecordingMaterial> = {
          ...(primary ? { primaryArea: primary, areas: [primary, ...secondary], ...(reason ? { areaReason: reason } : {}) } : {}),
          ...(owner ? { ownerAgentId: owner.id, ownerAgentName: owner.name } : {}),
          ...(Array.isArray(args.collaborator_ids) ? { collaboratorIds: collabs.map(c => c.id) } : {}),
        }
        const updated = patchMaterialRecord(lib, mid, patch)
        const parts: string[] = []
        if (primary) parts.push(`标签=${[primary, ...secondary].join(' / ')}`)
        if (owner) parts.push(`负责人=${owner.name}（${owner.id}）`)
        if (collabs.length) parts.push(`协作成员=${collabs.map(c => c.name).join('、')}`)
        return {
          modelText: parts.length ? `已为《${updated?.title || mid}》更新记录路由：${parts.join('，')}。` : `未提供需要更新的标签或负责人参数（material_id=${mid}），素材未变更。`,
          humanSummary: parts.length ? parts.join('；') : '未变更素材标签',
          isError: false,
          structured: {
            materialId: mid,
            ...(primary ? { primaryArea: primary, areas: [primary, ...secondary] } : {}),
            ...(owner ? { ownerAgentId: owner.id, ownerAgentName: owner.name } : {}),
            collaboratorIds: collabs.map(c => c.id),
            collaboratorNames: collabs.map(c => c.name),
          },
        }
      }
      case 'get_briefing_diff': {
        const eventIds = Array.isArray(args.event_ids) ? args.event_ids.map(String).filter(Boolean).slice(0, 30) : []
        const itemId = args.item_id ? String(args.item_id) : undefined
        if (!eventIds.length && !itemId) return { modelText: '请提供 event_ids 或 item_id。', humanSummary: '缺少 diff 查询目标', isError: true }
        const out = getBriefingDiff(lib, {
          ...(eventIds.length ? { eventIds } : {}), ...(itemId ? { itemId } : {}),
          ...(args.from_hash ? { fromHash: String(args.from_hash) } : {}),
          ...(args.to_hash ? { toHash: String(args.to_hash) } : {}),
          ...(args.limit != null ? { limit: Number(args.limit) } : {}),
          ...(args.max_chars != null ? { maxChars: Number(args.max_chars) } : {}),
        })
        const text = out.items.length
          ? out.items.map(i => `=== ${i.title} (${i.changeType}, item_id=${i.itemId}) ===\n${i.diff}`).join('\n\n')
          : '未找到对应变更事件或快照；若是首次基线之后尚未再发生变更，变更列表为空。'
        return { modelText: cap(text, 22000), humanSummary: `返回 ${out.items.length} 份前后 diff`, isError: false, structured: out }
      }
      case 'load_skill': {
        const name = String(args.skill_name ?? '').trim()
        const content = getSkillContent(lib, name)
        return { modelText: cap(content, 14000), humanSummary: `加载了技能规则（${name}）`, isError: false, structured: { skillName: name, chars: content.length } }
      }
      case 'web_search': {
        const key = await getSearchApiKey()
        if (!key) return { modelText: '未配置 Tavily 搜索 API Key（可在 设置 → 常规 → AI 与搜索 中配置），请基于已有资料回答并说明暂时无法联网搜索。', humanSummary: '未配置联网搜索 Key', isError: true }
        const results = await searchWeb({ query: String(args.query ?? ''), apiKey: key, maxResults: 5, signal: ctx.signal })
        const text = results.map((r, i) => `${i + 1}. ${r.title}\n${r.url}\n${(r.content || '').slice(0, 300)}`).join('\n\n')
        return { modelText: cap(text || '联网搜索无结果', 10000), humanSummary: `联网搜索到 ${results.length} 个网页`, isError: false, structured: results }
      }
      default:
        return { modelText: `未知工具：${call.name}，请改用已提供的工具或直接回答。`, humanSummary: `未知工具 ${call.name}`, isError: true }
    }
  } catch (err) {
    const msg = (err as Error)?.message || '工具执行异常'
    return { modelText: `工具 ${call.name} 执行出错：${msg}。请检查参数是否有效，或基于已有信息直接回答用户并说明失败原因。`, humanSummary: `执行失败：${msg.slice(0, 40)}`, isError: true }
  }
}

function ensureDirSafe(lib: string): void {
  assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'cards'))
}
