import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, act } from '@testing-library/react'
import { MentionMarkdown } from '../src/components/echo/team/MentionText'
import { useEchoTeamStore } from '../src/store/echo-team'

const origGetSelection = window.getSelection.bind(window)

function makeFakeSelection(opts: { text: string; anchorNode: Node | null; collapsed?: boolean; top?: number }) {
  const removeAllRanges = vi.fn()
  const rect = { top: opts.top ?? 200, bottom: (opts.top ?? 200) + 22, left: 120, width: 80, height: 22, right: 200, x: 120, y: opts.top ?? 200, toJSON: () => ({}) } as DOMRect
  const sel = {
    isCollapsed: Boolean(opts.collapsed),
    rangeCount: opts.collapsed ? 0 : 1,
    anchorNode: opts.anchorNode,
    focusNode: opts.anchorNode,
    toString: () => opts.text,
    getRangeAt: () => ({ getBoundingClientRect: () => rect }),
    removeAllRanges,
  } as unknown as Selection
  return { sel, removeAllRanges }
}

describe('MentionMarkdown 选中文字 →「添加到聊天」引用胶囊', () => {
  let containerEl: HTMLDivElement | null = null

  beforeEach(() => {
    useEchoTeamStore.setState({ activeTarget: 'room', quotedRefsByTarget: {} })
    document.body.innerHTML = ''
  })

  afterEach(() => {
    cleanup()
    window.getSelection = origGetSelection
  })

  function setupSelection(opts: { text: string; inside?: boolean; collapsed?: boolean; top?: number }) {
    const { sel, removeAllRanges } = makeFakeSelection({ text: opts.text, anchorNode: opts.inside === false ? document.body : containerEl, collapsed: opts.collapsed, top: opts.top })
    window.getSelection = vi.fn(() => sel)
    return { sel, removeAllRanges }
  }

  async function triggerSelect() {
    await act(async () => {
      document.dispatchEvent(new Event('selectionchange'))
      fireEvent.mouseUp(document)
      await new Promise(r => setTimeout(r, 60))
    })
  }

  it('气泡内非空选区弹出按钮，点击写入 insertQuotedReference、清空选区、隐藏浮层并聚焦输入框，重复添加去重', async () => {
    const { container } = render(<><p data-testid="outside">外部文字</p><MentionMarkdown text="方迪今天提出了很好的方案" names={[]} /><textarea data-testid="echo-team-composer-input" /></>)
    const rootDiv = Array.from(container.querySelectorAll('p')).find(p => p.textContent === '方迪今天提出了很好的方案')!.parentElement as HTMLDivElement
    containerEl = rootDiv

    const s1 = setupSelection({ text: '方迪', inside: true })
    await triggerSelect()
    const btn = document.querySelector<HTMLButtonElement>('[data-testid="echo-selection-add-to-chat"]')
    expect(btn, '选区浮层按钮应出现').toBeTruthy()
    expect(btn!.textContent).toContain('添加到聊天')

    fireEvent.mouseDown(btn!)
    fireEvent.click(btn!)
    expect(useEchoTeamStore.getState().quotedRefsByTarget['room']).toEqual(['方迪'])
    expect(s1.removeAllRanges).toHaveBeenCalled()
    expect(document.querySelector('[data-testid="echo-selection-add-to-chat"]')).toBeNull()
    expect(document.activeElement?.getAttribute('data-testid')).toBe('echo-team-composer-input')

    // 再次选中相同文本点击 → 去重不重复追加
    setupSelection({ text: '方迪', inside: true })
    await triggerSelect()
    const btn2 = document.querySelector<HTMLButtonElement>('[data-testid="echo-selection-add-to-chat"]')!
    expect(btn2).toBeTruthy()
    fireEvent.click(btn2)
    expect(useEchoTeamStore.getState().quotedRefsByTarget['room']).toEqual(['方迪'])
  })

  it('超长选区截前 1000 字符加省略号；空选区或选区在气泡外不弹；Esc 与 scroll 关闭；enableQuoteToChat=false 不挂载', async () => {
    const { container } = render(<MentionMarkdown text="正文内容" names={[]} enableQuoteToChat />)
    containerEl = container.querySelector('p')!.parentElement as HTMLDivElement

    const longText = '长'.repeat(1200)
    setupSelection({ text: longText, inside: true })
    await triggerSelect()
    const btn = document.querySelector<HTMLButtonElement>('[data-testid="echo-selection-add-to-chat"]')!
    expect(btn).toBeTruthy()
    fireEvent.click(btn)
    const quoted = useEchoTeamStore.getState().quotedRefsByTarget['room'][0]
    expect(quoted.length).toBe(1001)
    expect(quoted.endsWith('…')).toBe(true)

    // 空选区不弹
    setupSelection({ text: '', inside: true, collapsed: true })
    await triggerSelect()
    expect(document.querySelector('[data-testid="echo-selection-add-to-chat"]')).toBeNull()

    // 选区在气泡外不弹
    setupSelection({ text: '外部', inside: false })
    await triggerSelect()
    expect(document.querySelector('[data-testid="echo-selection-add-to-chat"]')).toBeNull()

    // Esc 隐藏
    setupSelection({ text: '正文', inside: true })
    await triggerSelect()
    expect(document.querySelector('[data-testid="echo-selection-add-to-chat"]')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('[data-testid="echo-selection-add-to-chat"]')).toBeNull()

    // 顶部空间不足时放下方，且 scroll 关闭
    setupSelection({ text: '正文', inside: true, top: 5 })
    await triggerSelect()
    const btnTop = document.querySelector<HTMLButtonElement>('[data-testid="echo-selection-add-to-chat"]')!
    expect(btnTop).toBeTruthy()
    expect(Number.parseInt(btnTop.style.top, 10)).toBeGreaterThan(0)
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(document.querySelector('[data-testid="echo-selection-add-to-chat"]')).toBeNull()
  })

  it('enableQuoteToChat=false 时不出现选中浮层', async () => {
    const { container } = render(<MentionMarkdown text="正文内容" names={[]} enableQuoteToChat={false} />)
    containerEl = container.querySelector('p')!.parentElement as HTMLDivElement
    setupSelection({ text: '正文', inside: true })
    await triggerSelect()
    expect(document.querySelector('[data-testid="echo-selection-add-to-chat"]')).toBeNull()
  })

  it('浮层与选区同一行高度并紧贴选区右侧（top 垂直居中于选区行、left 为 rect.right+8）', async () => {
    const { container } = render(<MentionMarkdown text="正文内容" names={[]} />)
    containerEl = container.querySelector('p')!.parentElement as HTMLDivElement
    setupSelection({ text: '正文', inside: true, top: 200 })
    // 覆盖 left/right/width/height 精确值
    const fakeRect = { top: 200, bottom: 222, left: 100, width: 80, height: 22, right: 180, x: 100, y: 200, toJSON: () => ({}) } as DOMRect
    const base = window.getSelection() as any
    window.getSelection = vi.fn(() => ({ ...base, getRangeAt: () => ({ getBoundingClientRect: () => fakeRect }) })) as any
    await triggerSelect()
    const btn = document.querySelector<HTMLButtonElement>('[data-testid="echo-selection-add-to-chat"]')!
    expect(btn).toBeTruthy()
    // top = 200 + 22/2 - 24/2 = 199（同行，而非上一行 166）；left = 180 + 8 = 188
    expect(Number.parseInt(btn.style.top, 10)).toBe(199)
    expect(Number.parseInt(btn.style.left, 10)).toBe(188)
  })
})

