import type { DragEvent, ReactNode } from 'react'
import { moveOrderedKey } from '@/lib/content-pins'
import { noteDisplayPinKey, type NoteDisplayItem } from '@/lib/notes-list'
import { useStore } from '@/store'

const MIME = 'application/x-pinned-note'

export function PinnedNoteDnd({ item, orderedItems, children }: {
  item: NoteDisplayItem
  orderedItems: NoteDisplayItem[]
  children: ReactNode
}) {
  const key = noteDisplayPinKey(item)
  return (
    <div
      draggable
      onDragStart={event => {
        event.dataTransfer.setData(MIME, key)
        event.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes(MIME)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDrop={event => {
        const source = event.dataTransfer.getData(MIME)
        if (!source || source === key) return
        event.preventDefault()
        const rect = event.currentTarget.getBoundingClientRect()
        const placement = event.clientY > rect.top + rect.height / 2 ? 'after' : 'before'
        const keys = moveOrderedKey(orderedItems.map(noteDisplayPinKey), source, key, placement)
        void useStore.getState().reorderContentPins('notes', keys)
      }}
    >
      {children}
    </div>
  )
}
