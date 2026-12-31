import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { LoadingScreen } from '@/components/LoadingScreen'

const STYLE_KEYS = [
  'position', 'width', 'height', 'left', 'top', 'right', 'bottom',
  'transform', 'transformOrigin', 'border', 'borderRadius', 'opacity',
  'background', 'backgroundColor', 'filter', 'boxShadow', 'color',
  'fontSize', 'letterSpacing', 'transition', 'pointerEvents',
]

function snapshotStyles(el: HTMLElement) {
  const out: Record<string, string> = {}
  for (const key of STYLE_KEYS) out[key] = el.style[key as keyof CSSStyleDeclaration] as string
  return out
}

describe('原生 #loading-splash 与原版 LoadingScreen 1:1 同构', () => {
  afterEach(() => {
    cleanup()
    delete (window as unknown as Record<string, unknown>).api
    delete (window as unknown as Record<string, unknown>).__splashBootUnsub
  })

  it.each([[0, '注册服务'], [20, '加载模型配置'], [45, '扫描学习库'], [70, '初始化状态'], [95, '就绪']] as const)(
    'progress=%i 下原生 splash 与真实订阅驱动的 LoadingScreen 所有加载元素内联样式完全一致',
    (p, stage) => {
    const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8')
    const scriptBody = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
    expect(scriptBody).toBeTruthy()

    document.body.innerHTML = '<div id="loading-splash"></div><div id="react-host"></div>'
    const progressListeners = new Set<(s: string, p: number) => void>()
    const api = {
      onBootProgress: (cb: (s: string, p: number) => void) => {
        progressListeners.add(cb)
        return () => progressListeners.delete(cb)
      },
      bootStart: vi.fn(() => new Promise(() => {})),
      onBootComplete: () => () => {},
    }
    ;(window as unknown as Record<string, unknown>).api = api
    new Function('window', 'document', scriptBody!)(window, document)

    render(<LoadingScreen />, { container: document.getElementById('react-host')! })
    // 原生 splash 与 React LoadingScreen 各自独立订阅同一真实进度事件，接收完全相同的 stage/p
    act(() => {
      progressListeners.forEach(cb => cb(stage, p))
    })

    const splash = document.getElementById('loading-splash')!
    const nativeVeilBg = splash.children[0] as HTMLElement
    const nativeLayer = splash.children[1] as HTMLElement
    const reactRoot = document.querySelector('[data-testid="loading-screen-root"]') as HTMLElement
    const reactVeilBg = reactRoot.querySelector('[data-testid="loading-veil-bg"]') as HTMLElement
    const reactLayer = reactRoot.querySelector('[data-testid="loading-veil-elements"]') as HTMLElement

    expect(nativeVeilBg.style.backgroundColor).toBe(reactVeilBg.style.backgroundColor)
    expect(nativeLayer.style.background).toBe(reactLayer.style.background)
    expect(nativeLayer.children.length).toBe(reactLayer.children.length)
    expect(nativeLayer.children.length).toBeGreaterThan(35)

    for (let i = 0; i < nativeLayer.children.length; i++) {
      const n = nativeLayer.children[i] as HTMLElement
      const r = reactLayer.children[i] as HTMLElement
      expect(snapshotStyles(n), `child[${i}]`).toEqual(snapshotStyles(r))
      expect(n.textContent).toBe(r.textContent)
    }
    },
  )
})
