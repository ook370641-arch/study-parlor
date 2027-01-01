import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { NotepadItem } from '@shared/index'
import type { EchoAgentProfile } from '@shared/echo'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹',
  isMain: true, harness: 'codex', model: null, reasoningEffort: null, soul: 'default soul',
  skillNames: [], permissionPreset: 'workspace', includeGlobalProfile: true, createdAt: '1', updatedAt: '1',
}

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getState: vi.fn(),
    patchState: vi.fn(),
    echoResetData: vi.fn(),
    echoListSessions: vi.fn(),
    echoGetSession: vi.fn(),
    echoTeamSnapshot: vi.fn(),
    echoListMaterials: vi.fn(),
    echoOnTeamEvent: vi.fn(),
    echoOnStream: vi.fn(() => () => {}),
    echoOnMaterials: vi.fn(() => () => {}),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/tmp/echo' }),
    echoSkillsList: vi.fn().mockResolvedValue([]),
    echoToolsList: vi.fn().mockResolvedValue([]),
    echoSettingsGet: vi.fn().mockResolvedValue({}),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }),
    echoListCards: vi.fn().mockResolvedValue([]),
    echoListTodos: vi.fn().mockResolvedValue([]),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }),
  },
}))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { NotepadPanel } from '@/components/NotepadPanel'
import { resetEchoClientStores } from '@/lib/echo-reset-client'

const memoryStore = new Map<string, string>()
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    get length() { return memoryStore.size },
    key: (index: number) => Array.from(memoryStore.keys())[index] ?? null,
    getItem: (key: string) => memoryStore.get(key) ?? null,
    setItem: (key: string, value: string) => { memoryStore.set(key, String(value)) },
    removeItem: (key: string) => { memoryStore.delete(key) },
    clear: () => { memoryStore.clear() },
  },
})

const item: NotepadItem = { id: 'np1', text: '测试需求', category: 'feature', createdAt: '2026-12-28T00:00:00Z' }
const mainSession = {
  id: 'echo-main', title: '和 Echo 聊聊', isMain: true, createdAt: '1', updatedAt: '1', history: [], turns: [], materialIds: [],
}
const snapshot = () => ({
  agents: [mainAgent], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
})

beforeEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  useStore.setState({ notepadItems: [item], notepadLog: [], coverNotepad: '', toast: null, currentPage: 'cover' } as never)
  useEchoTeamStore.getState().dispose()
  useEchoStore.getState().dispose()
  vi.mocked(ipc.getState).mockReset().mockResolvedValue({ notepadItems: [item], notepadLog: [] } as never)
  vi.mocked(ipc.echoResetData).mockReset().mockResolvedValue({ ok: true, sessionsCleared: 3, materialsCleared: 2 })
  vi.mocked(ipc.echoListSessions).mockReset().mockResolvedValue([mainSession] as never)
  vi.mocked(ipc.echoGetSession).mockReset().mockResolvedValue(mainSession as never)
  vi.mocked(ipc.echoTeamSnapshot).mockReset().mockResolvedValue(snapshot() as never)
  vi.mocked(ipc.echoListMaterials).mockReset().mockResolvedValue([])
  vi.mocked(ipc.echoOnTeamEvent).mockReset().mockReturnValue(() => {})
  useStore.setState({ notepadItems: [item], notepadLog: [] } as never)
  useEchoTeamStore.setState({
    roomItems: [{ id: 'r1' } as never], privateThreads: { a: {} as never },
    agents: [{ ...mainAgent, soul: '旧人设' }, { id: 'child-1', name: '子成员' } as never],
    initialized: false, activeTarget: 'child-1',
  })
  useEchoStore.setState({
    materials: [{ id: 'm1', title: '旧录音' } as never],
    mountedMaterialId: 'm1', mountedMaterialTitle: '旧录音',
    tab: 'materials', configSubTab: 'team', composerDraft: 'draft',
  })
})

afterEach(cleanup)

