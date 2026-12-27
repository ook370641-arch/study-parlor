import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { NoteEntry, WritingRoot } from '@shared/index'

const mockIpc = vi.hoisted(() => ({
  patchState: vi.fn(async () => {}),
  writingDelete: vi.fn(async () => ({ ok: true, value: undefined })),
  writingRename: vi.fn(async () => ({ ok: true, value: undefined })),
  writingCreateFile: vi.fn(async () => ({ ok: true, value: '' })),
  writingCreateFolder: vi.fn(async () => ({ ok: true, value: undefined })),
  writingMove: vi.fn(async () => ({ ok: true, value: undefined })),
  writingImportPaths: vi.fn(async () => ({ ok: true, value: { skipped: [] } })),
  getPathForFile: vi.fn(() => ''),
}))

vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))
vi.mock('@/components/writing/WritingEditor', () => ({ WritingEditor: () => <div data-testid="mock-writing-editor" /> }))
vi.mock('@/components/writing/WritingToolbar', () => ({ WritingToolbar: () => <div data-testid="mock-writing-toolbar" /> }))
vi.mock('@/components/briefing/PaintingPlate', () => ({ PaintingPlate: () => null }))
vi.mock('@/components/Quote', () => ({ Quote: () => null }))
vi.mock('@/lib/use-scroll-memory', () => ({ useScrollMemory: () => ({ onScroll: vi.fn() }) }))
vi.mock('@/components/notes/NoteCoverGenerator', () => ({ NoteCoverGenerator: () => null }))
vi.mock('@/components/notes/AiNoteGenerator', () => ({ AiNoteGenerator: () => null }))
vi.mock('@/components/writing-assistant/WritingAssistantMessages', () => ({ WritingAssistantMessages: () => <div data-testid="wa-messages" /> }))
vi.mock('@/components/writing/CompanionBoard', () => ({ CompanionBoard: () => <div data-testid="mock-companion-board" /> }))
vi.mock('@/components/article-assistant/BrowserPanel', () => ({ BrowserPanel: () => <div data-testid="mock-browser-panel" /> }))
vi.mock('@/components/article-assistant/ArticleDivider', () => ({ ArticleDivider: () => <div data-testid="mock-divider" /> }))

import { useStore } from '@/store'
import { createEmptyContentPins } from '@/lib/content-pins'
import { WritingBoard } from '@/components/writing/WritingBoard'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { WritingTree } from '@/components/writing/WritingTree'
import { NoteMetaHeader } from '@/components/notes/NoteMetaHeader'
import { WritingAssistantPanel } from '@/components/writing-assistant/WritingAssistantPanel'
import { WritingAssistantInput } from '@/components/writing-assistant/WritingAssistantInput'

const treeCallbacks = {
  inlineNew: null,
  onStartInlineNew: vi.fn(),
  onInlineNewChange: vi.fn(),
  onInlineNewSubmit: vi.fn(),
  onInlineNewCancel: vi.fn(),
}

const noteEntry: NoteEntry = {
  path: 'notes/a.md',
  meta: { title: '测试笔记标题', url: '', source: 'anthropic', rating: 0, summary: '', highlight: '', collected_at: '2026-12-01' },
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  useStore.setState({
    briefingTheme: 'academic',
    briefingFontSize: 'base',
    writingUIFontSize: 'base',
    contentPins: createEmptyContentPins(),
    writingOrder: {},
    writingAssistant: null,
    writingAssistantSnapshotLit: false,
    assistantSearchEnabled: false,
    assistantThinkingEffort: 'off',
  } as any)
})

afterEach(() => cleanup())

