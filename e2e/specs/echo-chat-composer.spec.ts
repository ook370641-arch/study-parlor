import { test, expect } from '../fixtures/electron'
import type { Page } from '@playwright/test'
import { enterEchoWithMock, startEchoLlmMock, sendChat, chatRequestsOf, allMaterials, type EchoMockReply } from '../helpers/echo-common'

function respondWithFinal(replyText: string): EchoMockReply {
  return { kind: 'text', text: replyText }
}

async function currentTurnId(window: Page): Promise<string> {
  return window.evaluate(async () => {
    const api = (window as any).api
    const metas = await api.echoListSessions()
    const s = await api.echoGetSession(metas[0].id)
    return s.turns[s.turns.length - 1].id
  })
}

test.describe('Echo 对话页与输入框细粒度链路（按代码 EchoChatPanel / EchoComposer / EchoModelMenu / TraceGroupView）', () => {
  test('空状态 Ideas 行为：整理弹素材选择器可 Esc 关闭，观点与周报仅预填不自动发送，发送后语录收起', async ({ window }) => {
    const mock = await startEchoLlmMock(({ user }) => respondWithFinal(`已收到：${user}`))
    try {
      await enterEchoWithMock(window, mock.url)
      await expect(window.getByTestId('echo-empty-state')).toBeVisible()
      await expect(window.getByTestId('echo-quote-slot')).toBeVisible()

      await window.getByTestId('echo-idea-0').click()
      await expect(window.getByTestId('echo-organize-picker')).toBeVisible()
      await expect(window.getByText('素材库还没有可整理的录音，可以先上传一段；转写失败的录音请到「素材」页重试。')).toBeVisible()
      await window.keyboard.press('Escape')
      await expect(window.getByTestId('echo-organize-picker')).toHaveCount(0)
      await expect(window.getByTestId('echo-composer-input')).toHaveValue('')

      await window.getByTestId('echo-idea-1').click()
      await expect(window.getByTestId('echo-composer-input')).toHaveValue(/帮我找找之前提过的某本书或观点/)
      await expect(window.getByTestId('echo-empty-state')).toBeVisible()

      await window.getByTestId('echo-idea-2').click()
      await expect(window.getByTestId('echo-composer-input')).toHaveValue(/帮我把这周聊过的事串成一页回顾/)
      await window.getByTestId('echo-composer-input').press('Enter')
      await expect(window.getByText(/已收到：帮我把这周聊过的事串成一页回顾/)).toBeVisible({ timeout: 20000 })
      await expect(window.getByTestId('echo-empty-state')).toHaveCount(0)
      await expect(window.getByTestId('echo-quote-slot')).toHaveCount(0)
    } finally {
      await mock.close()
    }
  })

  test('空态整理弹窗选素材自动发整理指令；+菜单示例咖啡馆直接挂载且不丢草稿，取消挂载恢复', async ({ window }) => {
    const mock = await startEchoLlmMock(({ user }) => respondWithFinal(user.includes('整理《') ? '整理卡片已完成保存。' : '收到普通提问。'))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.evaluate(async () => { await (window as any).api.echoUseFixture('cafe') })
      await expect.poll(async () => {
        const list = await window.evaluate(async () => (window as any).api.echoListMaterials())
        return list[0]?.status
      }, { timeout: 30000 }).toBe('ready')
      const matId = await window.evaluate(async () => (await (window as any).api.echoListMaterials())[0].id)

      await window.getByTestId('echo-composer-input').fill('草稿要保留下来')
      await window.getByTestId('echo-plus-btn').click()
      await expect(window.getByTestId('echo-plus-menu')).toBeVisible()
      await window.getByTestId('echo-menu-pick').click()
      await expect(window.getByTestId(`echo-pick-material-${matId}`)).toBeVisible()
      await window.getByTestId(`echo-pick-material-${matId}`).click()
      await expect(window.getByTestId('echo-mounted-line')).toBeVisible()
      await expect(window.getByTestId('echo-composer-input')).toHaveValue('草稿要保留下来')

      await window.getByTestId('echo-unmount-material').click()
      await expect(window.getByTestId('echo-mounted-line')).toHaveCount(0)
      await expect(window.getByTestId('echo-composer-input')).toHaveValue('草稿要保留下来')

      await window.getByTestId('echo-plus-btn').click()
      await window.getByTestId('echo-menu-fixture').click()
      await expect(window.getByTestId('echo-fixture-cafe')).toBeVisible()
      await window.getByTestId('echo-fixture-cafe').click()
      await expect(window.getByTestId('echo-composer-hint')).toContainText('示例录音已挂载到当前对话')
      await expect(window.getByTestId('echo-mounted-line')).toBeVisible()

      // 新开对话后走空态整理弹窗（复用上方已就绪素材）
      await window.getByTestId('echo-new-session').click()
      await window.getByTestId('echo-idea-0').click()
      await expect(window.getByTestId('echo-organize-picker')).toBeVisible()
      await window.getByTestId(`echo-organize-material-${matId}`).click()
      await expect(window.getByTestId('echo-organize-picker')).toHaveCount(0)
      await expect(window.getByText('整理卡片已完成保存。')).toBeVisible({ timeout: 20000 })
    } finally {
      await mock.close()
    }
  })

  test('空会话新建复用与有内容新建分离、历史会话切换、重命名 Esc 取消、回主对话', async ({ window }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: '会话隔离测试回复完成。' }))
    try {
      await enterEchoWithMock(window, mock.url)
      const initialCount = await window.evaluate(async () => (await (window as any).api.echoListSessions()).filter((s: any) => !s.isMain).length)
      expect(initialCount).toBe(0)

      await window.getByTestId('echo-new-session').click()
      await expect.poll(async () => window.evaluate(async () => (await (window as any).api.echoListSessions()).filter((s: any) => !s.isMain).length)).toBe(1)
      const firstNewId = await window.evaluate(async () => (await (window as any).api.echoListSessions()).find((s: any) => !s.isMain).id)

      // 空的新会话再点 + 应复用不新增
      await window.getByTestId('echo-new-session').click()
      await window.waitForTimeout(300)
      expect(await window.evaluate(async () => (await (window as any).api.echoListSessions()).filter((s: any) => !s.isMain).length)).toBe(1)

      await sendChat(window, '会话A的第一句话')
      await expect(window.getByText('会话隔离测试回复完成。')).toBeVisible({ timeout: 20000 })

      await window.getByTestId('echo-new-session').click()
      await expect.poll(async () => window.evaluate(async () => (await (window as any).api.echoListSessions()).filter((s: any) => !s.isMain).length)).toBe(2)
      await expect(window.getByTestId('echo-empty-state')).toBeVisible()

      await window.getByTestId(`echo-session-${firstNewId}`).click()
      const turnAId = await window.evaluate(async (id) => (await (window as any).api.echoGetSession(id)).turns[0].id, firstNewId)
      await expect(window.getByTestId(`echo-user-message-${turnAId}`)).toContainText('会话A的第一句话')

      // 重命名输入 Esc 取消不写入
      await window.getByTestId(`echo-session-menu-${firstNewId}`).click()
      await window.getByTestId(`echo-session-rename-${firstNewId}`).click()
      await window.getByTestId('echo-session-rename-input').fill('不应该保存的名字')
      await window.getByTestId('echo-session-rename-input').press('Escape')
      await expect(window.getByTestId('echo-session-rename-input')).toHaveCount(0)
      expect(await window.evaluate(async (id) => (await (window as any).api.echoGetSession(id)).title, firstNewId)).not.toBe('不应该保存的名字')

      await window.getByTestId('echo-main-session').click()
      await expect(window.getByTestId('echo-empty-state')).toBeVisible()
    } finally {
      await mock.close()
    }
  })

  test('键盘细节：Shift+Enter 换行、IME 合成 Enter 不发送、ArrowUp/ArrowDown 历史召回、Esc 关闭弹层', async ({ window }) => {
    const mock = await startEchoLlmMock(({ user }) => ({ kind: 'text', text: `回复：${user.slice(0, 8)}` }))
    try {
      await enterEchoWithMock(window, mock.url)
      const input = window.getByTestId('echo-composer-input')

      await input.fill('第一行内容')
      await input.press('Shift+Enter')
      await expect(input).toHaveValue(/第一行内容\n/)
      await expect(window.locator('[data-testid^="echo-user-message-"]')).toHaveCount(0)
      await input.fill('')

      // IME 合成态 Enter 不触发发送
      await input.fill('拼音输入中')
      await input.evaluate(el => {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }))
      })
      await window.waitForTimeout(200)
      await expect(input).toHaveValue('拼音输入中')
      await input.fill('')

      // 菜单与粘贴弹层 Esc 关闭
      await window.getByTestId('echo-plus-btn').click()
      await expect(window.getByTestId('echo-plus-menu')).toBeVisible()
      await window.keyboard.press('Escape')
      await expect(window.getByTestId('echo-plus-menu')).toHaveCount(0)
      await window.getByTestId('echo-plus-btn').click()
      await window.getByTestId('echo-menu-text').click()
      await expect(window.getByTestId('echo-paste-textarea')).toBeVisible()
      await window.keyboard.press('Escape')
      await expect(window.getByTestId('echo-paste-textarea')).toHaveCount(0)

      // 两轮用户消息后 ArrowUp 召回
      await sendChat(window, '历史输入甲')
      await expect(window.getByText('回复：历史输入甲')).toBeVisible({ timeout: 20000 })
      await sendChat(window, '历史输入乙')
      await expect(window.getByText('回复：历史输入乙')).toBeVisible({ timeout: 20000 })

      await input.click()
      await input.press('ArrowUp')
      await expect(input).toHaveValue('历史输入乙')
      await input.press('ArrowUp')
      await expect(input).toHaveValue('历史输入甲')
      await input.press('ArrowDown')
      await expect(input).toHaveValue('历史输入乙')
    } finally {
      await mock.close()
    }
  })

  test('工具连续失败自纠：未找到转写与学习库越界读取均报错可见，默认不暴露 JSON，参数详情两级展开', async ({ window }) => {
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('工具失败自纠链路')) {
        if (tools.length === 0) return { kind: 'tools', calls: [{ id: 'fail-get-tr', name: 'get_transcript', args: { recording_id: 'missing-rec-99-0000' } }] }
        if (tools.length === 1) return { kind: 'tools', calls: [{ id: 'fail-read-item', name: 'read_parlor_items', args: { item_ids: ['../outside-secret.txt'] } }] }
        return { kind: 'text', text: '两处读取都失败，已如实向你说明失败原因。' }
      }
      return respondWithFinal('普通回复')
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await sendChat(window, '请帮我做工具失败自纠链路验证')
      await expect(window.getByText('两处读取都失败，已如实向你说明失败原因。')).toBeVisible({ timeout: 25000 })
      const turnId = await currentTurnId(window)
      await expect(window.locator(`[data-testid^="echo-trace-detail-"]`)).toHaveCount(0)

      await window.getByTestId(`echo-worked-summary-${turnId}`).click()
      await expect(window.getByTestId(`echo-worked-detail-${turnId}`)).toBeVisible()
      await window.locator(`[data-testid="echo-worked-detail-${turnId}"] [data-testid^="echo-trace-status-"]`).first().click()
      await expect(window.getByText('未找到该录音转写')).toBeVisible()
      await expect(window.getByText(/执行失败：禁止读取学习库以外的路径/).first()).toBeVisible()

      const paramBtn = window.locator(`[data-testid="echo-worked-detail-${turnId}"] [data-testid^="echo-trace-param-"]`).first()
      await paramBtn.click()
      const detail = window.locator(`[data-testid="echo-worked-detail-${turnId}"] pre[data-testid^="echo-trace-detail-"]`).first()
      await expect(detail).toBeVisible()
      await expect(detail).toContainText('missing-rec-99-0000')
      await paramBtn.click()
      await expect(detail).toHaveCount(0)
    } finally {
      await mock.close()
    }
  })

  test('事件卡缺原话引用被工具拦截后模型补引用成功；多工具同轮合并成一行汇总并可展开步骤', async ({ window }) => {
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('事件卡防编造拦截')) {
        if (tools.length === 0) {
          return { kind: 'tools', calls: [{ id: 'bad-card', name: 'save_event_card', args: { title: '无引用卡', summary: '缺原话引用', category: 'event' } }] }
        }
        if (tools.length === 1) {
          return { kind: 'tools', calls: [{ id: 'good-card', name: 'save_event_card', args: { title: '带引用整理卡', summary: '补上原话后保存成功', category: 'event', quote_refs: [{ startSec: 12, quote: '那就这么定了' }] } }] }
        }
        return { kind: 'text', text: '已按规范补上原话引用并保存卡片。' }
      }
      if (user.includes('同轮双工具汇总')) {
        if (tools.length === 0) {
          return {
            kind: 'tools',
            calls: [
              { id: 'dual-echo-1', name: 'search_echo', args: { query: '会议' } },
              { id: 'dual-echo-2', name: 'search_echo', args: { query: '排期' } },
            ],
          }
        }
        return respondWithFinal('双工具检索已完成汇总。')
      }
      return respondWithFinal('默认回复')
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await sendChat(window, '触发事件卡防编造拦截')
      await expect(window.getByText('已按规范补上原话引用并保存卡片。')).toBeVisible({ timeout: 20000 })
      const cards = await window.evaluate(async () => (window as any).api.echoListCards())
      expect(cards.map((c: any) => c.title)).toEqual(['带引用整理卡'])

      await sendChat(window, '触发同轮双工具汇总')
      await expect(window.getByText('双工具检索已完成汇总。')).toBeVisible({ timeout: 20000 })
      const turnId = await currentTurnId(window)
      await window.getByTestId(`echo-worked-summary-${turnId}`).click()
      const statusBtn = window.locator(`[data-testid="echo-worked-detail-${turnId}"] [data-testid^="echo-trace-status-"]`).first()
      await expect(statusBtn).toContainText('搜索了历史记录')
      await statusBtn.click()
      const steps = window.locator(`[data-testid="echo-worked-detail-${turnId}"] [data-testid^="echo-trace-steps-"]`)
      await expect(steps.locator('[data-testid^="echo-trace-param-"]')).toHaveCount(2)
    } finally {
      await mock.close()
    }
  })

  test('LLM 401 立即报错且下轮恢复；HTTP 500 自动重试两次后成功；纯文本闲聊轮无折叠轨迹条', async ({ window }) => {
    let s500Count = 0
    const mock = await startEchoLlmMock(({ user }) => {
      if (user.includes('触发401报错')) return { kind: 'http', status: 401, message: 'bad key' }
      if (user.includes('触发500重试')) {
        s500Count++
        if (s500Count <= 2) return { kind: 'http', status: 500, message: 'upstream overloaded' }
        return { kind: 'text', text: '第三次自动重试成功返回。' }
      }
      if (user.includes('纯文本闲聊')) return { kind: 'text', text: '纯文本直接回答，没有任何工具与过程块。' }
      return { kind: 'text', text: '401之后下一轮已恢复正常。' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await sendChat(window, '请触发401报错测试')
      const turn1 = await currentTurnId(window)
      await expect(window.getByTestId(`echo-turn-error-${turn1}`)).toBeVisible({ timeout: 20000 })
      await expect(window.getByTestId(`echo-turn-error-${turn1}`)).toContainText('401 API Key 无效或未授权')

      await sendChat(window, '401之后下一轮继续')
      await expect(window.getByText('401之后下一轮已恢复正常。')).toBeVisible({ timeout: 20000 })

      await sendChat(window, '请触发500重试验证')
      await expect(window.getByText('第三次自动重试成功返回。')).toBeVisible({ timeout: 20000 })
      expect(s500Count).toBe(3)

      await sendChat(window, '纯文本闲聊一句话')
      await expect(window.getByText('纯文本直接回答，没有任何工具与过程块。')).toBeVisible({ timeout: 20000 })
      const lastTurnId = await currentTurnId(window)
      await expect(window.getByTestId(`echo-worked-summary-${lastTurnId}`)).toHaveCount(0)
      await expect(window.getByTestId(`echo-copy-turn-${lastTurnId}`)).toBeVisible()
    } finally {
      await mock.close()
    }
  })

  test('Kimi K3 对话内模型与思考强度菜单：三档滑杆改 reasoning_effort、切模型与恢复跟随全局生效到请求体', async ({ window }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: '模型参数验证回复。' }))
    try {
      await enterEchoWithMock(window, mock.url, { model: 'k3.1-pro' })
      await expect(window.getByTestId('echo-model-btn')).toContainText('K3.1 Pro')
      await window.getByTestId('echo-model-btn').click()
      await expect(window.getByTestId('echo-model-menu')).toBeVisible()
      await expect(window.getByTestId('echo-effort-unsupported')).toHaveCount(0)
      await window.getByTestId('echo-effort-option-low').click()
      await expect(window.getByTestId('echo-effort-label')).toHaveText('Low')
      await window.keyboard.press('Escape')
      await expect(window.getByTestId('echo-model-menu')).toHaveCount(0)

      await sendChat(window, '测试低思考强度请求')
      await expect(window.getByText('模型参数验证回复。')).toBeVisible({ timeout: 20000 })
      const lastReq1 = chatRequestsOf(mock).slice(-1)[0]
      expect(lastReq1.model).toBe('k3.1-pro')
      expect(lastReq1.reasoning_effort).toBe('low')
      expect(lastReq1.temperature).toBe(1)

      await window.getByTestId('echo-model-btn').click()
      await window.getByTestId('echo-model-open-list').click()
      await expect(window.getByTestId('echo-model-back')).toBeVisible()
      const k32Btn = window.locator('[data-testid^="echo-model-item-"][data-model-id="k3.2-flash"]').first()
      await expect(k32Btn).toBeVisible()
      await k32Btn.click()
      await expect(window.getByTestId('echo-model-menu')).toHaveCount(0)
      await expect(window.getByTestId('echo-model-btn')).toContainText('K3.2 Flash')

      await sendChat(window, '测试切换模型请求')
      await expect.poll(() => chatRequestsOf(mock).slice(-1)[0]?.model).toBe('k3.2-flash')

      await window.getByTestId('echo-bottom-settings-btn').click()
      await expect(window.getByTestId('settings-echo-service')).toBeVisible()
      const followBox = window.getByTestId('echo-follow-global')
      if (!(await followBox.isChecked())) await followBox.click()
      await window.getByTestId('echo-model-save-btn').click()
      await expect(window.getByTestId('settings-echo-service')).toContainText('模型选择已保存')
      await expect.poll(async () => (await window.evaluate(async () => (window as any).api.echoSettingsGet())).followGlobalModel).toBe(true)
      await window.getByTestId('echo-tab-chat').click()
      await expect(window.getByTestId('echo-composer-input')).toBeVisible()
    } finally {
      await mock.close()
    }
  })

  test('非 Kimi 模型思考强度滑杆禁用提示；长对话上翻后出现回到底部按钮点击复位', async ({ window }) => {
    const longReply = '这是一段用来撑高滚动区域的长回复正文，包含排期、预算与验收标准说明。'.repeat(18)
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: longReply }))
    try {
      await enterEchoWithMock(window, mock.url, { model: 'mock-non-kimi-model' })
      await window.getByTestId('echo-model-btn').click()
      await expect(window.getByTestId('echo-effort-unsupported')).toBeVisible()
      await expect(window.getByTestId('echo-effort-slider')).toBeDisabled()
      await window.keyboard.press('Escape')

      for (let i = 1; i <= 3; i++) {
        await sendChat(window, `撑高对话第${i}轮`)
        await expect(window.getByText(longReply).nth(i - 1)).toBeVisible({ timeout: 20000 })
      }

      const scroller = window.getByTestId('echo-transcript-scroll')
      await scroller.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll', { bubbles: true })) })
      await expect(window.getByTestId('echo-back-to-bottom')).toBeVisible()
      await window.getByTestId('echo-back-to-bottom').click()
      await expect(window.getByTestId('echo-back-to-bottom')).toHaveCount(0)
    } finally {
      await mock.close()
    }
  })

  test('模型目录展示 mock GET /models 全量模型并回写 config.models，跨配置切模型与调档更新 Echo settings 且全局 activeId 不变', async ({ window }) => {
    const catalogA = [
      { id: 'k3.2-flash', type: 'model', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' } },
      { id: 'k3.1-pro', type: 'model', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' } },
      { id: 'alpha-only-model', type: 'model' },
    ]
    const catalogB = [
      { id: 'deepseek-v4-pro', type: 'model', effort: { supported_levels: ['low', 'high', 'max'], default_level: 'high' } },
      { id: 'beta-only-model', type: 'model' },
    ]
    const mockA = await startEchoLlmMock(() => ({ kind: 'text', text: 'A模型回复收到。' }), { catalogModels: catalogA })
    const mockB = await startEchoLlmMock(() => ({ kind: 'text', text: 'B模型DeepSeek回复收到。' }), { catalogModels: catalogB })
    try {
      await enterEchoWithMock(window, mockA.url, { model: 'k3.1-pro' })
      const cfgAId = await window.evaluate(async () => (window as any).api.llmConfigList().then((r: any) => r.activeId))
      const cfgBRes = await window.evaluate(async (baseUrl) => (await (window as any).api.llmConfigSave(null, { apiKey: 'mock-b-key', baseUrl, model: 'deepseek-v4-pro', models: ['deepseek-v4-pro'] })), `${mockB.url}/v1`)
      const cfgBId = cfgBRes.id as string
      expect(cfgBId).toBeTruthy()
      expect(cfgBId).not.toBe(cfgAId)

      // 环境里 .env 预置的默认 Kimi 配置也统一指向本地 mock A，避免测试向外网发 /models 请求且分组结果确定
      await window.evaluate(async ({ exceptIds, localBase }) => {
        const api = (window as any).api
        const list = await api.llmConfigList()
        for (const c of list.configs) {
          if (!exceptIds.includes(c.id)) await api.llmConfigSave(c.id, { apiKey: 'mock', baseUrl: localBase, model: c.model })
        }
      }, { exceptIds: [cfgAId, cfgBId], localBase: `${mockA.url}/v1` })

      const allCfgCount = await window.evaluate(async () => (await (window as any).api.llmConfigList()).configs.length)
      // 非 B 的每个配置组都命中 mock A 的 3 个模型，B 组命中 mock B 的 2 个模型
      const expectedItemTotal = (allCfgCount - 1) * 3 + 2

      await window.getByTestId('echo-model-btn').click()
      await expect(window.getByTestId('echo-model-menu')).toBeVisible()
      await window.getByTestId('echo-model-open-list').click()
      await expect(window.getByTestId('echo-model-refresh')).toBeVisible()

      // 目录在组件挂载时拉取过一次，新增/改指配置后点右上刷新拉取最新全量模型列表
      await window.getByTestId('echo-model-refresh').click()
      await expect(window.locator('[data-testid^="echo-model-item-"]')).toHaveCount(expectedItemTotal, { timeout: 15000 })
      for (const m of catalogA) {
        const item = window.getByTestId(`echo-model-item-${cfgAId}-${m.id}`)
        await expect(item).toBeVisible()
        await expect(item).toHaveAttribute('data-model-id', m.id)
      }
      for (const m of catalogB) {
        const item = window.getByTestId(`echo-model-item-${cfgBId}-${m.id}`)
        await expect(item).toBeVisible()
        await expect(item).toHaveAttribute('data-model-id', m.id)
      }

      // /models 拉取后自动回写 config.models（只回写模型 ID，不动 apiKey/baseUrl/activeId）
      await expect.poll(async () => {
        const list = await window.evaluate(async () => (window as any).api.llmConfigList())
        return { a: list.configs.find((c: any) => c.id === cfgAId)?.models ?? [], b: list.configs.find((c: any) => c.id === cfgBId)?.models ?? [], active: list.activeId }
      }, { timeout: 10000 }).toEqual({
        a: expect.arrayContaining(['k3.2-flash', 'k3.1-pro', 'alpha-only-model']),
        b: expect.arrayContaining(['deepseek-v4-pro', 'beta-only-model']),
        active: cfgAId,
      })

      // 右上刷新按钮重新拉 /models 后列表仍完整
      await window.getByTestId('echo-model-refresh').click()
      await expect(window.locator('[data-testid^="echo-model-item-"]')).toHaveCount(expectedItemTotal, { timeout: 15000 })

      // 选另一配置 B 下的 deepseek-v4-pro（带 DeepSeek 元数据）：保存独立 Echo 模型设置，不改全局 activeId
      await window.getByTestId(`echo-model-item-${cfgBId}-deepseek-v4-pro`).click()
      await expect(window.getByTestId('echo-model-menu')).toHaveCount(0)
      await expect.poll(async () => window.evaluate(async () => (window as any).api.echoSettingsGet())).toMatchObject({
        followGlobalModel: false,
        llmConfigId: cfgBId,
        model: 'deepseek-v4-pro',
        reasoningEffort: 'high',
      })
      expect(await window.evaluate(async () => (window as any).api.llmConfigList())).toMatchObject({ activeId: cfgAId })

      // 调档到 Max 后 settings.reasoningEffort 更新，下一轮请求真实打到 B 服务并带 deepseek 格式 effort 参数
      await window.getByTestId('echo-model-btn').click()
      await window.getByTestId('echo-effort-option-max').click()
      await expect(window.getByTestId('echo-effort-label')).toHaveText('Max')
      await window.keyboard.press('Escape')
      await expect.poll(async () => (await window.evaluate(async () => (window as any).api.echoSettingsGet())).reasoningEffort).toBe('max')

      await sendChat(window, '跨配置模型与Max档位验证')
      await expect(window.getByText('B模型DeepSeek回复收到。')).toBeVisible({ timeout: 20000 })
      const bChats = chatRequestsOf(mockB)
      expect(bChats.length).toBe(1)
      expect(bChats[0].model).toBe('deepseek-v4-pro')
      expect(bChats[0].reasoning_effort).toBe('max')
      expect(chatRequestsOf(mockA).length).toBe(0)
      expect(await window.evaluate(async () => (window as any).api.llmConfigList())).toMatchObject({ activeId: cfgAId })

      // 切到固定思考模型后滑杆禁用提示出现，全局激活模型仍不变
      await window.getByTestId('echo-model-btn').click()
      await window.getByTestId('echo-model-open-list').click()
      await window.getByTestId(`echo-model-item-${cfgBId}-beta-only-model`).click()
      await window.getByTestId('echo-model-btn').click()
      await expect(window.getByTestId('echo-effort-unsupported')).toBeVisible()
      await expect(window.getByTestId('echo-effort-slider')).toBeDisabled()
      expect(await window.evaluate(async () => (window as any).api.llmConfigList())).toMatchObject({ activeId: cfgAId })
    } finally {
      await mockA.close()
      await mockB.close()
    }
  })

test('引用一致性：挂载替换不累加、点 × 真正解除主进程会话引用、切会话不复活、提示词预览同步', async ({ window }) => {
    const seenSystems: string[] = []
    const mock = await startEchoLlmMock(({ user, systemText }) => {
      seenSystems.push(systemText)
      return { kind: 'text', text: `已回答：${user}` }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await window.evaluate(async () => {
        await (window as any).api.echoUseFixture('cafe')
        await (window as any).api.echoUseFixture('meeting')
      })
      await expect.poll(async () => (await allMaterials(window)).filter(m => m.status === 'ready').length, { timeout: 30000 }).toBe(2)
      const mats = await allMaterials(window)
      const idA = mats.find(m => m.sourceType === 'fixture' && m.title.includes('会议'))?.id || mats[0].id
      const idB = mats.find(m => m.id !== idA)!.id

      // 挂载 A 再挂载 B：界面仍只有 1 个挂载行，且主进程 materialIds 同步为 [B] 而不是累积 [A, B]
      await window.getByTestId('echo-plus-btn').click()
      await window.getByTestId('echo-menu-pick').click()
      await window.getByTestId(`echo-pick-material-${idA}`).click()
      await expect(window.getByTestId('echo-mounted-line')).toBeVisible()
      await window.getByTestId('echo-plus-btn').click()
      await window.getByTestId('echo-menu-pick').click()
      await window.getByTestId(`echo-pick-material-${idB}`).click()
      await expect(window.getByTestId('echo-mounted-line')).toHaveCount(1)
      await expect.poll(async () => {
        const metas = await window.evaluate(async () => (window as any).api.echoListSessions())
        const main = await window.evaluate(async (id) => (window as any).api.echoGetSession(id), metas.find((s: any) => s.isMain).id)
        return main.materialIds
      }).toEqual([idB])

      await sendChat(window, '第一轮只带 B')
      await expect(window.getByText('已回答：第一轮只带 B')).toBeVisible({ timeout: 20000 })
      expect(seenSystems[0]).toContain('当前会话挂载的录音素材')
      expect(seenSystems[0]).toContain(idB)
      expect(seenSystems[0]).not.toContain(`recording_id）：${idA}`)

      // 点 × 取消挂载：后端会话 materialIds 清空，下一轮 system 不再注入素材
      await window.getByTestId('echo-unmount-material').click()
      await expect(window.getByTestId('echo-mounted-line')).toHaveCount(0)
      await expect.poll(async () => {
        const metas = await window.evaluate(async () => (window as any).api.echoListSessions())
        const main = await window.evaluate(async (id) => (window as any).api.echoGetSession(id), metas.find((s: any) => s.isMain).id)
        return main.materialIds
      }).toEqual([])

      await sendChat(window, '第二轮不带素材')
      await expect(window.getByText('已回答：第二轮不带素材')).toBeVisible({ timeout: 20000 })
      expect(seenSystems[1]).not.toContain('当前会话挂载的录音素材')
      expect(seenSystems[1]).not.toContain(idB)

      // 重新挂载 A 后切到新会话（无挂载），切回主会话应有 A；在主会话取消后再往返切换不应复活
      await window.getByTestId('echo-plus-btn').click()
      await window.getByTestId('echo-menu-pick').click()
      await window.getByTestId(`echo-pick-material-${idA}`).click()
      await expect(window.getByTestId('echo-mounted-line')).toBeVisible()
      await window.getByTestId('echo-new-session').click()
      await expect(window.getByTestId('echo-mounted-line')).toHaveCount(0)
      await window.getByTestId('echo-main-session').click()
      await expect(window.getByTestId('echo-mounted-line')).toBeVisible()

      await window.getByTestId('echo-unmount-material').click()
      await expect(window.getByTestId('echo-mounted-line')).toHaveCount(0)
      await window.getByTestId('echo-new-session').click()
      await window.getByTestId('echo-main-session').click()
      await expect(window.getByTestId('echo-mounted-line')).toHaveCount(0)

      const previewHasA = await window.evaluate(async () => {
        const metas = await (window as any).api.echoListSessions()
        const mainMeta = metas.find((s: any) => s.isMain)
        const p = await (window as any).api.echoPromptPreview(mainMeta.id)
        return p.systemPrompt.includes('当前会话挂载的录音素材')
      })
      expect(previewHasA).toBe(false)
    } finally {
      await mock.close()
    }
  })
})
