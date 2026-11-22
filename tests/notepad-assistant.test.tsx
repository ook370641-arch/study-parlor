import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { NotepadItem, NotepadLogEntry } from '@shared/index'

const store = vi.hoisted(() => ({
  notepadItems: [],
  notepadLog: [] as NotepadLogEntry[],
  notepadFontSize: 'base',
  notepadPanelSize: null,
  addNotepadItem: vi.fn(),
  resolveNotepadItem: vi.fn(),
  restoreNotepadItem: vi.fn(),
  deleteNotepadItem: vi.fn(),
  deleteNotepadLogEntry: vi.fn(),
  moveNotepadItem: vi.fn(),
  updateNotepadItem: vi.fn(),
  saveNotepadComment: vi.fn(),
  refreshNotepad: vi.fn(),
  setNotepadFontSize: vi.fn(),
  setNotepadPanelSize: vi.fn(),
}))

vi.mock('@/store', () => ({
  useStore: (selector: (s: typeof store) => unknown) => selector(store),
}))

import { NotepadPanel } from '@/components/NotepadPanel'

afterEach(() => {
  cleanup()
  store.notepadItems = []
  store.notepadLog = []
  vi.clearAllMocks()
  vi.useRealTimers()
})

function renderPanel(placement?: 'left' | 'right') {
  const onClose = vi.fn()
  render(
    <>
      <NotepadPanel open onClose={onClose} placement={placement} />
      <div data-testid="article-assistant-tab">
        <span data-testid="article-assistant-tab-child" />
      </div>
      <div data-testid="article-assistant-chat-window">
        <input data-testid="article-assistant-input" />
      </div>
      <div data-testid="notepad-test-outside" />
    </>,
  )
  return onClose
}

