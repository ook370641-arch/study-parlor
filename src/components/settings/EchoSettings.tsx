import { useCallback, useEffect, useRef, useState } from 'react'
import { ipc } from '@/lib/ipc'
import { Button } from '@/components/Button'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { getEchoSurface } from '@/lib/echo-surface'
import type { EchoSettings, EchoAsrPublicSettings, EchoLocalAsrStatus, EchoIpcMethods } from '@shared/echo'
import { DASHSCOPE_DEFAULT_API_BASE, DASHSCOPE_DEFAULT_ASR_MODEL, DASHSCOPE_DEFAULT_AUDIO_MODEL, SENSEVOICE_LICENSE_URL } from '@shared/echo'

type Props = { section: 'service' | 'storage'; embedded?: boolean }

const ASR_PROVIDER_LABELS: Record<string, string> = {
  local: '本地离线转写',
  dashscope: '阿里云百炼',
}

const cleanLocalDetail = (detail: string) => detail
  .replace(/[^。]*prepare-local-asr\.cjs[^。]*。?/g, '可点击下方「安装本地模型」自动准备模型。')
  .replace(/\bnode\s+[^\s。]*prepare-local-asr\.cjs[^\s。]*/gi, '「安装本地模型」')
  .replace(/\s+/g, ' ')
  .trim()

