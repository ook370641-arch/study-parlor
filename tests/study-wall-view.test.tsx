import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '@/store'
import { StudyWall } from '@/components/study/StudyWall'
import { createEmptyContentPins, toggleContentPin } from '@/lib/content-pins'

vi.mock('@/components/Quote', () => ({ Quote: () => <div data-testid="quote" /> }))
vi.mock('@/components/StudyControlsGroup', () => ({ StudyControlsGroup: () => <div /> }))
vi.mock('@/components/WildCardRecCard', () => ({ WildCardRecCard: ({ onClickTopic }: { onClickTopic: (topic: string) => void }) => <button data-testid="wild-card" onClick={() => onClickTopic('随机主题')} /> }))
vi.mock('@/components/GroupRecCard', () => ({ GroupRecCard: ({ onClickTopic }: { onClickTopic: (topic: string) => void }) => <button data-testid="group-rec" onClick={() => onClickTopic('分组推荐')} /> }))
vi.mock('@/components/StrategyToggle', () => ({ StrategyToggle: () => <div data-testid="strategy-toggle" /> }))
vi.mock('@/components/demo/DemoNotePopover', () => ({ DemoInfoButton: () => <button />, DemoNotePopover: () => null }))

describe('StudyWall', () => {
  beforeEach(() => {
    cleanup()
    const sessions = [{ sessionNumber: 1, date: '2026-11-20', hasReport: true, hasTranscript: true, hasReview: false, hasFable: false, fableCount: 0, hasDiagram: false }]
    useStore.setState({
      briefingTheme: 'academic', activeGroupId: null, studySearchQuery: '', studyExpandedGroups: {},
      pendingArchives: [], unsavedSessions: [], wildcardInspiration: null, groupInspirations: {},
      groups: [{ id: 'default', name: '默认', color: '#d97757' }],
      library: Array.from({ length: 12 }, (_, index) => ({ dirName: `t${index}`, title: `主题 ${index}`, sessionCount: 1, sessions, last_studied: '2026-11-20', last_studied_days: 0, groupId: 'default' })),
      contentPins: createEmptyContentPins(),
    })
  })

  it('renders recommendations and every topic without pagination', () => {
    render(<StudyWall />)
    expect(screen.getByTestId('study-wall')).toBeInTheDocument()
    expect(screen.getAllByTestId('topic-card')).toHaveLength(12)
    expect(screen.getByTestId('wild-card')).toBeInTheDocument()
    expect(screen.queryByTestId('pagination-next')).not.toBeInTheDocument()
    expect(screen.queryByText('新主题推荐')).not.toBeInTheDocument()
    const group = screen.getByTestId('study-group-list-default')
    expect(within(group).getAllByTestId('topic-card')).toHaveLength(12)
    expect(group).toHaveClass('columns-1', 'xl:columns-2')
    expect(within(screen.getByTestId('study-wildcard-slot')).getByTestId('wild-card')).toBeInTheDocument()
    expect(within(screen.getByTestId('study-group-content-default')).queryByTestId('wild-card')).not.toBeInTheDocument()
  })

  it('keeps a new-study action in an empty library', () => {
    useStore.setState({ library: [] })
    render(<StudyWall />)
    expect(screen.getByTestId('study-wall-new-topic-button')).toBeInTheDocument()
  })

  it('keeps both continue and burn actions for an unsaved session', () => {
    const burnLiveSession = vi.fn()
    const removeUnsavedSession = vi.fn()
    useStore.setState({
      unsavedSessions: [{ id: 'live-1', topic: '未完成', mode: 'progress', difficulty: 'mid', temperature: 0.7, history: [] }],
      burnLiveSession,
      removeUnsavedSession,
    })
    render(<StudyWall />)
    expect(screen.getByTestId('wall-continue-unsaved-button')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('wall-burn-unsaved-button'))
    expect(burnLiveSession).toHaveBeenCalledWith('live-1')
    expect(removeUnsavedSession).toHaveBeenCalledWith('live-1')
  })

  it('推荐策略移到独立下方行，不与右上角阅读工具重合', () => {
    render(<StudyWall />)
    expect(screen.getByTestId('study-strategy-row')).toContainElement(screen.getByTestId('strategy-toggle'))
    expect(screen.getByTestId('study-wall-header')).not.toContainElement(screen.getByTestId('strategy-toggle'))
  })

  it('passes the recommendation target group into new-study preparation', () => {
    const openPreStudy = vi.fn()
    useStore.setState({ openPreStudy })
    render(<StudyWall />)
    fireEvent.click(screen.getByTestId('wild-card'))
    expect(openPreStudy).toHaveBeenCalledWith({ mode: 'progress', topic: '随机主题', groupId: 'default' })
  })

  it('shows the group recommendation inside its group and opens it in that group', () => {
    const openPreStudy = vi.fn()
    useStore.setState({ openPreStudy })
    render(<StudyWall />)

    const wildcardSlot = screen.getByTestId('study-wildcard-slot')
    const groupRec = screen.getByTestId('group-rec')
    expect(wildcardSlot).toHaveClass('grid', 'grid-cols-1', 'gap-x-5', 'xl:grid-cols-2')
    expect(groupRec.parentElement).toHaveClass('columns-1', 'gap-x-5', 'xl:columns-2')
    expect(screen.getByTestId('study-group-content-default')).toContainElement(groupRec)
    expect(groupRec.parentElement).toHaveAttribute('data-testid', 'study-group-list-default')
    fireEvent.click(groupRec)
    expect(openPreStudy).toHaveBeenCalledWith({ mode: 'progress', topic: '分组推荐', groupId: 'default' })
  })

  it('推荐卡与主题共用双列，不再独占一行留下右侧空白', () => {
    useStore.setState({
      groups: [
        { id: 'default', name: '默认', color: '#d97757' },
        { id: 'g2', name: '第二组', color: '#7c9cb5' },
        { id: 'g3', name: '第三组', color: '#6b8f71' },
      ],
      library: [
        ...useStore.getState().library,
        { ...useStore.getState().library[0], dirName: 'g2-topic', groupId: 'g2' },
        { ...useStore.getState().library[0], dirName: 'g3-topic', groupId: 'g3' },
      ],
    })
    render(<StudyWall />)

    expect(screen.getAllByTestId('group-rec')).toHaveLength(3)
    for (const groupId of ['default', 'g2', 'g3']) {
      const list = screen.getByTestId(`study-group-list-${groupId}`)
      expect(within(list).getByTestId('group-rec')).toBeInTheDocument()
      expect(list.firstElementChild).toHaveAttribute('data-testid', 'group-rec')
    }
  })

  it('组内主题全部置顶时推荐仍留在分组双列容器中', () => {
    useStore.setState({
      library: [useStore.getState().library[0]],
      contentPins: toggleContentPin(createEmptyContentPins(), 'studyTopics', 't0'),
    })
    render(<StudyWall />)

    const list = screen.getByTestId('study-group-list-default')
    expect(within(list).getByTestId('group-rec')).toBeInTheDocument()
    expect(within(list).getByTestId('study-wall-new-topic-button')).toBeInTheDocument()
  })

  it('opens the satellite field from the topic title and drags the topic to another group', async () => {
    const moveTopicToGroup = vi.fn().mockResolvedValue(undefined)
    window.innerWidth = 1000
    window.innerHeight = 800
    useStore.setState({
      groups: [
        { id: 'default', name: '默认', color: '#d97757' },
        { id: 'archive', name: '归档', color: '#8b5cf6' },
      ],
      library: useStore.getState().library.slice(0, 1),
      moveTopicToGroup,
      gravityFieldOpen: false,
      draggingTopic: null,
    })
    render(<StudyWall />)

    fireEvent.mouseDown(screen.getByTestId('topic-toggle-button'), { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 107, clientY: 100 })

    expect(screen.getByTestId('gravity-field')).toBeVisible()

    fireEvent.mouseUp(window, { clientX: 500, clientY: 640 })
    await waitFor(() => expect(moveTopicToGroup).toHaveBeenCalledWith('t0', 'archive'))
    expect(screen.queryByTestId('gravity-field')).not.toBeInTheDocument()
  })

  it('shows global pinned topics before the normal group and keeps the total unchanged', () => {
    let pins = createEmptyContentPins()
    pins = toggleContentPin(pins, 'studyTopics', 't0')
    pins = toggleContentPin(pins, 'studyTopics', 't1')
    useStore.setState({ contentPins: pins })
    render(<StudyWall />)
    expect(screen.getByTestId('pinned-section-studyTopics')).toBeVisible()
    expect(screen.getByTestId('study-pinned-topic-list')).toHaveClass('columns-1', 'xl:columns-2')
    expect(screen.getByTestId('pinned-study-topic-t0')).toHaveClass('break-inside-avoid')
    expect(screen.getAllByTestId('topic-card')).toHaveLength(12)
    expect(within(screen.getByTestId('study-group-list-default')).getAllByTestId('topic-card')).toHaveLength(10)
  })

  it('keeps expanded session history inside its own column without stretching the other column', () => {
    useStore.setState({ studyExpandedTopics: { t0: true } })
    render(<StudyWall />)

    expect(screen.getByTestId('study-wall-session-t0-1')).toBeVisible()
    expect(screen.getByTestId('study-wall-session-t0-1').closest('[data-testid="topic-card"]')).toHaveClass('break-inside-avoid')
    expect(screen.getByTestId('study-group-list-default')).toHaveClass('columns-1', 'xl:columns-2')
  })
})
