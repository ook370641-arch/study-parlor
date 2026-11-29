// updateNotepadItem：行内编辑落库——内容/分类可改，文本变更时短标题重算
import { beforeEach, describe, it, expect, vi } from 'vitest'
import type { NotepadItem, NotepadLogEntry } from '@shared/index'

vi.mock('@/lib/ipc', () => ({ ipc: { patchState: vi.fn(), getState: vi.fn() } }))

import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'

beforeEach(() => {
  vi.mocked(ipc.patchState).mockClear()
  vi.mocked(ipc.getState).mockReset()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(resolvePromise => { resolve = resolvePromise })
  return { promise, resolve }
}

describe('updateNotepadItem', () => {
  it('改内容和分类，短标题随文本重算', () => {
    useStore.setState({
      notepadItems: [
        { id: 'a', title: '旧标题', text: '旧内容', category: 'feature', createdAt: '2026-10-22T00:00:00Z' },
        { id: 'b', title: '别动我', text: '另一条', category: 'bug', createdAt: '2026-10-22T00:00:00Z' },
      ],
    } as any)

    useStore.getState().updateNotepadItem('a', { text: '新内容', category: 'bug' })

    const [a, b] = useStore.getState().notepadItems
    expect(a.text).toBe('新内容')
    expect(a.category).toBe('bug')
    expect(a.title).toBe('新内容')
    expect(b.text).toBe('另一条')
  })

  it('只改分类时标题保持', () => {
    useStore.setState({
      notepadItems: [
        { id: 'a', title: '旧标题', text: '旧内容', category: 'feature', createdAt: '2026-10-22T00:00:00Z' },
      ],
    } as any)

    useStore.getState().updateNotepadItem('a', { category: 'improvement' })

    const [a] = useStore.getState().notepadItems
    expect(a.category).toBe('improvement')
    expect(a.title).toBe('旧标题')
  })

  it('编辑待办可保存图片并清空文字', () => {
    useStore.setState({
      notepadItems: [{ id: 'a', title: '旧标题', text: '旧内容', category: 'feature', createdAt: '2026-10-22T00:00:00Z' }],
    } as any)
    const images = ['data:image/png;base64,EDIT_IMAGE']

    useStore.getState().updateNotepadItem('a', { text: '', images })

    expect(useStore.getState().notepadItems[0]).toMatchObject({ text: '', images })
    expect(vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0].notepadItems?.[0].images).toEqual(images)
  })
})

describe('记事板 claim 写回隔离', () => {
  const claim = { claimedBy: 'codex/a', claimedAt: '2026-11-11T01:00:00Z' }
  const claimedItem = (): NotepadItem => ({
    id: 'a',
    title: '已认领',
    text: '已认领',
    category: 'feature',
    createdAt: '2026-11-11T00:00:00Z',
    claim,
  })
  const otherItem = (): NotepadItem => ({
    id: 'b',
    text: '另一条',
    category: 'bug',
    createdAt: '2026-11-11T00:00:00Z',
  })

  it('新增待办时旧条目的 claim 只留在内存', () => {
    useStore.setState({ notepadItems: [claimedItem()] } as any)

    useStore.getState().addNotepadItem('新待办', 'feature')

    const patch = vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0]
    expect(patch?.notepadItems?.[0]).not.toHaveProperty('claim')
    expect(useStore.getState().notepadItems[0].claim).toEqual(claim)
  })

  it('更新待办时 claim 只留在内存', () => {
    useStore.setState({ notepadItems: [claimedItem()] } as any)

    useStore.getState().updateNotepadItem('a', { text: '更新后' })

    const patch = vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0]
    expect(patch?.notepadItems?.[0]).not.toHaveProperty('claim')
    expect(useStore.getState().notepadItems[0].claim).toEqual(claim)
  })

  it('归档时 items 和 log 的写回都不含 claim', () => {
    useStore.setState({ notepadItems: [claimedItem()], notepadLog: [] } as any)

    useStore.getState().resolveNotepadItem('a')

    const patch = vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0]
    expect(patch?.notepadLog?.[0]).not.toHaveProperty('claim')
    expect(useStore.getState().notepadLog[0].claim).toEqual(claim)
  })

  it('删除其他待办时保留内存 claim 但不写回', () => {
    useStore.setState({ notepadItems: [claimedItem(), otherItem()] } as any)

    useStore.getState().deleteNotepadItem('b')

    const patch = vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0]
    expect(patch?.notepadItems?.[0]).not.toHaveProperty('claim')
    expect(useStore.getState().notepadItems[0].claim).toEqual(claim)
  })

  it('移动待办时 claim 只留在内存', () => {
    useStore.setState({ notepadItems: [claimedItem(), otherItem()] } as any)

    useStore.getState().moveNotepadItem('b', 0)

    const patch = vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0]
    expect(patch?.notepadItems?.[1]).not.toHaveProperty('claim')
    expect(useStore.getState().notepadItems[1].claim).toEqual(claim)
  })
})

