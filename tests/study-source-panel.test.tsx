import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '@/store'
import { StudySourcePanel } from '@/components/study/StudySourcePanel'
import { createEmptyContentPins, toggleContentPin } from '@/lib/content-pins'

describe('StudySourcePanel', () => {
  beforeEach(() => {
    cleanup()
    useStore.setState({
      briefingTheme: 'academic',
      groups: [{ id: 'default', name: '默认', color: '#d97757' }],
      library: [{ dirName: 'memory', title: '记忆', sessionCount: 1, sessions: [{ sessionNumber: 1, date: '2026-11-20', hasReport: true, hasTranscript: true, hasReview: false, hasFable: false, fableCount: 0, hasDiagram: false }], last_studied: '2026-11-20', last_studied_days: 0, groupId: 'default' }],
      pendingArchives: [],
      unsavedSessions: [],
      activeGroupId: null,
      studyListCollapsed: false,
      studySearchQuery: '',
      studyExpandedGroups: {},
      studyExpandedTopics: {},
      studySelectedDirName: null,
      currentPage: 'briefing',
      demoNotesHidden: [],
      contentPins: createEmptyContentPins(),
    })
  })

  it('keeps collapse, expansion and selection independent', () => {
    render(<StudySourcePanel />)
    expect(screen.queryByTestId('study-topic-row-memory')).toBeNull()
    fireEvent.click(screen.getByTestId('study-group-toggle-default'))
    expect(screen.getByTestId('study-topic-row-memory')).toBeVisible()
    fireEvent.click(screen.getByTestId('study-topic-toggle-memory'))
    expect(useStore.getState().studyExpandedTopics.memory).toBe(true)
    expect(useStore.getState().studyExpandedGroups.default).toBeUndefined()
    fireEvent.click(screen.getByTestId('study-group-toggle-default'))
    expect(screen.queryByTestId('study-topic-row-memory')).toBeNull()
    fireEvent.click(screen.getByTestId('briefing-list-column-toggle'))
    expect(useStore.getState().studyListCollapsed).toBe(true)
    expect(useStore.getState().studyExpandedTopics.memory).toBe(true)
  })

  it('opens the existing new-study preparation flow', () => {
    const openPreStudy = vi.fn()
    useStore.setState({ openPreStudy })
    render(<StudySourcePanel />)
    fireEvent.click(screen.getByTestId('new-topic-button'))
    expect(openPreStudy).toHaveBeenCalledWith({ mode: 'progress', topic: '' })
  })

  it('uses the same font size steps as the study workspace', () => {
    useStore.setState({ studyFontSize: 'lg' })
    const { rerender } = render(<StudySourcePanel />)
    expect(screen.getByTestId('briefing-list-column')).toHaveStyle({ fontSize: '18px' })
    useStore.setState({ studyFontSize: 'xl' })
    rerender(<StudySourcePanel />)
    expect(screen.getByTestId('briefing-list-column')).toHaveStyle({ fontSize: '20px' })
  })

  it('学习分组指南纳入信息说明设置，可隐藏入口', () => {
    useStore.setState({ demoNotesHidden: ['study-source'] })
    const { rerender } = render(<StudySourcePanel />)
    expect(screen.queryByTestId('group-guide-button')).not.toBeInTheDocument()

    useStore.setState({ demoNotesHidden: [] })
    rerender(<StudySourcePanel />)
    expect(screen.getByTestId('group-guide-button')).toBeVisible()
  })

  it('opens and dismisses a background report from the topic tree', () => {
    const dismissPendingReport = vi.fn()
    useStore.setState({
      pendingReports: { memory: { mode: 'progress', topic: '记忆', title: '新报告', content: '正文' } },
      dismissPendingReport,
    })
    render(<StudySourcePanel />)
    fireEvent.click(screen.getByTestId('study-group-toggle-default'))
    fireEvent.click(screen.getByTestId('study-tree-pending-report-badge-memory'))
    expect(screen.getByTestId('archive-report-title')).toHaveTextContent('新报告')
    fireEvent.click(screen.getByTestId('archive-report-close'))
    expect(dismissPendingReport).toHaveBeenCalledWith('memory')
    expect(screen.queryByTestId('archive-report-modal')).not.toBeInTheDocument()
  })

  it('places pinned topics in a global section before groups without duplicating them', () => {
    const togglePin = vi.fn()
    useStore.setState({
      contentPins: toggleContentPin(createEmptyContentPins(), 'studyTopics', 'memory'),
      toggleContentPin: togglePin,
    })
    render(<StudySourcePanel />)
    const section = screen.getByTestId('pinned-section-studyTopics')
    expect(section).toBeVisible()
    expect(section).toHaveTextContent('默认')
    expect(screen.getAllByTestId('study-topic-row-memory')).toHaveLength(1)
    expect(section.compareDocumentPosition(screen.getByTestId('study-group-toggle-default')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
