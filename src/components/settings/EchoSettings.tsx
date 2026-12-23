import { useEffect, useState } from 'react'
import { ipc } from '@/lib/ipc'
import { Button } from '@/components/Button'
import type { EchoSettings, EchoAsrPublicSettings } from '@shared/echo'

type Props = { section: 'service' | 'storage' }

export function EchoSettings({ section }: Props) {
  const [, setSt] = useState<EchoSettings | null>(null)
  const [llmOpts, setLlmOpts] = useState<{ options: { id: string; label: string; model: string; models: string[] }[]; activeId: string }>({ options: [], activeId: '' })
  const [follow, setFollow] = useState(true)
  const [cfgId, setCfgId] = useState('')
  const [modelName, setModelName] = useState('')
  const [modelSaved, setModelSaved] = useState('')

  const [asrProvider, setAsrProvider] = useState<'openai-compatible' | 'volcengine'>('openai-compatible')
  const [baseUrl, setBaseUrl] = useState('https://api.siliconflow.cn/v1')
  const [asrModel, setAsrModel] = useState('FunAudioLLM/SenseVoiceSmall')
  const [volcMode, setVolcMode] = useState<'ark' | 'openspeech'>('ark')
  const [volcResourceId, setVolcResourceId] = useState('volc.seedasr.auc')
  const [volcAppId, setVolcAppId] = useState('')
  const [keyInput, setKeyInput] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [asrConfigured, setAsrConfigured] = useState(false)
  const [asrStatus, setAsrStatus] = useState('')
  const [ws, setWs] = useState<{ rootPath: string; counts: { materials: number; transcripts: number; cards: number }; sizeBytes: number } | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    void Promise.all([ipc.echoSettingsGet(), ipc.echoLlmOptions(), ipc.echoAsrSettingsGet(), ipc.echoWorkspaceInfo()]).then(([s, l, a, w]) => {
      if (!alive) return
      setSt(s); setLlmOpts(l)
      setFollow(s.followGlobalModel !== false)
      setCfgId(s.llmConfigId || l.activeId || '')
      setModelName(s.model || '')
      setAsrProvider(a.provider)
      setBaseUrl(a.baseUrl)
      setAsrModel(a.model)
      setVolcMode(a.volcMode || 'ark')
      setVolcResourceId(a.volcResourceId || 'volc.seedasr.auc')
      setVolcAppId(a.volcAppId || '')
      setAsrConfigured(a.configured)
      setWs(w)
    }).catch(e => { if (alive) setErr((e as Error)?.message || '读取配置失败') })
    return () => { alive = false }
  }, [])

  const refreshWs = async () => { try { setWs(await ipc.echoWorkspaceInfo()) } catch { /* ignore */ } }

  const saveModel = async () => {
    try {
      await ipc.echoSettingsSave({ followGlobalModel: follow, llmConfigId: follow ? null : (cfgId || null), model: follow ? null : (modelName.trim() || null) })
      setModelSaved('模型选择已保存（不影响全局激活模型）')
    } catch (e) { setErr((e as Error)?.message || '保存失败') }
  }

  const saveAsr = async (): Promise<EchoAsrPublicSettings | null> => {
    try {
      setErr('')
      const saved = await ipc.echoAsrSettingsSave({
        provider: asrProvider, baseUrl, model: asrModel, volcMode, volcResourceId, volcAppId,
        ...(keyInput.trim() ? { apiKey: keyInput.trim() } : {}),
      })
      setAsrConfigured(saved.configured)
      setKeyInput('')
      setAsrStatus('配置已保存')
      return saved
    } catch (e) { setErr((e as Error)?.message || '保存失败'); return null }
  }

  const testAsr = async () => {
    const saved = await saveAsr()
    if (!saved) return
    setAsrStatus('正在测试连接…')
    const r = await ipc.echoAsrTest()
    setAsrStatus(r.message)
  }

  const selectedCfg = llmOpts.options.find(o => o.id === cfgId)
  const modelChoices = selectedCfg ? [...new Set([selectedCfg.model, ...selectedCfg.models])] : []

  const wrap = section === 'service' ? 'settings-echo-service' : 'settings-echo-storage'
  return (
    <div className="h-full overflow-y-auto px-6 py-5 space-y-4 text-[#262421]" data-testid={wrap}>
      {err && <div className="text-xs text-[#b04a3a] bg-red-50 rounded-lg px-3 py-2">{err}</div>}
      {section === 'service' ? (
        <>
          <div className="bg-white/80 border border-black/10 rounded-xl p-4">
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-semibold text-sm m-0">点亮灯火模型</h3>
              <span className="text-[11px] text-[#8b857c]">独立于全局模型，不改动夜航简报默认配置</span>
            </div>
            <label className="flex items-center gap-2 text-xs mb-3 cursor-pointer">
              <input type="checkbox" data-testid="echo-follow-global" checked={follow} onChange={e => setFollow(e.target.checked)} />
              使用夜航简报的全局模型（当前默认模型）
            </label>
            {!follow && (
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <div className="text-[11px] text-[#8b857c] mb-1">模型服务配置</div>
                  <select data-testid="echo-llm-cfg-select" value={cfgId} onChange={e => { setCfgId(e.target.value); const o = llmOpts.options.find(x => x.id === e.target.value); if (o) setModelName(o.model) }} className="w-full text-xs border border-black/15 rounded-md px-2 py-2 bg-white">
                    {llmOpts.options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </div>
                <div>
                  <div className="text-[11px] text-[#8b857c] mb-1">模型</div>
                  <input data-testid="echo-model-input" value={modelName} onChange={e => setModelName(e.target.value)} list="echo-model-list" placeholder="输入或选择模型 ID" className="hidden" />
                  <select data-testid="echo-model-select" value={modelName || modelChoices[0] || ''} onChange={e => setModelName(e.target.value)} className="w-full text-xs border border-black/15 rounded-md px-2 py-2 bg-white">
                    {modelChoices.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#8b857c]">{modelSaved}</span>
              <Button data-testid="echo-model-save-btn" onClick={() => void saveModel()}>保存模型选择</Button>
            </div>
          </div>

          <div className="bg-white/80 border border-black/10 rounded-xl p-4">
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-semibold text-sm m-0">语音识别（ASR）</h3>
              <span className="text-[11px] text-[#8b857c]">Key 经系统加密存储，不回显明文</span>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <div className="text-[11px] text-[#8b857c] mb-1">ASR 供应商</div>
                <select
                  data-testid="echo-asr-provider-select"
                  value={asrProvider}
                  onChange={e => {
                    const v = e.target.value as 'openai-compatible' | 'volcengine'
                    setAsrProvider(v)
                    if (v === 'volcengine') { setBaseUrl('https://ark.cn-beijing.volces.com/api/v3'); if (asrModel === 'FunAudioLLM/SenseVoiceSmall') setAsrModel('doubao-seed-2-2-turbo-261215') }
                    else if (baseUrl.includes('volces.com')) { setBaseUrl('https://api.siliconflow.cn/v1'); setAsrModel('FunAudioLLM/SenseVoiceSmall') }
                  }}
                  className="w-full text-xs border border-black/15 rounded-md px-2 py-2 bg-white"
                >
                  <option value="openai-compatible">OpenAI 兼容接口（硅基流动 / Groq / 自定义）</option>
                  <option value="volcengine">火山引擎（方舟本地直传 / 录音文件识别）</option>
                </select>
              </div>
              <div className="flex items-end gap-2">
                <button type="button" data-testid="echo-asr-preset-siliconflow" onClick={() => { setAsrProvider('openai-compatible'); setBaseUrl('https://api.siliconflow.cn/v1'); setAsrModel('FunAudioLLM/SenseVoiceSmall') }} className="text-[11px] px-2 py-1.5 rounded bg-[#f0ede7] border-none cursor-pointer">硅基流动默认</button>
                <button type="button" data-testid="echo-asr-preset-groq" onClick={() => { setAsrProvider('openai-compatible'); setBaseUrl('https://api.groq.com/openai/v1'); setAsrModel('whisper-large-v3-turbo') }} className="text-[11px] px-2 py-1.5 rounded bg-[#f0ede7] border-none cursor-pointer">Groq 默认</button>
              </div>
            </div>

            {asrProvider === 'volcengine' && (
              <div className="mb-3 bg-[#faf8f4] rounded-lg p-3 space-y-2">
                <div className="text-[11px] text-[#8b857c]">火山接入模式（方舟模式本地录音直接转写，只需一个方舟 API Key）</div>
                <select data-testid="echo-volc-mode-select" value={volcMode} onChange={e => setVolcMode(e.target.value as 'ark' | 'openspeech')} className="w-full text-xs border border-black/15 rounded-md px-2 py-2 bg-white">
                  <option value="ark">火山方舟本地直传（推荐，支持本地音频文件直接上传转写）</option>
                  <option value="openspeech">录音文件识别标准版（openspeech，需公网音频链接）</option>
                </select>
                {volcMode === 'openspeech' && (
                  <input data-testid="echo-volc-resource-input" value={volcResourceId} onChange={e => setVolcResourceId(e.target.value)} placeholder="资源 ID（volc.seedasr.auc 或 volc.bigasr.auc）" className="w-full text-xs border border-black/15 rounded-md px-2 py-2 bg-white" />
                )}
                {volcMode === 'openspeech' && (
                  <input value={volcAppId} onChange={e => setVolcAppId(e.target.value)} placeholder="旧版控制台 AppID（新版只填下方 APP Key 可留空）" className="w-full text-xs border border-black/15 rounded-md px-2 py-2 bg-white" />
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <div className="text-[11px] text-[#8b857c] mb-1">Base URL {asrProvider === 'volcengine' && volcMode === 'ark' ? '（方舟默认接口地址）' : ''}</div>
                <input data-testid="echo-asr-base-input" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} className="w-full text-xs font-mono border border-black/15 rounded-md px-2 py-2" />
              </div>
              <div>
                <div className="text-[11px] text-[#8b857c] mb-1">{asrProvider === 'volcengine' ? '模型 / 资源标识' : '转写模型'}</div>
                <input data-testid="echo-asr-model-input" value={asrModel} onChange={e => setAsrModel(e.target.value)} className="w-full text-xs font-mono border border-black/15 rounded-md px-2 py-2" />
              </div>
            </div>
            <div className="mb-3">
              <div className="text-[11px] text-[#8b857c] mb-1">API Key {asrConfigured ? '（已配置，输入新 key 可覆盖）' : asrProvider === 'volcengine' ? '（火山填方舟 API Key 或新版 APP Key）' : ''}</div>
              <div className="flex gap-2">
                <input data-testid="echo-asr-key-input" type={showKey ? 'text' : 'password'} value={keyInput} onChange={e => setKeyInput(e.target.value)} placeholder={asrConfigured ? '已配置，输入新 key 可覆盖' : '输入 API Key…'} className="flex-1 text-xs border border-black/15 rounded-md px-3 py-2" />
                <button type="button" data-testid="echo-asr-toggle-key" onClick={() => setShowKey(v => !v)} className="text-xs px-3 rounded-md border border-black/15 bg-white cursor-pointer">{showKey ? '隐藏' : '显示'}</button>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span data-testid="echo-asr-status" className="text-xs text-[#6f6a62]">{asrStatus}</span>
              <div className="flex gap-2">
                <button type="button" data-testid="echo-asr-test-btn" onClick={() => void testAsr()} className="text-xs px-3 py-1.5 rounded-full bg-[#f0ede7] border-none cursor-pointer">测试连接</button>
                <Button data-testid="echo-asr-save-btn" onClick={() => void saveAsr()}>保存</Button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white/80 border border-black/10 rounded-xl p-4 space-y-3">
          <div className="flex justify-between items-center"><h3 className="font-semibold text-sm m-0">点亮灯火专属数据目录</h3><span className="text-[11px] text-[#6d9c7e]">强制隔离</span></div>
          <div className="text-xs text-[#6f6a62] leading-relaxed">所有录音、转写 Markdown/JSON、整理卡片与技能配置统一存放在以下独立目录，绝不写入夜航简报的 notes / writing 等原有目录。</div>
          <div className="font-mono text-xs bg-[#f3f1ec] rounded-md px-3 py-2">{ws?.rootPath ?? '读取中…'}</div>
          {ws && <div data-testid="echo-ws-stats" className="text-xs text-[#8b857c]">素材 {ws.counts.materials} 段 · 转写文件 {ws.counts.transcripts} 份 · 整理卡 {ws.counts.cards} 张 · 占用 {(ws.sizeBytes / 1024 / 1024).toFixed(2)} MB</div>}
          <div className="flex justify-end gap-2">
            <button type="button" data-testid="echo-ws-refresh-btn" onClick={() => void refreshWs()} className="text-xs px-3 py-1.5 rounded-full bg-[#f0ede7] border-none cursor-pointer">刷新统计</button>
            <Button data-testid="echo-open-folder-btn" onClick={() => void ipc.echoOpenFolder()}>在文件夹中打开</Button>
          </div>
        </div>
      )}
    </div>
  )
}