describe('已完成条目恢复与删除', () => {
  const resolvedEntry = (): NotepadLogEntry => ({
    id: 'done',
    title: '误完成条目',
    text: '误完成条目',
    category: 'improvement',
    createdAt: '2026-11-14T00:00:00Z',
    resolvedAt: '2026-11-14T01:00:00Z',
    source: 'user',
    comments: [{ id: 'comment', text: '保留这条反馈', createdAt: '2026-11-14T01:30:00Z' }],
  })

  it('恢复到待办首位，保留评论并原子写回两个数组', () => {
    const pending: NotepadItem = { id: 'pending', text: '原有待办', category: 'feature', createdAt: '2026-11-14T00:30:00Z' }
    useStore.setState({ notepadItems: [pending], notepadLog: [resolvedEntry()] } as any)

    useStore.getState().restoreNotepadItem('done')

    expect(useStore.getState().notepadItems.map(item => item.id)).toEqual(['done', 'pending'])
    expect(useStore.getState().notepadItems[0].comments).toEqual(resolvedEntry().comments)
    expect(useStore.getState().notepadItems[0]).not.toHaveProperty('resolvedAt')
    expect(useStore.getState().notepadItems[0]).not.toHaveProperty('source')
    expect(useStore.getState().notepadLog).toEqual([])
    const patch = vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0]
    expect(patch?.notepadItems?.map(item => item.id)).toEqual(['done', 'pending'])
    expect(patch?.notepadLog).toEqual([])
  })

  it('删除档案不影响待办，未知 id 不写回', () => {
    const pending: NotepadItem = { id: 'pending', text: '原有待办', category: 'feature', createdAt: '2026-11-14T00:30:00Z' }
    useStore.setState({ notepadItems: [pending], notepadLog: [resolvedEntry()] } as any)

    useStore.getState().deleteNotepadLogEntry('done')

    expect(useStore.getState().notepadItems).toEqual([pending])
    expect(useStore.getState().notepadLog).toEqual([])
    expect(vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0]).toEqual({ notepadLog: [] })

    vi.mocked(ipc.patchState).mockClear()
    useStore.getState().deleteNotepadLogEntry('missing')
    useStore.getState().restoreNotepadItem('missing')
    expect(ipc.patchState).not.toHaveBeenCalled()
  })
})

