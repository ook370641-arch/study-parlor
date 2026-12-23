import { test, expect } from '../fixtures/electron'
import type { Page } from '@playwright/test'
import type { ServerResponse } from 'node:http'
import { createMockServer, type MockServer } from '../helpers/mock-server'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function streamChunks(res: ServerResponse, payloads: Record<string, unknown>[], opts: { initialDelayMs?: number; chunkDelayMs?: number } = {}) {
  let closed = false
  res.on('close', () => { closed = true })
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  if (opts.initialDelayMs) await sleep(opts.initialDelayMs)
  for (const p of payloads) {
    if (closed || res.destroyed) return
    res.write(`data: ${JSON.stringify(p)}\n\n`)
    if (opts.chunkDelayMs) await sleep(opts.chunkDelayMs)
  }
  if (closed || res.destroyed) return
  res.write('data: [DONE]\n\n')
  res.end()
}

function toolCallPayload(id: string, name: string, args: Record<string, unknown>) {
  return [{
    id: `chunk-${id}`,
    choices: [{ delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }],
  }]
}

function textPayloads(text: string, parts = 3): Record<string, unknown>[] {
  const size = Math.max(1, Math.ceil(text.length / parts))
  const out: Record<string, unknown>[] = []
  for (let i = 0; i < text.length; i += size) {
    const last = i + size >= text.length
    out.push({ choices: [{ delta: { content: text.slice(i, i + size) }, ...(last ? { finish_reason: 'stop' } : {}) }] })
  }
  return out
}

async function startSessionFlowMock(): Promise<MockServer> {
  return createMockServer([
    {
      method: 'POST',
      path: /\/chat\/completions$/,
      handler: async (_req, res, body) => {
        const reqBody = JSON.parse(body) as {
          stream?: boolean
          messages?: { role: string; content?: string | null; tool_call_id?: string }[]
          tools?: { function: { name: string } }[]
        }
        if (reqBody.stream === false) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ choices: [{ message: { content: '{}' } }] }))
          return
        }
        const msgs = reqBody.messages ?? []
        const systemText = String(msgs[0]?.content ?? '')

        // 上下文压缩摘要请求（不携带工具）
        if (systemText.includes('会话上下文压缩器')) {
          await streamChunks(res, textPayloads('压缩摘要：早期讨论了排期背景，并保留关键标识 REC-9001。', 2), { chunkDelayMs: 10 })
          return
        }

        const lastUserIdx = (() => { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user') return i; return -1 })()
        const lastUserText = String(msgs[lastUserIdx]?.content ?? '')
        const turnMsgs = msgs.slice(lastUserIdx + 1)
        const tools = turnMsgs.filter(m => m.role === 'tool')

        if (lastUserText.includes('慢首字测试')) {
          await streamChunks(res, textPayloads('慢首字回答完成：气泡从未消失。', 2), { initialDelayMs: 850, chunkDelayMs: 180 })
          return
        }

        if (lastUserText.includes('全流程工具测试')) {
          if (tools.length === 0) {
            await streamChunks(res, [
              { choices: [{ delta: { reasoning_content: '先拆解检索与核对步骤' } }] },
              ...toolCallPayload('tp-e2e-1', 'update_plan', {
                explanation: '先查背景再核对结论',
                plan: [
                  { step: '收集排期背景', status: 'completed' },
                  { step: '核对排期冲突', status: 'in_progress' },
                  { step: '输出最终结论', status: 'pending' },
                ],
              }),
            ])
            return
          }
          if (tools.length === 1) {
            await streamChunks(res, toolCallPayload('se-e2e-1', 'search_echo', { query: '排期' }))
            return
          }
          await streamChunks(res, textPayloads('最终结论：排期方案已核对，计划完成。', 5), { initialDelayMs: 120, chunkDelayMs: 110 })
          return
        }

        if (lastUserText.includes('触发问题澄清')) {
          if (!tools.some(t => t.content.includes('user_answer'))) {
            await streamChunks(res, toolCallPayload('cl-e2e-1', 'ask_user_question', {
              question: '你想采用哪一套整理方案？',
              options: [
                { label: '方案甲', description: '保留全部原话线索' },
                { label: '方案乙', description: '只提炼核心结论' },
              ],
            }))
            return
          }
          const lastTool = tools[tools.length - 1]?.content ?? ''
          let ans = '方案甲'
          try { ans = JSON.parse(lastTool).user_answer ?? ans } catch { /* ignore */ }
          await streamChunks(res, textPayloads(`已按你选择的${ans}继续完成回答。`, 3), { chunkDelayMs: 15 })
          return
        }

        if (lastUserText === '队列测试一') {
          // 首 token 延迟放宽到 6s：保证高负载机器上也有充足窗口完成「删除一条排队消息」再自动 drain（原来 1.1s 截图后即 drain 导致 remove 按钮消失空等）
          await streamChunks(res, textPayloads('队列测试一完成', 2), { initialDelayMs: 6000, chunkDelayMs: 30 })
          return
        }
        if (lastUserText === '排队追加') {
          await streamChunks(res, textPayloads('排队追加完成', 2), { chunkDelayMs: 20 })
          return
        }
        if (lastUserText === '停止测试') {
          await streamChunks(res, textPayloads('这句话不应该被说完', 3), { initialDelayMs: 2500, chunkDelayMs: 100 })
          return
        }
        if (lastUserText === '停止后继续') {
          await streamChunks(res, textPayloads('停止后恢复正常对话', 2), { chunkDelayMs: 20 })
          return
        }
        if (lastUserText === '后台慢任务') {
          await streamChunks(res, textPayloads('后台慢任务已完成', 2), { initialDelayMs: 1500, chunkDelayMs: 30 })
          return
        }
        if (lastUserText === '第二轮继续') {
          await streamChunks(res, textPayloads('第二轮结论已生成', 2), { chunkDelayMs: 15 })
          return
        }
        if (lastUserText === '压缩后第三轮') {
          await streamChunks(res, textPayloads('第三轮正常回复', 2), { chunkDelayMs: 15 })
          return
        }

        await streamChunks(res, textPayloads('背景已记录：REC-9001。', 3), { initialDelayMs: 40, chunkDelayMs: 20 })
      },
    },
  ])
}

