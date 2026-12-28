import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { ipc } from '@/lib/ipc'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined), getState: vi.fn().mockResolvedValue({}),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn().mockResolvedValue({ ok: true }),
    echoTeamApprovalRespond: vi.fn().mockResolvedValue({ ok: true }), echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {} }),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoMountMaterial: vi.fn(), echoPickAndIngestAudio: vi.fn().mockResolvedValue({ materialIds: [] }),
    echoListMaterials: vi.fn().mockResolvedValue([]), echoLocalSearch: vi.fn().mockResolvedValue({ indexedFiles: 0, items: [] }),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoLocalAsrStatus: vi.fn().mockResolvedValue({ ready: true }),
    echoAsrSettingsGet: vi.fn(), echoSettingsGet: vi.fn(), echoLlmOptions: vi.fn(), echoWorkspaceInfo: vi.fn(),
  },
}))

const mainAgent: any = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex',
  model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1',
}
const shortAgent: any = {
  id: 'agent-short', name: '资料', avatarId: 'yier', specialty: '短名', isMain: false, harness: 'codex',
  model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1',
}
const libAgent: any = { ...shortAgent, id: 'agent-lib', name: '资料专家', specialty: '长名' }

beforeEach(() => {
  cleanup()
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
  useEchoStore.setState({ tab: 'chat', materials: [], skills: [], mountedByTarget: {}, mountedMaterialId: null, mountedMaterialTitle: '' } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent, shortAgent, libAgent], activeTarget: 'room', roomItems: [],
    privateThreads: {}, runningByKey: {}, draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
    sidePanelOpen: false, sideTabsByTarget: {}, editorOpen: null, lastAgentError: null, error: null,
  } as never)
})
afterEach(() => cleanup())

