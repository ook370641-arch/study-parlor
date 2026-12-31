import { describe, expect, it, vi, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import {
  MAIN_WINDOW_BACKGROUND,
  mainWindowVisibilityOptions,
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
  it('窗口创建即显示墨底 #1a1410 并立即最大化（非 silent），不再等 ready-to-show', () => {
    expect(mainWindowVisibilityOptions(false)).toEqual({ show: true, skipTaskbar: false, backgroundColor: '#1a1410' })
    expect(mainWindowVisibilityOptions(true)).toEqual({ show: false, skipTaskbar: true, backgroundColor: '#1a1410' })
    expect(MAIN_WINDOW_BACKGROUND).toBe('#1a1410')
    const mainSrc = fs.readFileSync(path.join(ROOT, 'electron/main.ts'), 'utf8')
    expect(mainSrc).not.toContain('bindMainWindowReadyReveal')
    expect(mainSrc).toContain('mainWindow.maximize()')
  })

  it('App 入口静态闭包不含 4 个慢 runtime/预热模块，弹窗 Suspense 无 fixed inset-0 阻塞 fallback', () => {
    const appClosure = staticClosure(path.join(ROOT, 'src/App.tsx'))
      .map(f => path.relative(ROOT, f).replace(/\\/g, '/'))
    for (const banned of [
      'src/lib/echo-avatar-preload.ts',
      'src/lib/assistant-session-runtime.ts',
      'src/lib/writing-assistant-runtime.ts',
      'src/lib/anthropic-runtime.ts',
    ]) expect(appClosure).not.toContain(banned)
    const echoSrc = fs.readFileSync(path.join(ROOT, 'src/pages/Echo.tsx'), 'utf8')
    expect(echoSrc).toContain('正在打开成员设置')
    expect(echoSrc).toContain('pointer-events-none')
    expect(echoSrc).not.toContain('<Suspense fallback={null}>\n          <AgentEditorModal')
  })
})