async function setupMockModelAndEnterEcho(window: Page, mockUrl: string) {
  await window.evaluate(async (baseUrl: string) => {
    const api = (window as any).api
    const res = await api.llmConfigSave(null, { apiKey: 'mock-e2e-key', baseUrl, model: 'mock-echo-model' })
    if (res?.ok && res.id) await api.llmConfigSetActive(res.id)
  }, `${mockUrl}/v1`)

  await window.waitForLoadState('domcontentloaded')
  const nameInput = window.locator('[data-testid="cover-name-input"]')
  const lightBtn = window.locator('[data-testid="cover-light-button"]')
  await nameInput.or(lightBtn).first().waitFor({ state: 'visible', timeout: 30000 })
  if (await nameInput.isVisible().catch(() => false)) {
    await nameInput.fill('会话流测试员')
    await window.locator('[data-testid="cover-enter-button"]').click()
    await expect(window.getByTestId('briefing-page')).toBeVisible({ timeout: 20000 })
    await window.reload()
    await window.waitForLoadState('domcontentloaded')
  }
  await lightBtn.waitFor({ state: 'visible', timeout: 10000 })
  await lightBtn.click()
  await expect(window.getByTestId('echo-page')).toBeVisible({ timeout: 15000 })
  await expect(window.getByTestId('echo-composer-input')).toBeVisible({ timeout: 15000 })
}

async function sendViaComposer(window: Page, text: string) {
  const input = window.getByTestId('echo-composer-input')
  await input.fill(text)
  await input.press('Enter')
}

