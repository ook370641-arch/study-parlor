import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { EchoEventCard, EchoTodo } from '@shared/echo'
import { assertInsideEchoDir, getEchoDir, readEchoSettings, readJsonSafe, writeJsonAtomic } from './storage'
import { searchParlorContext, readParlorItems } from './context-search'
import { getSkillContent } from './skills'
import { getSearchApiKey, getAsrApiKey } from '../credentials'
import { searchWeb } from '../search'
import { readAudioInsights, generateAndStoreAudioInsights, runListenOnMaterial, assertSafeMaterialId } from './audio-service'
import { DASHSCOPE_DEFAULT_AUDIO_MODEL } from '../../../src/types/echo'
import { parseEchoPlanArgs } from '../../../src/lib/echo-context'

export type ToolRunResult = { modelText: string; humanSummary: string; isError: boolean; structured?: unknown }
export type ToolExecContext = { libraryPath: string; signal?: AbortSignal; disabledDomains?: string[] }

const cap = (s: string, max = 12000) => s.length > max ? s.slice(0, max) + `\n\n[已截断，共 ${s.length} 字，请缩小参数范围重取]` : s

function safeId(id: string): boolean {
  return /^[a-zA-Z0-9-]{4,64}$/.test(id)
}

function readMaterials(lib: string) {
  return readJsonSafe<Record<string, unknown>[]>(path.join(getEchoDir(lib), 'materials.json'), [])
}

