import { useEffect, useRef, useState } from 'react'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import type { RecordingMaterial, TranscriptData } from '@shared/echo'
import { EchoOrganizedSection } from './EchoOrganizedSection'

const fmtDur = (sec: number) => sec ? `${Math.floor(sec / 60)}分${String(Math.round(sec % 60)).padStart(2, '0')}秒` : ''

function MaterialRow({ m }: { m: RecordingMaterial }) {
  const openMaterialChat = useEchoStore(s => s.openMaterialChat)
  const organizeMaterial = useEchoStore(s => s.organizeMaterial)
  const cancelMaterial = useEchoStore(s => s.cancelMaterial)
  const retryMaterial = useEchoStore(s => s.retryMaterial)
  const [open, setOpen] = useState(false)
  const [tr, setTr] = useState<TranscriptData | null>(null)
  const isWorking = m.status === 'queued' || m.status === 'transcoding' || m.status === 'transcribing' || m.status === 'summarizing'

  const toggleOpen = async () => {
    const next = !open
    setOpen(next)
    if (next) {
      const t = await ipc.echoGetTranscript(m.id)
      setTr(t)
    }
  }

  return (
    <div className="border-b border-black/5 last:border-b-0" data-testid={`echo-material-row-${m.id}`}>
      <div className="flex items-start gap-3 py-4">
        <div className="w-8 h-8 rounded-lg bg-[#efece6] flex items-center justify-center text-[#8b857c] text-xs shrink-0 mt-0.5">♪</div>
        <div className="flex-1 min-w-0">
          <button type="button" disabled={isWorking || m.status !== 'ready'} data-testid={`echo-material-body-${m.id}`} onClick={() => void toggleOpen()} className="block w-full text-left bg-transparent border-none p-0 cursor-pointer disabled:cursor-default focus:ring-0 focus:ring-offset-0">
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-[14px] font-semibold text-[#262421] truncate">{m.title}</div>
              <div className="text-xs text-[#6f6a62] shrink-0">{m.sourceType === 'text' || m.provider === 'text' ? '文字转写' : fmtDur(m.durationSec)}</div>
            </div>
            {isWorking ? (
              <div className="mt-1">
                <div className="text-xs text-[#c96445]">{m.progressText || '处理中'}</div>
                <div className="h-[2px] bg-black/5 rounded mt-1.5 overflow-hidden"><div className="h-full bg-[#c96445] w-1/2" /></div>
              </div>
            ) : m.status === 'failed' ? (
              <div className="text-xs text-[#b04a3a] mt-1">{m.errorMessage || '转写失败'}</div>
            ) : (
              <div className="text-xs text-[#7c766d] mt-1 leading-relaxed line-clamp-2">{m.summary || '转写已就绪，点开可查看逐句原文。'}</div>
            )}
          </button>
          <div className="flex items-center justify-between mt-2">
            <div className="text-[11px] text-[#b0aaa0]">
              {m.provider === 'fixture' ? '示例转写' : m.provider === 'text' || m.sourceType === 'text' ? '文字导入（纯文字无原声）' : m.provider} {m.tags?.length ? `· ${m.tags.join(' · ')}` : ''}
            </div>
            <div className="flex items-center gap-4 text-xs">
              {isWorking ? (
                <button type="button" data-testid={`echo-material-cancel-${m.id}`} onClick={() => void cancelMaterial(m.id)} className="text-[#8b857c] bg-transparent border-none cursor-pointer">取消</button>
              ) : m.status === 'failed' || m.status === 'canceled' ? (
                <button type="button" data-testid={`echo-material-retry-${m.id}`} onClick={() => void retryMaterial(m.id)} className="text-[#c96445] bg-transparent border-none cursor-pointer">重试</button>
              ) : (
                <>
                  <button type="button" data-testid={`echo-material-open-${m.id}`} onClick={() => void toggleOpen()} className="text-[#5f5952] hover:text-[#262421] font-medium bg-transparent border-none cursor-pointer">{open ? '收起原文' : '看逐句转写'}</button>
                  <button type="button" data-testid={`echo-material-organize-${m.id}`} onClick={() => void organizeMaterial(m.id)} className="text-[#6f6a62] hover:text-[#262421] bg-transparent border-none cursor-pointer">整理成卡</button>
                  <button type="button" data-testid={`echo-material-chat-${m.id}`} onClick={() => void openMaterialChat(m.id)} className="text-[#c96445] font-medium bg-transparent border-none cursor-pointer">聊聊这段 →</button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      {open && (
        <div className="ml-11 mb-4 rounded-xl bg-[#f1eee8] p-4 max-h-80 overflow-auto space-y-2 text-xs text-[#5f5952] leading-relaxed" data-testid={`echo-material-detail-${m.id}`}>
          {tr ? tr.segments.map(s => (
            <div key={s.index} className="flex items-start gap-2 group/seg">
              <span className="font-mono text-[#8b857c] w-11 shrink-0">[{Math.floor(s.startSec / 60)}:{String(Math.floor(s.startSec % 60)).padStart(2, '0')}]</span>
              <span className="flex-1 min-w-0">{s.text}</span>
              <button
                type="button"
                title="把这句原话作为引用挂到主群聊"
                data-testid={`echo-segment-quote-${m.id}-${s.index}`}
                onClick={() => {
                  const clock = `${Math.floor(s.startSec / 60)}:${String(Math.floor(s.startSec % 60)).padStart(2, '0')}`
                  const team = useEchoTeamStore.getState()
                  team.selectTarget('room')
                  team.insertQuotedReference(`《${m.title}》 ${clock} 原话：“${s.text}”`)
                  useEchoStore.getState().setTab('chat')
                  window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-testid="echo-team-composer-input"]')?.focus(), 80)
                }}
                className="shrink-0 text-[11px] text-[#8b857c] hover:text-[#b44e2d] bg-white/70 hover:bg-[#fbece5] border border-black/10 rounded px-1.5 py-0.5 cursor-pointer"
              >引用</button>
            </div>
          )) : <div>加载原文中…</div>}
        </div>
      )}
    </div>
  )
}

export function EchoMaterialsPanel() {
  const materials = useEchoStore(s => s.materials)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const pickAudio = useEchoStore(s => s.pickAudio)
  const useFixture = useEchoStore(s => s.useFixture)
  const importText = useEchoStore(s => s.importText)
  const ingestBytes = useEchoStore(s => s.ingestBytes)
  const [textOpen, setTextOpen] = useState(false)
  const [txt, setTxt] = useState('')
  const [title, setTitle] = useState('')
  const [showAll, setShowAll] = useState(false)
  const hasMaterials = materials.length > 0
  const [recording, setRecording] = useState(false)
  const [micError, setMicError] = useState('')
  const recRef = useRef<MediaRecorder | null>(null)

  const startMic = async () => {
    setMicError('')
    if (recording) { recRef.current?.stop(); setRecording(false); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      const chunks: BlobPart[] = []
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop())
        const buf = new Uint8Array(await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer())
        await ingestBytes(Array.from(buf), '.webm', '现场录音')
      }
      recRef.current = rec
      rec.start()
      setRecording(true)
      } catch { setRecording(false); setMicError('无法访问麦克风（权限被拒绝或设备占用），可改用「选择音频文件」或「导入转写文字」') }
  }

  useEffect(() => () => {
    const rec = recRef.current
    if (rec) {
      rec.ondataavailable = null
      rec.onstop = null
      if (rec.state !== 'inactive') rec.stop()
      rec.stream.getTracks().forEach(t => t.stop())
    }
  }, [])

  useEffect(() => {
    if (!textOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setTextOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [textOpen])

  const busy = materials.filter(m => ['queued', 'transcoding', 'transcribing', 'summarizing', 'failed', 'canceled'].includes(m.status))
  const ready = materials.filter(m => m.status === 'ready')
  const shownReady = showAll ? ready : ready.slice(0, 8)

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-10 pt-4 pb-10" data-testid="echo-materials-panel">
      <div className="max-w-[820px] mx-auto">
        <div className="flex items-start justify-between">
          <div>
            <h2 className={`text-xl font-semibold m-0 ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>素材</h2>
            <p className={`text-xs mt-1 mb-5 ${isAcademic ? 'text-parchment/65' : 'text-[#8b857c]'}`}>把完整录音交给这里的引擎统一转写与预处理；转好后你想聊哪段就点哪段。</p>
          </div>
          <button type="button" data-testid="echo-materials-import-text-btn" onClick={() => setTextOpen(v => !v)} className="text-xs text-[#5f5952] bg-[#faf8f4] rounded-full px-3 py-1.5 border border-black/10 cursor-pointer">导入转写文字</button>
        </div>

        <div
          data-testid="echo-materials-dropzone"
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); const paths = Array.from(e.dataTransfer.files).map(f => ipc.getPathForFile(f)).filter(Boolean); if (paths.length) void useEchoStore.getState().ingestPaths(paths) }}
          className={`rounded-2xl border-[1.5px] border-dashed border-black/15 bg-[#faf8f4] ${hasMaterials ? "py-3.5 px-5 mb-5" : "py-7 text-center mb-7"}`}
        >
          <div className={hasMaterials ? 'flex flex-wrap items-center gap-x-3 gap-y-1' : ''}>
            <div className={`${hasMaterials ? 'text-sm' : 'text-[15px]'} font-semibold text-[#262421]`}>把录音文件丢到这里</div>
            <div className="text-xs text-[#8b857c]">支持 mp3 / m4a / wav / webm · {hasMaterials ? '直接拖进窗口即可批量导入' : '可多选批量排队 · 直接拖到窗口任意位置也可以'}</div>
          </div>
          <div className={`flex flex-wrap items-center justify-center ${hasMaterials ? 'gap-2' : 'mt-4 gap-2'}`}>
            <button type="button" data-testid="echo-materials-pick-audio" onClick={() => void pickAudio()} className={`${hasMaterials ? "text-xs px-3 py-1.5" : "text-xs px-4 py-2"} rounded-full bg-[#262421] text-white border-none cursor-pointer`}>选择音频文件</button>
            <button type="button" data-testid="echo-materials-mic-btn" onClick={() => void startMic()} className={`${hasMaterials ? 'text-xs px-3 py-1.5' : 'text-xs px-4 py-2'} rounded-full border-none cursor-pointer ${recording ? 'bg-[#c96445] text-white' : 'bg-[#efece6] text-[#262421]'}`}>{recording ? '■ 结束并转写' : '录一段完整的'}</button>
            <button type="button" data-testid="echo-materials-fixture" onClick={() => void useFixture('meeting')} className={`${hasMaterials ? "text-xs px-3 py-1.5" : "text-xs px-4 py-2"} rounded-full bg-[#efece6] text-[#262421] border-none cursor-pointer`}>载入示例会议</button>
            <button type="button" data-testid="echo-materials-fixture-cafe" onClick={() => void useFixture('cafe')} className={`${hasMaterials ? "text-xs px-3 py-1.5" : "text-xs px-4 py-2"} rounded-full bg-[#efece6] text-[#262421] border-none cursor-pointer`}>示例咖啡馆</button>
          </div>
        </div>
        {micError && <div data-testid="echo-materials-mic-hint" className="text-xs text-[#b04a3a] mb-4 -mt-3">{micError}</div>}

        {textOpen && (
          <div className="mb-6 rounded-xl bg-[#faf8f4] p-4 border border-black/5">
            <input data-testid="echo-materials-import-title" value={title} onChange={e => setTitle(e.target.value)} placeholder="给这段转写起个标题（可选）" className="w-full text-sm text-[#262421] bg-white rounded-md px-2.5 py-2 border border-black/10 mb-2 outline-none focus:border-[#c96445]/50 focus:ring-0" />
            <textarea data-testid="echo-materials-import-textarea" value={txt} onChange={e => setTxt(e.target.value)} rows={4} placeholder="粘贴转写文字…" className="w-full text-sm text-[#262421] bg-white border border-black/10 rounded-lg p-2.5 outline-none focus:border-[#c96445]/50 focus:ring-0" />
            <div className="flex items-center gap-3 mt-2">
              <button type="button" data-testid="echo-materials-import-save" disabled={!txt.trim()} onClick={async () => { await importText(txt, title || undefined); setTxt(''); setTextOpen(false) }} className="text-xs px-3 py-1.5 rounded-full bg-[#262421] text-white disabled:opacity-40 border-none">保存为素材</button>
              <button type="button" onClick={() => setTextOpen(false)} className="text-xs px-2 py-1 text-[#5f5952] bg-transparent border-none cursor-pointer">取消</button>
            </div>
          </div>
        )}

        {materials.length === 0 && (
          <div className="py-10 text-center">
            <div className={`text-xs mb-6 ${isAcademic ? 'text-parchment/60' : 'text-[#a49e94]'}`}>还没有录音素材。可以点上方「载入示例会议」先体验，或拖一段你自己的录音进来。</div>
          </div>
        )}

        {busy.length > 0 && (
          <div className="mb-6">
            <div className="flex items-center gap-2 text-xs font-medium text-[#c96445] mb-2 px-1"><span className="w-1.5 h-1.5 rounded-full bg-[#c96445]" />正在处理</div>
            <div className="bg-[#faf8f4] rounded-xl px-4 shadow-sm">{busy.map(m => <MaterialRow key={m.id} m={m} />)}</div>
          </div>
        )}

        {ready.length > 0 && (
          <div>
            <div className={`flex items-center gap-2 text-xs font-medium mb-2 px-1 ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`}><span className="w-1.5 h-1.5 rounded-full bg-[#8ab598]" />已就绪（{ready.length}）</div>
            <div className="bg-[#faf8f4] rounded-xl px-4 shadow-sm">
              {shownReady.map(m => <MaterialRow key={m.id} m={m} />)}
              {ready.length > 8 && (
                <button type="button" data-testid="echo-materials-show-more" onClick={() => setShowAll(v => !v)} className="w-full text-left py-3 text-xs text-[#8b857c] bg-transparent border-none cursor-pointer">{showAll ? '收起' : `显示更多 (${ready.length - 8})`}</button>
              )}
            </div>
          </div>
        )}

        <EchoOrganizedSection />
      </div>
    </div>
  )
}
