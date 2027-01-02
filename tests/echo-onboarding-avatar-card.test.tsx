import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { EchoOnboardingSnapshot } from '@shared/echo'
import {
  resolveBuiltinAvatarId,
  resolveOnboardingAvatarCardMode,
} from '@/lib/echo-onboarding-avatar-card'
import { OnboardingAvatarCard } from '@/components/echo/OnboardingAvatarCard'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { buildOnboardingTurnContext } from '@electron/lib/echo/team/team-instructions'
import { UPDATE_ONBOARDING_TOOL } from '@/lib/echo-tool-catalog'
import { applyOnboardingUpdate } from '@electron/lib/echo/onboarding'

function makeSnap(over: Partial<EchoOnboardingSnapshot['state']> = {}, snapOver: Partial<EchoOnboardingSnapshot> = {}): EchoOnboardingSnapshot {
  return {
    state: {
      version: 1, status: 'pending',
      userConfirmed: true, assistantConfirmed: true, avatarConfirmed: false,
      ownerAliasesConfirmed: false, peopleOffered: false, startedAt: '1',
      ...over,
    },
    userName: '阿哲',
    assistantName: '史蒂文斯',
    avatarId: 'dengdeng',
    ...snapOver,
  }
}

const echoConfirmOnboardingAvatar = vi.fn()
let mockSend: ReturnType<typeof vi.fn>

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  localStorage.clear()
  echoConfirmOnboardingAvatar.mockReset()
  ;(window as unknown as { api: Record<string, unknown> }).api = {
    echoConfirmOnboardingAvatar,
  }
  useStore.setState({ briefingTheme: 'newspaper' } as never)
  useEchoStore.setState({ onboardingSnapshot: makeSnap(), onboardingStatus: 'pending' })
  mockSend = vi.fn(async () => true)
  useEchoTeamStore.setState({ activeTarget: 'room', send: mockSend, runningByKey: {} } as never)
})

afterEach(() => { cleanup() })

describe('onboarding 头像卡可见性派生', () => {
  it('前序名字未齐不出现；到达头像步为 active；头像确认后为 confirmed；completed 后隐藏活卡', () => {
    expect(resolveOnboardingAvatarCardMode(null)).toBe('hidden')
    expect(resolveOnboardingAvatarCardMode(makeSnap({ userConfirmed: false, assistantConfirmed: false }))).toBe('hidden')
    expect(resolveOnboardingAvatarCardMode(makeSnap({ userConfirmed: true, assistantConfirmed: false }))).toBe('hidden')
    expect(resolveOnboardingAvatarCardMode(makeSnap({ assistantConfirmed: true }))).toBe('active')
    expect(resolveOnboardingAvatarCardMode(makeSnap({ avatarConfirmed: true }))).toBe('confirmed')
    expect(resolveOnboardingAvatarCardMode(makeSnap({ avatarConfirmed: true, ownerAliasesConfirmed: true, peopleOffered: true, status: 'completed' }))).toBe('hidden')
  })

  it('当前头像非内置 8 款时兜底默认灯灯', () => {
    expect(resolveBuiltinAvatarId('bubu')).toBe('bubu')
    expect(resolveBuiltinAvatarId('custom-unknown')).toBe('dengdeng')
    expect(resolveBuiltinAvatarId(undefined)).toBe('dengdeng')
  })
})

