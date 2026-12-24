import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { executeEchoTool } from '@electron/lib/echo/tools'
import { ensureEchoWorkspace, getEchoDir, saveEchoSettings } from '@electron/lib/echo/storage'

// 独立于 loop.ts 的工具执行层安全测试：即使后续会话架构调整 loop，工具禁用拦截与技能规则仍持续受保护。
describe('Echo 工具执行层安全边界（独立于 loop）', () => {
  let lib: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-tool-safety-'))
    ensureEchoWorkspace(lib)
  })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('W2a 执行层拦截：即使模型幻觉强发已停用工具也不写盘', async () => {
    const { saveEchoSettings } = await import('@electron/lib/echo/storage')
    saveEchoSettings(lib, { disabledTools: ['save_todos'] })
    const res = await executeEchoTool(
      { id: 'x1', name: 'save_todos', args: { items: ['不该写入的待办'] } },
      { libraryPath: lib },
    )
    expect(res.isError).toBe(true)
    expect(res.modelText).toContain('停用')
    expect(res.modelText).toContain('拒绝执行')
    const todosPath = path.join(getEchoDir(lib), 'todos.json')
    const savedTodos = fs.existsSync(todosPath) ? JSON.parse(fs.readFileSync(todosPath, 'utf8')) : []
    expect(savedTodos).toEqual([])

    // 对照：未停用 ctx 传入空禁用表时不应误拦截
    const allowed = await executeEchoTool(
      { id: 'x2', name: 'save_todos', args: { items: ['正常待办'] } },
      { libraryPath: lib, disabledTools: [] } as never,
    )
    expect(allowed.isError).toBe(false)
  })

  it('执行层同样保护新挂载的语音工具不被绕过停用开关', async () => {
    saveEchoSettings(lib, { disabledTools: ['listen_audio_segment'] })
    const res = await executeEchoTool(
      { id: 's-audio', name: 'listen_audio_segment', args: { material_id: 'mat-1234', start_sec: 0, end_sec: 30 } },
      { libraryPath: lib },
    )
    expect(res.isError).toBe(true)
    expect(res.modelText).toContain('停用')
  })
})
