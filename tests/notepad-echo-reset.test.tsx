import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { NotepadItem } from '@shared/index'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getState: vi.fn(),
    patchState: vi.fn(),
    echoResetData: vi.fn(),
    echoListSessions: vi.fn(),
    echoGetSession: vi.fn(),
  },
}))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { NotepadPanel } from '@/components/NotepadPanel'

const item: NotepadItem = { id: 'np1', text: '测试需求', category: 'feature', createdAt: '2026-12-28T00:00:00Z' }
const mainSession = {
  id: 'echo-main', title: '和 Echo 聊聊', isMain: true, createdAt: '1', updatedAt: '1', history: [], turns: [], materialIds: [],
}

beforeEach(() => {
  vi.mocked(ipc.getState).mockReset().mockResolvedValue({ notepadItems: [item], notepadLog: [] } as never)
  vi.mocked(ipc.echoResetData).mockReset().mockResolvedValue({ ok: true, sessionsCleared: 3, materialsCleared: 2 })
  vi.mocked(ipc.echoListSessions).mockReset().mockResolvedValue([
    { id: 'echo-main', title: '和 Echo 聊聊', isMain: true, createdAt: '1', updatedAt: '1' },
  ] as never)
  vi.mocked(ipc.echoGetSession).mockReset().mockResolvedValue(mainSession as never)
  useStore.setState({ notepadItems: [item], notepadLog: [], coverNotepad: '', toast: null } as never)
  useEchoTeamStore.setState({ roomItems: [{ id: 'r1' } as never], privateThreads: { a: {} as never } })
  useEchoStore.setState({
    materials: [{ id: 'm1', title: '旧录音' } as never],
    mountedMaterialId: 'm1', mountedMaterialTitle: '旧录音',
  })
})

afterEach(cleanup)

describe('记事板内临时重置点亮灯火按钮', () => {
  it('二次确认后调用重置通道、清空前端缓存且不改动记事板待办；弹窗点击不收起记事板', async () => {
    const onClose = vi.fn()
    render(<NotepadPanel open onClose={onClose} />)
    fireEvent.click(screen.getByTestId('notepad-echo-reset'))
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.mouseDown(screen.getByTestId('confirm-dialog-panel'))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('notepad-panel')).toBeTruthy()

    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    await waitFor(() => expect(screen.getByTestId('notepad-echo-reset-status').textContent).toBe('已清零'))
    expect(ipc.echoResetData).toHaveBeenCalledTimes(1)
    expect(useEchoTeamStore.getState().roomItems).toEqual([])
    expect(useEchoTeamStore.getState().privateThreads).toEqual({})
    expect(useEchoStore.getState().materials).toEqual([])
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(useEchoStore.getState().session?.id).toBe('echo-main')
    expect(useStore.getState().notepadItems).toHaveLength(1)
  })

  it('取消确认不触发清零；接口报错显示失败状态', async () => {
    render(<NotepadPanel open onClose={vi.fn()} />)
    fireEvent.click(screen.getByTestId('notepad-echo-reset'))
    fireEvent.click(screen.getByTestId('confirm-dialog-cancel'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(ipc.echoResetData).not.toHaveBeenCalled()

    vi.mocked(ipc.echoResetData).mockRejectedValueOnce(new Error('目录被占用'))
    fireEvent.click(screen.getByTestId('notepad-echo-reset'))
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    await waitFor(() => expect(screen.getByTestId('notepad-echo-reset-status').textContent).toBe('目录被占用'))
  })
})
