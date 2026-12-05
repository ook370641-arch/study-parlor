import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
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
  vi.unstubAllGlobals()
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

function controlFileReaders() {
  const readers: Array<{
    result: string | null
    onload: (() => void) | null
    onerror: (() => void) | null
  }> = []
  vi.stubGlobal('FileReader', class {
    result: string | null = null
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    constructor() { readers.push(this) }
    readAsDataURL() {}
  })
  return {
    resolve(index: number, result: string) {
      readers[index].result = result
      readers[index].onload?.()
    },
  }
}

function persistExistingComment() {
  store.saveNotepadComment.mockImplementation((entryId: string, commentId: string, text: string, images: string[] = []) => {
    store.notepadLog = store.notepadLog.map(entry => {
      if (entry.id !== entryId) return entry
      const comments = !text.trim() && !images.length
        ? (entry.comments ?? []).filter(comment => comment.id !== commentId)
        : (entry.comments ?? []).map(comment => comment.id === commentId
          ? { ...comment, text, images: images.length ? images : undefined }
          : comment)
      return { ...entry, comments }
    })
  })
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

  it('评论输入只更新局部草稿，失焦时一次自动保存', () => {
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
    const input = screen.getByTestId('notepad-comment-input-done-comment')
    expect(input).toBeInTheDocument()
    fireEvent.change(input, { target: { value: '还需要' } })
    fireEvent.change(input, { target: { value: '还需要补充处理记录' } })
    expect(store.saveNotepadComment).not.toHaveBeenCalled()

    fireEvent.blur(input)
    expect(store.saveNotepadComment).toHaveBeenCalledTimes(1)
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-comment', expect.any(String), '还需要补充处理记录', [])
    expect(screen.queryByTestId('notepad-comment-save-done-comment')).not.toBeInTheDocument()
    expect(screen.queryByTestId('notepad-comment-cancel-done-comment')).not.toBeInTheDocument()
  })

  it('连续评论输入在短防抖后无需失焦也自动保存一次', () => {
    vi.useFakeTimers()
    store.notepadLog = [{
      id: 'done-debounce', title: '已完成', text: '原始需求', category: 'improvement',
      createdAt: '2026-11-01T00:00:00.000Z', resolvedAt: '2026-11-05T00:00:00.000Z', source: 'agent',
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByTestId('notepad-comment-add-done-debounce'))
    const input = screen.getByTestId('notepad-comment-input-done-debounce')

    fireEvent.change(input, { target: { value: '还' } })
    act(() => vi.advanceTimersByTime(100))
    fireEvent.change(input, { target: { value: '还需要' } })
    act(() => vi.advanceTimersByTime(200))
    expect(store.saveNotepadComment).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(50))
    expect(store.saveNotepadComment).toHaveBeenCalledTimes(1)
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-debounce', expect.any(String), '还需要', [])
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
    expect(store.saveNotepadComment).not.toHaveBeenCalled()

    fireEvent.mouseDown(screen.getByText('原始需求'))
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-autosave', expect.any(String), '会自动保存的评论', [])
    expect(screen.queryByTestId('notepad-comment-input-done-autosave')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('notepad-comment-add-done-autosave'))
    fireEvent.change(screen.getByTestId('notepad-comment-input-done-autosave'), { target: { value: '外点也不丢失' } })
    fireEvent.mouseDown(screen.getByTestId('notepad-test-outside'))
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-autosave', expect.any(String), '外点也不丢失', [])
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

    expect(screen.getByTestId('notepad-comment-comment-edit')).toHaveAttribute('title', '双击编辑；清空文字并移除图片自动删除')
    fireEvent.doubleClick(screen.getByTestId('notepad-comment-comment-edit'))
    const input = screen.getByTestId('notepad-comment-input-done-edit-comment')
    expect(input).toHaveValue('原评论内容')

    fireEvent.change(input, { target: { value: '修改后的评论' } })
    fireEvent.blur(input)
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-edit-comment', 'comment-edit', '修改后的评论', [])
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    expect(store.saveNotepadComment).toHaveBeenCalledWith('done-edit-comment', 'comment-edit', '', [])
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

  it('待提交缩略图可双击预览，连续添加可保留第二张图片', async () => {
    const onClose = renderPanel()
    const input = screen.getByTestId('notepad-image-input')
    fireEvent.change(input, { target: { files: [new File(['one'], 'one.png', { type: 'image/png' })] } })
    const first = await screen.findByTestId('notepad-draft-image-0')
    fireEvent.change(input, { target: { files: [new File(['two'], 'two.png', { type: 'image/png' })] } })
    const second = await screen.findByTestId('notepad-draft-image-1')

    fireEvent.doubleClick(second)
    expect(screen.getByTestId('notepad-image-preview-image')).toHaveAttribute('src', second.getAttribute('src'))
    expect(first).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('只有图片也能直接录入待办', async () => {
    renderPanel()
    fireEvent.change(screen.getByTestId('notepad-image-input'), {
      target: { files: [new File(['image'], 'only.png', { type: 'image/png' })] },
    })
    await screen.findByTestId('notepad-draft-image-0')

    fireEvent.keyDown(screen.getByTestId('notepad-input'), { key: 'Enter' })
    expect(store.addNotepadItem).toHaveBeenCalledWith('', 'feature', [expect.stringMatching(/^data:image\/png;base64,/)])
  })

  it('编辑待办实时显示已有图片，并可追加第二张后保存', async () => {
    const first = 'data:image/png;base64,EXISTING_IMAGE'
    store.notepadItems = [{
      id: 'edit-images', text: '编辑图片', category: 'bug', createdAt: '2026-11-21T00:00:00Z', images: [first],
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-edit'))

    expect(screen.getByTestId('notepad-edit-image-0')).toHaveAttribute('src', first)
    fireEvent.change(screen.getByTestId('notepad-edit-image-input'), {
      target: { files: [new File(['two'], 'two.png', { type: 'image/png' })] },
    })
    const second = await screen.findByTestId('notepad-edit-image-1')
    fireEvent.doubleClick(second)
    expect(screen.getByTestId('notepad-image-preview-image')).toHaveAttribute('src', second.getAttribute('src'))
    fireEvent.click(screen.getByTestId('notepad-image-preview-close'))
    fireEvent.click(screen.getByTestId('notepad-edit-save'))

    expect(store.updateNotepadItem).toHaveBeenCalledWith('edit-images', {
      text: '编辑图片', category: 'bug', images: [first, second.getAttribute('src')],
    })
  })

  it('编辑已有待办时可 Ctrl+V 粘贴图片并随文字保存', async () => {
    store.notepadItems = [{
      id: 'edit-paste-image', text: '原文字', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-edit'))
    const input = screen.getByTestId('notepad-edit-input')
    fireEvent.change(input, { target: { value: '粘贴后文字' } })
    fireEvent.paste(input, {
      clipboardData: {
        items: [{ type: 'image/png', getAsFile: () => new File(['image'], 'paste.png', { type: 'image/png' }) }],
        getData: () => '',
      },
    })

    const pasted = await screen.findByTestId('notepad-edit-image-0')
    fireEvent.click(screen.getByTestId('notepad-edit-save'))
    expect(store.updateNotepadItem).toHaveBeenCalledWith('edit-paste-image', {
      text: '粘贴后文字', category: 'bug', images: [pasted.getAttribute('src')],
    })
  })

  it('评论可粘贴图片，失焦时随文字一起保存并可预览', async () => {
    store.notepadLog = [{
      id: 'comment-image', text: '已完成', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
      resolvedAt: '2026-11-21T01:00:00Z', source: 'agent',
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByTestId('notepad-comment-add-comment-image'))
    const input = screen.getByTestId('notepad-comment-input-comment-image')
    fireEvent.paste(input, {
      clipboardData: {
        items: [{ type: 'image/png', getAsFile: () => new File(['image'], 'comment.png', { type: 'image/png' }) }],
        getData: () => '',
      },
    })
    const image = await screen.findByTestId('notepad-comment-draft-image-0')
    fireEvent.doubleClick(image)
    expect(screen.getByTestId('notepad-image-preview-image')).toHaveAttribute('src', image.getAttribute('src'))
    fireEvent.click(screen.getByTestId('notepad-image-preview-close'))
    fireEvent.change(input, { target: { value: '看图处理' } })
    fireEvent.blur(input)

    expect(store.saveNotepadComment).toHaveBeenCalledWith(
      'comment-image', expect.any(String), '看图处理', [image.getAttribute('src')],
    )
  })

  it('评论失焦并收起时读图未完成，会等待读图后用最新草稿保存且不污染下一份评论', () => {
    const readers = controlFileReaders()
    store.notepadLog = [{
      id: 'comment-pending-image', text: '已完成', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
      resolvedAt: '2026-11-21T01:00:00Z', source: 'agent',
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByTestId('notepad-comment-add-comment-pending-image'))
    const input = screen.getByTestId('notepad-comment-input-comment-pending-image')
    fireEvent.change(input, { target: { value: '延迟图片' } })
    fireEvent.paste(input, {
      clipboardData: {
        items: [{ type: 'image/png', getAsFile: () => new File(['image'], 'pending.png', { type: 'image/png' }) }],
        getData: () => '',
      },
    })
    fireEvent.blur(input)
    expect(store.saveNotepadComment).not.toHaveBeenCalled()

    fireEvent.mouseDown(screen.getByTestId('notepad-test-outside'))
    expect(screen.queryByTestId('notepad-comment-input-comment-pending-image')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('notepad-comment-add-comment-pending-image'))
    act(() => readers.resolve(0, 'data:image/png;base64,DELAYED_COMMENT'))

    expect(store.saveNotepadComment).toHaveBeenCalledTimes(1)
    expect(store.saveNotepadComment).toHaveBeenCalledWith(
      'comment-pending-image', expect.any(String), '延迟图片', ['data:image/png;base64,DELAYED_COMMENT'],
    )
    expect(screen.getByTestId('notepad-comment-input-comment-pending-image')).toBeInTheDocument()
    expect(screen.queryByTestId('notepad-comment-draft-image-0')).not.toBeInTheDocument()
  })

  it('真实鼠标关闭评论图片预览后评论编辑器仍保持打开', async () => {
    store.notepadLog = [{
      id: 'comment-preview-mouse', text: '已完成', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
      resolvedAt: '2026-11-21T01:00:00Z', source: 'agent',
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByTestId('notepad-comment-add-comment-preview-mouse'))
    fireEvent.paste(screen.getByTestId('notepad-comment-input-comment-preview-mouse'), {
      clipboardData: {
        items: [{ type: 'image/png', getAsFile: () => new File(['image'], 'preview.png', { type: 'image/png' }) }],
        getData: () => '',
      },
    })
    fireEvent.doubleClick(await screen.findByTestId('notepad-comment-draft-image-0'))
    const close = screen.getByTestId('notepad-image-preview-close')

    fireEvent.mouseDown(close)
    fireEvent.mouseUp(close)
    fireEvent.click(close)

    expect(screen.queryByTestId('notepad-image-preview')).not.toBeInTheDocument()
    expect(screen.getByTestId('notepad-comment-input-comment-preview-mouse')).toBeInTheDocument()
  })

  it('同一已有评论先完成旧读图再重开，会使用旧实例最终快照', async () => {
    const readers = controlFileReaders()
    persistExistingComment()
    store.notepadLog = [{
      id: 'comment-reopen-old-first', text: '已完成', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
      resolvedAt: '2026-11-21T01:00:00Z', source: 'agent',
      comments: [{ id: 'same-comment', text: '原始评论', createdAt: '2026-11-21T02:00:00Z' }],
    }]
    const onClose = vi.fn()
    const { rerender } = render(<NotepadPanel open onClose={onClose} />)
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByText('已完成'))
    fireEvent.doubleClick(screen.getByTestId('notepad-comment-same-comment'))
    const oldInput = screen.getByTestId('notepad-comment-input-comment-reopen-old-first')
    fireEvent.change(oldInput, { target: { value: '旧实例最终文字' } })
    fireEvent.paste(oldInput, {
      clipboardData: {
        items: [{ type: 'image/png', getAsFile: () => new File(['image'], 'old.png', { type: 'image/png' }) }],
        getData: () => '',
      },
    })
    fireEvent.mouseDown(screen.getByText('已完成', { selector: '.min-w-0.flex-1' }))
    act(() => readers.resolve(0, 'data:image/png;base64,OLD_FIRST'))
    rerender(<NotepadPanel open onClose={onClose} />)

    fireEvent.doubleClick(screen.getByTestId('notepad-comment-same-comment'))

    expect(screen.getByTestId('notepad-comment-input-comment-reopen-old-first')).toHaveValue('旧实例最终文字')
    expect(screen.getByTestId('notepad-comment-draft-image-0')).toHaveAttribute('src', 'data:image/png;base64,OLD_FIRST')
  })

  it('同一已有评论先请求重开再完成旧读图，会等待屏障后用最终快照初始化', async () => {
    const readers = controlFileReaders()
    persistExistingComment()
    store.notepadLog = [{
      id: 'comment-reopen-new-first', text: '已完成', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
      resolvedAt: '2026-11-21T01:00:00Z', source: 'agent',
      comments: [{ id: 'same-comment', text: '原始评论', createdAt: '2026-11-21T02:00:00Z' }],
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByText('已完成'))
    fireEvent.doubleClick(screen.getByTestId('notepad-comment-same-comment'))
    const oldInput = screen.getByTestId('notepad-comment-input-comment-reopen-new-first')
    fireEvent.change(oldInput, { target: { value: '旧实例最终文字' } })
    fireEvent.paste(oldInput, {
      clipboardData: {
        items: [{ type: 'image/png', getAsFile: () => new File(['image'], 'old.png', { type: 'image/png' }) }],
        getData: () => '',
      },
    })
    fireEvent.mouseDown(screen.getByText('已完成', { selector: '.min-w-0.flex-1' }))
    fireEvent.doubleClick(screen.getByTestId('notepad-comment-same-comment'))
    expect(screen.queryByTestId('notepad-comment-input-comment-reopen-new-first')).not.toBeInTheDocument()

    await act(async () => readers.resolve(0, 'data:image/png;base64,NEW_FIRST'))

    const newInput = await screen.findByTestId('notepad-comment-input-comment-reopen-new-first')
    expect(newInput).toHaveValue('旧实例最终文字')
    expect(screen.getByTestId('notepad-comment-draft-image-0')).toHaveAttribute('src', 'data:image/png;base64,NEW_FIRST')
    fireEvent.change(newInput, { target: { value: '新实例文字' } })
    fireEvent.blur(newInput)
    expect(store.saveNotepadComment).toHaveBeenLastCalledWith(
      'comment-reopen-new-first', 'same-comment', '新实例文字', ['data:image/png;base64,NEW_FIRST'],
    )
  })

  it('同一评论等待重开时收起，旧读图完成后不会回跳打开编辑器', async () => {
    const readers = controlFileReaders()
    persistExistingComment()
    store.notepadLog = [{
      id: 'comment-reopen-cancel', text: '已完成', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
      resolvedAt: '2026-11-21T01:00:00Z', source: 'agent',
      comments: [{ id: 'same-comment', text: '原始评论', createdAt: '2026-11-21T02:00:00Z' }],
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByText('已完成'))
    fireEvent.doubleClick(screen.getByTestId('notepad-comment-same-comment'))
    fireEvent.paste(screen.getByTestId('notepad-comment-input-comment-reopen-cancel'), {
      clipboardData: {
        items: [{ type: 'image/png', getAsFile: () => new File(['image'], 'old.png', { type: 'image/png' }) }],
        getData: () => '',
      },
    })
    fireEvent.mouseDown(screen.getByText('已完成', { selector: '.min-w-0.flex-1' }))
    fireEvent.doubleClick(screen.getByTestId('notepad-comment-same-comment'))
    fireEvent.mouseDown(screen.getByText('已完成', { selector: '.min-w-0.flex-1' }))

    await act(async () => readers.resolve(0, 'data:image/png;base64,CANCELLED_REOPEN'))

    expect(screen.queryByTestId('notepad-comment-input-comment-reopen-cancel')).not.toBeInTheDocument()
  })

  it('重开等待旧读图后删除评论，旧实例不会复活评论', async () => {
    const readers = controlFileReaders()
    persistExistingComment()
    store.notepadLog = [{
      id: 'comment-delete-after-reopen', text: '已完成', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
      resolvedAt: '2026-11-21T01:00:00Z', source: 'agent',
      comments: [{ id: 'same-comment', text: '原始评论', createdAt: '2026-11-21T02:00:00Z' }],
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByText('已完成'))
    fireEvent.doubleClick(screen.getByTestId('notepad-comment-same-comment'))
    fireEvent.paste(screen.getByTestId('notepad-comment-input-comment-delete-after-reopen'), {
      clipboardData: {
        items: [{ type: 'image/png', getAsFile: () => new File(['image'], 'old.png', { type: 'image/png' }) }],
        getData: () => '',
      },
    })
    fireEvent.mouseDown(screen.getByText('已完成', { selector: '.min-w-0.flex-1' }))
    fireEvent.doubleClick(screen.getByTestId('notepad-comment-same-comment'))
    await act(async () => readers.resolve(0, 'data:image/png;base64,DELETE_AFTER_REOPEN'))
    const newInput = await screen.findByTestId('notepad-comment-input-comment-delete-after-reopen')

    fireEvent.change(newInput, { target: { value: '' } })
    fireEvent.click(screen.getByTestId('notepad-comment-draft-image-remove-0'))
    fireEvent.blur(newInput)

    expect(store.notepadLog[0].comments).toEqual([])
    expect(store.saveNotepadComment).toHaveBeenLastCalledWith('comment-delete-after-reopen', 'same-comment', '', [])
  })

  it('新待办回车时读图未完成，会等待读图后使用最新文字和图片提交', () => {
    const readers = controlFileReaders()
    renderPanel()
    const input = screen.getByTestId('notepad-input')
    fireEvent.change(input, { target: { value: '初稿' } })
    fireEvent.change(screen.getByTestId('notepad-image-input'), {
      target: { files: [new File(['image'], 'pending.png', { type: 'image/png' })] },
    })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(store.addNotepadItem).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '最终草稿' } })
    act(() => readers.resolve(0, 'data:image/png;base64,DELAYED_ITEM'))

    expect(store.addNotepadItem).toHaveBeenCalledWith('最终草稿', 'feature', ['data:image/png;base64,DELAYED_ITEM'])
    expect(input).toHaveValue('')
    expect(screen.queryByTestId('notepad-draft-image-0')).not.toBeInTheDocument()
  })

  it('编辑待办保存时读图未完成，会等待读图后保存已有图片和新增图片', () => {
    const readers = controlFileReaders()
    const existing = 'data:image/png;base64,EXISTING_IMAGE'
    store.notepadItems = [{
      id: 'edit-pending-image', text: '编辑图片', category: 'bug', createdAt: '2026-11-21T00:00:00Z', images: [existing],
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-edit'))
    fireEvent.change(screen.getByTestId('notepad-edit-image-input'), {
      target: { files: [new File(['image'], 'pending.png', { type: 'image/png' })] },
    })
    fireEvent.change(screen.getByTestId('notepad-edit-input'), { target: { value: '最新文字' } })
    fireEvent.click(screen.getByTestId('notepad-edit-save'))
    expect(store.updateNotepadItem).not.toHaveBeenCalled()

    act(() => readers.resolve(0, 'data:image/png;base64,DELAYED_EDIT'))

    expect(store.updateNotepadItem).toHaveBeenCalledWith('edit-pending-image', {
      text: '最新文字', category: 'bug', images: [existing, 'data:image/png;base64,DELAYED_EDIT'],
    })
    expect(screen.queryByTestId('notepad-edit-row')).not.toBeInTheDocument()
  })

  it('待办 A 延迟保存期间开始编辑 B，A 完成后保存并随后编辑 B', () => {
    const readers = controlFileReaders()
    store.notepadItems = [
      { id: 'item-a', text: '待办 A', category: 'bug', createdAt: '2026-11-21T00:00:00Z' },
      { id: 'item-b', text: '待办 B', category: 'feature', createdAt: '2026-11-21T00:00:00Z' },
    ]
    renderPanel()
    const editButtons = screen.getAllByTestId('notepad-edit')
    fireEvent.click(editButtons[0])
    fireEvent.change(screen.getByTestId('notepad-edit-image-input'), {
      target: { files: [new File(['image'], 'a.png', { type: 'image/png' })] },
    })
    fireEvent.click(screen.getByTestId('notepad-edit-save'))
    fireEvent.click(editButtons[1])
    expect(store.updateNotepadItem).not.toHaveBeenCalled()

    act(() => readers.resolve(0, 'data:image/png;base64,ITEM_A'))

    expect(store.updateNotepadItem).toHaveBeenCalledWith('item-a', {
      text: '待办 A', category: 'bug', images: ['data:image/png;base64,ITEM_A'],
    })
    expect(screen.getByTestId('notepad-edit-input')).toHaveValue('待办 B')
  })

  it('已保存评论图片可双击预览', () => {
    const image = 'data:image/png;base64,COMMENT_IMAGE'
    store.notepadLog = [{
      id: 'saved-comment-image', text: '已完成', category: 'bug', createdAt: '2026-11-21T00:00:00Z',
      resolvedAt: '2026-11-21T01:00:00Z', source: 'agent',
      comments: [{ id: 'with-image', text: '反馈图片', createdAt: '2026-11-21T02:00:00Z', images: [image] }],
    }]
    renderPanel()
    fireEvent.click(screen.getByTestId('notepad-tab-done'))
    fireEvent.click(screen.getByText('已完成'))

    fireEvent.doubleClick(screen.getByTestId('notepad-comment-image-with-image-0'))
    expect(screen.getByTestId('notepad-image-preview-image')).toHaveAttribute('src', image)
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
