import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import type { RecordingMaterial, TeamRoomItem } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamCodexStatus: vi.fn(async () => ({ installed: true, codexHome: '/tmp', authPresent: true })),
    echoTeamModels: vi.fn(async () => ({ models: [] })),
    echoTeamApproveAgentProposal: vi.fn(),
    echoTeamRejectAgentProposal: vi.fn(),
  },
}))

import { resolveCompanionStage } from '@/lib/echo-companion-stage'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'

const mainAgent = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹群聊', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:00Z', updatedAt: '2026-12-24T00:00:00Z',
} as never

const mat = (over: Partial<RecordingMaterial>): RecordingMaterial => ({
  id: 'm-listen', title: '傍晚语音备忘录', fileName: 'a.m4a', format: 'm4a', sizeBytes: 100, durationSec: 60,
  sourceType: 'pick', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-30T00:00:00Z',
  ...over,
})

const evItem = (over: Partial<TeamRoomItem>): TeamRoomItem => ({
  id: 'ev-room-1', seq: 1, createdAt: Date.now(), kind: 'event', authorId: 'echo-event', authorName: '录音事件',
  text: '录音转写就绪', eventStatus: 'running',
  event: { eventId: 'recording:m-listen', type: 'recording.ready', title: '录音转写就绪：《傍晚语音备忘录》', summary: '正在解析', occurredAt: '2026-12-30T00:00:00Z', materialId: 'm-listen' },
  ...over,
})

describe('「正在聆听你」陪伴阶段纯函数与组件联动', () => {
  it('resolveCompanionStage 优先级：非激活态映射 working/thinking，运行态玩偶状态保留，平时回落 baseLabel', () => {
    expect(resolveCompanionStage({ baseLabel: '在呢', baseState: 'idle', hasActiveIngest: false, hasActiveRecordingEvent: false }))
      .toEqual({ label: '在呢', dollState: 'idle', listening: false })

    expect(resolveCompanionStage({ baseLabel: '小憩中', baseState: 'resting', hasActiveIngest: true, hasActiveRecordingEvent: false }))
      .toEqual({ label: '正在聆听你', dollState: 'working', listening: true })

    expect(resolveCompanionStage({ baseLabel: '在呢', baseState: 'idle', hasActiveIngest: false, hasActiveRecordingEvent: true }))
      .toEqual({ label: '正在聆听你', dollState: 'thinking', listening: true })

    for (const s of ['working', 'thinking', 'warming', 'celebrating'] as const) {
      const r = resolveCompanionStage({ baseLabel: '原标签', baseState: s, hasActiveIngest: true, hasActiveRecordingEvent: false })
      expect(r.label).toBe('正在聆听你')
      expect(r.dollState).toBe(s)
      expect(r.listening).toBe(true)
    }
  })

  describe('组件集成', () => {
    beforeEach(() => {
      cleanup()
      useStore.setState({ briefingTheme: 'academic' } as never)
      useEchoTeamStore.setState({
        initialized: true, agents: [mainAgent], roomItems: [], privateThreads: {}, runningByKey: {},
        activeTarget: 'room', sidePanelOpen: false, agentConfigPage: null, editorOpen: null,
      } as never)
      useEchoStore.setState({ tab: 'chat', materials: [], mountedMaterialId: null, mountedMaterialTitle: null } as never)
    })
    afterEach(() => cleanup())

    it('素材 transcribing 时陪伴标签显示「正在聆听你」，素材 ready 后恢复「在呢」', () => {
      useEchoStore.setState({ materials: [mat({ status: 'transcribing' })] } as never)
      render(<EchoTeamRoomMain />)
      expect(screen.getByTestId('echo-doll-companion-label').textContent).toBe('正在聆听你')

      act(() => { useEchoStore.setState({ materials: [mat({ status: 'ready' })] } as never) })
      expect(screen.getByTestId('echo-doll-companion-label').textContent).toBe('在呢')
    })

    it('recording.ready 事件 queued/running 时显示「正在聆听你」并展示事件阶段副行与听感后台提示', () => {
      useEchoStore.setState({ materials: [mat({ status: 'ready', audioInsightsStatus: 'pending' })] } as never)
      useEchoTeamStore.setState({ roomItems: [evItem({ eventStatus: 'running' })] } as never)
      render(<EchoTeamRoomMain />)
      expect(screen.getByTestId('echo-doll-companion-label').textContent).toBe('正在聆听你')
      const stage = screen.getByTestId('echo-recording-event-stage-ev-room-1')
      expect(stage.textContent).toContain('主助理正在阅读原文与整理话题…')
      expect(stage.textContent).toContain('听感报告后台生成中，不影响研判')

      act(() => { useEchoTeamStore.setState({ roomItems: [evItem({ eventStatus: 'queued' })] } as never) })
      expect(screen.getByTestId('echo-doll-companion-label').textContent).toBe('正在聆听你')
      expect(screen.getByTestId('echo-recording-event-stage-ev-room-1').textContent).toContain('排队等待主助理接手')

      act(() => {
        useEchoStore.setState({ materials: [mat({ status: 'ready', audioInsightsStatus: 'ready' })] } as never)
        useEchoTeamStore.setState({ roomItems: [evItem({ eventStatus: 'done' })] } as never)
      })
      expect(screen.getByTestId('echo-doll-companion-label').textContent).toBe('在呢')
      expect(screen.queryByTestId('echo-recording-event-stage-ev-room-1')).toBeNull()

      // 解析未完成时事件卡显示解析中副行
      act(() => {
        useEchoStore.setState({ materials: [mat({ status: 'transcribing', progressText: '转写中 42%' })] } as never)
        useEchoTeamStore.setState({ roomItems: [evItem({ eventStatus: 'queued' })] } as never)
      })
      expect(screen.getByTestId('echo-recording-event-stage-ev-room-1').textContent).toContain('解析中 · 转写中 42%')
    })
  })
})
