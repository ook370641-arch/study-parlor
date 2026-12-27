import { useState } from 'react'
import { useStore } from '@/store'
import type { NoteEntry } from '@shared/index'
import { ACADEMIC_BODY_STYLES, ACADEMIC_HEADING_STYLES } from '@/lib/briefing-font-size'
import { NoteCoverGenerator } from './NoteCoverGenerator'
import { AiNoteGenerator } from './AiNoteGenerator'

export function NoteMetaHeader({ entry }: { entry: NoteEntry }) {
  const updateNoteMetaAction = useStore(s => s.updateNoteMetaAction)
  const theme = useStore(s => s.briefingTheme)
  const briefingFontSize = useStore(s => s.briefingFontSize)
  const isAcademic = theme !== 'newspaper'
  const { path, meta } = entry
  const [infoOpen, setInfoOpen] = useState(false)
  const isWholeBook = meta.bookScope === 'whole'
  const showMeta = !isWholeBook || infoOpen
  const hasPdfBookCover = meta.source === 'book' && entry.coverUrl?.startsWith('data:image/png;base64,')
  const bodySize = ACADEMIC_BODY_STYLES[briefingFontSize]
  const headingSize = ACADEMIC_HEADING_STYLES[briefingFontSize]
  const bodyPx = Number.parseInt(bodySize.size, 10)
  const titleFontSize = `${Math.max(Number.parseInt(headingSize.size, 10), bodyPx + 4)}px`
  const summaryFontSize = `${Math.min(16, Math.max(14, Math.round(14 + (bodyPx - 17) * 2 / 18)))}px`

  const inputCls = `bg-transparent outline-none border-none min-w-0 ${isAcademic ? 'placeholder:text-parchment/55' : 'placeholder:text-[#6b5d52]'}`

  return (
    <div className="relative pb-5">
      <h1 className="sr-only">{meta.title || '未命名笔记'}</h1>
      {showMeta && <input
        data-testid="note-meta-title"
        aria-label="笔记标题"
        className={`${inputCls} w-full leading-snug ${isAcademic ? 'text-[#f0e2c8]' : 'text-[#1f1a17]'}`}
        style={{ fontSize: titleFontSize, fontWeight: Math.max(headingSize.weight, 600), lineHeight: 1.3 }}
        defaultValue={meta.title}
        placeholder="未命名笔记"
        onBlur={e => { if (e.target.value !== meta.title) void updateNoteMetaAction(path, { title: e.target.value }) }}
      />}
      <div className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] ${isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}`}>
        {showMeta && (
          <span data-testid="star-rating" role="group" aria-label="笔记评分" className="inline-flex items-center">
            {[1, 2, 3, 4, 5].map(n => {
              const filled = n <= (meta.rating ?? 0)
              return (
                <button
                  key={n}
                  type="button"
                  data-testid={`star-${n}`}
                  aria-label={`评分 ${n} 星`}
                  aria-pressed={meta.rating === n}
                  onClick={() => void updateNoteMetaAction(path, { rating: meta.rating === n ? 0 : n })}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-[14px] outline-none focus-visible:ring-1 focus-visible:ring-ember"
                  style={{ color: filled ? '#d97757' : (isAcademic ? '#a89880' : '#7a6c5e') }}
                >
                  {filled ? '★' : '☆'}
                </button>
              )
            })}
          </span>
        )}
        {showMeta && meta.source === 'anthropic' && (
          <span className={`px-2 py-0.5 text-[11px] leading-4 rounded-full border ${isAcademic ? 'bg-[#d97757]/20 text-[#e09a7e] border-[#d97757]/45' : 'bg-ember/10 text-[#8a3a2b] border-ember/40'}`}>
            Anthropic
          </span>
        )}
        {showMeta && <span>
          {meta.read_at ? `读完于 ${meta.read_at.slice(0, 10)} · ` : ''}收录于 {meta.collected_at.slice(0, 10)}
        </span>}
        <div className="ml-auto flex items-center gap-2">
          <AiNoteGenerator entry={entry} />
          <button
            data-testid="note-meta-info-toggle"
            title={isWholeBook ? '笔记信息' : '链接与亮点'} aria-label={isWholeBook ? '笔记信息' : '链接与亮点'}
            aria-expanded={infoOpen}
            className={`inline-flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center rounded text-xs outline-none focus-visible:ring-1 focus-visible:ring-ember ${isAcademic ? 'text-parchment/75 hover:text-parchment' : 'text-[#5c5046] hover:text-[#1f1a17]'}`}
            onClick={() => setInfoOpen(o => !o)}
          >ⓘ</button>
        </div>
      </div>
      {showMeta && <input
        data-testid="note-meta-summary"
        className={`${inputCls} mt-3 w-full italic border-l-2 border-ember/70 pl-3 py-1.5 bg-ember/5 rounded-r ${isAcademic ? 'text-parchment/85' : 'text-[#4a3f37]'}`}
        style={{ fontSize: summaryFontSize, lineHeight: 1.5 }}
        defaultValue={meta.summary}
        placeholder="尚未评注…"
        onBlur={e => { if (e.target.value !== meta.summary) void updateNoteMetaAction(path, { summary: e.target.value }) }}
      />}
      {infoOpen && (
        <div className={`absolute right-0 top-full z-20 mt-1 w-72 rounded border p-3 shadow-xl ${isAcademic ? 'border-parchment/15 bg-[#1a1512]' : 'border-[#c9c0b4] bg-white text-[#1f1a17]'}`}>
          <label className="block">
            <div className={`text-[11px] tracking-[0.15em] mb-1 ${isAcademic ? 'text-ember/85' : 'text-[#8a3a2b]'}`}>来源链接</div>
            <input
              data-testid="note-meta-url"
              className={`${inputCls} w-full text-[12px] border-b pb-1 ${isAcademic ? 'text-[#d2b08c] border-parchment/15' : 'text-[#4a3f37] border-[#1a1a1a]/15'}`}
              defaultValue={meta.url}
              placeholder="来源链接"
              onBlur={e => { if (e.target.value !== meta.url) void updateNoteMetaAction(path, { url: e.target.value }) }}
            />
          </label>
          <label className="block mt-3">
            <div className={`text-[11px] tracking-[0.15em] mb-1 ${isAcademic ? 'text-ember/85' : 'text-[#8a3a2b]'}`}>核心亮点</div>
            <input
              data-testid="note-meta-highlight"
              className={`${inputCls} w-full text-[12px] italic border-b pb-1 ${isAcademic ? 'text-parchment/85 border-parchment/15' : 'text-[#2a2420] border-[#1a1a1a]/15'}`}
              defaultValue={meta.highlight}
              placeholder="尚未评注…"
              onBlur={e => { if (e.target.value !== meta.highlight) void updateNoteMetaAction(path, { highlight: e.target.value }) }}
            />
          </label>
          {entry.coverUrl && !hasPdfBookCover && (
            <div className={`mt-4 border-t pt-3 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
              <div className={`mb-2 text-[11px] tracking-[0.15em] ${isAcademic ? 'text-ember/85' : 'text-[#8a3a2b]'}`}>内容符号封面</div>
              <NoteCoverGenerator entry={entry} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
