import { useState } from 'react'
import { useStore } from '@/store'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import type { BookNoteDisplayItem } from '@/lib/notes-list'
import { BookChapterSelect } from './BookChapterSelect'
import { NoteCover } from './NoteCover'
import type { NoteEntry, NoteSource } from '@shared/index'
import { ItemActionMenu } from '@/components/ItemActionMenu'
import { PinToggleButton } from '@/components/PinToggleButton'
import { updateNotesArchived } from './note-archive'

const SOURCE_LABEL: Record<NoteSource, string> = { anthropic: 'Anthropic', web: '网页', book: '书籍', unknown: '未知' }

function urlSlug(url: string): string {
  return url.split('/').pop() || 'note'
}

export function NoteRow({ entry, group, onOpen }: { entry: NoteEntry; group?: BookNoteDisplayItem; onOpen: (path: string) => void }) {
  const deleteNoteAction = useStore(s => s.deleteNoteAction)
  const contentPins = useStore(s => s.contentPins)
  const theme = useStore(s => s.briefingTheme)
  const isAcademic = theme !== 'newspaper'
  const [selectedPath, setSelectedPath] = useState(entry.path)
  const currentEntry = group?.entries.find(item => item.path === selectedPath) ?? entry
  const selected = useStore(s => s.writingFile?.path === currentEntry.path)
  const coverEntry = group?.entries.find(item => item.coverUrl) ?? currentEntry
  const [confirming, setConfirming] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const { title, rating, source } = currentEntry.meta
  const sourceLabel = currentEntry.meta.book || source === 'book' ? '书籍' : SOURCE_LABEL[source]
  const slug = urlSlug(currentEntry.meta.url)
  const pinKey = group ? `book:${group.book}` : `single:${entry.path}`
  const pinned = contentPins.notes.includes(pinKey)
  const toggleArchived = async () => {
    if (archiving) return
    const entries = group?.entries ?? [currentEntry]
    const archivedAt = currentEntry.meta.archived_at ? undefined : new Date().toISOString()
    setArchiving(true)
    try { await updateNotesArchived(entries, archivedAt) } finally { setArchiving(false) }
  }

  return (
    <>
      <ItemActionMenu mode="contextmenu" items={[
        { label: currentEntry.meta.archived_at ? '恢复笔记' : '归档笔记', testId: 'note-context-archive', onSelect: toggleArchived },
        { label: '删除笔记', testId: 'note-context-delete', danger: true, onSelect: () => setConfirming(true) },
      ]} label="笔记更多操作" testId={`note-more-${slug}`} showTrigger>
      <div
        data-testid={`note-card-${slug}`}
        role="button"
        tabIndex={0}
        className={`group relative flex items-start gap-2 rounded py-2 pl-1.5 pr-10 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ember/80 ${isAcademic ? '' : 'text-[#2a1f1a]'}`}
        style={selected ? { background: 'rgba(217,119,87,.16)', boxShadow: 'inset 2px 0 0 #d97757' } : undefined}
        onClick={() => onOpen(currentEntry.path)}
        onKeyDown={event => {
          if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
          event.preventDefault()
          onOpen(currentEntry.path)
        }}
      >
        <NoteCover entry={coverEntry} className="shrink-0 w-[2.5em] h-[3.5em] rounded-[2px]" />
        <div className="min-w-0 flex-1">
          <div title={group?.book ?? title} className={`truncate text-[1em] leading-snug ${isAcademic ? 'text-parchment/90' : 'text-[#2a1f1a]'}`}>{group?.book ?? title}</div>
          <div className={`mt-0.5 text-[0.75em] ${isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}`}>
            {(group?.rating ?? rating) > 0 && <>{'★'.repeat(group?.rating ?? rating)} · </>}{sourceLabel}
          </div>
          {group && (
            <BookChapterSelect
              group={group}
              currentPath={currentEntry.path}
              onPick={(path) => { setSelectedPath(path); onOpen(path) }}
              fontSize="0.75em"
              className="mt-1.5 w-full max-w-none"
            />
          )}
        </div>
        <PinToggleButton
          testId={`pin-note-row-${slug}`}
          title={group?.book ?? title}
          pinned={pinned}
          onToggle={() => { void useStore.getState().toggleContentPin('notes', pinKey) }}
          className={`absolute right-9 top-1.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 aria-pressed:opacity-100 ${isAcademic ? '' : '!text-[#5c5046]'}`}
        />
      </div>
      </ItemActionMenu>
      <ConfirmDialog
        open={confirming} title="删除笔记" icon="trash" confirmLabel="删除" confirmVariant="danger"
        onCancel={() => setConfirming(false)}
        onConfirm={() => { setConfirming(false); void deleteNoteAction(currentEntry.path) }}
      >
        <p>确定删除笔记《{title}》？文件将被永久删除，无法恢复。</p>
      </ConfirmDialog>
    </>
  )
}