describe('OnboardingAvatarCard 独立可视大卡', () => {
  it('渲染 8 款内置玩偶与实时大图预览，无任何本地上传入口或 file input', () => {
    const { container } = render(<OnboardingAvatarCard />)
    expect(screen.getByTestId('echo-onboarding-avatar-card')).toBeTruthy()
    expect(screen.getByText('开灯设置 · 头像')).toBeTruthy()
    expect(screen.getByText('给 史蒂文斯 挑一张头像')).toBeTruthy()
    for (const name of ['一二', '布布', '麻薯', '团子', '嘟嘟', '灯灯', '奶油团', '奶黄']) {
      expect(screen.getByTestId(`onboarding-avatar-tile-${name}`)).toBeTruthy()
    }
    expect(screen.queryByText(/上传/)).toBeNull()
    expect(screen.queryByRole('button', { name: /上传/ })).toBeNull()
    expect(container.querySelector('input[type="file"]')).toBeNull()
    expect(container.querySelector('input')).toBeNull()
    // 默认选中灯灯
    expect(screen.getByTestId('onboarding-avatar-tile-灯灯').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('onboarding-avatar-preview-label').textContent).toBe('灯灯烛火精灵玩偶')
    expect(screen.getByTestId('onboarding-avatar-preview-name').textContent).toBe('史蒂文斯')
    const bigImg = screen.getByTestId('onboarding-avatar-preview-image').querySelector('img') as HTMLImageElement
    expect(bigImg.getAttribute('data-avatar-id')).toBe('dengdeng')
  })

  it('点左侧瓷砖即时切换右侧大图与选中框，预览不提前落盘/发送', () => {
    render(<OnboardingAvatarCard />)
    fireEvent.click(screen.getByTestId('onboarding-avatar-tile-布布'))
    expect(screen.getByTestId('onboarding-avatar-tile-布布').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('onboarding-avatar-tile-灯灯').getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByTestId('onboarding-avatar-preview-label').textContent).toBe('布布小熊玩偶')
    expect(screen.getByTestId('onboarding-avatar-preview-image').querySelector('img')?.getAttribute('data-avatar-id')).toBe('bubu')
    expect(echoConfirmOnboardingAvatar).not.toHaveBeenCalled()
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('点「就用这张」真实落盘头像里程碑、通知 Codex、防连点并收口为已确认小卡', async () => {
    let resolveIpc!: (v: unknown) => void
    echoConfirmOnboardingAvatar.mockImplementation(() => new Promise(r => { resolveIpc = r }))
    render(<OnboardingAvatarCard />)
    fireEvent.click(screen.getByTestId('onboarding-avatar-tile-布布'))
    const btn = screen.getByTestId('onboarding-avatar-confirm-btn') as HTMLButtonElement
    fireEvent.click(btn)
    fireEvent.click(btn)
    expect(echoConfirmOnboardingAvatar).toHaveBeenCalledTimes(1)
    expect(echoConfirmOnboardingAvatar).toHaveBeenCalledWith('bubu')
    expect((screen.getByTestId('onboarding-avatar-confirm-btn') as HTMLButtonElement).disabled).toBe(true)

    const nextSnap = makeSnap({ avatarConfirmed: true }, { avatarId: 'bubu' })
    await act(async () => {
      resolveIpc({ ok: true, snapshot: nextSnap })
      await Promise.resolve()
    })
    expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({ textOverride: expect.stringContaining('布布小熊玩偶') }))
    await waitFor(() => expect(screen.getByTestId('echo-onboarding-avatar-confirmed')).toBeTruthy())
    expect(screen.queryByTestId('echo-onboarding-avatar-card')).toBeNull()
    expect(screen.getByTestId('echo-onboarding-avatar-confirmed').textContent).toContain('布布小熊玩偶')
    expect(screen.queryByRole('button')).toBeNull()
    expect(useEchoStore.getState().onboardingSnapshot?.state.avatarConfirmed).toBe(true)
  })

  it('用户打字确认（外部 snapshot 变化）同步收口且显示真实确认玩偶', () => {
    render(<OnboardingAvatarCard />)
    fireEvent.click(screen.getByTestId('onboarding-avatar-tile-嘟嘟'))
    expect(screen.getByTestId('echo-onboarding-avatar-card')).toBeTruthy()
    act(() => {
      useEchoStore.getState().applyOnboardingSnapshot(makeSnap({ avatarConfirmed: true }, { avatarId: 'mochi' }))
    })
    expect(screen.queryByTestId('echo-onboarding-avatar-card')).toBeNull()
    expect(screen.getByTestId('echo-onboarding-avatar-confirmed').textContent).toContain('麻薯小兔玩偶')
  })

  it('头像写入成功但 Codex send 返回 false（如正在回复）时保持已确认收口、不回滚', async () => {
    mockSend.mockResolvedValueOnce(false)
    echoConfirmOnboardingAvatar.mockResolvedValueOnce({
      ok: true, snapshot: makeSnap({ avatarConfirmed: true }, { avatarId: 'nailong' }),
    })
    render(<OnboardingAvatarCard />)
    fireEvent.click(screen.getByTestId('onboarding-avatar-tile-奶黄'))
    fireEvent.click(screen.getByTestId('onboarding-avatar-confirm-btn'))
    await waitFor(() => expect(screen.getByTestId('echo-onboarding-avatar-confirmed')).toBeTruthy())
    expect(screen.getByTestId('echo-onboarding-avatar-confirmed').textContent).toContain('奶黄小龙玩偶')
    expect(screen.queryByTestId('echo-onboarding-avatar-card')).toBeNull()
  })

  it('applyOnboardingUpdate 选内置玩偶会清掉旧自定义 avatarPath 并置 avatarConfirmed（打字路径同效）', () => {
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-av-clear-'))
    try {
      fs.writeFileSync(path.join(lib, 'old.png'), Buffer.from('fake-png'))
      applyOnboardingUpdate(lib, { avatarPath: path.join(lib, 'old.png') }, {
        convertAvatar: (_s, d) => { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, Buffer.from('webp')) },
      })
      const r = applyOnboardingUpdate(lib, { avatarId: 'bubu' })
      expect(r.ok).toBe(true)
      expect(r.state.avatarConfirmed).toBe(true)
      expect(r.avatarPath).toBeUndefined()
      expect(r.avatarId).toBe('bubu')
    } finally {
      fs.rmSync(lib, { recursive: true, force: true })
    }
  })

  it('IPC 失败或抛错时恢复可点并给出轻量错误提示', async () => {
    echoConfirmOnboardingAvatar.mockResolvedValueOnce({ ok: false, error: '磁盘写入失败' })
    render(<OnboardingAvatarCard />)
    fireEvent.click(screen.getByTestId('onboarding-avatar-confirm-btn'))
    await waitFor(() => expect(screen.getByTestId('onboarding-avatar-error').textContent).toContain('磁盘写入失败'))
    expect((screen.getByTestId('onboarding-avatar-confirm-btn') as HTMLButtonElement).disabled).toBe(false)
    expect(mockSend).not.toHaveBeenCalled()

    echoConfirmOnboardingAvatar.mockRejectedValueOnce(new Error('IPC 断开'))
    fireEvent.click(screen.getByTestId('onboarding-avatar-confirm-btn'))
    await waitFor(() => expect(screen.getByTestId('onboarding-avatar-error').textContent).toContain('IPC 断开'))
    expect((screen.getByTestId('onboarding-avatar-confirm-btn') as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('onboarding 提示词与工具 schema 收敛', () => {
  it('onboarding_state 引导简短挑玩偶、不流水账列名、不提供本地上传', () => {
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-av-prompt-'))
    try {
      applyOnboardingUpdate(lib, { userName: '阿哲', assistantName: '史蒂文斯' })
      const ctx = buildOnboardingTurnContext(lib, { isMain: true })
      expect(ctx).toContain('<onboarding_state>')
      expect(ctx).toContain('就用这张')
      expect(ctx).not.toContain('本地图片传 `avatarPath`')
      expect(ctx).not.toContain('前端「上传头像图片」入口')
      expect(ctx).not.toMatch(/头像未确认时请老板挑：/)
      expect(ctx).toMatch(/不要[^\n]*流水账/)
      expect(ctx).toContain('本地上传')
      expect(ctx).toMatch(/礼貌说明/)
    } finally {
      fs.rmSync(lib, { recursive: true, force: true })
    }
  })

  it('update_onboarding schema 保留参数兼容但说明开灯只用内置玩偶', () => {
    const props = UPDATE_ONBOARDING_TOOL.inputSchema.properties as Record<string, { description?: string }>
    expect(Object.keys(props).sort()).toEqual(
      ['assistantName', 'avatarConfirmed', 'avatarId', 'avatarPath', 'complete', 'ownerAliases', 'peopleOffered', 'userName'].sort(),
    )
    expect(UPDATE_ONBOARDING_TOOL.description).not.toContain('avatarPath 传本地图片路径（')
    expect(props.avatarId.description).toContain('内置')
    expect(props.avatarPath.description).toContain('开灯')
    expect(props.avatarPath.description).toMatch(/不提供本地上传|勿引导/)
  })
})
