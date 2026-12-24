import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react'
import type { EchoSession, EchoSettings, RecordingMaterial, EchoModelGroup } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn(), echoOpenFolder: vi.fn(), echoListMaterials: vi.fn(), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoGetTranscript: vi.fn(), echoListCards: vi.fn(),
    echoListTodos: vi.fn(), echoToggleTodo: vi.fn(), echoListSessions: vi.fn(), echoGetSession: vi.fn(),
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoSetSessionMaterials: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn(), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn(), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn(), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(), echoModelCatalog: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn(), getPathForFile: vi.fn(() => '/tmp/mock-audio.mp3'),
  },
}))

import { Echo } from '@/pages/Echo'

const mainMeta = { id: 'echo-main', title: '和 Echo 聊聊', isMain: true, createdAt: '2026-12-23T00:00:00Z', updatedAt: '2026-12-23T00:00:00Z' }
const subMeta = { id: 'sess-a', title: '专题讨论 A', isMain: false, createdAt: '2026-12-23T01:00:00Z', updatedAt: '2026-12-23T01:00:00Z' }
const matA: RecordingMaterial = {
  id: 'm-a', title: '上午产品会', fileName: 'a.m4a', format: 'm4a', sizeBytes: 1000, durationSec: 600,
  sourceType: 'pick', status: 'ready', provider: 'asr', model: 'm', summary: '产品会摘要', tags: [], cardIds: [], createdAt: mainMeta.createdAt,
}
const matB: RecordingMaterial = { ...matA, id: 'm-b', title: '晚间访谈' }

function makeSession(overrides: Partial<EchoSession> = {}): EchoSession {
  return { ...mainMeta, history: [], turns: [], ...overrides }
}

const baseSettings: EchoSettings = {
  followGlobalModel: true, llmConfigId: null, model: null,
  asrProvider: 'openai-compatible', asrBaseUrl: 'https://api.siliconflow.cn/v1', asrModel: 'asr',
  volcMode: 'ark', volcResourceId: 'volc.seedasr.auc', volcAppId: '',
  disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
}

let currentSettings: EchoSettings
let sessions: Record<string, EchoSession>
let sessionMetas: typeof mainMeta[]
let materials: RecordingMaterial[]
let nextSessionNum: number

