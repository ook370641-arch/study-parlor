import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

const state = vi.hoisted(() => ({ chatOpen: false, writingBrowserOpen: false }))

vi.mock('@/store', () => ({
  useStore: (selector: (s: unknown) => unknown) =>
    selector({
      assistantSession: state.chatOpen ? { isOpen: true } : null,
      currentPage: 'briefing',
      briefingSource: 'writing',
      writingAssistantOpen: state.writingBrowserOpen,
      writingPanelMode: state.writingBrowserOpen ? 'browser' : 'assistant',
      notepadOpen: false,
      setNotepadOpen: vi.fn(),
    }),
}))
vi.mock('@/components/NotepadPanel', () => ({
  NotepadPanel: ({ placement }: { placement?: 'left' | 'right' }) => (
    <div data-testid="notepad-panel-props" data-placement={placement} />
  ),
}))

import { NotepadFab } from '@/components/NotepadFab'

afterEach(() => {
  cleanup()
  state.chatOpen = false
  state.writingBrowserOpen = false
})

describe('NotepadFab 固定位置', () => {
  it.each([
    ['默认状态', false, false],
    ['旁注打开时', true, false],
    ['写作浏览器打开时', false, true],
  ])('%s也常驻右下角', (_name, chatOpen, writingBrowserOpen) => {
    state.chatOpen = chatOpen
    state.writingBrowserOpen = writingBrowserOpen
    render(<NotepadFab />)

    expect(screen.getByTestId('notepad-fab-button')).toHaveClass('right-5')
    expect(screen.getByTestId('notepad-fab-button')).not.toHaveClass('left-5')
    expect(screen.getByTestId('notepad-panel-props')).toHaveAttribute('data-placement', 'right')
  })
})
