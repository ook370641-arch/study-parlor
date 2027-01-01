import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react'
import { EchoPersonRenameEntry } from '../src/components/echo/EchoPersonRenameEntry'
import { useStore } from '../src/store'

describe('EchoPersonRenameEntry：独立改名入口 chip / icon 与 portal 浮层', () => {
  beforeEach(() => {
    useStore.setState({ briefingTheme: 'academic' } as any)
  })
  afterEach(() => {
    cleanup()
    delete (window as any).api
  })

  it('chip 默认显示人名并带 title；icon variant 渲染线性 SVG 与 aria-label', () => {
    render(<><EchoPersonRenameEntry from="Harver" /><EchoPersonRenameEntry from="方迪" variant="icon" /></>)
    const chips = screen.getAllByTestId('echo-person-rename-entry')
    expect(chips[0].textContent).toBe('Harver')
    expect(chips[0].getAttribute('title')).toBe('点击修正人名')
    expect(chips[1].getAttribute('variant') || chips[1].getAttribute('data-variant')).toBe('icon')
    expect(chips[1].getAttribute('aria-label')).toBe('修正人名：方迪')
    expect(chips[1].querySelector('svg')).toBeTruthy()
  })

  it('传入 from：旧名只读展示、不渲染可编辑 from input、自动聚焦正确名字框、关系备注 placeholder 与底部说明正确', async () => {
    const api = { echoRenamePerson: vi.fn(async () => ({ ok: true, people: [], replacedCount: 2 })), echoListPeople: vi.fn(async () => []) }
    ;(window as any).api = api
    render(<EchoPersonRenameEntry from="Harver" cardId="c1" materialId="m1" people={[{ name: '哈珀', updatedAt: '' }, { name: '方迪', updatedAt: '' }, { name: '哈珀', updatedAt: '' }]} />)
    fireEvent.click(screen.getByTestId('echo-person-rename-entry'))

    const pop = screen.getByTestId('echo-person-rename-entry-popover')
    expect(pop.parentElement).toBe(document.body)
    expect(screen.queryByTestId('echo-person-rename-entry-from')).toBeNull()
    expect(screen.getByTestId('echo-person-rename-entry-from-readonly').textContent).toContain('Harver')
    expect(screen.queryByTestId('echo-person-rename-entry-speaker-hint')).toBeNull()

    const noteInput = screen.getByTestId('echo-person-rename-entry-note') as HTMLInputElement
    expect(noteInput.getAttribute('placeholder')).toBe('老板的技术合伙人')
    expect(pop.textContent).toContain('同步更新事件卡、待办和对应摘要，不改动原话引用。')

    const dl = screen.getByTestId('echo-person-rename-entry-datalist')
    expect(dl.querySelectorAll('option').length).toBe(2)
    const toInput = screen.getByTestId('echo-person-rename-entry-to') as HTMLInputElement
    expect(toInput.getAttribute('list')).toBe(dl.id)

    await act(async () => { await new Promise(r => setTimeout(r, 20)) })
    expect(document.activeElement).toBe(toInput)

    // 提交 from 固定等于 props.from
    fireEvent.change(toInput, { target: { value: '哈珀' } })
    fireEvent.change(noteInput, { target: { value: '外部顾问' } })
    fireEvent.click(screen.getByTestId('echo-person-rename-entry-submit'))
    await waitFor(() => expect(api.echoRenamePerson).toHaveBeenCalledTimes(1))
    expect(api.echoRenamePerson).toHaveBeenCalledWith({ from: 'Harver', to: '哈珀', note: '外部顾问', rememberAlias: true, materialId: 'm1', cardId: 'c1' })
    await waitFor(() => expect(screen.queryByTestId('echo-person-rename-entry-popover')).toBeNull())
  })

  it('说话人标签只读时显示「若这是你本人可填我」提示，onRenamed 成功回调并短暂显示已修正', async () => {
    const result = { ok: true as const, people: [], replacedCount: 1 }
    const onRenamed = vi.fn()
    ;(window as any).api = { echoRenamePerson: vi.fn(async () => result) }
    render(<EchoPersonRenameEntry from="说话人4" onRenamed={onRenamed} />)
    fireEvent.click(screen.getByTestId('echo-person-rename-entry'))
    expect(screen.getByTestId('echo-person-rename-entry-speaker-hint').textContent).toContain('若这是你本人，正确名字可填「我」')
    expect(screen.getByTestId('echo-person-rename-entry-from-readonly').textContent).toContain('映射为')

    fireEvent.change(screen.getByTestId('echo-person-rename-entry-to'), { target: { value: '我' } })
    fireEvent.click(screen.getByTestId('echo-person-rename-entry-submit'))
    await waitFor(() => expect(onRenamed).toHaveBeenCalledWith(result))
    expect(screen.getByTestId('echo-person-rename-entry').textContent).toBe('已修正')
  })

  it('未传新 label 的父组件：保存成功 1.6 秒后 chip 稳定显示新名字而不回退旧名', async () => {
    ;(window as any).api = { echoRenamePerson: vi.fn(async () => ({ ok: true as const, people: [], replacedCount: 1 })) }
    render(<EchoPersonRenameEntry from="Harver" />)
    fireEvent.click(screen.getByTestId('echo-person-rename-entry'))
    fireEvent.change(screen.getByTestId('echo-person-rename-entry-to'), { target: { value: '哈珀' } })
    fireEvent.click(screen.getByTestId('echo-person-rename-entry-submit'))
    await waitFor(() => expect(screen.getByTestId('echo-person-rename-entry').textContent).toBe('已修正'))
    await act(async () => { await new Promise(r => setTimeout(r, 1700)) })
    expect(screen.getByTestId('echo-person-rename-entry').textContent).toBe('哈珀')
  })

  it('未传 from：保留可编辑原写法 input，校验空值，提交传自定义 from；记住勾选默认 true', async () => {
    const api = { echoRenamePerson: vi.fn(async () => ({ ok: true, people: [], replacedCount: 0 })) }
    ;(window as any).api = api
    render(<EchoPersonRenameEntry />)
    fireEvent.click(screen.getByTestId('echo-person-rename-entry'))
    expect(screen.getByTestId('echo-person-rename-entry-remember')).toBeChecked()

    fireEvent.click(screen.getByTestId('echo-person-rename-entry-submit'))
    expect(screen.getByTestId('echo-person-rename-entry-error').textContent).toContain('原写法')
    expect(api.echoRenamePerson).not.toHaveBeenCalled()

    fireEvent.change(screen.getByTestId('echo-person-rename-entry-from'), { target: { value: '李正' } })
    fireEvent.change(screen.getByTestId('echo-person-rename-entry-to'), { target: { value: '方笛' } })
    fireEvent.click(screen.getByTestId('echo-person-rename-entry-submit'))
    await waitFor(() => expect(api.echoRenamePerson).toHaveBeenCalledWith({ from: '李正', to: '方笛', rememberAlias: true }))
  })

  it('失败在浮层内显示可读 error 不抛异常且不关闭浮层；未传 people prop 时自动拉 echoListPeople 补全', async () => {
    const api = {
      echoRenamePerson: vi.fn(async () => ({ ok: false, error: '未找到目标事件卡' })),
      echoListPeople: vi.fn(async () => [{ name: '洛柯', updatedAt: '' }]),
    }
    ;(window as any).api = api
    render(<EchoPersonRenameEntry from="罗柯" variant="icon" label="改" />)
    fireEvent.click(screen.getByTestId('echo-person-rename-entry'))
    await waitFor(() => expect(screen.getByTestId('echo-person-rename-entry-datalist').querySelectorAll('option').length).toBe(1))

    fireEvent.change(screen.getByTestId('echo-person-rename-entry-to'), { target: { value: '洛柯' } })
    fireEvent.click(screen.getByTestId('echo-person-rename-entry-submit'))
    await waitFor(() => expect(screen.getByTestId('echo-person-rename-entry-error').textContent).toBe('未找到目标事件卡'))
    expect(screen.getByTestId('echo-person-rename-entry-popover')).toBeTruthy()

    // Esc 关闭
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('echo-person-rename-entry-popover')).toBeNull())
  })

  it('点击外部关闭浮层；报纸浅色主题下保存按钮与背景对比度正常（非深底浅字错配）', () => {
    useStore.setState({ briefingTheme: 'newspaper' } as any)
    ;(window as any).api = { echoListPeople: vi.fn(async () => []) }
    render(<div><button data-testid="outside-btn">外部</button><EchoPersonRenameEntry from="方迪" /></div>)
    fireEvent.click(screen.getByTestId('echo-person-rename-entry'))
    expect(screen.getByTestId('echo-person-rename-entry-popover').style.backgroundColor).toBe('rgb(255, 255, 255)')
    fireEvent.mouseDown(screen.getByTestId('outside-btn'))
    expect(screen.queryByTestId('echo-person-rename-entry-popover')).toBeNull()
  })
})