describe('C1/C2 WritingBoard 保存状态对比度、live region 与重试', () => {
  function seedSaving(saving: 'saving' | 'saved' | 'error', theme: 'academic' | 'newspaper') {
    const saveWritingFile = vi.fn(async () => {})
    useStore.setState({
      briefingTheme: theme,
      writingFile: { path: 'writing/a.md', body: '# 正文', kind: 'md', dirty: true, saving, ...(saving === 'error' ? { previewError: '磁盘写入失败' } : {}) },
      saveWritingFile,
      saveAllDirtyWriting: vi.fn(),
      updateWritingBody: vi.fn(),
    } as any)
    return saveWritingFile
  }

  it('报纸版 saving/saved/error 使用深色高对比类，wrapper 有 role=status + aria-live', () => {
    seedSaving('saving', 'newspaper')
    const { rerender } = render(<WritingBoard />)
    const status = screen.getByTestId('writing-save-status')
    expect(status).toHaveAttribute('role', 'status')
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(status.querySelector('span')).toHaveClass('text-[#5c4f44]')
    expect(status.querySelector('span')?.className).not.toContain('parchment')
    expect(screen.getByTestId('writing-copy-full-text')).toHaveTextContent('复制全文')

    useStore.setState({ writingFile: { ...useStore.getState().writingFile!, saving: 'saved' } } as any)
    rerender(<WritingBoard />)
    expect(status.querySelector('span')).toHaveClass('text-[#166534]')
    expect(status.querySelector('span')?.className).not.toContain('parchment')
  })

  it('error 状态渲染可点击重试按钮并保留复制全文按钮（两种主题）', () => {
    const saveWritingFile = seedSaving('error', 'newspaper')
    const { rerender } = render(<WritingBoard />)
    const status = screen.getByTestId('writing-save-status')
    let retry = screen.getByTestId('writing-save-retry')
    expect(retry.tagName).toBe('BUTTON')
    expect(retry).toHaveTextContent('保存失败，点击重试')
    expect(retry).toHaveClass('min-h-[28px]', 'text-[#b42318]')
    expect(retry.getAttribute('title')).toContain('磁盘写入失败')
    fireEvent.click(retry)
    expect(saveWritingFile).toHaveBeenCalledTimes(1)
    expect(status).toContainElement(screen.getByTestId('writing-copy-full-text'))

    seedSaving('error', 'academic')
    rerender(<WritingBoard />)
    retry = screen.getByTestId('writing-save-retry')
    expect(retry).toHaveClass('text-red-300')
    expect(retry.className).not.toContain('text-[#b42318]')

    seedSaving('saving', 'academic')
    rerender(<WritingBoard />)
    expect(status.querySelector('span')).toHaveClass('text-parchment/80')
    seedSaving('saved', 'academic')
    rerender(<WritingBoard />)
    expect(status.querySelector('span')).toHaveClass('text-emerald-300')
  })
})

describe('C3 ConfirmDialog 无障碍语义、初始焦点与双主题', () => {
  function renderDialog(theme: 'academic' | 'newspaper', confirmVariant: 'danger' | 'primary' = 'danger') {
    useStore.setState({ briefingTheme: theme } as any)
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const utils = render(
      <ConfirmDialog open title="删除确认标题" icon="trash" confirmLabel="确认删除" confirmVariant={confirmVariant} onConfirm={onConfirm} onCancel={onCancel}>
        <p>确认删除这篇文章吗？</p>
      </ConfirmDialog>,
    )
    return { onConfirm, onCancel, ...utils }
  }

  it('学术版：内层 role=dialog / aria-modal / aria-labelledby，初始焦点在取消按钮，保留深色外观', () => {
    const { onCancel } = renderDialog('academic')
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('data-testid', 'confirm-dialog-panel')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    const labelId = dialog.getAttribute('aria-labelledby')
    expect(labelId).toBeTruthy()
    expect(document.getElementById(labelId!)?.textContent).toBe('删除确认标题')
    expect(dialog).toHaveClass('bg-ink')
    expect(document.activeElement).toBe(screen.getByTestId('confirm-dialog-cancel'))

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('confirm-dialog-cancel'))
    expect(onCancel).toHaveBeenCalledTimes(2)
  })

  it('报纸版：浅色卡片与深色文字/按钮高对比类，Escape 与取消回调各触发一次，点击卡片内部不触发 backdrop 关闭', () => {
    const { onCancel, onConfirm } = renderDialog('newspaper')
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveClass('bg-white', 'text-[#1a1a1a]')
    expect(dialog).not.toHaveClass('bg-ink')
    const cancel = screen.getByTestId('confirm-dialog-cancel')
    expect(cancel).toHaveClass('bg-[#f5f2ed]', 'text-[#2a2420]')
    expect(cancel.style.color).toBe('')
    expect(document.activeElement).toBe(cancel)
    const confirm = screen.getByTestId('confirm-dialog-confirm')
    expect(confirm).toHaveClass('bg-[#b42318]', 'text-white')

    fireEvent.click(screen.getByText('确认删除这篇文章吗？'))
    expect(onCancel).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
    cleanup()

    renderDialog('newspaper', 'primary')
    expect(screen.getByTestId('confirm-dialog-confirm')).toHaveClass('bg-[#1a1a1a]', 'text-white')
  })
})

