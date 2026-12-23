import { useEffect, useState } from 'react'
import { useEchoStore } from '@/store/echo'

const PREFILL_PROMPTS: Record<number, string> = {
  1: '帮我找找之前提过的某本书或观点，结合录音原话和学习笔记一起对照。我想找的是：',
  2: '帮我把这周聊过的事串成一页回顾，重点整理结论、待办和待确认事项，并附上相关录音出处。',
}

export function prefillEchoIdea(index: number) {
  const prompt = PREFILL_PROMPTS[index]
  if (!prompt) return
  const s = useEchoStore.getState()
  s.setDraft(s.session?.id ?? '__new__', prompt)
  document.querySelector<HTMLTextAreaElement>('[data-testid="echo-composer-input"]')?.focus()
}

export function EchoOrganizePicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const materials = useEchoStore(s => s.materials)
  const pickAudio = useEchoStore(s => s.pickAudio)
  const organizeMaterial = useEchoStore(s => s.organizeMaterial)
  const [notice, setNotice] = useState('')
  const [uploading, setUploading] = useState(false)

  useEffect(() => { if (open) setNotice('') }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const sorted = materials
    .filter(m => m.status === 'ready' || m.status === 'queued' || m.status === 'transcoding' || m.status === 'transcribing' || m.status === 'summarizing')
    .sort((a, b) => Number(b.status === 'ready') - Number(a.status === 'ready'))
  const upload = async () => {
    if (uploading) return
    setUploading(true)
    try {
      const res = await pickAudio()
      if (res && !res.canceled && res.materialIds?.length) {
        setNotice('录音已加入转写队列，转写完成后会自动出现在上方列表，点击即可在对话里整理。')
      }
    } catch (e) {
      setNotice('上传失败：' + ((e as Error)?.message || '未知错误'))
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/20 flex items-center justify-center p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="整理一段录音" data-testid="echo-organize-picker" onClick={e => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-black/10 p-5 text-[#262421]">
        <div className="flex items-center justify-between mb-1">
          <div className="text-sm font-semibold">整理一段录音</div>
          <button type="button" aria-label="关闭素材选择" onClick={onClose} className="text-xs text-[#8b857c] bg-transparent border-none cursor-pointer focus:ring-0 focus:ring-offset-0">✕</button>
        </div>
        <div className="text-xs text-[#8b857c] mb-4">选一段已转好的录音，直接在对话里整理成结论、待办和灵感。</div>

        <div className="max-h-72 overflow-y-auto space-y-1 mb-4">
          {sorted.length === 0 && <div className="text-xs text-[#a49e94] py-4 text-center">素材库还没有可整理的录音，可以先上传一段；转写失败的录音请到「素材」页重试。</div>}
          {sorted.map(m => {
            const ready = m.status === 'ready'
            return (
              <button
                key={m.id}
                type="button"
                disabled={!ready}
                data-testid={`echo-organize-material-${m.id}`}
                onClick={() => { onClose(); void organizeMaterial(m.id) }}
                className={`w-full text-left px-3 py-2.5 rounded-xl border-none bg-transparent ${ready ? 'hover:bg-[#f5f3ee] cursor-pointer' : 'opacity-60 cursor-default'}`}
              >
                <span className="block text-xs font-medium text-[#262421]">{m.title}</span>
                <span className="block text-[11px] text-[#8b857c] mt-0.5 truncate">{ready ? (m.summary || '转写已就绪') : (m.progressText || '转写处理中…')}</span>
              </button>
            )
          })}
        </div>

        {notice && <div data-testid="echo-organize-notice" className="text-xs text-[#6d8c78] bg-[#f4f8f4] rounded-lg px-3 py-2 mb-3">{notice}</div>}
        <div className="flex items-center justify-between">
          <button type="button" data-testid="echo-organize-upload" disabled={uploading} onClick={() => void upload()} className="text-xs px-3.5 py-1.5 rounded-full bg-[#262421] text-white border-none cursor-pointer disabled:opacity-40 focus:ring-0 focus:ring-offset-0">上传新录音</button>
          <button type="button" onClick={onClose} className="text-xs text-[#8b857c] bg-transparent border-none cursor-pointer focus:ring-0 focus:ring-offset-0">取消</button>
        </div>
      </div>
    </div>
  )
}
