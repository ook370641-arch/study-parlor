import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import type { EchoSession, RecordingMaterial } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined), getState: vi.fn().mockResolvedValue({}),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoDeleteMaterial: vi.fn(), echoGetTranscript: vi.fn().mockResolvedValue(null),
    echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(),
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSetSessionMaterials: vi.fn().mockResolvedValue({ materialIds: [] }),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn().mockResolvedValue({ followGlobalModel: true, disabledTools: [], disabledDomains: [], disabledSkills: [] }),
    echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), llmConfigListModels: vi.fn(), llmConfigSaveModels: vi.fn(),
    getConfig: vi.fn(), searchCheckConfig: vi.fn(), getPathForFile: vi.fn(),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
  },
}))

const mainAgent = { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }
const memberAgent = { id: 'agent-x', name: '资料专家', avatarId: 'yier', specialty: '专长', isMain: false, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '2', updatedAt: '2' }

const mkMat = (id: string, title: string): RecordingMaterial => ({
  id, title, fileName: `${id}.m4a`, format: 'm4a', sizeBytes: 100, durationSec: 60,
  sourceType: 'drop', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-26T00:00:00Z',
})
const m1 = mkMat('m1', '录音一')
const m2 = mkMat('m2', '录音二')
const m3 = mkMat('m3', '录音三')
const allMats = [m1, m2, m3]

const makeLegacySession = (materialIds: string[]): EchoSession => ({
  id: 'legacy-1', title: '旧会话', isMain: true, createdAt: '1', updatedAt: '1',
  history: [], turns: [], materialIds,
})

let toastSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  useEchoStore.getState().dispose()
  cleanup()
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  toastSpy = vi.spyOn(useStore.getState(), 'showToast').mockImplementation(() => {})
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent, memberAgent], roomItems: [], privateThreads: {}, runningByKey: {},
    activeTarget: 'room', draftsByTarget: { room: '聊聊这段录音', 'agent-x': '私聊问题' },
    mentionsByTarget: {}, quotedRefsByTarget: {}, error: null,
  } as never)
  useEchoStore.setState({
    initialized: false, tab: 'chat', session: null, sessionCache: {}, sessionsMeta: [], streaming: false,
    materials: allMats, mountedByTarget: {}, mountedMaterialId: null, mountedMaterialTitle: '',
    cards: [], todos: [], error: null,
  } as never)
  vi.mocked(ipc.echoListMaterials).mockResolvedValue(allMats)
  vi.mocked(ipc.echoListSessions).mockResolvedValue([])
  vi.mocked(ipc.echoTeamSend).mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  useEchoStore.getState().dispose()
  toastSpy.mockRestore()
})

describe('R-A Major 1：异步发送完成后只清理本次发送的挂载', () => {
  it('跨目标切换并在私聊挂载新素材：在途发送完成不清私聊 m2，回主群也不见已发 m1', async () => {
    let releaseSend!: (v: { ok: boolean }) => void
    vi.mocked(ipc.echoTeamSend).mockImplementationOnce(() => new Promise(r => { releaseSend = r }) as never)
    useEchoStore.getState().mountMaterial('m1')
    render(<EchoTeamRoomMain />)

    fireEvent.click(screen.getByTestId('echo-team-send'))
    expect(ipc.echoTeamSend).toHaveBeenCalledWith(expect.objectContaining({ target: 'room', materialId: 'm1' }))

    act(() => {
      useEchoTeamStore.getState().selectTarget('agent-x')
      useEchoStore.getState().mountMaterial('m2')
    })
    expect(useEchoStore.getState().mountedMaterialId).toBe('m2')

    await act(async () => { releaseSend({ ok: true }) })
    await waitFor(() => expect(useEchoStore.getState().mountedByTarget.room).toBeUndefined())

    expect(useEchoStore.getState().mountedByTarget['agent-x']).toBe('m2')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m2')
    act(() => { useEchoTeamStore.getState().selectTarget('room') })
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(useEchoStore.getState().mountedMaterialTitle).toBe('')
  })

  it('同目标在途期间换装 m3：旧 m1 发送完成不误清 m3', async () => {
    let releaseSend!: (v: { ok: boolean }) => void
    vi.mocked(ipc.echoTeamSend).mockImplementationOnce(() => new Promise(r => { releaseSend = r }) as never)
    useEchoStore.getState().mountMaterial('m1')
    render(<EchoTeamRoomMain />)

    fireEvent.click(screen.getByTestId('echo-team-send'))
    expect(ipc.echoTeamSend).toHaveBeenCalledWith(expect.objectContaining({ materialId: 'm1' }))

    act(() => { useEchoStore.getState().mountMaterial('m3') })
    await act(async () => { releaseSend({ ok: true }) })
    await waitFor(() => expect(useEchoStore.getState().mountedByTarget.room).toBe('m3'))
    expect(useEchoStore.getState().mountedMaterialId).toBe('m3')
    expect(useEchoStore.getState().mountedMaterialTitle).toBe('录音三')
  })

  it('organizeMaterial 在途发送期间切到私聊挂载：完成只清主群 m1 不动私聊', async () => {
    let releaseSend!: (v: { ok: boolean }) => void
    vi.mocked(ipc.echoTeamSend).mockImplementationOnce(() => new Promise(r => { releaseSend = r }) as never)
    const p = useEchoStore.getState().organizeMaterial('m1')
    await waitFor(() => expect(ipc.echoTeamSend).toHaveBeenCalledWith(expect.objectContaining({ target: 'room', materialId: 'm1' })))

    act(() => {
      useEchoTeamStore.getState().selectTarget('agent-x')
      useEchoStore.getState().mountMaterial('m2')
    })
    await act(async () => { releaseSend({ ok: true }); await p })

    expect(useEchoStore.getState().mountedByTarget.room).toBeUndefined()
    expect(useEchoStore.getState().mountedByTarget['agent-x']).toBe('m2')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m2')
  })
})