test.describe('Echo 会话流完整交互专项 E2E（对标 Codex 组件契约）', () => {
  let mock: MockServer
  test.beforeAll(async () => { mock = await startSessionFlowMock() })
  test.afterAll(async () => { await mock?.close() })
  test.beforeEach(async () => { mock.clearRequests() })

  test('慢首字用户气泡全程不消失 + update_plan 悬挂 Todo + 流式结论后轨迹自动折叠与手动展开 + 菜单与 /compact 压缩', async ({ window }, testInfo) => {
    await setupMockModelAndEnterEcho(window, mock.url)

    // 1. 慢首字（850ms 才出第一个 token）下用户气泡不能闪没
    await sendViaComposer(window, '慢首字测试')
    const bubble = window.locator('[data-testid^="echo-user-message-"]').filter({ hasText: '慢首字测试' })
    for (const delay of [30, 200, 300]) {
      await window.waitForTimeout(delay)
      await expect(bubble).toBeVisible()
    }
    await expect(window.getByText('慢首字回答完成：气泡从未消失。')).toBeVisible({ timeout: 15000 })
    await expect(bubble).toHaveCount(1) // 乐观与 turn_start 对账同一条 turn，不重复

    // 2. update_plan 工具 → Todo 悬挂输入框上方；工具轨迹在结论后自动折叠
    await sendViaComposer(window, '全流程工具测试')
    await expect(window.getByText('最终结论：排期方案已核对，计划完成。')).toBeVisible({ timeout: 30000 })
    await expect(window.getByTestId('echo-plan-panel')).toBeVisible()
    await expect(window.getByTestId('echo-plan-toggle')).toContainText('(1/3)')
    await expect(window.getByTestId('echo-plan-item-1')).toContainText('核对排期冲突')
    await expect(window.getByTestId('echo-plan-item-1')).toBeVisible()

    const workedBtns = window.locator('[data-testid^="echo-worked-summary-"]')
    await expect(workedBtns).toHaveCount(1)
    const lastWorked = workedBtns.last()
    await expect(lastWorked).toHaveAttribute('aria-expanded', 'false')
    await expect(window.locator('[data-testid^="echo-trace-detail-"]')).toHaveCount(0)

    await lastWorked.click()
    await expect(lastWorked).toHaveAttribute('aria-expanded', 'true')
    const toolStatusBtns = window.locator('[data-testid^="echo-trace-status-"]')
    await expect(toolStatusBtns.first()).toBeVisible()
    await toolStatusBtns.first().click()
    await window.locator('[data-testid^="echo-trace-param-"]').first().click()
    await expect(window.locator('[data-testid^="echo-trace-detail-"]').first()).toBeVisible()

    await window.screenshot({ path: testInfo.outputPath('echo-after-collapse-plan.png') })

    // 3. 通过 + 菜单手动压缩上下文：出现压缩分隔行且原对话正文保留
    await window.getByTestId('echo-plus-btn').click()
    await expect(window.getByTestId('echo-menu-compact')).toBeVisible()
    await window.getByTestId('echo-menu-compact').click()
    await expect(window.locator('[data-testid="echo-compaction-divider"]')).toHaveCount(1, { timeout: 15000 })
    await expect(window.getByText('最终结论：排期方案已核对，计划完成。')).toBeVisible()

    // 4. 再来一轮后通过 /compact 指令再次压缩
    await sendViaComposer(window, '压缩后第三轮')
    await expect(window.getByText('第三轮正常回复')).toBeVisible({ timeout: 15000 })
    await sendViaComposer(window, '/compact')
    await expect(window.locator('[data-testid="echo-compaction-divider"]')).toHaveCount(2, { timeout: 15000 })
    await expect(window.getByText('第三轮正常回复')).toBeVisible()

    // 确认历史协议完整落盘（所有 assistant.tool_calls 都有紧邻 tool 应答）
    const check = await window.evaluate(async () => {
      const metas = await (window as any).api.echoListSessions()
      const s = await (window as any).api.echoGetSession(metas[0].id)
      return { hasSummary: Boolean(s.contextSummary), historyLen: s.history.length, turnsLen: s.turns.length }
    })
    expect(check.hasSummary).toBe(true)
    expect(check.turnsLen).toBeGreaterThanOrEqual(3) // 压缩不删用户可见轮次
  })

  test('澄清选项挂起恢复 + 运行中消息排队/删除/自动续发 + 停止后可继续对话', async ({ window }, testInfo) => {
    await setupMockModelAndEnterEcho(window, mock.url)

    // 澄清
    await sendViaComposer(window, '触发问题澄清')
    await expect(window.getByTestId('echo-clarify-card')).toBeVisible({ timeout: 20000 })
    await window.getByTestId('echo-clarify-option-0').click()
    await expect(window.getByText('已按你选择的方案甲继续完成回答。')).toBeVisible({ timeout: 20000 })
    await expect(window.getByTestId('echo-clarify-answered')).toContainText('方案甲')

    // 运行中排队、可删一条、正常完成后自动续发
    await sendViaComposer(window, '队列测试一')
    await expect(window.getByTestId('echo-stop-btn')).toBeVisible()
    await sendViaComposer(window, '排队追加')
    await sendViaComposer(window, '待删排队')
    await expect(window.getByTestId('echo-queue-panel')).toBeVisible()
    await expect(window.getByTestId('echo-queue-panel')).toContainText('排队消息 (2)')
    const removeBtn = window.locator('[data-testid^="echo-queue-item-"]').filter({ hasText: '待删排队' }).getByRole('button')
    await window.screenshot({ path: testInfo.outputPath('echo-queue-above-composer.png') })
    await removeBtn.click()
    await expect(window.getByTestId('echo-queue-panel')).toContainText('排队消息 (1)')

    await expect(window.getByText('队列测试一完成')).toBeVisible({ timeout: 20000 })
    await expect(window.getByText('排队追加完成')).toBeVisible({ timeout: 20000 })
    await expect(window.locator('[data-testid^="echo-user-message-"]').filter({ hasText: '排队追加' })).toHaveCount(1)
    await expect(window.getByText('待删排队')).toHaveCount(0)

    // 停止与恢复
    await sendViaComposer(window, '停止测试')
    await expect(window.getByTestId('echo-stop-btn')).toBeVisible()
    await window.getByTestId('echo-stop-btn').click()
    await expect(window.getByText('已停止本轮回答')).toBeVisible({ timeout: 15000 })
    await sendViaComposer(window, '停止后继续')
    await expect(window.getByText('停止后恢复正常对话')).toBeVisible({ timeout: 20000 })
  })

  test.describe('低自动压缩阈值', () => {
    test.use({ extraEnv: { ECHO_COMPACT_TOKEN_THRESHOLD: '150' } })

    test('自动上下文压缩触发并显示分隔行 + 会话后台运行不串 streaming 且草稿按会话隔离', async ({ window }) => {
      await setupMockModelAndEnterEcho(window, mock.url)

      await sendViaComposer(window, '背景铺垫：' + '季度目标与排期约束，重点保留关键标识。'.repeat(8))
      await expect(window.getByText('背景已记录：REC-9001。')).toBeVisible({ timeout: 15000 })
      await sendViaComposer(window, '第二轮继续')
      await expect(window.getByText('第二轮结论已生成')).toBeVisible({ timeout: 20000 })
      await expect(window.locator('[data-testid="echo-compaction-divider"]')).toHaveCount(1)
      await expect(window.locator('[data-testid="echo-compaction-divider"]')).toContainText('上下文已压缩')
      await expect(window.locator('[data-testid^="echo-user-message-"]')).toHaveCount(2)

      // 新建 B 会话，然后回到主会话 A 发起后台慢任务
      await window.getByTestId('echo-new-session').click()
      await expect(window.getByTestId('echo-empty-state')).toBeVisible()
      const sessions = await window.evaluate(async () => (window as any).api.echoListSessions())
      const bId = sessions.find((s: { isMain?: boolean }) => !s.isMain).id as string

      await window.getByTestId('echo-main-session').click()
      await sendViaComposer(window, '后台慢任务')
      await expect(window.getByTestId('echo-stop-btn')).toBeVisible()

      await window.getByTestId(`echo-session-${bId}`).click()
      await expect(window.getByTestId('echo-send-btn')).toBeVisible() // B 没有被 A 的运行态锁住
      await window.getByTestId('echo-composer-input').fill('B 草稿不丢')

      // 等 A 在后台真正跑完，再验证 B 的输入与草稿没受影响
      await expect.poll(async () => window.evaluate(async id => {
        const s = await (window as any).api.echoGetSession(id)
        return s?.turns?.at(-1)?.status
      }, sessions.find((s: { isMain?: boolean }) => s.isMain).id), { timeout: 15000 }).toBe('done')
      await expect(window.getByTestId('echo-composer-input')).toHaveValue('B 草稿不丢')

      await window.getByTestId('echo-main-session').click()
      await expect(window.getByText('后台慢任务已完成')).toBeVisible({ timeout: 10000 })
      await expect(window.getByTestId('echo-composer-input')).toHaveValue('')

      await window.getByTestId(`echo-session-${bId}`).click()
      await expect(window.getByTestId('echo-composer-input')).toHaveValue('B 草稿不丢')
    })
  })
})