describe('NotepadPanel 与旁注聊天窗共存', () => {
  it('默认位于右侧，可切换为左侧', () => {
    const { unmount } = render(<NotepadPanel open onClose={vi.fn()} />)
    expect(screen.getByTestId('notepad-panel')).toHaveClass('right-5')
    unmount()

    renderPanel('left')
    expect(screen.getByTestId('notepad-panel')).toHaveClass('left-5')
  })

  it('旁注交互不关闭面板，普通外部区域仍关闭', () => {
    const onClose = renderPanel('left')

    fireEvent.mouseDown(screen.getByTestId('article-assistant-tab-child'))
    fireEvent.mouseDown(screen.getByTestId('article-assistant-input'))
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.mouseDown(screen.getByTestId('notepad-test-outside'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it.each([
    { placement: 'left' as const, startX: 20, endX: 60 },
    { placement: 'right' as const, startX: 100, endX: 60 },
  ])('$placement 布局沿上左拖柄向外拖动时加宽', ({ placement, startX, endX }) => {
    renderPanel(placement)

    fireEvent.pointerDown(screen.getByTestId('notepad-resize-grip'), { clientX: startX, clientY: 20 })
    fireEvent.pointerMove(window, { clientX: endX, clientY: 20 })

    expect(screen.getByTestId('notepad-panel')).toHaveStyle({ width: '424px' })
    fireEvent.pointerUp(window)
  })
})

describe('NotepadPanel 已完成时间线', () => {
  it('仅高亮今天完成的条目，并保留 agent 标记', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 12, 8, 0))
    store.notepadLog = [
      {
        id: 'today',
        title: '今天完成的需求',
        text: '今天完成的需求',
        category: 'feature',
        createdAt: '2026-11-01T00:00:00.000Z',
        resolvedAt: new Date(2026, 10, 12, 7, 0).toISOString(),
        source: 'agent',
      },
      {
        id: 'yesterday',
        title: '昨天完成的需求',
        text: '昨天完成的需求',
        category: 'improvement',
        createdAt: '2026-11-01T00:00:00.000Z',
        resolvedAt: new Date(2026, 10, 11, 23, 0).toISOString(),
        source: 'user',
      },
    ]

    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))

    const todayEntries = screen.getAllByTestId('notepad-log-today')
    expect(todayEntries).toHaveLength(1)
    expect(todayEntries[0]).toHaveTextContent('今天完成的需求')
    expect(todayEntries[0]).toHaveTextContent('今日完成 · 待测试')
    expect(todayEntries[0]).toHaveTextContent('agent')
    expect(todayEntries[0]).toHaveClass('border-ember/35', 'bg-ember/10')

    const yesterdayEntry = screen.getByText('昨天完成的需求').closest('[data-testid="notepad-log-entry"]')
    expect(yesterdayEntry).toBeInTheDocument()
    expect(yesterdayEntry).not.toHaveTextContent('今日完成 · 待测试')
    expect(yesterdayEntry).not.toHaveClass('border-ember/35', 'bg-ember/10')
  })

  it('按解决时间倒序展示，最近完成的需求在最上方', () => {
    store.notepadLog = [
      {
        id: 'older',
        title: '较早完成的需求',
        text: '较早完成的需求',
        category: 'feature',
        createdAt: '2026-09-01T00:00:00.000Z',
        resolvedAt: '2026-10-01T00:00:00.000Z',
        source: 'user',
      },
      {
        id: 'newer',
        title: '最近完成的需求',
        text: '最近完成的需求',
        category: 'improvement',
        createdAt: '2026-10-01T00:00:00.000Z',
        resolvedAt: '2026-11-05T00:00:00.000Z',
        source: 'agent',
      },
    ]

    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))

    const entries = screen.getAllByTestId('notepad-log-entry')
    expect(entries).toHaveLength(2)
    expect(entries[0]).toHaveTextContent('最近完成的需求')
    expect(entries[1]).toHaveTextContent('较早完成的需求')
  })

  it('点击新增评论按钮后才显示输入框，输入即保存且没有保存取消按钮', () => {
    store.notepadLog = [{
      id: 'done-comment',
      title: '已完成的优化',
      text: '原始需求',
      category: 'improvement',
      createdAt: '2026-11-01T00:00:00.000Z',
      resolvedAt: '2026-11-05T00:00:00.000Z',
      source: 'agent',
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))

    expect(screen.queryByTestId('notepad-comment-input-done-comment')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('notepad-comment-add-done-comment'))
    expect(screen.getByTestId('notepad-comment-input-done-comment')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('notepad-comment-input-done-comment'), { target: { value: '还需要补充处理记录' } })

    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-comment', expect.any(String), '还需要补充处理记录')
    expect(screen.queryByTestId('notepad-comment-save-done-comment')).not.toBeInTheDocument()
    expect(screen.queryByTestId('notepad-comment-cancel-done-comment')).not.toBeInTheDocument()
  })

  it('点击评论区域外自动收起，已输入内容不会随面板关闭丢失', () => {
    store.notepadLog = [{
      id: 'done-autosave',
      title: '已完成的优化',
      text: '原始需求',
      category: 'improvement',
      createdAt: '2026-11-01T00:00:00.000Z',
      resolvedAt: '2026-11-05T00:00:00.000Z',
      source: 'agent',
    }]
    const onClose = renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByTestId('notepad-comment-add-done-autosave'))
    fireEvent.change(screen.getByTestId('notepad-comment-input-done-autosave'), { target: { value: '会自动保存的评论' } })
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-autosave', expect.any(String), '会自动保存的评论')

    fireEvent.mouseDown(screen.getByText('原始需求'))
    expect(screen.queryByTestId('notepad-comment-input-done-autosave')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('notepad-comment-add-done-autosave'))
    fireEvent.change(screen.getByTestId('notepad-comment-input-done-autosave'), { target: { value: '外点也不丢失' } })
    fireEvent.mouseDown(screen.getByTestId('notepad-test-outside'))
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-autosave', expect.any(String), '外点也不丢失')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('展开已完成条目时显示评论及 agent 处理记录', () => {
    store.notepadLog = [{
      id: 'done-history',
      title: '已完成的需求',
      text: '原始需求',
      category: 'feature',
      createdAt: '2026-11-01T00:00:00.000Z',
      resolvedAt: '2026-11-05T00:00:00.000Z',
      source: 'agent',
      comments: [{
        id: 'comment-1',
        text: '这个入口还不够明显',
        createdAt: '2026-11-06T00:00:00.000Z',
        resolvedAt: '2026-11-07T00:00:00.000Z',
        resolution: '已增加独立入口',
      }],
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByText('已完成的需求'))

    expect(screen.getByText('这个入口还不够明显')).toBeInTheDocument()
    expect(screen.getByTestId('notepad-comment-comment-1')).toHaveTextContent('已增加独立入口')
  })

  it('双击已有评论进入编辑态，清空文字自动删除且没有删除按钮', () => {
    store.notepadLog = [{
      id: 'done-edit-comment',
      title: '已完成的需求',
      text: '原始需求',
      category: 'improvement',
      createdAt: '2026-11-01T00:00:00.000Z',
      resolvedAt: '2026-11-05T00:00:00.000Z',
      source: 'agent',
      comments: [{
        id: 'comment-edit',
        text: '原评论内容',
        createdAt: '2026-11-06T00:00:00.000Z',
        resolvedAt: '2026-11-07T00:00:00.000Z',
        resolution: '已处理',
      }],
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByText('已完成的需求'))

    fireEvent.doubleClick(screen.getByTestId('notepad-comment-comment-edit'))
    const input = screen.getByTestId('notepad-comment-input-done-edit-comment')
    expect(input).toHaveValue('原评论内容')

    fireEvent.change(input, { target: { value: '修改后的评论' } })
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-edit-comment', 'comment-edit', '修改后的评论')
    fireEvent.change(input, { target: { value: '' } })
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-edit-comment', 'comment-edit', '')
    expect(screen.queryByTestId('notepad-comment-delete-comment-edit')).not.toBeInTheDocument()
  })

  it('已完成条目可恢复待办，并在确认后永久删除', () => {
    store.notepadLog = [{
      id: 'done-manage',
      title: '短标题',
      text: '完整需求正文',
      category: 'improvement',
      createdAt: '2026-11-01T00:00:00.000Z',
      resolvedAt: '2026-11-05T00:00:00.000Z',
      source: 'user',
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))

    fireEvent.click(screen.getByTestId('notepad-comment-add-done-manage'))
    fireEvent.click(screen.getByTestId('notepad-restore-done-manage'))
    expect(store.restoreNotepadItem).toHaveBeenCalledWith('done-manage')
    expect(screen.queryByTestId('notepad-comment-input-done-manage')).not.toBeInTheDocument()
    expect(screen.queryByText('完整需求正文')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('notepad-delete-log-done-manage'))
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('confirm-dialog-cancel'))
    expect(store.deleteNotepadLogEntry).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('notepad-delete-log-done-manage'))
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    expect(store.deleteNotepadLogEntry).toHaveBeenCalledWith('done-manage')
  })
})