describe('R-A Major 2：dispose → init 重进 Echo 保持 map 挂载单一数据源', () => {
  it('旧会话 materialIds 为空时不覆盖已有 mountedByTarget，flat 字段与当前目标 map 一致', async () => {
    useEchoTeamStore.getState().selectTarget('agent-x')
    useEchoStore.getState().mountMaterial('m2')
    act(() => { useEchoTeamStore.getState().selectTarget('room') })
    useEchoStore.getState().mountMaterial('m1')
    act(() => { useEchoTeamStore.getState().selectTarget('agent-x') })

    vi.mocked(ipc.echoListMaterials).mockResolvedValue(allMats)
    vi.mocked(ipc.echoListSessions).mockResolvedValue([{ id: 'legacy-1', title: '旧会话', isMain: true, createdAt: '1', updatedAt: '1' }])
    vi.mocked(ipc.echoGetSession).mockResolvedValue(makeLegacySession([]))

    useEchoStore.getState().dispose()
    await useEchoStore.getState().init()

    expect(useEchoStore.getState().mountedByTarget).toMatchObject({ room: 'm1', 'agent-x': 'm2' })
    expect(useEchoStore.getState().mountedMaterialId).toBe('m2')
    expect(useEchoStore.getState().mountedMaterialTitle).toBe('录音二')

    act(() => { useEchoTeamStore.getState().selectTarget('room') })
    expect(useEchoStore.getState().mountedMaterialId).toBe('m1')
    expect(useEchoStore.getState().mountedMaterialTitle).toBe('录音一')
  })

  it('空 map 冷启动时旧会话 materialIds 仍作为初始种子同步进 map 与 flat', async () => {
    vi.mocked(ipc.echoListSessions).mockResolvedValue([{ id: 'legacy-1', title: '旧会话', isMain: true, createdAt: '1', updatedAt: '1' }])
    vi.mocked(ipc.echoGetSession).mockResolvedValue(makeLegacySession(['m1']))
    await useEchoStore.getState().init()
    expect(useEchoStore.getState().mountedByTarget.room).toBe('m1')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m1')
    expect(useEchoStore.getState().mountedMaterialTitle).toBe('录音一')
  })
})

describe('R-A Major 3：素材列表更新清理失效挂载并校验 mountMaterial', () => {
  it('echoOnMaterials 移除已挂载素材后清理对应 map 与当前 flat，切回主群不复活幽灵 chip', async () => {
    await useEchoStore.getState().init()
    const calls = vi.mocked(ipc.echoOnMaterials).mock.calls
    const cb = calls[calls.length - 1]?.[0] as ((list: RecordingMaterial[]) => void) | undefined
    expect(cb).toBeTruthy()

    useEchoStore.getState().mountMaterial('m1')
    act(() => { useEchoTeamStore.getState().selectTarget('agent-x') })
    useEchoStore.getState().mountMaterial('m2')

    act(() => { cb!([m2, m3]) })
    expect(useEchoStore.getState().mountedByTarget.room).toBeUndefined()
    expect(useEchoStore.getState().mountedByTarget['agent-x']).toBe('m2')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m2')

    act(() => { cb!([m3]) })
    expect(useEchoStore.getState().mountedByTarget['agent-x']).toBeUndefined()
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(useEchoStore.getState().mountedMaterialTitle).toBe('')

    act(() => { useEchoTeamStore.getState().selectTarget('room') })
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(useEchoStore.getState().mountedMaterialTitle).toBe('')
  })

  it('当前目标挂载的素材被删除时 flat 立即清空；mountMaterial 不存在的 id 不改状态', async () => {
    await useEchoStore.getState().init()
    const calls = vi.mocked(ipc.echoOnMaterials).mock.calls
    const cb = calls[calls.length - 1]?.[0] as ((list: RecordingMaterial[]) => void)

    useEchoStore.getState().mountMaterial('m1')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m1')
    act(() => { cb([m2, m3]) })
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(useEchoStore.getState().mountedMaterialTitle).toBe('')

    useEchoStore.getState().mountMaterial('nonexistent-id')
    expect(useEchoStore.getState().mountedByTarget.room).toBeUndefined()
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
  })
})

describe('R-A 契约：素材页挂载按钮 title 与 toast 指向当前挂载目标', () => {
  it('主群聊与成员私聊下 title、可见文案与 toast 均符合契约', () => {
    render(<EchoMaterialsPanel />)
    const roomBtn = screen.getByTestId('echo-material-mount-m1')
    expect(roomBtn).toHaveTextContent(/^挂载$/)
    expect(roomBtn).toHaveAttribute('title', '挂载到：主群聊')

    fireEvent.click(roomBtn)
    expect(roomBtn).toHaveTextContent('已挂载 · 取消')
    expect(roomBtn).toHaveAttribute('title', '已挂载到：主群聊，点击取消挂载')
    expect(toastSpy).toHaveBeenCalledWith('已挂载到「主群聊」输入框，可去对话发送')

    act(() => { useEchoTeamStore.getState().selectTarget('agent-x') })
    const memberBtn = screen.getByTestId('echo-material-mount-m2')
    expect(memberBtn).toHaveTextContent(/^挂载$/)
    expect(memberBtn).toHaveAttribute('title', '挂载到：资料专家')

    fireEvent.click(memberBtn)
    expect(memberBtn).toHaveTextContent('已挂载 · 取消')
    expect(memberBtn).toHaveAttribute('title', '已挂载到：资料专家，点击取消挂载')
    expect(toastSpy).toHaveBeenCalledWith('已挂载到「资料专家」输入框，可去对话发送')
  })
})
