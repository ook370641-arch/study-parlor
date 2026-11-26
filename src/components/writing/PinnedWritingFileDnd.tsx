import type { DragEvent, ReactNode } from 'react'
import type { WritingTreeNode } from '@shared/index'
import { moveOrderedKey } from '@/lib/content-pins'
import { useStore } from '@/store'

const MIME = 'application/x-writing-pinned-file'

export function PinnedWritingFileDnd({ file, orderedFiles, children }: {
  file: WritingTreeNode
  orderedFiles: WritingTreeNode[]
  children: ReactNode
}) {
  const readKey = (event: DragEvent) => event.dataTransfer.getData(MIME)
  return (
    <div
      draggable
      data-testid={`pinned-writing-file-${file.path}`}
      onDragStart={event => {
        event.dataTransfer.setData(MIME, file.path)
        event.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes(MIME)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDrop={event => {
        const source = readKey(event)
        if (!source || source === file.path) return
        event.preventDefault()
        const rect = event.currentTarget.getBoundingClientRect()
        const placement = event.clientY > rect.top + rect.height / 2 ? 'after' : 'before'
        const keys = moveOrderedKey(orderedFiles.map(item => item.path), source, file.path, placement)
        void useStore.getState().reorderContentPins('writingFiles', keys)
      }}
    >
      {children}
    </div>
  )
}
