import type { DragEvent, ReactNode } from 'react'
import type { TopicMeta } from '@shared/index'
import { moveOrderedKey } from '@/lib/content-pins'
import { useStore } from '@/store'

const MIME = 'application/x-study-pinned-topic'

export function PinnedTopicDnd({ topic, orderedTopics, children }: {
  topic: TopicMeta
  orderedTopics: TopicMeta[]
  children: ReactNode
}) {
  const reorder = (source: string, target: string, placement: 'before' | 'after') => {
    const keys = moveOrderedKey(orderedTopics.map(item => item.dirName), source, target, placement)
    void useStore.getState().reorderContentPins('studyTopics', keys)
  }
  const readKey = (event: DragEvent) => event.dataTransfer.getData(MIME)
  return (
    <div
      data-testid={`pinned-study-topic-${topic.dirName}`}
      className="break-inside-avoid"
      draggable
      onDragStart={event => {
        event.dataTransfer.setData(MIME, topic.dirName)
        event.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes(MIME)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDrop={event => {
        const source = readKey(event)
        if (!source || source === topic.dirName) return
        event.preventDefault()
        const rect = event.currentTarget.getBoundingClientRect()
        reorder(source, topic.dirName, event.clientY > rect.top + rect.height / 2 ? 'after' : 'before')
      }}
    >
      {children}
    </div>
  )
}