describe('Reviewer R7 reproductions', () => {
  it('A1: removing chip 资料 must NOT truncate @资料专家', () => {
    useEchoTeamStore.setState({
      mentionsByTarget: { room: ['agent-short', 'agent-lib'] },
      draftsByTarget: { room: '@资料专家 请核对' },
    } as never)
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByRole('button', { name: '移除 @资料' }))
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('@资料专家 请核对')
  })

  it('A1: removing chip Ann must NOT truncate @Anna', () => {
    const ann: any = { ...shortAgent, id: 'ann', name: 'Ann' }
    const anna: any = { ...shortAgent, id: 'anna', name: 'Anna' }
    useEchoTeamStore.setState({
      agents: [mainAgent, ann, anna], mentionsByTarget: { room: ['ann', 'anna'] },
      draftsByTarget: { room: '@Anna 先看一下，另外找 @Ann' },
    } as never)
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByRole('button', { name: '移除 @Ann' }))
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('@Anna 先看一下，另外找 ')
  })

  it('A3: non-main close confirm restores name focus even when inert focus is rejected', async () => {
    const origFocus = HTMLElement.prototype.focus
    const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, opts?: FocusOptions) {
      if ((this as any).inert || this.closest('[inert]')) return
      return origFocus.call(this, opts)
    })
    try {
      render(<AgentEditorModal />)
      act(() => { useEchoTeamStore.getState().openEditor(libAgent) })
      const nameInput = await screen.findByTestId('echo-agent-name-input') as HTMLInputElement
      fireEvent.change(nameInput, { target: { value: '新名字' } })
      fireEvent.keyDown(window, { key: 'Escape' })
      const cont = await screen.findByTestId('echo-agent-discard-continue') as HTMLButtonElement
      await waitFor(() => expect(document.activeElement).toBe(cont))
      cont.focus()
      fireEvent.click(cont)
      await waitFor(() => expect(document.activeElement).toBe(nameInput))
      fireEvent.change(nameInput, { target: { value: '再次修改' } })
      fireEvent.keyDown(window, { key: 'Escape' })
      await screen.findByTestId('echo-agent-discard-continue')
      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => expect(document.activeElement).toBe(nameInput))
    } finally { spy.mockRestore() }
  })

  it('A3: main agent (disabled name input) close confirm must not strand focus on BODY', async () => {
    render(<AgentEditorModal />)
    act(() => { useEchoTeamStore.getState().openEditor(mainAgent) })
    const specialty = await screen.findByTestId('echo-agent-specialty-input') as HTMLInputElement
    fireEvent.change(specialty, { target: { value: '新专长' } })
    fireEvent.keyDown(window, { key: 'Escape' })
    const cont = await screen.findByTestId('echo-agent-discard-continue') as HTMLButtonElement
    await waitFor(() => expect(document.activeElement).toBe(cont))
    cont.focus()
    fireEvent.click(cont)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    console.log('MAIN_AGENT_ACTIVE_AFTER_CONTINUE', document.activeElement?.tagName, (document.activeElement as HTMLElement)?.getAttribute('data-testid'))
    expect(document.activeElement).not.toBe(document.body)
    expect(screen.getByTestId('echo-agent-editor-modal').contains(document.activeElement)).toBe(true)

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    // fireEvent on element bubbles to window; dirty still true -> confirm reopens
    const cont2 = await screen.findByTestId('echo-agent-discard-continue') as HTMLButtonElement
    await waitFor(() => expect(document.activeElement).toBe(cont2))
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(document.activeElement).not.toBe(document.body)
  })

  it('A7: inactive tab close button has pointer-events active and overlaps title content area', () => {
    useEchoTeamStore.setState({
      sidePanelOpen: true,
      sideTabsByTarget: { room: { tabs: [
        { key: 'home', kind: 'home', title: '概览', pinned: true },
        { key: 'w-a', kind: 'work', title: '标签甲' },
        { key: 'w-b', kind: 'work', title: '标签乙' },
      ], activeKey: 'w-a' } },
    } as never)
    render(<EchoSidePanel />)
    const closeB = screen.getByRole('button', { name: '关闭标签 标签乙' })
    const titleB = screen.getByTestId('echo-side-tab-w-b')
    console.log('INACTIVE_TITLE_CLASSES', titleB.className)
    console.log('INACTIVE_CLOSE_CLASSES', closeB.className)
    expect(closeB.className).toContain('pointer-events-none')
  })

  it('mop-up: removing the only mention chip clears trailing whitespace completely', () => {
    useEchoTeamStore.setState({
      mentionsByTarget: { room: ['agent-lib'] },
      draftsByTarget: { room: '@资料专家 ' },
    } as never)
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByRole('button', { name: '移除 @资料专家' }))
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('')
  })

  it('mop-up: removing leading mention chip strips leftover separator space before following text', () => {
    useEchoTeamStore.setState({
      mentionsByTarget: { room: ['agent-lib'] },
      draftsByTarget: { room: '@资料专家 请核对' },
    } as never)
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByRole('button', { name: '移除 @资料专家' }))
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('请核对')
  })

  it('mop-up: pinned home keeps compact padding and composer has no orange focus ring', () => {
    useEchoTeamStore.setState({
      sideTabsByTarget: {
        room: {
          tabs: [
            { key: 'home', kind: 'home', title: '概览', pinned: true },
            { key: 'w-a', kind: 'work', title: '标签甲' },
          ],
          activeKey: 'home',
        },
      },
    } as never)
    render(<div><EchoSidePanel /><EchoTeamRoomMain /></div>)
    const homeBtn = screen.getByTestId('echo-side-tab-home')
    expect(homeBtn.className).toContain('pr-2')
    expect(homeBtn.className).not.toContain('pr-6')
    const cls = screen.getByTestId('echo-team-composer-input').className
    expect(cls).not.toContain('focus-visible:ring-2')
    expect(cls).not.toContain('ring-[#c96445]')
  })

  it('mop-up: academic delete agent button uses high contrast light coral', () => {
    render(<AgentEditorModal />)
    act(() => { useEchoTeamStore.getState().openEditor(libAgent) })
    expect(screen.getByTestId('echo-agent-delete').className).toContain('text-[#ff9d8a]')
  })
})