describe('refreshNotepad 过期快照隔离', () => {
  const snapshotItem = (id: string, text: string): NotepadItem => ({
    id,
    text,
    category: 'feature',
    createdAt: '2026-11-11T00:00:00Z',
  })

  it('刷新等待期间新增的本地条目不被旧快照覆盖', async () => {
    const response = deferred<any>()
    vi.mocked(ipc.getState).mockReturnValue(response.promise)
    useStore.setState({ notepadItems: [snapshotItem('initial', '初始')], notepadLog: [], coverNotepad: '' })

    const refreshing = useStore.getState().refreshNotepad()
    useStore.getState().addNotepadItem('本地新增', 'feature')
    const localItems = useStore.getState().notepadItems
    response.resolve({ coverNotepad: '', notepadItems: [snapshotItem('remote-stale', '旧快照')], notepadLog: [] })
    await refreshing

    expect(useStore.getState().notepadItems).toEqual(localItems)
  })

  it('多次刷新乱序返回时只有后启动请求的快照生效', async () => {
    const firstResponse = deferred<any>()
    const secondResponse = deferred<any>()
    vi.mocked(ipc.getState).mockReturnValueOnce(firstResponse.promise).mockReturnValueOnce(secondResponse.promise)
    useStore.setState({ notepadItems: [snapshotItem('initial', '初始')], notepadLog: [], coverNotepad: '' })

    const firstRefresh = useStore.getState().refreshNotepad()
    const secondRefresh = useStore.getState().refreshNotepad()
    secondResponse.resolve({ coverNotepad: '', notepadItems: [snapshotItem('remote-new', '新快照')], notepadLog: [] })
    await secondRefresh
    expect(useStore.getState().notepadItems.map(item => item.id)).toEqual(['remote-new'])

    firstResponse.resolve({ coverNotepad: '', notepadItems: [snapshotItem('remote-stale', '旧快照')], notepadLog: [] })
    await firstRefresh

    expect(useStore.getState().notepadItems.map(item => item.id)).toEqual(['remote-new'])
  })
})