describe('记事板内重置点亮灯火按钮', () => {
  it('确认弹窗说明新边界；确认后调用重置、清前端缓存并跳回 Echo 对话页进入 pending 开灯状态', async () => {
    const gotoSpy = vi.spyOn(useStore.getState(), 'goto')
    localStorage.setItem('studyparlor.echo.onboarding.v1', '1')
    const onClose = vi.fn()
    render(<NotepadPanel open onClose={onClose} />)
    fireEvent.click(screen.getByTestId('notepad-echo-reset'))
    expect(screen.getByRole('dialog').textContent).toContain('重置点亮灯火，回到首次进入？')
    expect(screen.getByRole('dialog').textContent).toContain('全部子 Agent')
    expect(screen.getByRole('dialog').textContent).toContain('主助理记忆')
    expect(screen.getByRole('dialog').textContent).toContain('会保留')
    expect(screen.getByText('全部清空并重置')).toBeTruthy()
    fireEvent.mouseDown(screen.getByTestId('confirm-dialog-panel'))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('notepad-panel')).toBeTruthy()

    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    await waitFor(() => expect(screen.getByTestId('notepad-echo-reset-status').textContent).toBe('已清零'))
    expect(ipc.echoResetData).toHaveBeenCalledTimes(1)
    expect(useEchoTeamStore.getState().roomItems).toEqual([])
    expect(useEchoTeamStore.getState().privateThreads).toEqual({})
    expect(useEchoTeamStore.getState().agents.map(a => a.id)).toEqual(['main-assistant'])
    expect(useEchoTeamStore.getState().activeTarget).toBe('room')
    expect(useEchoStore.getState().materials).toEqual([])
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoStore.getState().configSubTab).toBe('context')
    expect(useEchoStore.getState().composerDraft).toBeNull()
    expect(useEchoStore.getState().session?.id).toBe('echo-main')
    // 旧 localStorage 键不再被读取或清理，身份由后端 onboarding.json 的 pending 状态决定
    expect(localStorage.getItem('studyparlor.echo.onboarding.v1')).toBe('1')
    expect(useEchoStore.getState().onboardingStatus).toBe('pending')
    expect(gotoSpy).toHaveBeenCalledWith('echo')
    expect(useStore.getState().notepadItems).toHaveLength(1)
  })

  it('取消确认不触发清零；接口报错显示失败状态且不跳转', async () => {
    render(<NotepadPanel open onClose={vi.fn()} />)
    fireEvent.click(screen.getByTestId('notepad-echo-reset'))
    fireEvent.click(screen.getByTestId('confirm-dialog-cancel'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(ipc.echoResetData).not.toHaveBeenCalled()

    vi.mocked(ipc.echoResetData).mockRejectedValueOnce(new Error('目录被占用'))
    fireEvent.click(screen.getByTestId('notepad-echo-reset'))
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    await waitFor(() => expect(screen.getByTestId('notepad-echo-reset-status').textContent).toBe('目录被占用'))
    expect(useStore.getState().currentPage).toBe('cover')
  })

  it('重试解析留转写按钮：弹窗说明清理解析保留转写，确认后调 echoResetData(analysis-only) 且保留已完成 onboarding 状态', async () => {
    localStorage.setItem('studyparlor.echo.onboarding.v1', '1')
    const gotoSpy = vi.spyOn(useStore.getState(), 'goto')
    const keptMat = { id: 'm-kept', title: '2026年12月23日 12点08分', status: 'ready', summary: '' }
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([keptMat] as never)
    render(<NotepadPanel open onClose={vi.fn()} />)

    const btn = screen.getByTestId('notepad-echo-reset-analysis')
    expect(btn.textContent).toContain('重试解析留转写')
    fireEvent.click(btn)

    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('清空解析结果，保留转写重试？')
    expect(dialog.textContent).toContain('会清空')
    expect(dialog.textContent).toContain('事件卡')
    expect(dialog.textContent).toContain('Codex 会话记录')
    expect(dialog.textContent).toContain('会保留')
    expect(dialog.textContent).toContain('逐字稿')
    expect(dialog.textContent).toContain('transcript.json')
    expect(dialog.textContent).toContain('不会重新调用语音转写')
    expect(screen.getByTestId('confirm-dialog-confirm').textContent).toBe('清空解析重试')

    useEchoStore.setState({ onboardingStatus: 'completed' })
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    await waitFor(() => expect(screen.getByTestId('notepad-echo-reset-status').textContent).toBe('已清空解析，保留转写'))
    expect(ipc.echoResetData).toHaveBeenCalledWith('analysis-only')
    expect(useEchoStore.getState().onboardingStatus).toBe('completed')
    expect(localStorage.getItem('studyparlor.echo.onboarding.v1')).toBe('1')
    expect(useEchoStore.getState().materials.map(m => m.id)).toContain('m-kept')
    expect(useEchoTeamStore.getState().roomItems).toEqual([])
    expect(useEchoStore.getState().cards).toEqual([])
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(gotoSpy).toHaveBeenCalledWith('echo')
    expect(useStore.getState().notepadItems).toHaveLength(1)
  })

  it('重试解析留转写取消确认不调用重置接口', async () => {
    render(<NotepadPanel open onClose={vi.fn()} />)
    fireEvent.click(screen.getByTestId('notepad-echo-reset-analysis'))
    fireEvent.click(screen.getByTestId('confirm-dialog-cancel'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(ipc.echoResetData).not.toHaveBeenCalled()
  })
})

describe('resetEchoClientStores 重新拉取与订阅安全', () => {
  it('不重复订阅 echoOnTeamEvent，且重置前发出的旧 snapshot 晚到不会覆盖新状态', async () => {
    useEchoTeamStore.setState({ initialized: false })
    await useEchoTeamStore.getState().init()
    expect(ipc.echoOnTeamEvent).toHaveBeenCalledTimes(1)

    let resolveStale!: (v: unknown) => void
    const stalePromise = new Promise(resolve => { resolveStale = resolve })
    vi.mocked(ipc.echoTeamSnapshot).mockImplementationOnce(() => stalePromise as never)
    const oldRefresh = useEchoTeamStore.getState().refreshSnapshot()
    await resetEchoClientStores()
    expect(useEchoTeamStore.getState().agents.map(a => a.id)).toEqual(['main-assistant'])

    resolveStale({ ...snapshot(), agents: [{ ...mainAgent, name: '旧快照主助理' }, { id: 'old-child', name: '旧子成员' }] })
    await oldRefresh
    expect(useEchoTeamStore.getState().agents.map(a => a.id)).toEqual(['main-assistant'])
    expect(useEchoTeamStore.getState().initialized).toBe(true)
    expect(ipc.echoOnTeamEvent).toHaveBeenCalledTimes(1)
  })
})
