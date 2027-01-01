import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { EchoTeamRoomMain } from '../src/components/echo/team/EchoTeamRoomMain'
import { useEchoTeamStore } from '../src/store/echo-team'
import { useEchoStore } from '../src/store/echo'
import { useStore } from '../src/store'

describe('EchoTeamRoomMain 输入框胶囊内部引用布局契约', () => {
  beforeEach(() => {
    useStore.setState({ briefingTheme: 'academic' } as any)
    useEchoStore.setState({ tab: 'chat', materials: [], cards: [] } as any)
    useEchoTeamStore.setState({
      activeTarget: 'room', initialized: true, agents: [], roomItems: [], privateThreads: {},
      runningByKey: {}, draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: { room: ['方迪把五种卡片方案收敛成了两套主方案'] },
      sidePanelOpen: false, codexStatusCache: { at: Date.now(), value: { installed: true, authPresent: true } },
    } as any)
    ;(window as any).api = { echoTeamCodexStatus: vi.fn(async () => ({ installed: true, authPresent: true })) }
  })
  afterEach(() => {
    cleanup()
    delete (window as any).api
  })

  it('引用胶囊位于 echo-team-composer-capsule 内部且排在无边框输入框上方，placeholder 与输入框 class 保持原样', () => {
    render(<EchoTeamRoomMain />)
    const capsule = screen.getByTestId('echo-team-composer-capsule')
    const chip = screen.getByTestId('echo-quoted-ref-chip-0')
    const textarea = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement

    expect(capsule.contains(chip)).toBe(true)
    expect(capsule.contains(textarea)).toBe(true)
    expect(capsule.className).toContain('flex-col')
    expect(capsule.className).toContain('rounded-[24px]')
    expect(textarea.className).toContain('bg-transparent')
    expect(textarea.className).toContain('border-none')
    expect(textarea.getAttribute('placeholder')).toBe('发消息给团队，@ 点名成员…')
    // DOM 顺序：引用 chip 在 textarea 之前（同卡片内上方）
    expect(chip.compareDocumentPosition(textarea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 内层输入行 flex 容器
    expect(textarea.parentElement?.className).toBe('flex items-end gap-2')
  })
})