function setupMocks(opts: { main?: EchoSession; materials?: RecordingMaterial[] } = {}) {
  const main = opts.main ?? makeSession()
  materials = opts.materials ?? [matA]
  sessions = { [main.id]: main, [subMeta.id]: makeSession({ ...subMeta, materialIds: ['m-b'] }) }
  sessionMetas = [mainMeta, subMeta]
  nextSessionNum = 1
  currentSettings = { ...baseSettings }

  vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 1, transcripts: 1, cards: 0 }, sizeBytes: 100 })
  vi.mocked(ipc.echoListMaterials).mockImplementation(async () => materials)
  vi.mocked(ipc.echoListSessions).mockImplementation(async () => sessionMetas)
  vi.mocked(ipc.echoGetSession).mockImplementation(async id => sessions[id] ?? null)
  vi.mocked(ipc.echoCreateSession).mockImplementation(async (o) => {
    const id = `sess-created-${nextSessionNum++}`
    const s = makeSession({ id, title: o?.title || '新对话', isMain: false, recordingId: o?.recordingId, materialIds: o?.materialId ? [o.materialId] : [] })
    sessions[id] = s
    sessionMetas = [...sessionMetas, { id, title: s.title, isMain: false, recordingId: s.recordingId, createdAt: s.createdAt, updatedAt: s.updatedAt }]
    return s
  })
  vi.mocked(ipc.echoSkillsList).mockResolvedValue([])
  vi.mocked(ipc.echoToolsList).mockResolvedValue([])
  vi.mocked(ipc.echoPromptGet).mockResolvedValue({ layers: [] })
  vi.mocked(ipc.echoSettingsGet).mockImplementation(async () => currentSettings)
  vi.mocked(ipc.echoSettingsSave).mockImplementation(async p => { currentSettings = { ...currentSettings, ...p }; return currentSettings })
  vi.mocked(ipc.echoLlmOptions).mockResolvedValue({
    activeId: 'c1',
    options: [
      { id: 'c1', label: 'Kimi', model: 'kimi-k3.1-pro', models: ['k3', 'k3.1-pro-highspeed'] },
      { id: 'c2', label: 'DeepSeek', model: 'deepseek-flash', models: ['deepseek-v4-pro'] },
    ],
  })
  const kcap = (id: string, label: string, efforts: EchoModelGroup['models'][number]['efforts'], defaultEffort: EchoModelGroup['models'][number]['defaultEffort']) => ({
    id, label, efforts, defaultEffort, thinkingOnly: true, style: 'kimi-effort' as const,
  })
  vi.mocked(ipc.echoModelCatalog).mockResolvedValue({
    activeConfigId: 'c1', updatedAt: '2026-12-23T00:00:00Z',
    groups: [
      {
        configId: 'c1', label: 'Kimi', source: 'api',
        models: [
          kcap('k3.2-flash', 'K3.2 Flash', ['low', 'high', 'max'], 'high'),
          kcap('k3.1-pro', 'K3.1 Pro', ['low', 'high', 'max'], 'high'),
          kcap('k3.1-pro-highspeed', 'K3.1 Pro Highspeed', ['low', 'high', 'max'], 'high'),
          kcap('k3', 'K3', ['low', 'high', 'max'], 'high'),
          kcap('k3-256k', 'K3-256K', ['low', 'high', 'max'], 'high'),
          kcap('kimi-for-coding', 'K2.8 Preview', ['low', 'high', 'max'], 'high'),
          kcap('kimi-for-coding-highspeed', 'K2.7 Code Highspeed', [], null),
        ],
      },
      {
        configId: 'c2', label: 'DeepSeek', source: 'api',
        models: [{ ...kcap('deepseek-flash', 'DeepSeek-V4.1-Flash', ['low', 'high', 'max'], 'high'), style: 'deepseek-effort' as const }],
      },
    ],
  })
  vi.mocked(ipc.llmConfigList).mockResolvedValue({ activeId: 'c1', configs: [{ id: 'c1', apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-k3.1-pro', models: ['k3'] }] })
  vi.mocked(ipc.echoPickAndIngestAudio).mockResolvedValue({ materialIds: [], canceled: true })
  vi.mocked(ipc.echoSendTurn).mockResolvedValue({ turnId: 'turn-new' })
  vi.mocked(ipc.echoGetTranscript).mockResolvedValue(null)
  vi.mocked(ipc.echoListCards).mockResolvedValue([])
  vi.mocked(ipc.echoListTodos).mockResolvedValue([])
  vi.mocked(ipc.echoSetSessionMaterials).mockImplementation(async ({ sessionId, materialIds }) => {
    const cur = sessions[sessionId]
    if (!cur) return null
    const next = { ...cur, materialIds }
    sessions[sessionId] = next
    return next
  })
}

async function renderEcho(expectedId = 'echo-main') {
  render(<Echo />)
  await waitFor(() => expect(screen.getByTestId('echo-page')).toBeVisible())
  await waitFor(() => expect(useEchoStore.getState().session?.id).toBe(expectedId))
}

describe('记事板 A：点亮灯火按钮交互与跳转', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({
      initialized: false, tab: 'chat', session: null, sessionsMeta: [], materials: [], cards: [], todos: [],
      settings: null, modelLabel: '', streaming: false, mountedMaterialId: null,
      mountedMaterialTitle: '', composerDraft: null, draftsBySession: {}, error: null, promptBundle: null, configSubTab: 'context',
    } as never)
    setupMocks()
  })
  afterEach(() => { cleanup(); useEchoStore.setState({ initialized: false, session: null }) })

  it('模型列表展示 API 全部可调用模型且无「跟随全局模型」，切换后独立保存且不离开对话页', async () => {
    await renderEcho()
    await waitFor(() => expect(screen.getByTestId('echo-model-btn')).toHaveTextContent('K3.1 Pro High'))
    fireEvent.click(screen.getByTestId('echo-model-btn'))
    await screen.findByTestId('echo-model-menu')
    expect(screen.getByTestId('echo-effort-label')).toHaveTextContent('High')
    expect(screen.getByTestId('echo-effort-slider')).not.toBeDisabled()

    fireEvent.click(screen.getByTestId('echo-effort-option-low'))
    await waitFor(() => expect(ipc.echoSettingsSave).toHaveBeenLastCalledWith({ reasoningEffort: 'low' }))
    await waitFor(() => expect(screen.getByTestId('echo-model-btn')).toHaveTextContent('K3.1 Pro Low'))
    expect(useStore.getState().currentPage).toBe('echo')
    expect(screen.getByTestId('echo-chat-panel')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-model-open-list'))
    const modelItems = screen.getAllByTestId(/^echo-model-item-/)
    expect(modelItems).toHaveLength(8) // 7 个 Kimi + 1 个 DeepSeek，API 返回的全部保留
    expect(document.querySelector('[data-model-id="k3.2-flash"]')).not.toBeNull()
    expect(document.querySelector('[data-model-id="k3-256k"]')).not.toBeNull()
    expect(screen.queryByTestId('echo-model-follow-global')).toBeNull()
    expect(screen.getAllByText('思考档位：Low / High / Max').length).toBeGreaterThan(0)

    fireEvent.click(document.querySelector('[data-model-id="k3.2-flash"]')!)
    await waitFor(() => expect(ipc.echoSettingsSave).toHaveBeenLastCalledWith({ followGlobalModel: false, llmConfigId: 'c1', model: 'k3.2-flash', reasoningEffort: 'low' }))
    await waitFor(() => expect(screen.getByTestId('echo-model-btn')).toHaveTextContent('K3.2 Flash Low'))
    expect(screen.queryByTestId('echo-model-menu')).toBeNull()
  })

  it('不同模型有不同档位集合：固定思考禁用滑杆，两档模型只显示对应两个档位', async () => {
    const mockRes = await vi.mocked(ipc.echoModelCatalog)({ refresh: false })
    mockRes.groups[0].models.push({ id: 'custom-two-tier', label: 'Two Tier Model', efforts: ['high', 'max'], defaultEffort: 'high', thinkingOnly: true, style: 'kimi-effort' })
    vi.mocked(ipc.echoModelCatalog).mockResolvedValue(mockRes)
    await renderEcho()
    fireEvent.click(screen.getByTestId('echo-model-btn'))
    await screen.findByTestId('echo-model-menu')
    fireEvent.click(screen.getByTestId('echo-model-open-list'))
    fireEvent.click(document.querySelector('[data-model-id="kimi-for-coding-highspeed"]')!)
    await waitFor(() => expect(screen.getByTestId('echo-model-btn')).toHaveTextContent('K2.7 Code Highspeed'))
    fireEvent.click(screen.getByTestId('echo-model-btn'))
    await screen.findByTestId('echo-model-menu')
    expect(screen.getByTestId('echo-effort-slider')).toBeDisabled()
    expect(screen.getByTestId('echo-effort-unsupported')).toHaveTextContent('不支持调整档位')

    fireEvent.click(screen.getByTestId('echo-model-open-list'))
    fireEvent.click(document.querySelector('[data-model-id="custom-two-tier"]')!)
    await waitFor(() => expect(screen.getByTestId('echo-model-btn')).toHaveTextContent('Two Tier Model High'))
    fireEvent.click(screen.getByTestId('echo-model-btn'))
    await screen.findByTestId('echo-model-menu')
    expect(screen.getByTestId('echo-effort-slider')).toHaveAttribute('max', '1')
    expect(screen.queryByTestId('echo-effort-option-low')).toBeNull()
    expect(screen.getByTestId('echo-effort-option-high')).toBeVisible()
    expect(screen.getByTestId('echo-effort-option-max')).toBeVisible()
  })

  it('输入框覆盖全局 focus ring，不再出现粗黑外框', async () => {
    await renderEcho()
    const input = screen.getByTestId('echo-composer-input')
    expect(input.className).toContain('focus:ring-0')
    expect(input.className).toContain('focus:ring-offset-0')
  })

  it('点「整理一段今天的录音」原地弹素材选择；选已有录音在对话里整理，上传新录音也不跳素材页', async () => {
    materials = [...materials, { ...matB, id: 'm-failed', status: 'failed', errorMessage: 'ASR Key 未配置' }]
    await renderEcho()
    fireEvent.click(screen.getByTestId('echo-idea-0'))
    const picker = await screen.findByTestId('echo-organize-picker')
    expect(picker).toBeVisible()
    expect(screen.queryByTestId('echo-organize-material-m-failed')).toBeNull()
    expect(ipc.echoPickAndIngestAudio).not.toHaveBeenCalled()
    expect(useEchoStore.getState().tab).toBe('chat')

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('echo-organize-picker')).toBeNull())

    fireEvent.click(screen.getByTestId('echo-idea-0'))
    await screen.findByTestId('echo-organize-picker')
    vi.mocked(ipc.echoPickAndIngestAudio).mockResolvedValue({ materialIds: ['m-new'], canceled: false })
    materials = [...materials, { ...matB, id: 'm-new', status: 'transcribing', title: '刚上传的录音' }]
    fireEvent.click(screen.getByTestId('echo-organize-upload'))
    await waitFor(() => expect(ipc.echoListMaterials).toHaveBeenCalled())
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(screen.getByTestId('echo-organize-picker')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-organize-material-m-a'))
    await waitFor(() => expect(ipc.echoSendTurn).toHaveBeenCalledTimes(1))
    expect(vi.mocked(ipc.echoSendTurn).mock.calls[0][0].text).toContain('上午产品会')
    expect(vi.mocked(ipc.echoSendTurn).mock.calls[0][0].text).not.toContain('save_event_card')
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(screen.queryByTestId('echo-organize-picker')).toBeNull()
  })

  it('空态后两条建议预填输入框供用户补充，不直接发送模糊占位句', async () => {
    await renderEcho()
    fireEvent.click(screen.getByTestId('echo-idea-1'))
    expect(ipc.echoSendTurn).not.toHaveBeenCalled()
    expect((screen.getByTestId('echo-composer-input') as HTMLTextAreaElement).value).toContain('书或观点')

    fireEvent.click(screen.getByTestId('echo-idea-2'))
    expect(ipc.echoSendTurn).not.toHaveBeenCalled()
    expect((screen.getByTestId('echo-composer-input') as HTMLTextAreaElement).value.length).toBeGreaterThan(8)
  })

  it('空会话初次打开不自动滚到底部，避免裁掉语录问候与首行建议', async () => {
    const prev = Element.prototype.scrollIntoView
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    try {
      await renderEcho()
      expect(spy).not.toHaveBeenCalled()
    } finally {
      if (prev) Element.prototype.scrollIntoView = prev
      else delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('输入框「从素材库选」只挂载到当前对话，不新建会话、不丢草稿；「上传」取消或成功都不跳页', async () => {
    await renderEcho()
    await useEchoStore.getState().selectSession('sess-a')
    fireEvent.change(screen.getByTestId('echo-composer-input'), { target: { value: '正在写的追问' } })
    fireEvent.click(screen.getByTestId('echo-plus-btn'))
    fireEvent.click(screen.getByTestId('echo-menu-pick'))
    fireEvent.click(screen.getByTestId('echo-pick-material-m-a'))

    expect(ipc.echoCreateSession).not.toHaveBeenCalled()
    expect(useEchoStore.getState().session?.id).toBe('sess-a')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m-a')
    expect(screen.getByTestId('echo-composer-input')).toHaveValue('正在写的追问')
    expect(screen.getByTestId('echo-mounted-line')).toHaveTextContent('上午产品会')
    fireEvent.click(screen.getByTestId('echo-unmount-material'))
    expect(screen.queryByTestId('echo-mounted-line')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-plus-btn'))
    fireEvent.click(screen.getByTestId('echo-menu-upload'))
    await waitFor(() => expect(ipc.echoPickAndIngestAudio).toHaveBeenCalled())
    expect(useEchoStore.getState().tab).toBe('chat')

    vi.mocked(ipc.echoPickAndIngestAudio).mockResolvedValue({ materialIds: ['m-up'], canceled: false })
    fireEvent.click(screen.getByTestId('echo-plus-btn'))
    fireEvent.click(screen.getByTestId('echo-menu-upload'))
    await waitFor(() => expect(screen.getByText(/已加入转写队列/)).toBeVisible())
    expect(useEchoStore.getState().tab).toBe('chat')
  })

  it('未发送草稿在切换标签后保留，切到别的会话不会串入上一会话草稿', async () => {
    await renderEcho()
    fireEvent.change(screen.getByTestId('echo-composer-input'), { target: { value: '写到一半的想法' } })
    fireEvent.click(screen.getByTestId('echo-tab-materials'))
    fireEvent.click(screen.getByTestId('echo-tab-chat'))
    expect(screen.getByTestId('echo-composer-input')).toHaveValue('写到一半的想法')

    await useEchoStore.getState().selectSession('sess-a')
    expect(screen.getByTestId('echo-composer-input')).toHaveValue('')
  })

  it('新建对话和切换会话同步清理或更新挂载素材标题，不残留上一会话标签', async () => {
    setupMocks({ materials: [matA, matB] })
    sessions['sess-a'].materialIds = ['m-a']
    sessions['sess-a'].turns = [{ id: 't-a', userMessage: '聊过', startedAt: 1, durationMs: 10, status: 'done', blocks: [] }]
    await renderEcho()
    await useEchoStore.getState().selectSession('sess-a')
    await waitFor(() => expect(screen.getByTestId('echo-mounted-line')).toHaveTextContent('上午产品会'))

    vi.mocked(ipc.echoCreateSession).mockClear()
    await useEchoStore.getState().startNewChat()
    await useEchoStore.getState().startNewChat()
    expect(ipc.echoCreateSession).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('echo-mounted-line')).toBeNull()
  })

  it('素材页「聊聊这段」复用该素材已有专题会话，不重复建同名会话', async () => {
    const materialMeta = { ...subMeta, id: 'sess-m-a', title: '上午产品会', recordingId: 'm-a' }
    sessions[materialMeta.id] = makeSession({ id: materialMeta.id, title: materialMeta.title, recordingId: 'm-a', materialIds: ['m-a'] })
    sessionMetas = [mainMeta, materialMeta]
    vi.mocked(ipc.echoListSessions).mockResolvedValue(sessionMetas)
    await renderEcho()
    fireEvent.click(screen.getByTestId('echo-tab-materials'))
    fireEvent.click(screen.getByTestId('echo-material-chat-m-a'))
    await waitFor(() => expect(useEchoStore.getState().session?.id).toBe('sess-m-a'))
    expect(ipc.echoCreateSession).not.toHaveBeenCalled()
    expect(useEchoStore.getState().tab).toBe('chat')
  })

  it('会话菜单支持点外部或 Esc 收起，重命名支持 Esc 取消', async () => {
    await renderEcho()
    fireEvent.click(screen.getByTestId('echo-session-menu-sess-a'))
    expect(screen.getByTestId('echo-session-rename-sess-a')).toBeVisible()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByTestId('echo-session-rename-sess-a')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-session-menu-sess-a'))
    fireEvent.click(screen.getByTestId('echo-session-rename-sess-a'))
    expect(screen.getByTestId('echo-session-rename-input')).toBeVisible()
    fireEvent.keyDown(screen.getByTestId('echo-session-rename-input'), { key: 'Escape' })
    expect(screen.queryByTestId('echo-session-rename-input')).toBeNull()
  })

  it('侧栏底部会话菜单在视口放不下时自动向上翻折', async () => {
    await renderEcho()
    const btn = screen.getByTestId('echo-session-menu-sess-a')
    btn.getBoundingClientRect = () => ({ top: 770, bottom: 794, left: 190, right: 216, width: 26, height: 24, x: 190, y: 770, toJSON: () => ({}) })
    fireEvent.click(btn)
    const dropdown = document.querySelector('[data-echo-session-dropdown]') as HTMLElement
    expect(Number.parseFloat(dropdown.style.top) + 84).toBeLessThan(820)
  })

  it('从 Echo 去封面再返回仍停留在刚才的专题会话，不被重置成主对话', async () => {
    const first = render(<Echo />)
    await waitFor(() => expect(useEchoStore.getState().session?.id).toBe('echo-main'))
    await useEchoStore.getState().selectSession('sess-a')
    expect(useEchoStore.getState().session?.id).toBe('sess-a')
    first.unmount()
    cleanup()
    render(<Echo />)
    await waitFor(() => expect(useEchoStore.getState().initialized).toBe(true))
    await waitFor(() => expect(useEchoStore.getState().session?.id).toBe('sess-a'))
  })

  it('配置页恢复默认同步刷新文本框，预览弹窗支持 Esc 关闭', async () => {
    const customBundle = { fullSystem: 'CUSTOM', layers: [{ key: 'base', title: '基础角色与整理规则', content: 'CUSTOM', editable: true, locked: false, sourceLabel: '可编辑' }] }
    vi.mocked(ipc.echoPromptGet).mockResolvedValue(customBundle)
    vi.mocked(ipc.echoPromptResetBase).mockResolvedValue({ fullSystem: 'DEFAULT', layers: [{ ...customBundle.layers[0], content: 'DEFAULT' }] })
    await renderEcho()
    await waitFor(() => expect(useEchoStore.getState().promptBundle?.layers.length).toBe(1))
    fireEvent.click(screen.getByTestId('echo-tab-config'))
    fireEvent.click(screen.getByTestId('echo-prompt-row-base'))
    expect(screen.getByTestId('echo-base-prompt-textarea')).toHaveValue('CUSTOM')

    fireEvent.click(screen.getByText('恢复默认'))
    await waitFor(() => expect(screen.getByTestId('echo-base-prompt-textarea')).toHaveValue('DEFAULT'))

    vi.mocked(ipc.echoPromptPreview).mockResolvedValue({ systemPrompt: 'preview', estimatedTokens: 10, messages: [] })
    fireEvent.click(screen.getByText('预览组装全文'))
    await screen.findByText(/实际发送的系统提示词预览/)
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText(/实际发送的系统提示词预览/)).toBeNull())
  })

  it('素材页行主体可展开原文，麦克风权限失败给出可见提示', async () => {
    await renderEcho()
    fireEvent.click(screen.getByTestId('echo-tab-materials'))
    expect(screen.queryByTestId('echo-material-detail-m-a')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-material-body-m-a'))
    await waitFor(() => expect(screen.getByTestId('echo-material-detail-m-a')).toBeVisible())

    vi.mocked(ipc.echoListMaterials).mockResolvedValue(materials)
    fireEvent.click(screen.getByText('录一段完整的'))
    await screen.findByTestId('echo-materials-mic-hint')
  })

  it('输入框载入示例录音直接挂载到当前对话，不新建会话也不跳页', async () => {
    const fixture = { ...matA, id: 'm-fixture-new', title: '示例会议' }
    vi.mocked(ipc.echoUseFixture).mockResolvedValue(fixture)
    materials = [...materials, fixture]
    await renderEcho()
    fireEvent.click(screen.getByTestId('echo-plus-btn'))
    fireEvent.click(screen.getByTestId('echo-menu-fixture'))
    fireEvent.click(screen.getByTestId('echo-fixture-meeting'))
    await waitFor(() => expect(useEchoStore.getState().mountedMaterialId).toBe('m-fixture-new'))
    expect(screen.getByTestId('echo-mounted-line')).toHaveTextContent('示例会议')
    expect(ipc.echoCreateSession).not.toHaveBeenCalled()
    expect(useEchoStore.getState().tab).toBe('chat')
  })

  it('取消挂载真正从会话 materialIds 移除：切走再切回不复活、不再传给后端', async () => {
    setupMocks({ materials: [matA, matB] })
    await renderEcho()
    await useEchoStore.getState().selectSession('sess-a')
    await waitFor(() => expect(screen.getByTestId('echo-mounted-line')).toHaveTextContent('晚间访谈'))

    fireEvent.click(screen.getByTestId('echo-unmount-material'))
    expect(screen.queryByTestId('echo-mounted-line')).toBeNull()
    await waitFor(() => expect(ipc.echoSetSessionMaterials).toHaveBeenCalledWith({ sessionId: 'sess-a', materialIds: [] }))
    expect(sessions['sess-a'].materialIds).toEqual([])

    await useEchoStore.getState().selectSession('echo-main')
    await useEchoStore.getState().selectSession('sess-a')
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(screen.queryByTestId('echo-mounted-line')).toBeNull()

    fireEvent.change(screen.getByTestId('echo-composer-input'), { target: { value: '现在不挂任何素材' } })
    fireEvent.click(screen.getByTestId('echo-send-btn'))
    await waitFor(() => expect(ipc.echoSendTurn).toHaveBeenCalled())
    const sentArg = vi.mocked(ipc.echoSendTurn).mock.calls.at(-1)![0]
    expect(sentArg.materialIds).toEqual([])
  })

  it('连续挂载不同素材以最新挂载为准（替换而非累加），发送时同步精确 materialIds', async () => {
    setupMocks({ materials: [matA, matB] })
    await renderEcho()
    useEchoStore.getState().mountMaterial('m-a')
    await waitFor(() => expect(sessions['echo-main'].materialIds).toEqual(['m-a']))
    useEchoStore.getState().mountMaterial('m-b')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m-b')
    expect(useEchoStore.getState().session?.materialIds).toEqual(['m-b'])

    await useEchoStore.getState().sendMessage('只针对 B 提问')
    expect(vi.mocked(ipc.echoSendTurn).mock.calls.at(-1)![0]).toMatchObject({ sessionId: 'echo-main', materialIds: ['m-b'] })
  })

  it('空新会话里挂载素材后点「新建对话」，复用空会话也会同步清掉挂载', async () => {
    setupMocks({ materials: [matA] })
    await renderEcho()
    await useEchoStore.getState().startNewChat()
    const newId = useEchoStore.getState().session!.id
    useEchoStore.getState().mountMaterial('m-a')
    await waitFor(() => expect(sessions[newId].materialIds).toEqual(['m-a']))

    await useEchoStore.getState().startNewChat()
    expect(useEchoStore.getState().session?.id).toBe(newId)
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(useEchoStore.getState().session?.materialIds).toEqual([])
    await waitFor(() => expect(sessions[newId].materialIds).toEqual([]))
  })
})