export function EchoSettings({ section, embedded = false }: Props) {
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const [inEchoContainer, setInEchoContainer] = useState(false)
  const rootRef = useCallback((node: HTMLDivElement | null) => {
    setInEchoContainer(Boolean(node?.closest('.echo-embedded-settings')))
  }, [])
  const isDark = isAcademic && (embedded || inEchoContainer)
  const surf = getEchoSurface(isDark)
  const cardStyle = surf.cardStyle ?? { backgroundColor: '#fffdf9' }
  const cardCls = isDark ? 'border border-solid' : 'bg-white/80 border border-black/10'
  const subBoxCls = isDark ? 'bg-white/[0.05] border border-white/10 text-[#d8c9b2]' : 'bg-[#faf8f4] border border-[#e8e2d8] text-[#6f6a62]'
  const txt = surf.text
  const sub = isDark ? 'text-[#d8c9b2]' : 'text-[#6f6a62]'
  const muted = isDark ? 'text-[#d8c9b2]' : 'text-[#6f6a62]'
  const errCls = isDark ? 'text-[#ff9d8a]' : 'text-[#b04a3a]'

  const [, setSt] = useState<EchoSettings | null>(null)
  const [llmOpts, setLlmOpts] = useState<{ options: { id: string; label: string; model: string; models: string[] }[]; activeId: string }>({ options: [], activeId: '' })
  const [follow, setFollow] = useState(true)
  const [cfgId, setCfgId] = useState('')
  const [modelName, setModelName] = useState('')
  const [modelSaved, setModelSaved] = useState('')

  const [asrChoice, setAsrChoice] = useState<'local' | 'dashscope'>('local')
  const [savedProvider, setSavedProvider] = useState('')
  const [localStatus, setLocalStatus] = useState<EchoLocalAsrStatus | null>(null)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')
  const [baseUrl, setBaseUrl] = useState(DASHSCOPE_DEFAULT_API_BASE)
  const [asrModel, setAsrModel] = useState(DASHSCOPE_DEFAULT_ASR_MODEL)
  const [dashscopeWorkspaceId, setDashscopeWorkspaceId] = useState('')
  const [audioModel, setAudioModel] = useState(DASHSCOPE_DEFAULT_AUDIO_MODEL)
  const [audioInsightEnabled, setAudioInsightEnabled] = useState(true)
  const [guideOpen, setGuideOpen] = useState(false)
  const [keyInput, setKeyInput] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [asrConfigured, setAsrConfigured] = useState(false)
  const [asrKeyIssue, setAsrKeyIssue] = useState<string>('')
  const [asrStatus, setAsrStatus] = useState('')
  const [asrTesting, setAsrTesting] = useState(false)
  const [asrSaving, setAsrSaving] = useState(false)
  const asrTestSeqRef = useRef(0)
  const [ws, setWs] = useState<{ rootPath: string; counts: { materials: number; transcripts: number; cards: number }; sizeBytes: number } | null>(null)
  const [scanDir, setScanDir] = useState('')
  const [scanAuto, setScanAuto] = useState(false)
  const [scanBusy, setScanBusy] = useState(false)
  const [scanSummary, setScanSummary] = useState('')
  const [speakerCountText, setSpeakerCountText] = useState('')
  const [speakerCountMsg, setSpeakerCountMsg] = useState('')
  const [asrVocabIdText, setAsrVocabIdText] = useState('')
  const [asrContextText, setAsrContextText] = useState('')
  const [asrExtraMsg, setAsrExtraMsg] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    void Promise.all([ipc.echoSettingsGet(), ipc.echoLlmOptions(), ipc.echoAsrSettingsGet(), ipc.echoWorkspaceInfo()]).then(([s, l, a, w]) => {
      if (!alive) return
      setSt(s); setLlmOpts(l)
      setScanDir(s.recordingScanDir || '')
      setScanAuto(s.recordingScanAutoEnabled === true)
      setSpeakerCountText(s.asrSpeakerCount ? String(s.asrSpeakerCount) : '')
      setAsrVocabIdText(s.asrVocabularyId || '')
      setAsrContextText(s.asrContextText || '')
      setFollow(s.followGlobalModel !== false)
      setCfgId(s.llmConfigId || l.activeId || '')
      setModelName(s.model || '')
      setAsrChoice(a.provider === 'dashscope' ? 'dashscope' : 'local')
      setSavedProvider(a.provider)
      const isBailian = a.provider === 'dashscope'
      setBaseUrl(isBailian && a.baseUrl ? a.baseUrl : DASHSCOPE_DEFAULT_API_BASE)
      setAsrModel(isBailian && a.model ? a.model : DASHSCOPE_DEFAULT_ASR_MODEL)
      setDashscopeWorkspaceId(a.dashscopeWorkspaceId || '')
      setAudioModel(a.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL)
      setAudioInsightEnabled(a.audioInsightEnabled !== false)
      setAsrConfigured(a.configured)
      setAsrKeyIssue(a.keyIssue || '')
      setWs(w)
      if (typeof ipc.echoLocalAsrStatus === 'function') {
        void ipc.echoLocalAsrStatus().then(st => { if (alive) setLocalStatus(st) }).catch(() => {})
      }
    }).catch(e => { if (alive) setErr((e as Error)?.message || '读取配置失败') })
    return () => { alive = false }
  }, [])

  const refreshWs = async () => { try { setWs(await ipc.echoWorkspaceInfo()) } catch { /* ignore */ } }

  const saveScanPatch = async (patch: Partial<EchoSettings>) => {
    try {
      setErr('')
      const next = await ipc.echoSettingsSave(patch)
      setSt(next)
      setScanDir(next.recordingScanDir ?? '')
      setScanAuto(next.recordingScanAutoEnabled === true)
      useEchoStore.setState({ settings: next })
      return next
    } catch (e) {
      setErr((e as Error)?.message || '保存失败')
      return null
    }
  }

  const chooseScanDir = async () => {
    if (typeof ipc.setupSelectDirectory !== 'function') { setErr('当前环境不支持选择目录'); return }
    try {
      const r = await ipc.setupSelectDirectory()
      if (!r.canceled && r.path) await saveScanPatch({ recordingScanDir: r.path })
    } catch (e) { setErr((e as Error)?.message || '选择目录失败') }
  }

  const scanNow = async () => {
    if (scanBusy) return
    if (typeof ipc.echoScanRecordingsNow !== 'function') { setScanSummary('当前环境不支持立即扫描，请重启应用'); return }
    setScanBusy(true)
    setScanSummary('正在扫描…')
    try {
      const r = await ipc.echoScanRecordingsNow()
      if (!r.ok && r.error && r.found === 0 && r.ingested === 0) {
        setScanSummary(`扫描未完成：${r.error}`)
      } else {
        const head = `上次扫描：发现 ${r.found} 个，新入库 ${r.ingested} 段（已移出目录），跳过 ${r.skipped} 个，失败 ${r.failed.length} 个`
        const tail = r.failed[0]?.reason ? `；${r.failed[0].reason}` : (r.warnings?.[0] ? `；${r.warnings[0]}` : (r.error ? `；${r.error}` : ''))
        setScanSummary(head + tail)
      }
      await useEchoStore.getState().refreshMaterials().catch(() => {})
    } catch (e) {
      setScanSummary(`扫描失败：${(e as Error)?.message || '未知错误'}`)
    } finally {
      setScanBusy(false)
    }
  }

  const saveSpeakerCount = async () => {
    const t = speakerCountText.trim()
    const n = t ? Number(t) : undefined
    if (t && (!Number.isInteger(n) || n! < 2 || n! > 20)) {
      setSpeakerCountMsg('请填写 2–20 之间的整数，或留空自动识别')
      return
    }
    try {
      const next = await ipc.echoSettingsSave({ asrSpeakerCount: n ?? undefined })
      setSt(next)
      useEchoStore.setState({ settings: next })
      setSpeakerCountMsg(n ? `已保存说话人数：${n}` : '已恢复自动识别说话人数')
    } catch (e) { setSpeakerCountMsg((e as Error)?.message || '保存失败') }
  }

  const saveAsrExtra = async (patch: { asrVocabularyId?: string; asrContextText?: string }) => {
    try {
      const next = await ipc.echoSettingsSave(patch)
      setSt(next)
      setAsrVocabIdText(next.asrVocabularyId || '')
      setAsrContextText(next.asrContextText || '')
      useEchoStore.setState({ settings: next })
      setAsrExtraMsg('已保存（仅对下一次百炼转写生效，重跑已有录音才会重新识别）')
    } catch (e) {
      setAsrExtraMsg((e as Error)?.message || '保存失败')
    }
  }

  const saveModel = async () => {
    try {
      await ipc.echoSettingsSave({ followGlobalModel: follow, llmConfigId: follow ? null : (cfgId || null), model: follow ? null : (modelName.trim() || null) })
      setModelSaved('模型选择已保存（不影响全局激活模型）')
    } catch (e) { setErr((e as Error)?.message || '保存失败') }
  }

  const localSaveBlocked = asrChoice === 'local' && localStatus !== null && !localStatus.ready

  const saveAsr = async (): Promise<EchoAsrPublicSettings | null> => {
    if (localSaveBlocked || asrSaving || asrTesting) return null
    asrTestSeqRef.current += 1
    setAsrTesting(false)
    setAsrSaving(true)
    try {
      setErr('')
      const saved = await ipc.echoAsrSettingsSave({
        provider: asrChoice, baseUrl, model: asrModel,
        dashscopeWorkspaceId, audioModel, audioInsightEnabled,
        ...(asrChoice === 'dashscope' && keyInput.trim() ? { apiKey: keyInput.trim() } : {}),
      })
      setAsrConfigured(saved.configured)
      setAsrKeyIssue(saved.keyIssue || '')
      setSavedProvider(saved.provider)
      setKeyInput('')
      setAsrStatus('配置已保存')
      return saved
    } catch (e) { setErr((e as Error)?.message || '保存失败'); return null }
    finally { setAsrSaving(false) }
  }

  const testAsr = async () => {
    if (asrChoice === 'local' && localSaveBlocked) {
      setAsrStatus('本地模型尚未就绪，请先安装本地模型后再自检')
      return
    }
    if (asrTesting || asrSaving) return
    const seq = ++asrTestSeqRef.current
    setAsrTesting(true)
    setAsrStatus(asrChoice === 'local' ? '正在自检本地语音组件…' : '正在测试连接…')
    try {
      const r = await ipc.echoAsrTest({
        provider: asrChoice, baseUrl, model: asrModel,
        ...(asrChoice !== 'local' && keyInput.trim() ? { apiKey: keyInput.trim() } : {}),
      })
      if (seq !== asrTestSeqRef.current) return
      setAsrStatus(r.message)
    } catch (e) {
      if (seq !== asrTestSeqRef.current) return
      setAsrStatus('测试失败：' + ((e as Error)?.message || '未知错误'))
    } finally {
      if (seq === asrTestSeqRef.current) setAsrTesting(false)
    }
  }

  const installLocalAsr = async () => {
    if (installing) return
    setInstallError('')
    setInstalling(true)
    try {
      const prepare = (ipc as unknown as Partial<EchoIpcMethods>).echoLocalAsrPrepare
      if (typeof prepare !== 'function') {
        setInstallError('当前环境不支持自动安装，请重启应用或稍后重试')
        return
      }
      const r = await prepare()
      if (r?.ok && r.status) {
        setLocalStatus(r.status)
        setAsrStatus('')
        setInstallError('')
      } else {
        setInstallError(cleanLocalDetail(r?.error || '安装未完成，请检查网络后重试'))
      }
    } catch {
      setInstallError('安装未完成，请检查网络后重试')
    } finally {
      setInstalling(false)
    }
  }

  const selectedCfg = llmOpts.options.find(o => o.id === cfgId)
  const modelChoices = selectedCfg ? [...new Set([selectedCfg.model, ...selectedCfg.models])] : []
  const activeGlobalModel = llmOpts.options.find(o => o.id === llmOpts.activeId)?.model || llmOpts.options[0]?.model || ''
  const globalModelLabel = activeGlobalModel ? `使用夜航简报的全局模型（当前：${activeGlobalModel}）` : '使用夜航简报的全局模型（当前：跟随全局设置）'
  const preselectStatus = localStatus?.ready === false
    ? '本地离线模型尚未就绪，请先安装本地模型，或选择其他语音识别方式后再保存'
    : '已为你预选好免费的本地离线转写，点「保存」生效'
  const shownAsrStatus = asrStatus || (asrChoice === 'local' ? preselectStatus : '')
  const savedProviderLabel = savedProvider ? (ASR_PROVIDER_LABELS[savedProvider] || savedProvider) : ''

  const wrap = section === 'service' ? 'settings-echo-service' : 'settings-echo-storage'
  return (
    <div ref={rootRef} className={`h-full w-full max-w-none overflow-y-auto px-6 py-5 space-y-4 ${txt}`} data-testid={wrap}>
      {err && <div className="text-xs text-[#b04a3a] bg-red-50 rounded-lg px-3 py-2">{err}</div>}
      {section === 'service' ? (
        <>
          <div data-testid="echo-model-card" style={cardStyle} className={`${cardCls} rounded-xl p-4`}>
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-semibold text-sm m-0">点亮灯火模型</h3>
              <span className={`text-[11px] ${muted}`}>独立于全局模型，不改动夜航简报默认配置</span>
            </div>
            <label className="flex items-center gap-2 text-xs mb-3 cursor-pointer">
              <input type="checkbox" data-testid="echo-follow-global" checked={follow} onChange={e => setFollow(e.target.checked)} />
              {globalModelLabel}
            </label>
            {!follow && (
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <div className={`text-[11px] ${muted} mb-1`}>模型服务配置</div>
                  <select data-testid="echo-llm-cfg-select" value={cfgId} onChange={e => { setCfgId(e.target.value); const o = llmOpts.options.find(x => x.id === e.target.value); if (o) setModelName(o.model) }} className={`w-full text-xs rounded-md px-2 py-2 ${surf.inputClass}`}>
                    {llmOpts.options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </div>
                <div>
                  <div className={`text-[11px] ${muted} mb-1`}>模型</div>
                  <select data-testid="echo-model-select" value={modelName || modelChoices[0] || ''} onChange={e => setModelName(e.target.value)} className={`w-full text-xs rounded-md px-2 py-2 ${surf.inputClass}`}>
                    {modelChoices.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className={`text-xs ${muted}`}>{modelSaved}</span>
              <div className="flex flex-col items-end gap-1">
                <button type="button" data-testid="echo-model-save-btn" title="仅保存上方模型选择" onClick={() => void saveModel()} className="inline-flex items-center justify-center rounded-lg px-4 py-2 text-xs font-medium border-none cursor-pointer disabled:opacity-50 transition-colors bg-[#a84627] text-white hover:bg-[#983f20]">保存模型选择</button>
                <span className={`text-[11px] ${muted}`}>仅保存上方模型选择</span>
              </div>
            </div>
          </div>

          <div style={cardStyle} className={`${cardCls} rounded-xl p-4 space-y-3`} data-testid="echo-asr-card">
            <div className="flex justify-between items-center">
              <h3 className="font-semibold text-sm m-0">语音转写与理解</h3>
              <span className={`text-[11px] ${muted}`}>可选本地离线（免费）或阿里云百炼（云端增强）</span>
            </div>

            <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-0.5 pb-1 text-xs ${sub}`}>
              <span data-testid="echo-asr-saved-summary" className="text-xs">当前已保存通道：{savedProviderLabel || '读取中…'}{savedProvider === 'local' && localStatus && !localStatus.ready ? '（模型未就绪）' : ''}</span>
              {savedProvider && asrChoice !== savedProvider && (
                <span data-testid="echo-asr-unsaved-preview-hint" className={`text-xs ${errCls}`}>下方为切换预览，尚未保存</span>
              )}
            </div>

            <div role="radiogroup" aria-label="语音识别方式" data-testid="echo-asr-provider-group" className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                role="radio"
                aria-checked={asrChoice === 'local'}
                data-testid="echo-asr-choice-local"
                disabled={asrTesting || asrSaving}
                onClick={() => { asrTestSeqRef.current += 1; setAsrTesting(false); setAsrChoice('local'); setAsrStatus('') }}
                className={`text-left p-3 rounded-lg border cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors ${asrChoice === 'local' ? (isDark ? 'border-[#f2a487]/70 bg-white/10' : 'border-[#b67b4e] bg-[#fbf6ee]') : (isDark ? 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]' : 'border-black/12 bg-white/70 hover:bg-[#faf8f4]')}`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-xs font-semibold ${txt}`}>本地离线转写</span>
                  <span className={`rounded-md px-1.5 py-0.5 text-[11px] ${isDark ? 'bg-white/10 text-[#a8d5b8]' : 'bg-[#eef0ea] text-[#3f5c49]'}`}>免费离线</span>
                </div>
                <div className={`text-[11px] leading-relaxed ${sub}`}>无需 API Key，录音不出电脑。只出文字和时间戳，不分说话人。</div>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={asrChoice === 'dashscope'}
                data-testid="echo-asr-choice-dashscope"
                disabled={asrTesting || asrSaving}
                onClick={() => { asrTestSeqRef.current += 1; setAsrTesting(false); setAsrChoice('dashscope'); setAsrStatus('') }}
                className={`text-left p-3 rounded-lg border cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors ${asrChoice === 'dashscope' ? (isDark ? 'border-[#f2a487]/70 bg-white/10' : 'border-[#b67b4e] bg-[#fbf6ee]') : (isDark ? 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]' : 'border-black/12 bg-white/70 hover:bg-[#faf8f4]')}`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-xs font-semibold ${txt}`}>阿里云百炼</span>
                  <span className={`rounded-md px-1.5 py-0.5 text-[11px] ${isDark ? 'bg-white/10 text-[#f3e7d3]' : 'bg-[#f4ece2] text-[#6e441f]'}`}>分清说话人</span>
                </div>
                <div className={`text-[11px] leading-relaxed ${sub}`}>自动标出说话人 1 / 2 和语气听感报告，需要一个百炼 API Key。</div>
              </button>
            </div>

            {asrChoice === 'local' ? (
              <div className="space-y-3" data-testid="echo-local-panel">
                <div className={`${subBoxCls} rounded-lg p-3 space-y-1.5 text-xs leading-relaxed`} data-testid="echo-local-summary">
                  <div className={`${txt} font-medium`}>{localStatus?.ready === false ? '本地引擎内置 · 模型权重待准备' : '装上就能用，完全离线免费'}</div>
                  <div>· <span className={`${txt}`}>适合</span>：播客、课程、会议录音快速转成带时间戳的文字稿，时长不限、不收任何费用。</div>
                  <div>· <span className={`${txt}`}>做不到</span>：本地模式不分「说话人 1 / 2」，也不生成语气、笑声等听感报告；需要这些功能切到「阿里云百炼」即可。</div>
                  <div className={`text-[11px] ${localStatus?.ready === false ? errCls : (isDark ? 'text-[#9ed1b1]' : 'text-[#4d7f62]')}`} data-testid="echo-local-status-detail">
                    {localStatus ? cleanLocalDetail(localStatus.detail) : '正在检查本地模型组件…'}
                  </div>
                </div>
                {localStatus?.ready === false && (
                  <div className="space-y-2">
                    <button type="button" data-testid="echo-local-asr-install-btn" disabled={installing} onClick={() => void installLocalAsr()} className={`text-xs px-4 py-2 rounded-full border-none cursor-pointer disabled:opacity-60 ${surf.primaryBtn}`}>
                      {installing ? '正在安装本地模型…' : '安装本地模型'}
                    </button>
                    {installing && <div role="status" className={`text-xs ${sub}`}>正在准备本地离线模型，首次需下载模型权重，请稍候…</div>}
                    {installError && <div data-testid="echo-local-asr-install-error" className={`text-xs ${errCls}`}>{installError}</div>}
                  </div>
                )}
                <div className={`flex items-center justify-between text-[11px] ${muted}`}>
                  <span>本地识别基于阿里 SenseVoice 开源模型与 sherpa-onnx</span>
                  <button type="button" data-testid="echo-open-sensevoice-license" onClick={() => void ipc.openExternal(SENSEVOICE_LICENSE_URL)} className={`underline underline-offset-2 bg-transparent border-none cursor-pointer p-0 ${isDark ? 'text-[#f2a487]' : 'text-[#8a5a2b]'}`}>
                    开源许可说明
                  </button>
                </div>
                <details data-testid="echo-local-advanced" className={`pt-2.5 border-t text-[11px] ${isDark ? 'border-white/10 text-[#d8c9b2]' : 'border-black/10 text-[#6f6a62]'}`}>
                  <summary className="cursor-pointer select-none">技术细节与开源信息（本地运行，一般不用看）</summary>
                  <div className="mt-2.5 space-y-1.5 leading-relaxed">
                    <div>· 识别模型：SenseVoiceSmall INT8（约 228MB），由 sherpa-onnx（Apache-2.0）在本机 CPU 上运行。</div>
                    <div>· 转写原理：先用语音活动检测按说话停顿切句，再逐句识别，句子带真实起止时间戳。</div>
                    <div>· 模型目录：<span className="font-mono break-all">{localStatus?.modelDir || '随安装包内置'}</span></div>
                    <div>· 模型权重遵循 FunASR 模型开源协议 v1.1（署名作者：阿里巴巴达摩院 FunAudioLLM，保留模型名 SenseVoice）；协议文本与第三方许可已随安装包附在模型目录 licenses 下。</div>
                  </div>
                </details>
              </div>
            ) : (
              <div className="space-y-3" data-testid="echo-dashscope-wrapper">
                <div className={`${subBoxCls} rounded-lg p-3 space-y-1.5 text-xs leading-relaxed`} data-testid="echo-dashscope-panel">
                  <div className={`${txt} font-medium`}>一个百炼 Key，就能完整整理录音</div>
                  <div>· <span className={txt}>分清谁在说话</span>：把录音逐句转成文字，标出「说话人 1、说话人 2」和每句话的时间。</div>
                  <div>· <span className={txt}>听懂文字之外的信息</span>：记下说话人的语气、情绪、停顿和笑声，之后可以直接问助理「他这段听起来犹豫吗」。</div>
                  <div className={`text-[11px] pt-0.5 ${muted}`}>按用量计费，完整处理约 ¥0.13 / 小时；新开通用户通常有免费试用额度。</div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <div className={`text-xs ${txt}`}>
                      百炼 API Key
                      {asrConfigured && <span className={`text-[11px] ${isDark ? 'text-[#9ed1b1]' : 'text-[#4d7f62]'}`}> · 已保存，输入新 Key 可覆盖</span>}
                    </div>
                    <button type="button" data-testid="echo-open-bailian-guide" onClick={() => setGuideOpen(true)} className={`text-xs underline underline-offset-2 bg-transparent border-none cursor-pointer p-0 ${isDark ? 'text-[#f2a487]' : 'text-[#8a5a2b]'}`}>
                      如何申请 API Key？
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input data-testid="echo-asr-key-input" aria-label="百炼 API Key" type={showKey ? 'text' : 'password'} value={keyInput} onChange={e => setKeyInput(e.target.value)} placeholder={asrConfigured ? '已保存，输入新 Key 可覆盖' : '粘贴你的百炼 API Key（sk- 开头）…'} className={`flex-1 text-xs rounded-md px-3 py-2 ${surf.inputClass}`} />
                    <button type="button" data-testid="echo-asr-toggle-key" onClick={() => setShowKey(v => !v)} className={`text-xs px-3 rounded-md cursor-pointer ${isDark ? 'bg-white/10 text-[#f3e7d3] border border-white/15' : 'border border-black/15 bg-white text-[#262421]'}`}>{showKey ? '隐藏' : '显示'}</button>
                  </div>
                  <div className={`text-[11px] mt-1.5 ${muted}`}>可直接点「测试连接」验证当前输入，确认可用后再点「保存」；测试只验证 Key 权限，不会上传你的录音。</div>
                  {asrKeyIssue && !asrConfigured && <div data-testid="echo-asr-key-issue" className={`mt-1.5 text-xs rounded-md px-2.5 py-2 ${isDark ? 'bg-[#c96445]/15 text-[#f5b59f]' : 'bg-[#c96445]/10 text-[#9a3b23]'}`}>{asrKeyIssue}</div>}
                </div>

                <details data-testid="echo-dashscope-advanced" className={`pt-2.5 border-t text-[11px] ${isDark ? 'border-white/10 text-[#d8c9b2]' : 'border-black/10 text-[#6f6a62]'}`}>
                  <summary className="cursor-pointer select-none">详细说明与高级设置（已默认配好，一般不用改）</summary>
                  <div className="mt-3 space-y-3 leading-relaxed">
                    <div className={`rounded-lg p-2.5 space-y-1 ${isDark ? 'bg-white/[0.05]' : 'bg-[#faf8f4]'}`}>
                      <div className={`font-medium ${txt}`}>它是怎么工作的？</div>
                      <div>· <b>先整段转写</b>：录音不切碎拼接，所以多人对话里「说话人 1」从头到尾是同一个人，不会串号。</div>
                      <div>· <b>再听原声做笔记</b>：语音大模型听原音频生成听感报告（存到「点亮灯火 / audio-insights」），之后助理也能挑某几分钟重新听原声验证细节。</div>
                      <div>· <b>默认模型</b>：转写 <span className="font-mono">{asrModel}</span>，语音理解 <span className="font-mono">{audioModel}</span>。默认接入华北 2（北京），北京与新加坡的 Key 不通用。</div>
                    </div>
                    <label className={`flex items-center gap-2 text-xs cursor-pointer ${txt}`}>
                      <input data-testid="echo-audio-insight-toggle" type="checkbox" checked={audioInsightEnabled} onChange={e => setAudioInsightEnabled(e.target.checked)} />
                      转写后自动生成听感报告（推荐开启，助理可直接读取）
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className={`text-[11px] mb-1 ${muted}`}>业务空间 ID（默认业务空间可留空）</div>
                        <input data-testid="echo-dashscope-workspace-input" aria-label="百炼业务空间 ID" value={dashscopeWorkspaceId} onChange={e => setDashscopeWorkspaceId(e.target.value)} placeholder="留空即可" className={`w-full text-xs font-mono rounded-md px-2 py-2 ${surf.inputClass}`} />
                      </div>
                      <div>
                        <div className={`text-[11px] mb-1 ${muted}`}>语音理解模型</div>
                        <input data-testid="echo-audio-model-input" aria-label="语音理解模型" value={audioModel} onChange={e => setAudioModel(e.target.value)} placeholder={DASHSCOPE_DEFAULT_AUDIO_MODEL} className={`w-full text-xs font-mono rounded-md px-2 py-2 ${surf.inputClass}`} />
                      </div>
                      <div>
                        <div className={`text-[11px] mb-1 ${muted}`}>接口地址（Base URL）</div>
                        <input data-testid="echo-asr-base-input" aria-label="接口地址（Base URL）" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} placeholder="https://dashscope.aliyuncs.com/api/v1" className={`w-full text-xs font-mono rounded-md px-2 py-2 ${surf.inputClass}`} />
                      </div>
                      <div>
                        <div className={`text-[11px] mb-1 ${muted}`}>转写模型</div>
                        <input data-testid="echo-asr-model-input" aria-label="转写模型" value={asrModel} onChange={e => setAsrModel(e.target.value)} placeholder="qwen-audio-3.1-asr-flash-filetrans" className={`w-full text-xs font-mono rounded-md px-2 py-2 ${surf.inputClass}`} />
                      </div>
                    </div>
                  </div>
                </details>
              </div>
            )}

            <div className={`flex items-center justify-between gap-3 pt-3 border-t ${isDark ? 'border-white/10' : 'border-black/10'}`}>
              <span data-testid="echo-asr-status" role="status" aria-live="polite" className={`text-xs ${sub}`}>{shownAsrStatus}</span>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <div className="flex gap-2">
                  <button type="button" data-testid="echo-asr-test-btn" title="使用当前输入参数测试，不会保存到磁盘" disabled={asrTesting || asrSaving || localSaveBlocked} onClick={() => void testAsr()} className={`text-xs px-3 py-1.5 rounded-full border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${isDark ? 'bg-white/10 text-[#f3e7d3]' : 'bg-[#f0ede7] text-[#262421]'}`}>{asrTesting ? (asrChoice === 'local' ? '正在自检…' : '正在测试…') : (asrChoice === 'local' ? '测试本地组件' : '测试连接')}</button>
                  <Button data-testid="echo-asr-save-btn" title="保存语音识别设置" disabled={asrTesting || asrSaving || localSaveBlocked} onClick={() => void saveAsr()} className={asrTesting || asrSaving || localSaveBlocked ? 'opacity-50 cursor-not-allowed' : ''}>保存</Button>
                </div>
                {localSaveBlocked && <span data-testid="echo-asr-test-hint" className={`text-[11px] ${sub}`}>本地模型就绪后才能自检</span>}
                <span className={`text-[11px] ${localSaveBlocked ? sub : muted}`}>{localSaveBlocked ? '本地模型就绪后才能保存本地转写' : '保存语音识别设置（不影响模型选择）'}</span>
              </div>
            </div>

            <div className={`pt-3 border-t space-y-2.5 ${isDark ? 'border-white/10' : 'border-black/10'}`} data-testid="echo-scan-settings">
              <div className="flex items-center justify-between gap-3">
                <div className={`text-xs ${txt}`}>说话人数 <span className={`text-[11px] ${muted}`}>（百炼说话人分离 2–20 人，留空自动）</span></div>
                <div className="flex items-center gap-2">
                  <input
                    type="number" min={2} max={20} step={1}
                    data-testid="echo-asr-speaker-count" aria-label="说话人数"
                    value={speakerCountText} placeholder="自动识别"
                    onChange={e => { setSpeakerCountText(e.target.value); setSpeakerCountMsg('') }}
                    onBlur={() => { void saveSpeakerCount() }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur() } }}
                    className={`w-28 text-xs rounded-md px-2 py-1.5 ${surf.inputClass}`}
                  />
                </div>
              </div>
              {speakerCountMsg && <div className={`text-[11px] text-right ${speakerCountMsg.startsWith('请填写') ? errCls : muted}`}>{speakerCountMsg}</div>}

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className={`text-xs ${txt}`}>热词词表 ID <span className={`text-[11px] ${muted}`}>（百炼 vocabulary_id，可选，需提前在百炼控制台建词表）</span></div>
                  <input
                    type="text" data-testid="echo-asr-vocabulary-id" aria-label="热词词表 ID"
                    value={asrVocabIdText} placeholder="如 vocab_xxxxxxxx（留空不启用）"
                    onChange={e => { setAsrVocabIdText(e.target.value); setAsrExtraMsg('') }}
                    onBlur={() => { void saveAsrExtra({ asrVocabularyId: asrVocabIdText.trim() || undefined }) }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur() } }}
                    className={`w-56 text-xs font-mono rounded-md px-2 py-1.5 ${surf.inputClass}`}
                  />
                </div>
                <div className="space-y-1">
                  <div className={`text-xs ${txt}`}>ASR 上下文提示 <span className={`text-[11px] ${muted}`}>（百炼 input.context，可选，帮助识别人名/花名/内部代号）</span></div>
                  <input
                    type="text" data-testid="echo-asr-context-text" aria-label="ASR 上下文提示"
                    value={asrContextText} placeholder="例：我在 PDE 项目组工作，同事叫邦迪、可涵，产品叫漆远。（取前 400 字）"
                    onChange={e => { setAsrContextText(e.target.value); setAsrExtraMsg('') }}
                    onBlur={() => { void saveAsrExtra({ asrContextText: asrContextText.trim() || undefined }) }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur() } }}
                    className={`w-full text-xs rounded-md px-2 py-1.5 ${surf.inputClass}`}
                  />
                </div>
                {asrExtraMsg && <div className={`text-[11px] ${muted}`} role="status">{asrExtraMsg}</div>}
              </div>

              <div className={`${subBoxCls} rounded-lg p-3 space-y-2.5`}>
                <div className="flex items-center justify-between gap-2">
                  <div className={`text-xs font-medium ${txt}`}>录音自动收集（扫描目录）</div>
                  <button
                    type="button" role="switch" aria-checked={scanAuto} aria-label="自动扫描录音目录"
                    data-testid="echo-scan-auto-switch"
                    onClick={() => { void saveScanPatch({ recordingScanAutoEnabled: !scanAuto }) }}
                    className={`w-8 h-5 rounded-full relative transition-colors border-none cursor-pointer shrink-0 ${scanAuto ? 'bg-[#86b397]' : (isDark ? 'bg-white/20' : 'bg-[#d8d4cc]')}`}
                  >
                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${scanAuto ? 'left-3.5' : 'left-0.5'}`} />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className={`flex-1 min-w-0 font-mono text-[11px] rounded-md px-2.5 py-1.5 truncate ${isDark ? 'bg-black/30 text-[#f3e7d3]' : 'bg-white text-[#4f463b] border border-black/10'}`} title={scanDir || undefined} data-testid="echo-scan-dir-path">
                    {scanDir || '未设置（选择录音保存文件夹）'}
                  </div>
                  <button type="button" data-testid="echo-scan-dir-pick" onClick={() => { void chooseScanDir() }} className={`text-xs px-3 py-1.5 rounded-full border-none cursor-pointer shrink-0 ${isDark ? 'bg-white/10 text-[#f3e7d3]' : 'bg-[#f0ede7] text-[#262421]'}`}>选择目录</button>
                  {scanDir && (
                    <button type="button" data-testid="echo-scan-dir-clear" onClick={() => { void saveScanPatch({ recordingScanDir: '', recordingScanAutoEnabled: false }) }} className={`text-xs px-3 py-1.5 rounded-full border-none cursor-pointer shrink-0 ${isDark ? 'bg-white/[0.06] text-[#d8c9b2]' : 'bg-transparent text-[#6f6a62]'}`}>清除</button>
                  )}
                  <button type="button" data-testid="echo-scan-now-btn" disabled={scanBusy || !scanDir} onClick={() => { void scanNow() }} className={`text-xs px-3 py-1.5 rounded-full border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0 ${surf.primaryBtn}`}>{scanBusy ? '扫描中…' : '立即扫描'}</button>
                </div>
                {scanSummary && <div className={`text-[11px] leading-relaxed ${muted}`} role="status" data-testid="echo-scan-result">{scanSummary}</div>}
                <div className={`text-[11px] leading-relaxed space-y-0.5 ${sub}`}>
                  <div>开启后会把扫描目录里已写完的新录音移入「点亮灯火/recordings」保存，扫描目录不再留录音文件；仍在写入的文件会等稳定后再搬。</div>
                  <div>从其他位置手动导入的文件只复制、不动原文件。手动选中扫描目录内的文件也会在复制校验后移走；关闭自动扫描时仍可点「立即扫描」。</div>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div style={cardStyle} className={`${cardCls} rounded-xl p-4 space-y-3`}>
          <div className="flex justify-between items-center"><h3 className="font-semibold text-sm m-0">点亮灯火专属数据目录</h3><span className={`text-[11px] ${isDark ? 'text-[#9ed1b1]' : 'text-[#4d7f62]'}`}>强制隔离</span></div>
          <div className={`text-xs leading-relaxed ${sub}`}>所有录音、转写 Markdown/JSON、整理卡片与技能配置统一存放在以下独立目录，绝不写入夜航简报的 notes / writing 等原有目录。</div>
          <div className={`font-mono text-xs rounded-md px-3 py-2 ${isDark ? 'bg-black/30 text-[#f3e7d3]' : 'bg-[#f3f1ec]'}`}>{ws?.rootPath ?? '读取中…'}</div>
          {ws && <div data-testid="echo-ws-stats" className={`text-xs ${muted}`}>素材 {ws.counts.materials} 段 · 转写文件 {ws.counts.transcripts} 份 · 整理卡 {ws.counts.cards} 张 · 占用 {(ws.sizeBytes / 1024 / 1024).toFixed(2)} MB</div>}
          <div className="flex justify-end gap-2">
            <button type="button" data-testid="echo-ws-refresh-btn" onClick={() => void refreshWs()} className={`text-xs px-3 py-1.5 rounded-full border-none cursor-pointer ${isDark ? 'bg-white/10 text-[#f3e7d3]' : 'bg-[#f0ede7] text-[#262421]'}`}>刷新统计</button>
            <Button data-testid="echo-open-folder-btn" onClick={() => void ipc.echoOpenFolder()}>在文件夹中打开</Button>
          </div>
        </div>
      )}
      {guideOpen && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-6" data-testid="echo-bailian-guide-overlay" onClick={e => { if (e.target === e.currentTarget) setGuideOpen(false) }}>
          <div className="bg-white rounded-2xl shadow-xl max-w-xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4 text-[#262421]" role="dialog" aria-modal="true" aria-label="如何申请阿里云百炼 API Key" data-testid="echo-bailian-guide-modal">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-semibold text-base m-0">如何申请阿里云百炼 API Key</h3>
                <p className="text-xs text-[#6f6a62] mt-1 mb-0">只需一个 Key，同时开通「说话人转写」和「语音大模型理解」两项能力</p>
              </div>
              <button type="button" data-testid="echo-close-bailian-guide" onClick={() => setGuideOpen(false)} className="text-xs px-2.5 py-1 rounded bg-[#f0ede7] border-none cursor-pointer">关闭</button>
            </div>
            <ol className="text-xs space-y-2.5 pl-4 m-0 leading-relaxed">
              <li>
                <span className="font-semibold">进入阿里云百炼控制台并开通服务</span><br />
                使用已完成实名认证的阿里云账号登录。首次进入如提示开通「大模型服务平台百炼」，点击同意开通（开通本身免费，按量计费）。<br />
                <div className="flex gap-2 mt-1.5">
                  <button type="button" data-testid="echo-bailian-open-console" onClick={() => void ipc.openExternal('https://bailian.console.aliyun.com/')} className="text-[11px] px-3 py-1.5 rounded-full bg-[#262421] text-white border-none cursor-pointer">在浏览器打开百炼控制台</button>
                  <button type="button" data-testid="echo-bailian-open-apikey" onClick={() => void ipc.openExternal('https://bailian.console.aliyun.com/?tab=model#/api-key')} className="text-[11px] px-3 py-1.5 rounded-full bg-[#f0ede7] text-[#262421] border-none cursor-pointer">直达 API-KEY 管理页</button>
                </div>
              </li>
              <li>
                <span className="font-semibold">创建 API-KEY</span><br />
                在控制台右上角头像菜单或左侧导航找到「API-KEY」，点击「创建我的 API-KEY」。归属业务空间选「默认业务空间」即可（若你专门创建了业务空间隔离密钥，复制其 WorkspaceId 填到设置页）。
              </li>
              <li>
                <span className="font-semibold">复制 sk- 开头的密钥并粘贴回本页</span><br />
                粘贴到「百炼 API Key」输入框 → 点击「保存」。密钥通过系统安全加密存储在本机，不会回显明文，也不会发给模型以外的任何服务。<br />
                <span className="text-[#6f6a62]">提醒：请勿把 Key 发给他人或贴到聊天对话里。</span>
              </li>
              <li>
                <span className="font-semibold">点击「测试连接」确认可用</span><br />
                测试通过百炼上传凭证接口校验 Key 有效性和转写模型权限，不会上传你的个人录音。
              </li>
            </ol>
            <div className="bg-[#faf8f4] rounded-lg p-3 text-xs space-y-1.5 leading-relaxed">
              <div className="font-semibold">费用、免费额度与地域提醒</div>
              <div>· 默认接入<b>华北 2（北京）</b>地域：新开通用户每个模型通常送 100 万 Token 免费额度（90 天有效），够你免费试用约十几个小时。</div>
              <div>· 正式按量费用约 <b>¥0.13 / 小时</b>（含逐字转写 + 说话人标签 + 完整声学洞察报告）；对话中按需复听一小段不到 0.001 元。</div>
              <div>· <b>地域不通用</b>：北京地域的 Key 不能用于新加坡地域。如果你在百炼控制台切换到了新加坡地域，需在高级设置里改对应地域的接口地址。</div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
