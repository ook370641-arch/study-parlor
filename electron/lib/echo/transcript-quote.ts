import type { TranscriptData, TranscriptSegment } from '@shared/echo'

/** 引文匹配规范化：NFKC 统一全半角、小写化、去掉所有空白与标点符号（仅做字符级比对，不做语义模糊匹配）。 */
export function normalizeQuoteText(s: string): string {
  return String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

type SegmentRun = { startSec: number; endSec: number; norm: string; speaker: string }

/** 将连续且 speaker 标签一致的相邻句拼成可比对的 run，避免跨说话人拼接出假引文。 */
function buildRuns(segs: TranscriptSegment[]): SegmentRun[] {
  const runs: SegmentRun[] = []
  for (const s of segs) {
    const sp = s.speaker ?? ''
    const norm = normalizeQuoteText(s.text)
    if (!norm) continue
    const prev = runs[runs.length - 1]
    if (prev && prev.speaker === sp) {
      prev.norm += norm
      prev.endSec = Math.max(prev.endSec, s.endSec)
    } else {
      runs.push({ startSec: s.startSec, endSec: s.endSec, norm, speaker: sp })
    }
  }
  return runs
}

function runsContainQuote(runs: SegmentRun[], qNorm: string): boolean {
  return runs.some(r => r.norm.includes(qNorm))
}

export function isQuoteInTranscript(
  segments: TranscriptSegment[],
  quote: string,
  opts?: { startSec?: number; windowSec?: number },
): boolean {
  const qNorm = normalizeQuoteText(quote)
  if (!qNorm || !Array.isArray(segments) || !segments.length) return false
  if (opts?.startSec !== undefined && opts.windowSec !== undefined && Number.isFinite(opts.startSec)) {
    const lo = opts.startSec - opts.windowSec
    const hi = opts.startSec + opts.windowSec
    const nearby = segments.filter(s => s.endSec >= lo && s.startSec <= hi)
    if (runsContainQuote(buildRuns(nearby), qNorm)) return true
    // 整篇容错：startSec 由模型估算可能有偏移，只要原文确实说过即认可
  }
  return runsContainQuote(buildRuns(segments), qNorm)
}

export type MemoryCandidateInput = { topicKey: string; category?: string; fact: string; evidenceQuote: string; startSec: number }

export function parseMemoryCandidates(raw: unknown): MemoryCandidateInput[] {
  if (!Array.isArray(raw)) return []
  const out: MemoryCandidateInput[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const c = item as Record<string, unknown>
    out.push({
      topicKey: String(c.topicKey ?? '').trim(),
      category: typeof c.category === 'string' && c.category.trim() ? c.category.trim() : undefined,
      fact: String(c.fact ?? '').trim(),
      evidenceQuote: String(c.evidenceQuote ?? '').trim(),
      startSec: Number(c.startSec),
    })
  }
  return out
}

/** 校验事件卡引文与长期记忆候选引文均在转写原文中真实存在。 */
export function validateQuotesAgainstTranscript(opts: {
  quoteRefs: Array<{ quote: string; startSec?: number }>
  memoryCandidates: MemoryCandidateInput[]
  memoryCandidatesProvided: boolean
  recordingId?: string
  transcript: TranscriptData | null
}): { ok: true } | { ok: false; error: string } {
  const { quoteRefs, memoryCandidates, memoryCandidatesProvided, recordingId, transcript } = opts
  if (!recordingId && (quoteRefs.length > 0 || memoryCandidatesProvided)) {
    // 非录音卡（如纯灵感卡）无 recordingId 时不做强绑；只要传了 memory_candidates 就必须有素材可核验
    if (memoryCandidatesProvided) {
      return { ok: false, error: 'memory_candidates 必须同时提供关联录音的 recording_id，以便服务端逐字核验原话证据。' }
    }
    return { ok: true }
  }
  if (!transcript || !Array.isArray(transcript.segments)) {
    if (quoteRefs.length || memoryCandidatesProvided) {
      return { ok: false, error: `找不到录音 ${recordingId || '(空)'} 的逐字稿（transcript.json），无法核验引文真实性。` }
    }
    return { ok: true }
  }
  for (let i = 0; i < quoteRefs.length; i++) {
    const q = quoteRefs[i]
    if (!isQuoteInTranscript(transcript.segments, q.quote, q.startSec !== undefined ? { startSec: q.startSec, windowSec: 120 } : undefined)) {
      return {
        ok: false,
        error: `quote_refs 第 ${i + 1} 条引用在录音逐字稿中找不到对应原文（quote="${q.quote.slice(0, 60)}"）。请只摘录转写里真实出现的话，不要编造或改写成自己的总结后加引号，修正后重新调用 save_event_card。`,
      }
    }
  }
  for (let i = 0; i < memoryCandidates.length; i++) {
    const c = memoryCandidates[i]
    if (!c.topicKey || !c.fact) {
      return { ok: false, error: `memory_candidates 第 ${i + 1} 条缺少 topicKey 或 fact，请补齐后重试（拿不准的长期事实宁可不写）。` }
    }
    if (!c.evidenceQuote || !Number.isFinite(c.startSec) || c.startSec < 0) {
      return { ok: false, error: `memory_candidates 第 ${i + 1} 条缺少有效的 evidenceQuote 或 startSec（每条老板长期事实候选都必须附原话证据与时间点）。` }
    }
    if (!isQuoteInTranscript(transcript.segments, c.evidenceQuote, { startSec: c.startSec, windowSec: 60 })) {
      return {
        ok: false,
        error: `memory_candidates 第 ${i + 1} 条的 evidenceQuote 在逐字稿（含 startSec±60s 与整篇容错）中找不到原文（"${c.evidenceQuote.slice(0, 60)}"）。长期事实只能基于老板真实说过的原话，请换成真实引用或删除该候选。`,
      }
    }
  }
  return { ok: true }
}
