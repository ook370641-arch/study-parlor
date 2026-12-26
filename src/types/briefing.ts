export type BriefingDomain = 'notes' | 'study' | 'books' | 'writing' | 'anthropic'
export type BriefingChangeType = 'added' | 'modified' | 'removed'
export type BriefingTriggerKind = 'schedule' | 'manual' | 'startup' | 'blog-realtime'

export type BriefingChangeEvent = {
  seq: number
  eventId: string
  batchId: string
  itemId: string
  domain: BriefingDomain
  title: string
  changeType: BriefingChangeType
  origin: 'local' | 'listing'
  scope: string
  relativePath?: string
  sourceUrl?: string
  beforeHash?: string
  afterHash?: string
  summaryBefore: string
  summaryAfter: string
  changeNote?: string
  changedAt: string
}

export type BriefingChangeBatch = {
  id: string
  trigger: BriefingTriggerKind
  startedAt: string
  finishedAt: string
  status: 'ok' | 'error'
  baseline: boolean
  observedCount: number
  changeCount: number
  summaryUpdated: number
  eventIds: string[]
  error?: string
}

export type BriefingSummarySource = 'catalog' | 'progress_summary' | 'frontmatter' | 'guide' | 'listing' | 'excerpt' | 'llm'
