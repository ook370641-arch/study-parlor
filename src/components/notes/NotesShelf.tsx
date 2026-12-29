import { useEffect, useMemo, useState } from 'react'
import { useStore } from '@/store'
import type { NoteCategory, NoteSortBy } from '@shared/index'
import { groupNotesForDisplay, noteDisplayPinKey, type NoteDisplayItem } from '@/lib/notes-list'
import { PromptDialog } from '../writing/PromptDialog'
import { NoteRow } from './NoteRow'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'
import { PinnedSection } from '@/components/PinnedSection'
import { globalPinnedItems, normalItems } from '@/lib/content-pins'
import { PinnedNoteDnd } from './PinnedNoteDnd'

export const NOTE_CATEGORY_LABELS: Record<NoteCategory, string> = {
  all: '全部来源',
  anthropic: 'Anthropic',
  book: '书籍',
  web: '网页',
  unknown: '未知',
  archived: '已归档',
}

export const NOTE_SORT_LABELS: Record<NoteSortBy, string> = {
  source: '按类型',
  time: '最新收录',
  rating: '按评分',
}

export function NotesShelf({ theme: themeProp }: { theme?: 'academic' | 'newspaper' }) {
  const storeTheme = useStore(s => s.briefingTheme)
  const isAcademic = (themeProp ?? storeTheme) !== 'newspaper'
  const optionClass = isAcademic ? 'bg-[#2a1f1a] text-[#e8d5b7]' : 'bg-white text-[#2a2420]'
  const selectClass = `text-[1em] border rounded px-1.5 py-0.5 ${isAcademic ? 'bg-[#2b2018] text-parchment border-parchment/15' : 'bg-white text-[#2a2420] border-[#c9c0b4]'}`
  const notesList = useStore(s => s.notesList)
  const notesSortBy = useStore(s => s.notesSortBy)
  const setNotesSortBy = useStore(s => s.setNotesSortBy)
  const notesCategory = useStore(s => s.notesCategory)
  const setNotesCategory = useStore(s => s.setNotesCategory)
  const loadNotes = useStore(s => s.loadNotes)
  const createNoteManual = useStore(s => s.createNoteManual)
  const importReadNotesAction = useStore(s => s.importReadNotesAction)
  const assistantOpen = useStore(s => s.writingAssistantOpen)
  const panelMode = useStore(s => s.writingPanelMode)
  const selectWritingFile = useStore(s => s.selectWritingFile)
  const selectCompanionFile = useStore(s => s.selectCompanionFile)
  const writingUISize = useStore(s => s.writingUIFontSize)
  const contentPins = useStore(s => s.contentPins)

  const [newNote, setNewNote] = useState<{ step: 'title' } | { step: 'url'; title: string } | null>(null)

  useEffect(() => { void loadNotes() }, [loadNotes])

  const sorted = useMemo(() => groupNotesForDisplay(notesList ?? [], notesSortBy, notesCategory), [notesList, notesSortBy, notesCategory])
  const pinned = useMemo(() => globalPinnedItems(sorted, contentPins, 'notes', noteDisplayPinKey), [sorted, contentPins])
  const normal = useMemo(() => normalItems(sorted, contentPins, 'notes', noteDisplayPinKey), [sorted, contentPins])

  // 对照 armed 时点击 = 放入对照槽（与 WritingTree 同规则）
  const handleOpen = (path: string) => {
    if (assistantOpen && panelMode === 'companion') void selectCompanionFile(path)
    else void selectWritingFile(path)
  }

  const renderRow = (item: NoteDisplayItem, pinnedView = false) => {
    const row = item.kind === 'book'
      ? <NoteRow key={item.key} entry={item.latest} group={item} onOpen={handleOpen} />
      : <NoteRow key={item.key} entry={item.entry} onOpen={handleOpen} />
    return pinnedView ? <PinnedNoteDnd key={item.key} item={item} orderedItems={pinned}>{row}</PinnedNoteDnd> : row
  }

  return (
    <div data-testid="notes-shelf" className="flex flex-col" style={{ fontSize: WRITING_UI_STYLES[writingUISize] }}>
      <div className="flex items-center gap-2 px-3 pt-2">
        <select
          data-testid="notes-category-select"
          aria-label="筛选笔记来源"
          value={notesCategory}
          onChange={(e) => setNotesCategory(e.target.value as NoteCategory)}
          className={selectClass}
        >
          {(Object.keys(NOTE_CATEGORY_LABELS) as NoteCategory[]).map(key => (
            <option key={key} className={optionClass} value={key}>{NOTE_CATEGORY_LABELS[key]}</option>
          ))}
        </select>
        <button data-testid="notes-new-button" onClick={() => setNewNote({ step: 'title' })}
          className={`ml-auto min-h-[28px] rounded-md border px-2 py-0.5 text-[1em] ${isAcademic ? 'text-ink bg-ember border-ember font-medium hover:bg-ember/90' : 'text-[#2a1f1a] border-[#b89f8d] bg-ember/15'}`}>
          ＋ 新笔记
        </button>
      </div>
      <div className="flex items-center gap-2 px-3 pt-1.5 pb-1">
        <button data-testid="notes-import-button" title="导入已读" aria-label="导入已读"
          onClick={() => { void importReadNotesAction() }}
          className={`inline-flex min-h-[30px] min-w-[32px] items-center justify-center rounded border px-1.5 py-0.5 text-[1em] ${isAcademic ? 'bg-[#2b2018] text-parchment border-parchment/15 hover:bg-ember/20 hover:text-[#f2a487]' : 'text-[#2a2420] hover:text-[#1a1512] border-[#c9c0b4] bg-white'}`}>
          ⬆
        </button>
        <select data-testid="notes-sort-select" value={notesSortBy}
          aria-label="排序笔记"
          onChange={(e) => setNotesSortBy(e.target.value as NoteSortBy)}
          className={selectClass}>
          {(Object.keys(NOTE_SORT_LABELS) as NoteSortBy[]).map(key => (
            <option key={key} className={optionClass} value={key}>{NOTE_SORT_LABELS[key]}</option>
          ))}
        </select>
      </div>
      <div className="px-1.5 pb-3">
        {sorted.length === 0 && notesList !== null && (
          <div data-testid="notes-empty" className={`px-3 py-6 text-center text-[1em] ${isAcademic ? 'text-parchment/50' : 'text-[#5c5046]'}`}>
            {notesCategory === 'all' ? '书架还空着——点「导入已读」把读过的文章放上架' : '该分类下暂无笔记'}
          </div>
        )}
        <PinnedSection scope="notes" count={pinned.length}>
          <div>{pinned.map(item => renderRow(item, true))}</div>
        </PinnedSection>
        {normal.map(item => renderRow(item))}
      </div>
      {newNote?.step === 'title' && (
        <PromptDialog
          title="文章名:"
          onSubmit={(title) => setNewNote({ step: 'url', title })}
          onCancel={() => setNewNote(null)}
        />
      )}
      {newNote?.step === 'url' && (
        <PromptDialog
          title="网页:"
          onSubmit={(url) => {
            const title = newNote.title
            setNewNote(null)
            void createNoteManual({ title, url })
          }}
          onCancel={() => setNewNote(null)}
        />
      )}
    </div>
  )
}
