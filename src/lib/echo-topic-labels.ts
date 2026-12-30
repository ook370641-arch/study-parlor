import type { EchoTopicStatus } from '@shared/echo'

export const TOPIC_STATUS_ORDER: EchoTopicStatus[] = ['needs_user', 'in_progress', 'done', 'daily_echo']

export const TOPIC_STATUS_LABELS: Record<EchoTopicStatus, string> = {
  needs_user: '待你确认',
  in_progress: '待推进',
  done: '已定结论',
  daily_echo: '日常沉淀',
}

export const TOPIC_STATUS_MD_LABELS: Record<EchoTopicStatus, string> = {
  needs_user: '待你确认',
  in_progress: '待推进',
  done: '已结论/归档',
  daily_echo: '日常沉淀',
}

export function isEchoTopicStatus(v: unknown): v is EchoTopicStatus {
  return v === 'needs_user' || v === 'in_progress' || v === 'done' || v === 'daily_echo'
}

export function formatTopicSec(sec: number | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return ''
  const s = Math.floor(sec)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function formatTopicRange(startSec?: number, endSec?: number): string {
  const start = formatTopicSec(startSec)
  if (!start) return ''
  const end = formatTopicSec(endSec)
  return end ? `${start}–${end}` : `${start} 起`
}
