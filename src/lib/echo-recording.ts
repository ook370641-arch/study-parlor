import type { EchoAsrProvider, RecordingMaterial } from '@shared/echo'

export const RECORDING_AREA_OPTIONS = ['全部', '工作', '学习', '写作', '生活'] as const

export function inferAsrProvider(m: Pick<RecordingMaterial, 'asrProvider' | 'provider' | 'sourceType'>): EchoAsrProvider | null {
  if (m.asrProvider === 'local' || m.asrProvider === 'dashscope') return m.asrProvider
  if (m.provider === 'local-sherpa') return 'local'
  if (m.provider === 'dashscope-filetrans') return 'dashscope'
  return null
}

export function describeRecordingTech(m: Pick<RecordingMaterial, 'asrProvider' | 'provider' | 'model' | 'sourceType' | 'audioInsightsStatus'>): { label: string; model: string } {
  if (m.sourceType === 'text' || m.provider === 'text') return { label: '文字导入（纯文字无原声）', model: '' }
  if (m.sourceType === 'fixture' || m.provider === 'fixture') return { label: '示例转写', model: '内置示例' }
  const asr = inferAsrProvider(m)
  if (asr === 'dashscope') {
    return { label: `阿里云百炼 · 说话人分离${m.audioInsightsStatus === 'ready' ? ' + 听感洞察' : ''}`, model: m.model || '' }
  }
  if (asr === 'local') return { label: '本地离线 · SenseVoice', model: m.model || '' }
  return { label: '语音识别', model: m.model || '' }
}

export function recordingAgentStatusLabel(status?: RecordingMaterial['agentEventStatus']): string {
  if (status === 'running') return '主助理研判中…'
  if (status === 'queued') return '主助理排队中'
  if (status === 'done') return '主助理已回应'
  if (status === 'error') return '主助理触发失败'
  return ''
}

export function audioMimeType(fileName: string): string {
  const ext = (fileName.match(/\.[^.]+$/)?.[0] || '').toLowerCase()
  const map: Record<string, string> = {
    '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.webm': 'audio/webm',
    '.ogg': 'audio/ogg', '.mp4': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  }
  return map[ext] || 'audio/mpeg'
}