describe('C6 WritingTree 单 Tab 停点、容器方向键与 Shift+F10 菜单', () => {
  function renderTree() {
    const selectWritingFile = vi.fn()
    useStore.setState({
      writingFile: null,
      selectWritingFile,
      writingExpandedGroups: { 'writing/组': false },
      writingTree: {
        writing: [
          { kind: 'file', name: 'a.md', path: 'writing/a.md' },
          { kind: 'dir', name: '组', path: 'writing/组', children: [] },
          { kind: 'file', name: 'b.md', path: 'writing/b.md' },
        ],
        repository: [],
      },
    } as any)
    render(<WritingTree root={'writing' as WritingRoot} theme="newspaper" {...treeCallbacks} />)
    return { selectWritingFile }
  }

  it('只有一个行 tabIndex=0，所有行内按钮永久 tabIndex=-1，从行内后代冒泡的 Arrow 键也能移动焦点', () => {
    const { selectWritingFile } = renderTree()
    const rows = screen.getAllByTestId('writing-tree-node')
    expect(rows.filter(r => r.tabIndex === 0)).toHaveLength(1)
    expect(rows[0]).toHaveAttribute('tabindex', '0')
    rows.forEach(row => {
      expect(row.querySelectorAll('button').length).toBeGreaterThan(0)
      row.querySelectorAll('button').forEach(btn => expect(btn.tabIndex).toBe(-1))
    })

    const descendant = rows[0].querySelector('span.truncate') as HTMLElement
    fireEvent.keyDown(descendant, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[1])
    expect(rows[1]).toHaveAttribute('tabindex', '0')
    expect(rows[0]).toHaveAttribute('tabindex', '-1')

    const dirRow = rows.find(r => r.dataset.kind === 'dir')!
    fireEvent.keyDown(dirRow.querySelector('span.truncate')!, { key: 'ArrowRight' })
    expect(useStore.getState().writingExpandedGroups['writing/组']).toBe(true)
    fireEvent.keyDown(dirRow.querySelector('span.truncate')!, { key: 'ArrowLeft' })
    expect(useStore.getState().writingExpandedGroups['writing/组']).toBe(false)

    // 子按钮上的 Enter 不冒泡触发行打开
    fireEvent.keyDown(screen.getAllByTestId('writing-node-more')[0], { key: 'Enter' })
    expect(selectWritingFile).not.toHaveBeenCalled()
  })

  it('Shift+F10 与 ContextMenu 键打开对应行的 ⋯ 菜单，title 提供提示且 aria-label 干净', () => {
    renderTree()
    const rows = screen.getAllByTestId('writing-tree-node')
    expect(rows[0].getAttribute('title')).toContain('Shift+F10')
    expect(rows[0].getAttribute('aria-label')).not.toContain('Shift+F10')

    rows[0].focus()
    fireEvent.keyDown(rows[0], { key: 'F10', shiftKey: true })
    expect(screen.getByTestId('item-action-menu')).toBeInTheDocument()
    expect(screen.getByTestId('writing-node-rename')).toBeVisible()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('item-action-menu')).toBeNull()

    fireEvent.keyDown(rows[2], { key: 'ContextMenu' })
    expect(screen.getByTestId('item-action-menu')).toBeInTheDocument()
  })
})

describe('C12 NoteMetaHeader 标题 aria-label 与隐藏 h1', () => {
  it('input 有 aria-label=笔记标题，sr-only h1 与 meta.title 同步并在空标题时回退', () => {
    const { container, rerender } = render(<NoteMetaHeader entry={noteEntry} />)
    expect(screen.getByTestId('note-meta-title')).toHaveAttribute('aria-label', '笔记标题')
    const h1 = container.querySelector('h1.sr-only')
    expect(h1).not.toBeNull()
    expect(h1).toHaveTextContent('测试笔记标题')

    rerender(<NoteMetaHeader entry={{ ...noteEntry, meta: { ...noteEntry.meta, title: '' } }} />)
    expect(container.querySelector('h1.sr-only')).toHaveTextContent('未命名笔记')
  })
})

