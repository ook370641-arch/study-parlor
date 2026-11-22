import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SessionFileContent } from '@/components/study/SessionFileContent'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    readSessionFile: vi.fn().mockResolvedValue({
      content: '---\ntitle: 测试报告\ntype: progress\ncreated: 2026-11-22\n---\n\n正文',
      mimeType: 'text/markdown',
    }),
  },
}))

describe('SessionFileContent', () => {
  it('aligns the report header with the centered study reading column', async () => {
    render(<SessionFileContent dirName="memory" sessionNumber={1} fileName="学习报告.md" title="测试报告" />)
    await screen.findByText('学习卷宗')
    const header = document.querySelector('.report-header')
    expect(header).not.toBeNull()
    expect(header?.closest('.study-session-file')).not.toBeNull()
    expect(header?.closest('.study-session-file')).toHaveClass('briefing-article-body', 'px-8')
  })
})
