import { describe, expect, it, vi, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import {
  MAIN_WINDOW_BACKGROUND,
  mainWindowVisibilityOptions,
  bindMainWindowReadyReveal,
} from '@electron/lib/window-chrome'

const ROOT = path.resolve(__dirname, '..')

function staticImportsOf(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const out: string[] = []
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const ic = stmt.importClause
      if (ic?.isTypeOnly) continue
      if (ic?.namedBindings && ts.isNamedImports(ic.namedBindings) && ic.namedBindings.elements.every(e => e.isTypeOnly)) continue
      out.push(stmt.moduleSpecifier.text)
    } else if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && !stmt.isTypeOnly) {
      out.push(stmt.moduleSpecifier.text)
    }
  }
  return out
}

function resolveLocal(fromFile: string, spec: string): string | null {
  let base: string | null = null
  if (spec.startsWith('@/')) base = path.join(ROOT, 'src', spec.slice(2))
  else if (spec.startsWith('@shared/')) base = path.join(ROOT, 'src/types', spec.slice(8))
  else if (spec.startsWith('@electron/')) base = path.join(ROOT, 'electron', spec.slice(10))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec)
  if (!base) return null
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}.d.ts`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return path.resolve(cand)
  }
  return null
}

function staticClosure(entry: string): string[] {
  const seen = new Set<string>()
  const stack = [path.resolve(entry)]
  while (stack.length) {
    const f = stack.pop()!
    if (seen.has(f) || !fs.existsSync(f)) continue
    seen.add(f)
    for (const spec of staticImportsOf(f)) {
      const r = resolveLocal(f, spec)
      if (r) stack.push(r)
    }
  }
  return [...seen]
}

describe('Echo 首屏静态依赖闭包瘦身门禁', () => {
  it('Echo.tsx 不静态 import 重弹窗/设置/配置页，首屏闭包不含 electron/ 源码或重弹窗模块', () => {
    const echoFile = path.join(ROOT, 'src/pages/Echo.tsx')
    const direct = staticImportsOf(echoFile)
    const bannedSpecs = [
      '@/pages/Settings',
      '@/components/settings/SettingsNav',
      '@/components/echo/EchoConfigPanel',
      '@/components/echo/team/AgentEditorModal',
      '@/components/echo/EchoOnboardingModal',
      '@/components/echo/team/EchoAgentConfigPage',
      '@/components/echo/team/EchoSidePanel',
    ]
    for (const spec of bannedSpecs) expect(direct).not.toContain(spec)

    const closure = staticClosure(echoFile)
    const rel = closure.map(f => path.relative(ROOT, f).replace(/\\/g, '/'))
    expect(rel.filter(p => p.startsWith('electron/'))).toEqual([])
    for (const banned of [
      'src/pages/Settings.tsx',
      'src/components/echo/EchoConfigPanel.tsx',
      'src/components/echo/team/AgentEditorModal.tsx',
      'src/components/echo/team/EchoAgentConfigPage.tsx',
      'src/components/echo/team/EchoSidePanel.tsx',
      'src/components/echo/team/agent-form/ModelSkillsToolsSections.tsx',
    ]) {
      expect(rel).not.toContain(banned)
    }
  })

  it('主聊天 EchoTeamRoomMain 静态闭包不含 EchoSidePanel，tools-defs 保持纯共享数据单一来源', () => {
    const room = staticClosure(path.join(ROOT, 'src/components/echo/team/EchoTeamRoomMain.tsx'))
      .map(f => path.relative(ROOT, f).replace(/\\/g, '/'))
    expect(room).not.toContain('src/components/echo/team/EchoSidePanel.tsx')
    expect(room).not.toContain('src/components/article-assistant/BrowserPanel.tsx')
  })
})

describe('主窗口启动防棕底揭示行为', () => {
  afterEach(() => { vi.useRealTimers() })

  function fakeWindow() {
    const listeners: Record<string, Array<() => void>> = {}
    const wcListeners: Record<string, Array<() => void>> = {}
    return {
      show: vi.fn(),
      maximize: vi.fn(),
      isMaximized: vi.fn(() => false),
      isDestroyed: vi.fn(() => false),
      once: (ev: string, cb: () => void) => { (listeners[ev] ||= []).push(cb) },
      webContents: { on: (ev: string, cb: () => void) => { (wcListeners[ev] ||= []).push(cb) } },
      emit: (ev: string) => (listeners[ev] || []).forEach(cb => cb()),
      emitWc: (ev: string) => (wcListeners[ev] || []).forEach(cb => cb()),
    }
  }

  it('窗口创建时不立即 show，backgroundColor 为 #1a1410，ready-to-show 才最大化并 show 且只一次', () => {
    expect(mainWindowVisibilityOptions(false)).toMatchObject({ show: false, skipTaskbar: false, backgroundColor: '#1a1410' })
    expect(MAIN_WINDOW_BACKGROUND).toBe('#1a1410')
    const w = fakeWindow()
    bindMainWindowReadyReveal(w as never, { isE2ESilent: false })
    expect(w.show).not.toHaveBeenCalled()
    w.emit('ready-to-show')
    expect(w.maximize).toHaveBeenCalledTimes(1)
    expect(w.show).toHaveBeenCalledTimes(1)
    w.emitWc('did-finish-load')
    w.emit('ready-to-show')
    expect(w.show).toHaveBeenCalledTimes(1)
  })

  it('ready-to-show 异常不触发时，did-finish-load 后短超时兜底 reveal；E2E silent 永不主动 show', () => {
    vi.useFakeTimers()
    const w = fakeWindow()
    bindMainWindowReadyReveal(w as never, { isE2ESilent: false, fallbackDelayMs: 1200 })
    w.emitWc('did-finish-load')
    expect(w.show).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1200)
    expect(w.show).toHaveBeenCalledTimes(1)

    const silent = fakeWindow()
    bindMainWindowReadyReveal(silent as never, { isE2ESilent: true, fallbackDelayMs: 100 })
    silent.emit('ready-to-show')
    silent.emitWc('did-finish-load')
    vi.advanceTimersByTime(500)
    expect(silent.show).not.toHaveBeenCalled()
  })
})
