import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ patchState: vi.fn() }))
vi.mock('@/lib/ipc', () => ({
  ipc: new Proxy({ patchState: mocks.patchState }, {
    get: (target, key) => (target as Record<PropertyKey, unknown>)[key] ?? vi.fn(),
  }),
}))

import { useStore } from '../src/store'
const patchState = mocks.patchState

describe('content pins store', () => {
  beforeEach(() => {
    patchState.mockReset()
    patchState.mockResolvedValue(undefined)
  })

  it('toggles and reorders pins while persisting the latest snapshot', async () => {
    const scope = 'books'
    const first = `store-first-${Date.now()}`
    const second = `store-second-${Date.now()}`
    await useStore.getState().toggleContentPin(scope, first)
    await useStore.getState().toggleContentPin(scope, second)
    expect(useStore.getState().contentPins[scope]).toEqual(expect.arrayContaining([first, second]))
    await useStore.getState().reorderContentPins(scope, [second, first])
    expect(useStore.getState().contentPins.order[scope][0]).toBe(second)
    expect(patchState).toHaveBeenLastCalledWith({ contentPins: useStore.getState().contentPins })
  })

  it('rolls back to the last confirmed snapshot when the final write fails', async () => {
    const scope = 'books'
    const confirmedKey = `store-confirmed-${Date.now()}`
    await useStore.getState().toggleContentPin(scope, confirmedKey)
    const confirmed = useStore.getState().contentPins
    patchState.mockRejectedValueOnce(new Error('disk full'))
    await useStore.getState().toggleContentPin(scope, 'store-failed-write')
    expect(useStore.getState().contentPins).toEqual(confirmed)
    expect(useStore.getState().toast?.message).toContain('置顶保存失败')
  })

  it('migrates writing pin keys on rename and removes them after delete', async () => {
    const oldPath = `writing/old-${Date.now()}.md`
    const newPath = `writing/new-${Date.now()}.md`
    await useStore.getState().toggleContentPin('writingFiles', oldPath)
    await useStore.getState().writingRenamed(oldPath, newPath)
    expect(useStore.getState().contentPins.writingFiles).toContain(newPath)
    expect(useStore.getState().contentPins.writingFiles).not.toContain(oldPath)
    await useStore.getState().writingDeleted(newPath)
    expect(useStore.getState().contentPins.writingFiles).not.toContain(newPath)
  })

  it('removes a book pin after the book is deleted', async () => {
    const dir = `book-delete-${Date.now()}`
    await useStore.getState().toggleContentPin('books', dir)
    await useStore.getState().removeBook(dir)
    expect(useStore.getState().contentPins.books).not.toContain(dir)
  })

  it('migrates a study topic pin when the topic is renamed', async () => {
    const oldName = `study-old-${Date.now()}`
    const newName = `study-new-${Date.now()}`
    await useStore.getState().toggleContentPin('studyTopics', oldName)
    useStore.setState({ loadGroups: vi.fn().mockResolvedValue(undefined), rescanLibrary: vi.fn().mockResolvedValue(undefined) })
    await useStore.getState().renameTopic(oldName, newName)
    expect(useStore.getState().contentPins.studyTopics).toContain(newName)
    expect(useStore.getState().contentPins.studyTopics).not.toContain(oldName)
  })
})