describe('C9 WritingAssistantPanel tab 语义与键盘切换', () => {
  it('三个模式钮在 tablist 内使用 role=tab + aria-selected，关闭钮在 tablist 外，ArrowRight 循环且跳过禁用的对照', () => {
    useStore.setState({
      writingAssistantOpen: true,
      writingAssistantWidth: 320,
      writingPanelMode: 'assistant',
      writingFile: { path: 'writing/a.md', body: '正文', kind: 'md', dirty: false, saving: 'idle' },
    } as any)
    render(<WritingAssistantPanel />)
    const tablist = screen.getByRole('tablist', { name: '写作助手面板' })
    const assistant = screen.getByTestId('writing-panel-tab-assistant')
    const companion = screen.getByTestId('writing-panel-tab-companion')
    const browser = screen.getByTestId('writing-panel-tab-browser')
    for (const tab of [assistant, companion, browser]) {
      expect(tab).toHaveAttribute('role', 'tab')
      expect(tab).not.toHaveAttribute('aria-pressed')
      expect(tab.parentElement).toBe(tablist)
    }
    expect(assistant).toHaveAttribute('aria-selected', 'true')
    expect(assistant).toHaveAttribute('tabindex', '0')
    expect(companion).toHaveAttribute('aria-selected', 'false')
    expect(companion).toHaveAttribute('tabindex', '-1')

    const closeBtn = screen.getByTestId('writing-assistant-close-btn')
    expect(tablist.contains(closeBtn)).toBe(false)
    expect(closeBtn.parentElement).toBe(tablist.parentElement)
    expect(closeBtn.parentElement?.className).toContain('justify-between')

    fireEvent.keyDown(assistant, { key: 'ArrowRight' })
    expect(useStore.getState().writingPanelMode).toBe('companion')
    expect(companion).toHaveAttribute('aria-selected', 'true')
    expect(companion).toHaveAttribute('tabindex', '0')
    expect(document.activeElement).toBe(companion)

    cleanup()
    // 无文件时对照禁用：从助手向右直接跳到浏览器
    useStore.setState({ writingFile: null, writingPanelMode: 'assistant', writingAssistantOpen: true } as any)
    render(<WritingAssistantPanel />)
    fireEvent.keyDown(screen.getByTestId('writing-panel-tab-assistant'), { key: 'ArrowRight' })
    expect(useStore.getState().writingPanelMode).toBe('browser')
    expect(screen.getByTestId('writing-panel-tab-browser')).toHaveAttribute('aria-selected', 'true')
  })
})

describe('C7 WritingAssistantInput 发送与停止按钮', () => {
  it('发送按钮 aria-label=发送消息、可见「发送」、足够尺寸且点击发送；停止按钮 aria-label=停止生成', () => {
    const sendWritingAssistantMessage = vi.fn()
    const abortWritingAssistant = vi.fn()
    useStore.setState({
      writingFile: { path: 'writing/a.md', body: '正文', kind: 'md', dirty: false, saving: 'idle' },
      sendWritingAssistantMessage,
      abortWritingAssistant,
    } as any)
    render(<WritingAssistantInput />)
    const send = screen.getByTestId('writing-assistant-send-btn')
    expect(send).toHaveAttribute('aria-label', '发送消息')
    expect(send).toHaveAttribute('title', '发送消息')
    expect(send).toHaveTextContent('发送')
    expect(send).toHaveClass('min-w-[48px]', 'min-h-[32px]')
    expect(send.parentElement?.parentElement?.className).toContain('pb-16')

    fireEvent.change(screen.getByTestId('writing-assistant-input'), { target: { value: '你好助手' } })
    fireEvent.click(send)
    expect(sendWritingAssistantMessage).toHaveBeenCalledWith('你好助手')

    cleanup()
    useStore.setState({ writingAssistant: { streaming: true } } as any)
    render(<WritingAssistantInput />)
    const stop = screen.getByTestId('writing-assistant-stop-btn')
    expect(stop).toHaveAttribute('aria-label', '停止生成')
    expect(stop).toHaveTextContent('停止')
    fireEvent.click(stop)
    expect(abortWritingAssistant).toHaveBeenCalledTimes(1)
  })
})