describe('saveNotepadComment', () => {
  it('输入即写入未完成评论，再次输入更新同一条而不重复新增', () => {
    useStore.setState({
      notepadLog: [{
        id: 'done',
        title: '已完成',
        text: '原始需求',
        category: 'improvement',
        createdAt: '2026-11-01T00:00:00.000Z',
        resolvedAt: '2026-11-02T00:00:00.000Z',
        source: 'agent',
      }],
    } as any)

    useStore.getState().saveNotepadComment('done', 'comment-draft', '还需要')

    const comment = useStore.getState().notepadLog[0].comments?.[0]
    expect(comment).toMatchObject({ id: 'comment-draft', text: '还需要', createdAt: expect.any(String) })
    expect(comment?.resolvedAt).toBeUndefined()
    expect(comment?.resolution).toBeUndefined()
    expect(ipc.patchState).toHaveBeenCalledWith({
      notepadLog: [expect.objectContaining({ id: 'done', comments: [expect.objectContaining({ text: '还需要' })] })],
    })

    useStore.getState().saveNotepadComment('done', 'comment-draft', '还需要补充说明')
    const comments = useStore.getState().notepadLog[0].comments
    expect(comments).toHaveLength(1)
    expect(comments?.[0]).toMatchObject({ id: 'comment-draft', text: '还需要补充说明', createdAt: comment?.createdAt })
  })

  it('清空已有评论时移除记录并持久化', () => {
    useStore.setState({
      notepadLog: [{
        id: 'done-delete',
        title: '已完成',
        text: '原始需求',
        category: 'improvement',
        createdAt: '2026-11-01T00:00:00.000Z',
        resolvedAt: '2026-11-02T00:00:00.000Z',
        source: 'agent',
        comments: [{ id: 'comment-delete', text: '待删除', createdAt: '2026-11-03T00:00:00.000Z' }],
      }],
    } as any)

    useStore.getState().saveNotepadComment('done-delete', 'comment-delete', '   ')

    expect(useStore.getState().notepadLog[0].comments).toEqual([])
    expect(ipc.patchState).toHaveBeenCalledWith({
      notepadLog: [expect.objectContaining({ id: 'done-delete', comments: [] })],
    })
  })

  it('评论图片随评论持久化，仅图片的评论也保留', () => {
    useStore.setState({
      notepadLog: [{
        id: 'done-images', text: '已完成', category: 'bug', createdAt: '2026-11-01T00:00:00Z',
        resolvedAt: '2026-11-02T00:00:00Z', source: 'agent',
      }],
    } as any)
    const images = ['data:image/png;base64,COMMENT_IMAGE']

    useStore.getState().saveNotepadComment('done-images', 'comment-images', '', images)

    expect(useStore.getState().notepadLog[0].comments?.[0]).toMatchObject({ id: 'comment-images', text: '', images })
    expect(vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0].notepadLog?.[0].comments?.[0].images).toEqual(images)
  })

  it('旧三参数空调用仍删除带图评论', () => {
    useStore.setState({
      notepadLog: [{
        id: 'done-legacy-delete', text: '已完成', category: 'bug', createdAt: '2026-11-01T00:00:00Z',
        resolvedAt: '2026-11-02T00:00:00Z', source: 'agent',
        comments: [{
          id: 'comment-legacy-delete', text: '待删除', createdAt: '2026-11-03T00:00:00Z',
          images: ['data:image/png;base64,DELETE_IMAGE'],
        }],
      }],
    } as any)

    useStore.getState().saveNotepadComment('done-legacy-delete', 'comment-legacy-delete', '')

    expect(useStore.getState().notepadLog[0].comments).toEqual([])
    expect(vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0].notepadLog?.[0].comments).toEqual([])
  })

  it('编辑评论文字但未传图片时保留已处理状态和图片', () => {
    useStore.setState({
      notepadLog: [{
        id: 'done-preserve', text: '已完成', category: 'bug', createdAt: '2026-11-01T00:00:00Z',
        resolvedAt: '2026-11-02T00:00:00Z', source: 'agent',
        comments: [{
          id: 'comment-preserve', text: '原文', createdAt: '2026-11-03T00:00:00Z',
          resolvedAt: '2026-11-04T00:00:00Z', resolution: '已处理', images: ['data:image/png;base64,KEEP_IMAGE'],
        }],
      }],
    } as any)

    useStore.getState().saveNotepadComment('done-preserve', 'comment-preserve', '修改文字')

    expect(useStore.getState().notepadLog[0].comments?.[0]).toMatchObject({
      text: '修改文字', resolvedAt: '2026-11-04T00:00:00Z', resolution: '已处理',
      images: ['data:image/png;base64,KEEP_IMAGE'],
    })
  })
})

describe('记事板图片附件持久化', () => {
  it('只有图片也能新增并持久化条目', () => {
    const images = ['data:image/png;base64,ONLY_IMAGE']
    useStore.setState({ notepadItems: [] } as any)

    useStore.getState().addNotepadItem('', 'bug', images)

    expect(useStore.getState().notepadItems[0]).toMatchObject({ text: '', title: '图片需求', images })
    expect(vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0].notepadItems?.[0].images).toEqual(images)
  })

  it('新增条目保存图片字段', () => {
    const images = ['data:image/png;base64,NEW_IMAGE']
    useStore.setState({ notepadItems: [] } as any)

    useStore.getState().addNotepadItem('带图需求', 'bug', images)

    expect(useStore.getState().notepadItems[0].images).toEqual(images)
    expect(vi.mocked(ipc.patchState).mock.calls.at(-1)?.[0].notepadItems?.[0].images).toEqual(images)
  })

  it('档案恢复待办时保留图片', () => {
    const entry: NotepadLogEntry = {
      id: 'done-image', text: '带图档案', category: 'bug', createdAt: '2026-11-20T00:00:00Z',
      resolvedAt: '2026-11-21T00:00:00Z', source: 'agent', images: ['data:image/png;base64,RESTORE_IMAGE'],
    }
    useStore.setState({ notepadItems: [], notepadLog: [entry] } as any)

    useStore.getState().restoreNotepadItem(entry.id)

    expect(useStore.getState().notepadItems[0].images).toEqual(entry.images)
  })
})