export async function executeEchoTool(
  call: { id: string; name: string; args: Record<string, unknown> },
  ctx: ToolExecContext,
): Promise<ToolRunResult> {
  const lib = ctx.libraryPath
  ensureDirSafe(lib)
  try {
    const args = call.args || {}
    switch (call.name) {
      case 'get_transcript': {
        const rid = String(args.recording_id ?? '')
        if (!safeId(rid)) return { modelText: `recording_id 格式无效：${rid}，请先用 search_echo 查询真实素材 ID。`, humanSummary: '素材 ID 无效', isError: true }
        const p = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'transcripts', `${rid}.json`))
        const data = readJsonSafe<{ segments?: { index: number; startSec: number; endSec: number; text: string; speaker?: string }[]; title?: string } | null>(p, null)
        if (!data?.segments) return { modelText: `没有找到 ID 为 ${rid} 的转写文件，请先用 search_echo 确认素材 ID 和转写是否已完成。`, humanSummary: '未找到该录音转写', isError: true }
        let segs = data.segments
        const hint = String(args.query_hint ?? '').trim()
        if (hint) {
          const kws = hint.split(/[\s/、,，]+/).filter(Boolean)
          const keep = new Set<number>()
          segs.forEach((s, i) => {
            if (kws.some(k => s.text.includes(k))) { for (let j = Math.max(0, i - 2); j <= Math.min(segs.length - 1, i + 2); j++) keep.add(j) }
          })
          segs = segs.filter((_, i) => keep.has(i))
        }
        if (typeof args.start_sec === 'number') segs = segs.filter(s => s.endSec >= Number(args.start_sec))
        if (typeof args.end_sec === 'number') segs = segs.filter(s => s.startSec <= Number(args.end_sec))
        const fmt = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
        const text = segs.map(s => `[${fmt(s.startSec)}-${fmt(s.endSec)}] ${s.speaker ? `${s.speaker}：` : ''}${s.text}`).join('\n')
        const limit = Number(args.max_chars) || 8000
        if (!text.trim()) return { modelText: `录音《${data.title}》在该筛选条件下没有命中片段。`, humanSummary: '未命中相关片段', isError: false }
        const first = segs[0]
        return {
          modelText: cap(`《${data.title}》命中片段（时间范围 ${fmt(first.startSec)} 起）：\n` + text, limit),
          humanSummary: `在录音里找到 ${segs.length} 句相关原话`,
          isError: false,
          structured: { segments: segs.slice(0, 50), recordingId: rid },
        }
      }
      case 'get_audio_insights': {
        let id = ''
        try { id = assertSafeMaterialId(String(args.material_id ?? '')) } catch { return { modelText: `material_id 格式无效，请先用 search_echo 查询真实素材 ID。`, humanSummary: '素材 ID 无效', isError: true } }
        const report = readAudioInsights(lib, id)
        if (report) {
          const summaryText = `《${id}》听感报告：\n整体听感：${report.overview}\n说话人特征：${(report.speakers || []).map(sp => `${sp.label}（${sp.traits}）`).join('；') || '无'}\n关键声音事件（共 ${(report.events || []).length} 条）：\n` +
            (report.events || []).slice(0, 60).map(ev => `- [${Math.round(ev.startSec)}s-${Math.round(ev.endSec)}s] ${ev.kind}：${ev.detail}`).join('\n')
          return { modelText: cap(summaryText, 6000), humanSummary: `读取了听感报告（${(report.events || []).length} 条声音事件）`, isError: false, structured: report }
        }
        const mats = readMaterials(lib) as { id?: string; audioInsightsStatus?: string; audioInsightsError?: string }[]
        const mat = mats.find(m => m.id === id)
        if (!mat) return { modelText: `没有找到素材 ${id}，请先用 search_echo 确认素材 ID。`, humanSummary: '未找到该素材', isError: true }
        if (mat.audioInsightsStatus === 'pending') {
          return { modelText: '这份录音的听感报告还在后台生成中，可以稍后再试，或先用 listen_audio_segment 切指定秒数片段直接听原声。', humanSummary: '听感报告仍在生成中', isError: false }
        }
        const settings = readEchoSettings(lib)
        const apiKey = settings.asrProvider === 'dashscope' ? await getAsrApiKey() : ''
        if (apiKey && args.generate === true) {
          try {
            const transcript = readJsonSafe(path.join(getEchoDir(lib), 'transcripts', `${id}.json`), null)
            const fullMat = mat as unknown as import('@shared/echo').RecordingMaterial
            const generated = await generateAndStoreAudioInsights({
              libraryPath: lib, material: fullMat, transcript, apiKey,
              model: settings.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
              baseUrl: settings.asrBaseUrl, workspaceId: settings.dashscopeWorkspaceId || undefined, signal: ctx.signal,
            })
            return { modelText: cap(JSON.stringify(generated), 6000), humanSummary: `现场生成了听感报告（${(generated.events || []).length} 条事件）`, isError: false, structured: generated }
          } catch (err) {
            return { modelText: `现场生成听感报告失败：${(err as Error)?.message || '未知原因'}。可以改用 listen_audio_segment 切指定片段直接听原声，或用 get_transcript 阅读逐字稿。`, humanSummary: '听感报告生成失败', isError: true }
          }
        }
        const extra = mat.audioInsightsStatus === 'failed' && mat.audioInsightsError ? `上次生成失败原因：${mat.audioInsightsError}。` : ''
        if (!apiKey) {
          return { modelText: `${extra}这份录音还没有听感报告（未配置可用的百炼 API Key，暂时无法分析语气情绪）。可以先用 get_transcript 读取带时间戳的逐字稿；如已配置百炼 Key，也可调用 listen_audio_segment 直接听原声。`, humanSummary: '听感报告尚未生成（未配置百炼 Key）', isError: false }
        }
        return { modelText: `${extra}这份录音还没有预先生成听感报告。需要快速了解某段语气/情绪时，建议直接调用 listen_audio_segment 指定秒数听原声（更快）；若确需整段完整报告，可再次调用本工具并传 generate=true。`, humanSummary: '听感报告尚未生成，建议按需复听', isError: false }
      }
      case 'listen_audio_segment': {
        let id = ''
        try { id = assertSafeMaterialId(String(args.material_id ?? '')) } catch { return { modelText: 'material_id 格式无效，请先用 search_echo 查询真实素材 ID。', humanSummary: '素材 ID 无效', isError: true } }
        const startSec = Number(args.start_sec)
        const endSec = Number(args.end_sec)
        if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
          return { modelText: '时间段参数无效：需满足 0 ≤ start_sec < end_sec（单位：秒）。', humanSummary: '复听时间段无效', isError: true }
        }
        const settings = readEchoSettings(lib)
        if (settings.asrProvider !== 'dashscope') {
          return { modelText: '按需复听原声目前只支持「阿里云百炼」语音通道（当前语音通道不是百炼）。请在 设置 → 点亮灯火 保存百炼 API Key 后再试；现有逐字稿可先用 get_transcript 阅读。', humanSummary: '复听需百炼语音通道', isError: false }
        }
        const apiKey = await getAsrApiKey()
        if (!apiKey) {
          return { modelText: '按需复听原声需要百炼 API Key（当前尚未配置），暂时无法直接听原声。可以先通过 get_transcript 阅读这段录音的文字内容。', humanSummary: '未配置百炼 Key，无法复听', isError: false }
        }
        const mat = (readMaterials(lib) as { id?: string }[]).find(m => m.id === id)
        if (!mat) return { modelText: `没有找到素材 ${id}，请先用 search_echo 确认素材 ID。`, humanSummary: '未找到该素材', isError: true }
        const transcript = readJsonSafe(path.join(getEchoDir(lib), 'transcripts', `${id}.json`), null)
        try {
          const r = await runListenOnMaterial({
            libraryPath: lib, material: mat as unknown as import('@shared/echo').RecordingMaterial, transcript,
            startSec, endSec, question: typeof args.question === 'string' ? args.question : undefined,
            apiKey, model: settings.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
            baseUrl: settings.asrBaseUrl, workspaceId: settings.dashscopeWorkspaceId || undefined, signal: ctx.signal,
          })
          const modelText = cap(`复听片段结果（实际听取 ${r.startSec}s - ${r.endSec}s，共 ${r.durationSec}s）：\n问题：${r.question}\n听感回答：${r.answer}\n\n该时段参考逐字稿：\n${r.transcriptExcerpt}`, 8000)
          return { modelText, humanSummary: `复听了 ${Math.round(r.startSec)}–${Math.round(r.endSec)} 秒原声`, isError: false, structured: r }
        } catch (err) {
          return { modelText: `复听该片段失败：${(err as Error)?.message || '未知原因'}。可能是该素材没有原始音频（如示例包/纯文本素材），或超出时长/接口限制；可改用 get_transcript 读取逐字稿。`, humanSummary: '复听片段失败', isError: true }
        }
      }
      case 'search_echo': {
        const q = String(args.query ?? '').trim().toLowerCase()
        const kws = q.split(/\s+/).filter(Boolean)
        const limit = Math.min(Number(args.limit) || 8, 30)
        const mats = readMaterials(lib)
          .filter(m => !args.from_date || String(m.createdAt).slice(0, 10) >= String(args.from_date))
          .filter(m => !args.to_date || String(m.createdAt).slice(0, 10) <= String(args.to_date))
          .map(m => ({ id: String(m.id), type: '录音材料', title: String(m.title), summary: String(m.summary ?? ''), createdAt: String(m.createdAt), recording_id: String(m.id) }))
        const cardsDir = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'cards'))
        const cards = fs.readdirSync(cardsDir).filter(f => f.endsWith('.json')).map(f => {
          const c = readJsonSafe<EchoEventCard | null>(path.join(cardsDir, f), null)
          return c ? { id: c.id, type: '事件卡', title: c.title, summary: c.summary, createdAt: c.createdAt, recording_id: c.recordingId } : null
        }).filter((x): x is NonNullable<typeof x> => Boolean(x))
        const all = [...mats, ...cards].filter(x => {
          if (!kws.length || q === '全部' || q === '*') return true
          const hay = `${x.title} ${x.summary}`.toLowerCase()
          return kws.some(k => hay.includes(k))
        }).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit)
        return { modelText: cap(all.length ? JSON.stringify(all, null, 2) : '没有搜到匹配的录音或事件卡。', 10000), humanSummary: `找到 ${all.length} 条相关记录`, isError: false, structured: all }
      }
      case 'save_event_card': {
        const title = String(args.title ?? '').trim()
        const summary = String(args.summary ?? '').trim()
        const category = args.category === 'inspiration' ? 'inspiration' : 'event'
        const quoteRefs = Array.isArray(args.quote_refs) ? args.quote_refs.filter((r): r is { quote: string; startSec?: number } => Boolean(r) && typeof (r as { quote?: unknown }).quote === 'string' && Boolean((r as { quote: string }).quote.trim())).map(r => ({ quote: r.quote, ...(typeof r.startSec === 'number' ? { startSec: r.startSec } : {}) })) : []
        if (!title || !summary) return { modelText: '保存失败：title 与 summary 不能为空。', humanSummary: '缺少标题或摘要', isError: true }
        if (category === 'event' && quoteRefs.length === 0) return { modelText: '保存失败：整理事件卡必须提供至少 1 条 quote_refs 逐字原话引用（从 get_transcript 读到的原文中摘录），请补充后重试。', humanSummary: '缺少原话引用，已拦截保存', isError: true }
        const card: EchoEventCard = {
          id: crypto.randomUUID(), title, summary, category, createdAt: new Date().toISOString(), quoteRefs,
          ...(args.recording_id ? { recordingId: String(args.recording_id) } : {}),
          ...(Array.isArray(args.topics) ? { topics: args.topics as EchoEventCard['topics'] } : {}),
          ...(Array.isArray(args.todos) ? { todos: args.todos as EchoEventCard['todos'] } : {}),
          ...(args.ignoredSummary ? { ignoredSummary: String(args.ignoredSummary) } : {}),
          ...(args.draftMarkdown ? { draftMarkdown: String(args.draftMarkdown) } : {}),
        }
        const dir = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'cards'))
        writeJsonAtomic(path.join(dir, `${card.id}.json`), card)
        const md = [
          `# ${card.title}`, '',
          `- 类型：${category === 'event' ? '事件卡' : '灵感卡'}`, `- 创建时间：${card.createdAt}`, '',
          card.summary, '',
          ...(card.todos ?? []).map(x => `- 待办：${x.text}${x.due ? `（截止：${x.due}）` : ''}`),
          ...(card.topics ?? []).flatMap(t => [`## ${t.title}`, ...(t.conclusions ?? []).map(x => `- 已定结论：${x}`), ...(t.pending ?? []).map(x => `- 待确认：${x}`), '']),
          ...(quoteRefs.length ? [`## 原话引用`, ...quoteRefs.map(q => `> ${q.quote}`), ''] : []),
          ...(card.ignoredSummary ? [`## 忽略说明\n${card.ignoredSummary}`] : []),
        ].join('\n')
        fs.writeFileSync(assertInsideEchoDir(lib, path.join(dir, `${card.id}.md`)), md, 'utf8')
        if (card.draftMarkdown) {
          fs.writeFileSync(assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'drafts', `${card.id}-draft.md`)), card.draftMarkdown, 'utf8')
        }
        return { modelText: JSON.stringify({ ok: true, card_id: card.id, savedTo: `点亮灯火/cards/${card.id}.json` }), humanSummary: `已保存整理卡《${card.title}》`, isError: false, structured: card }
      }
      case 'save_todos': {
        const rawItems = Array.isArray(args.items) ? args.items : []
        const texts = rawItems.map((it: unknown) => typeof it === 'string' ? it : String((it as { text?: unknown })?.text ?? '')).map(s => s.trim()).filter(Boolean)
        if (!texts.length) return { modelText: '保存待办失败：items 里没有有效的待办文本。', humanSummary: '待办为空', isError: true }
        const p = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'todos.json'))
        const list = readJsonSafe<EchoTodo[]>(p, [])
        const added: EchoTodo[] = texts.map(text => ({ id: crypto.randomUUID(), text, done: false, created_at: new Date().toISOString(), ...(args.source_recording_id ? { source_recording_id: String(args.source_recording_id) } : {}) }))
        writeJsonAtomic(p, [...list, ...added])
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
        const res = readParlorItems(lib, ids, Number(args.max_chars_per_item) || 6000)
        return { modelText: cap(res.map(r => `=== ${r.itemId} ===\n${r.content}`).join('\n\n'), 12000), humanSummary: `读取了 ${res.length} 篇笔记原文`, isError: false, structured: res }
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
