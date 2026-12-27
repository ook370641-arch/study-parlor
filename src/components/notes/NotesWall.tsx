import { useMemo, useState } from 'react'
import { useStore } from '@/store'
import { groupNotesForDisplay, noteDisplayPinKey, type NoteDisplayItem } from '@/lib/notes-list'
import type { NoteCategory, NoteEntry, NoteSortBy } from '@shared/index'
import { noteCoverImage } from '@/lib/note-cover'
import { BookChapterSelect } from './BookChapterSelect'
import { NoteCover } from './NoteCover'
import { NoteCoverGenerator } from './NoteCoverGenerator'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'
import { AlbumCard } from '@/components/album-wall/AlbumCard'
import { AlbumGrid, AlbumWall } from '@/components/album-wall/AlbumWall'
import { PinnedSection } from '@/components/PinnedSection'
import { PinToggleButton } from '@/components/PinToggleButton'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { globalPinnedItems, normalItems } from '@/lib/content-pins'
import { PinnedNoteDnd } from './PinnedNoteDnd'
import { updateNotesArchived } from './note-archive'
import { NOTE_CATEGORY_LABELS, NOTE_SORT_LABELS } from './NotesShelf'

function urlSlug(url: string): string {
  return url.split('/').pop() || 'note'
}

/** 主区专辑墙：无打开笔记时的笔记主页。排序/分类与第二列封面行共享 store 状态。 */
export function NotesWall({ showFilters = true }: { showFilters?: boolean }) {
  const notesList = useStore(s => s.notesList)
  const briefingTheme = useStore(s => s.briefingTheme)
  const isAcademic = briefingTheme !== 'newspaper'
  const optionClass = isAcademic ? 'bg-[#2a1f1a] text-[#e8d5b7]' : 'bg-white text-[#2a2420]'
  const selectClass = `text-[1em] border rounded px-1.5 py-1 ${isAcademic ? 'bg-[#2a1f1a] text-parchment/90 border-parchment/25' : 'bg-white text-[#2a2420] border-[#c9c0b4]'}`
  const notesCategory = useStore(s => s.notesCategory)
  const setNotesCategory = useStore(s => s.setNotesCategory)
  const notesSortBy = useStore(s => s.notesSortBy)
  const setNotesSortBy = useStore(s => s.setNotesSortBy)
  const selectWritingFile = useStore(s => s.selectWritingFile)
  const articleMetaCache = useStore(s => s.anthropicBlogCache.articleMetaCache)
  const blogArticles = useStore(s => s.anthropicBlogCache.articles)
  const writingUISize = useStore(s => s.writingUIFontSize)
  const contentPins = useStore(s => s.contentPins)
  const deleteNoteAction = useStore(s => s.deleteNoteAction)
  const [pendingDelete, setPendingDelete] = useState<NoteEntry | null>(null)
  const [archivingKey, setArchivingKey] = useState<string | null>(null)

  const sorted = useMemo(() => groupNotesForDisplay(notesList ?? [], notesSortBy, notesCategory), [notesList, notesSortBy, notesCategory])
  const pinned = useMemo(() => globalPinnedItems(sorted, contentPins, 'notes', noteDisplayPinKey), [sorted, contentPins])
  const normal = useMemo(() => normalItems(sorted, contentPins, 'notes', noteDisplayPinKey), [sorted, contentPins])
  const uiSize = WRITING_UI_STYLES[writingUISize]
  const coverMinWidth = Math.round(150 * Number.parseInt(uiSize, 10) / 12)

  const renderCard = (item: NoteDisplayItem, pinnedView = false) => {
    const entry = item.kind === 'book' ? item.latest : item.entry
    const coverEntry = item.kind === 'book' ? item.entries.find(note => note.coverUrl) ?? entry : entry
    const rating = item.kind === 'book' ? item.rating : entry.meta.rating
    const slug = urlSlug(entry.meta.url)
    const pinKey = noteDisplayPinKey(item)
    const toggleArchived = async () => {
      if (archivingKey) return
      const entries = item.kind === 'book' ? item.entries : [entry]
      const archivedAt = entry.meta.archived_at ? undefined : new Date().toISOString()
      setArchivingKey(item.key)
      try { await updateNotesArchived(entries, archivedAt) } finally { setArchivingKey(null) }
    }
    const card = (
      <AlbumCard
        key={item.key}
        testId={`wall-album-${slug}`}
        title={item.kind === 'book' ? item.book : entry.meta.title}
        onOpen={() => { void selectWritingFile(entry.path) }}
        className="transition-transform hover:-translate-y-0.5"
        style={{ boxShadow: '0 6px 16px rgba(0,0,0,.5)' }}
        cover={<NoteCover entry={coverEntry} className="absolute inset-0 w-full h-full" />}
          scrimStyle={{ background: 'linear-gradient(180deg, rgba(20,12,8,0) 26%, rgba(20,12,8,.78) 50%, rgba(20,12,8,.94) 72%, rgba(20,12,8,.97) 100%)' }}
        footerClassName="p-2.5"
        titleClassName="text-[1em] text-[#f0e2c8] line-clamp-2"
        meta={(
          <div className="mt-1 space-y-1.5">
            <div className="text-[0.833em] text-parchment/75">{rating > 0 ? '★'.repeat(rating) : '未评'}</div>
            {item.kind === 'book' && (
              <div data-testid={`note-wall-chapter-${slug}`} className="pointer-events-auto relative z-20 w-full max-w-full" onClick={event => event.stopPropagation()}>
                <BookChapterSelect group={item} onPick={(path) => { void selectWritingFile(path) }} fontSize="0.833em" className="w-full max-w-full" />
              </div>
            )}
          </div>
        )}
        hoverMeta={typeof entry.wordCount === 'number' ? <span data-testid={`note-wall-word-count-${slug}`}>{entry.wordCount.toLocaleString('zh-CN')} 字</span> : undefined}
        topRight={(
          <div className="absolute right-2 top-2 z-20 flex items-center gap-1">
            <PinToggleButton
              testId={`pin-note-wall-${slug}`}
              title={item.kind === 'book' ? item.book : entry.meta.title}
              pinned={contentPins.notes.includes(pinKey)}
              onToggle={() => { void useStore.getState().toggleContentPin('notes', pinKey) }}
              className="bg-black/45 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
            />
            <button
              type="button"
              data-testid={`note-wall-archive-${slug}`}
              aria-label={`${entry.meta.archived_at ? '恢复' : '归档'}《${entry.meta.title}》`}
              title={entry.meta.archived_at ? '恢复笔记' : '归档笔记'}
              disabled={archivingKey === item.key}
              onClick={event => { event.stopPropagation(); void toggleArchived() }}
              className="inline-flex h-6 w-6 items-center justify-center rounded bg-black/45 text-xs text-parchment/85 opacity-0 transition-opacity hover:text-parchment group-hover:opacity-100 group-focus-within:opacity-100"
            >{entry.meta.archived_at ? '↩' : '📦'}</button>
            <button
              type="button"
              data-testid={`note-wall-delete-${slug}`}
              aria-label={`删除《${entry.meta.title}》`}
              title="删除笔记"
              onClick={event => { event.stopPropagation(); setPendingDelete(entry) }}
              className="inline-flex h-6 w-6 items-center justify-center rounded bg-black/45 text-xs text-red-200 opacity-0 transition-opacity hover:text-red-100 group-hover:opacity-100 group-focus-within:opacity-100"
            >🗑</button>
          </div>
        )}
        topLeft={!noteCoverImage(coverEntry, articleMetaCache, blogArticles) ? (
          <NoteCoverGenerator entry={entry} fillCover className="absolute left-2 top-2 z-20 !min-h-[28px] !bg-[#1a1512] text-parchment hover:text-parchment" />
        ) : undefined}
      />
    )
    return pinnedView ? <PinnedNoteDnd key={item.key} item={item} orderedItems={pinned}>{card}</PinnedNoteDnd> : card
  }

  return (
    <AlbumWall domain="notes" testId="notes-wall" style={{ fontSize: uiSize }}>
      <h1 className="sr-only">笔记专辑墙</h1>
      <h2 className="sr-only">笔记分组</h2>
      {showFilters && (
        <div className="flex items-center gap-2 pb-5">
          <select
            data-testid="notes-wall-category-select"
            aria-label="筛选笔记来源"
            value={notesCategory}
            onChange={(e) => setNotesCategory(e.target.value as NoteCategory)}
            className={selectClass}
          >
            {(Object.keys(NOTE_CATEGORY_LABELS) as NoteCategory[]).map(key => (
              <option key={key} className={optionClass} value={key}>{NOTE_CATEGORY_LABELS[key]}</option>
            ))}
          </select>
          <select
            data-testid="notes-wall-sort-select"
            aria-label="排序笔记"
            value={notesSortBy}
            onChange={(e) => setNotesSortBy(e.target.value as NoteSortBy)}
            className={selectClass}
          >
            {(Object.keys(NOTE_SORT_LABELS) as NoteSortBy[]).map(key => (
              <option key={key} className={optionClass} value={key}>{NOTE_SORT_LABELS[key]}</option>
            ))}
          </select>
        </div>
      )}
      {sorted.length === 0 && notesList !== null ? (
        <div data-testid="notes-wall-empty" className="flex h-[calc(100%-3rem)] items-center justify-center px-6">
          <p className={`text-center text-[1em] ${isAcademic ? 'text-parchment/50' : 'text-[#5c5046]'}`}>
            {notesCategory === 'all' ? '书架还空着——点左侧「导入已读」把读过的文章放上架' : '该分类下暂无笔记'}
          </p>
        </div>
      ) : (
        <>
          <PinnedSection scope="notes" count={pinned.length}>
            <AlbumGrid minWidth={coverMinWidth}>{pinned.map(item => renderCard(item, true))}</AlbumGrid>
          </PinnedSection>
          <AlbumGrid minWidth={coverMinWidth}>{normal.map(item => renderCard(item))}</AlbumGrid>
        </>
      )}
      <ConfirmDialog
        open={pendingDelete !== null}
        title="删除笔记"
        icon="trash"
        confirmLabel="删除"
        confirmVariant="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void deleteNoteAction(pendingDelete.path)
          setPendingDelete(null)
        }}
      >
        <p>确定删除笔记《{pendingDelete?.meta.title}》？文件将被永久删除，无法恢复。</p>
      </ConfirmDialog>
    </AlbumWall>
  )
}