describe('NotepadPanel 图片附件', () => {
  it('选择图片后显示待提交缩略图，并随新条目提交', async () => {
    renderPanel()
    const file = new File(['image'], 'note.png', { type: 'image/png' })

    fireEvent.change(screen.getByTestId('notepad-image-input'), { target: { files: [file] } })
    const image = await screen.findByTestId('notepad-draft-image-0')
    expect(image.getAttribute('src')).toMatch(/^data:image\/png;base64,/)

    fireEvent.change(screen.getByTestId('notepad-input'), { target: { value: '看图定位问题' } })
    fireEvent.keyDown(screen.getByTestId('notepad-input'), { key: 'Enter' })
    expect(store.addNotepadItem).toHaveBeenCalledWith('看图定位问题', 'feature', [expect.stringMatching(/^data:image\/png;base64,/)])
  })

  it('粘贴图片挂载到输入框，缩略图可移除', async () => {
    renderPanel()
    const file = new File(['image'], 'paste.png', { type: 'image/png' })

    fireEvent.paste(screen.getByTestId('notepad-input'), {
      clipboardData: { items: [{ type: 'image/png', getAsFile: () => file }], getData: () => '' },
    })
    await screen.findByTestId('notepad-draft-image-0')
    fireEvent.click(screen.getByTestId('notepad-draft-image-remove-0'))
    expect(screen.queryByTestId('notepad-draft-image-0')).not.toBeInTheDocument()
  })

  it('待办与展开的档案都展示已保存图片', () => {
    const image = 'data:image/png;base64,SAVED_IMAGE'
    const item: NotepadItem = {
      id: 'with-image', text: '带图待办', category: 'bug', createdAt: '2026-11-21T00:00:00Z', images: [image],
    }
    store.notepadItems = [item]
    renderPanel()
    expect(screen.getByTestId('notepad-item-image-with-image-0')).toHaveAttribute('src', image)
    cleanup()

    store.notepadItems = []
    store.notepadLog = [{ ...item, resolvedAt: '2026-11-21T01:00:00Z', source: 'agent' }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByText('带图待办'))
    expect(screen.getByTestId('notepad-log-image-with-image-0')).toHaveAttribute('src', image)
  })

  it('双击已挂载图片打开预览，单击不打开', () => {
    const image = 'data:image/png;base64,PREVIEW_IMAGE'
    store.notepadItems = [{
      id: 'preview-item', text: '双击看图', category: 'bug', createdAt: '2026-11-21T00:00:00Z', images: [image],
    }]
    const onClose = renderPanel()
    const thumbnail = screen.getByTestId('notepad-item-image-preview-item-0')

    fireEvent.click(thumbnail)
    expect(screen.queryByTestId('notepad-image-preview')).not.toBeInTheDocument()

    fireEvent.doubleClick(thumbnail)
    expect(screen.getByTestId('notepad-image-preview')).toHaveAttribute('role', 'dialog')
    expect(screen.getByTestId('notepad-image-preview-image')).toHaveAttribute('src', image)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('图片预览可关闭，且不触发档案条目折叠或关闭面板', () => {
    const image = 'data:image/png;base64,LOG_PREVIEW_IMAGE'
    store.notepadLog = [{
      id: 'preview-log', text: '档案看图', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
      resolvedAt: '2026-11-21T01:00:00Z', source: 'agent', images: [image],
    }]
    const onClose = renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByText('档案看图'))
    const thumbnail = screen.getByTestId('notepad-log-image-preview-log-0')

    fireEvent.click(thumbnail)
    expect(screen.getByTestId('notepad-log-image-preview-log-0')).toBeInTheDocument()
    fireEvent.doubleClick(thumbnail)
    fireEvent.click(screen.getByTestId('notepad-image-preview-close'))
    expect(screen.queryByTestId('notepad-image-preview')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.doubleClick(screen.getByTestId('notepad-log-image-preview-log-0'))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('notepad-image-preview')).not.toBeInTheDocument()
    expect(screen.getByTestId('notepad-panel')).toBeInTheDocument()
    expect(screen.getByTestId('notepad-log-image-preview-log-0')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })
})
