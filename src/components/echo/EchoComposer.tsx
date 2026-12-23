import { useEffect, useRef, useState } from 'react'
import { useEchoStore } from '@/store/echo'
import { useStore } from '@/store'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'
import { EchoModelMenu } from './EchoModelMenu'

type MenuItem = { key: string; label: string; desc: string }

const MENU: MenuItem[] = [
  { key: 'pick', label: '从素材库选', desc: '挂载已经转好的录音' },
  { key: 'upload', label: '上传音频文件', desc: 'mp3 / m4a / wav 等完整音频' },
  { key: 'mic', label: '录一段完整的', desc: '用麦克风录一整段再转写' },
  { key: 'text', label: '粘贴转写文本', desc: '没有音频时直接贴文字' },
  { key: 'fixture', label: '载入示例录音', desc: '无需 Key 体验的示例转写包' },
]

export function EchoComposer() {
  const streaming = useEchoStore(s => s.streaming)
  const writingUIFontSize = useStore(s => s.writingUIFontSize)
  const mountedId = useEchoStore(s => s.mountedMaterialId)
  const mountedTitle = useEchoStore(s => s.mountedMaterialTitle)
  const materials = useEchoStore(s => s.materials)
  const draft = useEchoStore(s => s.composerDraft)
  const text = useEchoStore(s => s.composerText)
  const setComposerText = useEchoStore(s => s.setComposerText)
  const sendMessage = useEchoStore(s => s.sendMessage)
  const stopTurn = useEchoStore(s => s.stopTurn)
  const mountMaterial = useEchoStore(s => s.mountMaterial)
  const pickAudio = useEchoStore(s => s.pickAudio)
  const ingestBytes = useEchoStore(s => s.ingestBytes)
  const importText = useEchoStore(s => s.importText)
  const useFixture = useEchoStore(s => s.useFixture)

  const [menuOpen, setMenuOpen] = useState(false)
  const [subOpen, setSubOpen] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteVal, setPasteVal] = useState('')
  const [fixtureOpen, setFixtureOpen] = useState(false)
  const [hint, setHint] = useState('')
  const [recording, setRecording] = useState(false)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { if (draft != null) setComposerText(draft) }, [draft, setComposerText])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenuOpen(false); setSubOpen(false); setFixtureOpen(false); setPasteOpen(false) } }
    const onDoc = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) { setMenuOpen(false); setSubOpen(false); setFixtureOpen(false); setPasteOpen(false) } }
    window.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDoc)
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDoc) }
  }, [])

  useEffect(() => () => {
    const rec = recorderRef.current
    if (rec) {
      rec.ondataavailable = null
      rec.onstop = null
      if (rec.state !== 'inactive') rec.stop()
      rec.stream.getTracks().forEach(t => t.stop())
    }
  }, [])

  const uploadFromChat = () => {
    setMenuOpen(false)
    setPasteOpen(false)
    void pickAudio().then(res => {
      if (res && !res.canceled && res.materialIds?.length) setHint('录音已加入转写队列，可在「素材」页看进度；当前对话和草稿不受影响')
    }).catch(e => setHint('上传音频失败：' + ((e as Error)?.message || '未知错误')))
  }

  const startMic = async () => {
    setMenuOpen(false)
    setHint('')
    if (recording) {
      recorderRef.current?.stop()
      setRecording(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      const chunks: BlobPart[] = []
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop())
        const blob = new Blob(chunks, { type: 'audio/webm' })
        const buf = new Uint8Array(await blob.arrayBuffer())
        await ingestBytes(Array.from(buf), '.webm', `现场录音 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`)
        setHint('录音已交给素材引擎转写，完成后可到「素材」页查看')
      }
      recorderRef.current = rec
      rec.start()
      setRecording(true)
    } catch {
      setHint('无法访问麦克风（可能被拒绝权限或设备占用），可改用上传音频文件')
    }
  }

  const send = async () => {
    if (!text.trim() || streaming) return
    const t = text
    setComposerText('')
    await sendMessage(t)
  }

  const mtTitle = mountedTitle || materials.find(m => m.id === mountedId)?.title || (mountedId ? '已选录音素材' : '')

  return (
    <div ref={wrapRef} className="relative mx-auto w-full max-w-[640px] px-0 pb-5 pt-2 shrink-0">
      {mtTitle && (
        <div className="text-[11px] text-[#8b857c] mb-1.5 px-1 flex items-center gap-2" data-testid="echo-mounted-line">
          <span>正在聊 <span className="text-[#5f5952]">{mtTitle}</span></span>
          <button type="button" aria-label="取消挂载素材" data-testid="echo-unmount-material" onClick={() => useEchoStore.setState({ mountedMaterialId: null, mountedMaterialTitle: '' })} className="text-[#b8b2a8] hover:text-[#5f5952] bg-transparent border-none cursor-pointer p-0 focus:ring-0 focus:ring-offset-0">×</button>
        </div>
      )}
      {hint && <div className="text-xs text-[#8b857c] mb-2 px-1">{hint}</div>}

      {menuOpen && (
        <div role="menu" data-testid="echo-plus-menu" className="absolute left-0 right-0 bottom-[72px] bg-white rounded-2xl border border-black/10 shadow-[0_12px_32px_rgba(0,0,0,0.09)] p-2 z-50 max-h-80 overflow-auto">
          <div className="px-3 py-1.5 text-xs text-[#9a948b]">添加</div>
          {MENU.map(m => (
            <div key={m.key}>
              <button
                type="button"
                role="menuitem"
                data-testid={`echo-menu-${m.key}`}
                onClick={() => {
                  if (m.key === 'pick') { setSubOpen(v => !v); setFixtureOpen(false); return }
                  if (m.key === 'upload') { uploadFromChat(); return }
                  if (m.key === 'mic') { setPasteOpen(false); void startMic(); return }
                  if (m.key === 'text') { setMenuOpen(false); setPasteOpen(true); return }
                  if (m.key === 'fixture') { setFixtureOpen(v => !v); setSubOpen(false); return }
                }}
                className={`w-full flex items-center gap-2 text-left px-3 py-2 rounded-lg text-[13px] hover:bg-[#f3f1ec] ${m.key === 'pick' && subOpen ? 'bg-[#f3f1ec]' : 'bg-transparent'}`}
              >
                <span className="w-4 text-[#8b857c] text-xs">{m.key === 'upload' || m.key === 'pick' ? '▤' : m.key === 'mic' ? '◉' : '✎'}</span>
                <span className="font-medium text-[#262421] shrink-0">{m.label}</span>
                <span className="text-xs text-[#a49e94] truncate">{m.desc}</span>
              </button>
              {m.key === 'pick' && subOpen && (
                <div className="ml-7 mr-2 border-l border-black/10 pl-3 py-1 max-h-36 overflow-auto">
                  {materials.filter(x => x.status === 'ready').length === 0 && <div className="text-xs text-[#a49e94] py-1">素材库还没有转好的录音，可先上传或载入示例</div>}
                  {materials.filter(x => x.status === 'ready').slice(0, 10).map(mat => (
                    <button key={mat.id} type="button" data-testid={`echo-pick-material-${mat.id}`} onClick={() => { setMenuOpen(false); setSubOpen(false); mountMaterial(mat.id); inputRef.current?.focus() }} className="block w-full text-left text-xs py-1.5 px-2 rounded hover:bg-[#f3f1ec] bg-transparent text-[#4b4741] truncate">
                      {mat.title}
                    </button>
                  ))}
                </div>
              )}
              {m.key === 'fixture' && fixtureOpen && (
                <div className="ml-7 mr-2 border-l border-black/10 pl-3 py-1 flex flex-col gap-1">
                  <button type="button" data-testid="echo-fixture-meeting" onClick={async () => { setMenuOpen(false); setFixtureOpen(false); const created = await useFixture('meeting'); if (created) { mountMaterial(created.id); setHint('示例录音已挂载到当前对话，可直接提问或发送整理指令') } else setHint('示例会议转写已加入素材库') }} className="text-left text-xs text-[#5f5952] py-1 px-2 rounded hover:bg-[#f3f1ec] bg-transparent">混杂会议（47 分钟 · 三议题与改口）</button>
                  <button type="button" data-testid="echo-fixture-cafe" onClick={async () => { setMenuOpen(false); setFixtureOpen(false); const created = await useFixture('cafe'); if (created) { mountMaterial(created.id); setHint('示例录音已挂载到当前对话，可直接提问或发送整理指令') } else setHint('示例咖啡馆转写已加入素材库') }} className="text-left text-xs text-[#5f5952] py-1 px-2 rounded hover:bg-[#f3f1ec] bg-transparent">咖啡馆聊书（22 分钟 · 书单与灵感）</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {pasteOpen && (
        <div className="absolute left-0 right-0 bottom-[76px] bg-white rounded-2xl border border-black/10 shadow-xl p-4 z-50">
          <div className="text-sm font-medium mb-2">粘贴转写文本</div>
          <textarea data-testid="echo-paste-textarea" value={pasteVal} onChange={e => setPasteVal(e.target.value)} rows={5} placeholder="直接粘贴一段转写文字…" className="w-full text-sm border border-black/10 rounded-lg p-2 bg-[#faf9f6] outline-none focus:ring-0 focus:ring-offset-0" />
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" onClick={() => setPasteOpen(false)} className="text-xs px-3 py-1.5 rounded-full bg-[#f0ede7]">取消</button>
            <button type="button" data-testid="echo-paste-save" disabled={!pasteVal.trim()} onClick={async () => { await importText(pasteVal); setPasteVal(''); setPasteOpen(false); setHint('转写文本已存入素材库，可在「素材」页查看') }} className="text-xs px-3 py-1.5 rounded-full bg-[#262421] text-white disabled:opacity-40">存入素材库</button>
          </div>
        </div>
      )}

      <div className="bg-white/95 rounded-2xl border border-black/10 shadow-[0_4px_18px_rgba(0,0,0,0.04)] px-4 pt-3 pb-2.5">
        <textarea
          ref={inputRef}
          data-testid="echo-composer-input"
          value={text}
          onChange={e => { setComposerText(e.target.value); if (draft != null) useEchoStore.getState().clearDraft() }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }}
          placeholder="和 Echo 聊聊…"
          rows={2}
          style={{ fontSize: WRITING_UI_STYLES[writingUIFontSize] }}
          className="w-full resize-none border-none outline-none bg-transparent leading-relaxed text-[#262421] placeholder:text-[#b8b2a8] focus:ring-0 focus:ring-offset-0 focus:shadow-none"
        />
        <div className="flex items-center justify-between mt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="echo-plus-btn"
              aria-label="添加素材或录音"
              onClick={() => setMenuOpen(v => !v)}
              className="w-7 h-7 rounded-full flex items-center justify-center text-xl font-light text-[#6f6a62] hover:bg-[#f0ede7] bg-transparent border-none cursor-pointer"
            >＋</button>
            {recording && (
              <button type="button" onClick={() => void startMic()} className="text-xs text-[#c96445] bg-transparent border-none cursor-pointer">■ 结束录音并转写</button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <EchoModelMenu />
            {streaming ? (
              <button type="button" data-testid="echo-stop-btn" aria-label="停止" onClick={() => void stopTurn()} className="w-7 h-7 rounded-full bg-[#262421] text-white flex items-center justify-center text-[10px] border-none cursor-pointer">■</button>
            ) : (
              <button type="button" data-testid="echo-send-btn" aria-label="发送" disabled={!text.trim()} onClick={() => void send()} className="w-7 h-7 rounded-full bg-[#262421] text-white flex items-center justify-center text-sm border-none cursor-pointer disabled:opacity-30">↑</button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
