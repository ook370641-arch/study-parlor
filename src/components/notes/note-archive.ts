import type { NoteEntry } from '@shared/index'
import { useStore } from '@/store'

export async function updateNotesArchived(entries: NoteEntry[], archivedAt: string | undefined): Promise<boolean> {
  try {
    await Promise.all(entries.map(entry => useStore.getState().updateNoteMetaAction(entry.path, { archived_at: archivedAt })))
    return true
  } catch {
    const state = useStore.getState()
    state.showToast('部分笔记未能更新，已刷新列表')
    await state.loadNotes().catch(() => {})
    return false
  }
}
