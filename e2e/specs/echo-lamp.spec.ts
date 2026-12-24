import { test, expect } from '../fixtures/electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { ServerResponse } from 'node:http'
import { createMockServer, type MockServer } from '../helpers/mock-server'

async function sseStream(res: ServerResponse, payloads: Record<string, unknown>[]) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  for (const p of payloads) {
    res.write(`data: ${JSON.stringify(p)}\n\n`)
    await new Promise(r => setTimeout(r, 12))
  }
  res.write('data: [DONE]\n\n')
  res.end()
}

function toolCallPayload(id: string, name: string, args: Record<string, unknown>) {
  return [{
    id: `chunk-${id}`,
    choices: [{ delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }],
  }]
}

function textPayload(text: string) {
  const half = Math.max(1, Math.ceil(text.length / 2))
  return [
    { choices: [{ delta: { content: text.slice(0, half) } }] },
    { choices: [{ delta: { content: text.slice(half) }, finish_reason: 'stop' }] },
  ]
}

async function startEchoMockLlm(): Promise<MockServer> {
  return createMockServer([
    {
      method: 'POST',
      path: /\/chat\/completions$/,
      handler: async (_req, res, body) => {
        const reqBody = JSON.parse(body) as {
          stream?: boolean
          messages?: { role: string; content?: string | null }[]
          tools?: { function: { name: string } }[]
        }
        // 非流式请求 = 录音引擎收尾概览摘要
        if (reqBody.stream === false) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ title: '体验会示例概览', summary: '讨论排期预算与改版。', tags: ['会议'] }) } }] }))
          return
        }
        const msgs = reqBody.messages ?? []
        const systemText = String(msgs[0]?.content ?? '')
        const lastUser = [...msgs].reverse().find(m => m.role === 'user')
        const lastUserText = String(lastUser?.content ?? '')
        const tools = msgs.filter(m => m.role === 'tool')
        const toolNames = tools.map(m => m.content)

        if (lastUserText.includes('触发澄清') && !toolNames.some(t => t.includes('user_answer'))) {
          await sseStream(res, toolCallPayload('cq-e2e', 'ask_user_question', {
            question: '你想整理成哪一类卡片？',
            options: [
              { label: '会议结论与待办卡', description: '按议题分开结论与负责人待办' },
              { label: '灵感提炼卡', description: '提炼点子并保留原话线索' },
            ],
          }))
          return
        }
        const answeredTool = toolNames.find(t => t.includes('user_answer'))
        if (answeredTool) {
          await sseStream(res, textPayload('已按你选择的方案继续整理完成，这次澄清很有用。'))
          return
        }

        const recMatch = systemText.match(/recording_id[）)：:\s]+([a-zA-Z0-9-]{6,})/)
        if (tools.length === 0) {
          if (!recMatch && !lastUserText.includes('查询')) {
            await sseStream(res, toolCallPayload('cq-auto', 'ask_user_question', {
              question: '我当前还没锁定要聊哪段录音，你想怎么处理？',
              options: [{ label: '先帮我推荐一段最近录音' }, { label: '按当前已挂载的素材继续' }],
            }))
            return
          }
          await sseStream(res, toolCallPayload('t-load-skill', 'load_skill', { skill_name: 'ingest-recording' }))
          return
        }
        if (tools.length === 1) {
          const rid = recMatch?.[1] || ''
          await sseStream(res, toolCallPayload('t-get-tr', 'get_transcript', { recording_id: rid, query_hint: '体验会' }))
          return
        }
        if (tools.length === 2) {
          await sseStream(res, toolCallPayload('t-save-card', 'save_event_card', {
            title: '体验会整理卡（E2E）', summary: '定了周日下午体验会，30 位种子用户。', category: 'event',
            topics: [{ title: '体验会排期', conclusions: ['周日下午 13:30 到 15:30'] }],
            quote_refs: [{ startSec: 64, quote: '那就这么定了吧，别再来回改了：定周日下午一点半到三点半' }],
            ignoredSummary: '忽略了点外卖与拿快递的闲聊片段',
          }))
          return
        }
        await sseStream(res, textPayload('体验会整理完成，已保存事件卡到点亮灯火目录。'))
      },
    },
  ])
}

async function setupMockModelAndEnterEcho(window: any, mockUrl: string) {
  await window.evaluate(async (baseUrl: string) => {
    const res = await (window as any).api.llmConfigSave(null, { apiKey: 'mock-e2e-key', baseUrl, model: 'mock-echo-model' })
    if (res?.ok && res.id) await (window as any).api.llmConfigSetActive(res.id)
  }, `${mockUrl}/v1`)

  await window.waitForLoadState('domcontentloaded')
  const nameInput = window.locator('[data-testid="cover-name-input"]')
  const lightBtn = window.locator('[data-testid="cover-light-button"]')
  await nameInput.or(lightBtn).first().waitFor({ state: 'visible', timeout: 30000 })
  if (await nameInput.isVisible().catch(() => false)) {
    await nameInput.fill('E2E 灯火测试员')
    await window.locator('[data-testid="cover-enter-button"]').click()
    await expect(window.getByTestId('briefing-page')).toBeVisible({ timeout: 20000 })
    await window.reload()
    await window.waitForLoadState('domcontentloaded')
  }
  await lightBtn.waitFor({ state: 'visible', timeout: 10000 })
  await lightBtn.click()
  await expect(window.getByTestId('echo-page')).toBeVisible({ timeout: 15000 })
}

test.describe('点亮灯火 Echo E2E（封面入口、录音、原生工具轨迹、澄清、会话与配置）', () => {
  let mock: MockServer
  test.beforeAll(async () => { mock = await startEchoMockLlm() })
  test.afterAll(async () => { await mock?.close() })
  test.beforeEach(async () => { mock.clearRequests() })

  test('封面点亮灯火 → 素材示例引擎转写 → 多轮工具 skill 与卡片落盘与轨迹展开 → 原有笔记不动', async ({ window, testLibraryPath }) => {
    fs.mkdirSync(path.join(testLibraryPath, 'notes'), { recursive: true })
    fs.writeFileSync(path.join(testLibraryPath, 'notes', 'keep.md'), '原有笔记正文不可改动')

    await setupMockModelAndEnterEcho(window, mock.url)

    // 切到素材页载入示例转写（走真实引擎流水线）
    await window.getByTestId('echo-tab-materials').click()
    await expect(window.getByTestId('echo-materials-panel')).toBeVisible()
    await window.getByTestId('echo-materials-fixture').click()

    await expect.poll(async () => {
      const list = await window.evaluate(async () => (window as any).api.echoListMaterials())
      return list[0]?.status
    }, { timeout: 30000 }).toBe('ready')

    await expect(window.getByTestId('echo-materials-dropzone')).toBeVisible()
    await window.locator('[data-testid^="echo-material-chat-"]').first().click()
    await expect(window.getByTestId('echo-mounted-line')).toBeVisible()

    // 对话发起整理：真实原生工具 loop 连续 4 轮
    await window.getByTestId('echo-composer-input').fill('请整理这段会议录音')
    await window.getByTestId('echo-send-btn').click()
    await expect(window.getByText('体验会整理完成，已保存事件卡到点亮灯火目录。')).toBeVisible({ timeout: 45000 })

    // 工具轨迹在输出结论后自动折叠为「已工作」摘要行，点击展开后再逐层看步骤与参数
    const workedSummary = window.locator('[data-testid^="echo-worked-summary-"]').first()
    await expect(workedSummary).toBeVisible()
    await workedSummary.click()
    const statusBtns = window.locator('[data-testid^="echo-trace-status-"]')
    await expect(statusBtns.first()).toBeVisible()
    const detailBlocks = window.locator('[data-testid^="echo-trace-detail-"]')
    await expect(detailBlocks).toHaveCount(0)

    await statusBtns.first().click()
    await expect(window.getByText(/加载了技能规则/).first()).toBeVisible()
    await window.locator('[data-testid^="echo-trace-param-"]').first().click()
    await expect(detailBlocks.first()).toBeVisible()

    // 来源浮层打开与关闭
    await window.getByText('录音原文出处').first().click()
    await expect(window.getByTestId('echo-source-drawer')).toBeVisible()
    await window.getByTestId('echo-source-close').click()
    await expect(window.getByTestId('echo-source-drawer')).toHaveCount(0)

    // 检查磁盘产物与原目录隔离
    const tFiles = fs.readdirSync(path.join(testLibraryPath, '点亮灯火', 'transcripts')).filter(f => f.endsWith('.json'))
    const cFiles = fs.readdirSync(path.join(testLibraryPath, '点亮灯火', 'cards')).filter(f => f.endsWith('.json'))
    expect(tFiles.length).toBeGreaterThan(0)
    expect(cFiles.length).toBeGreaterThan(0)
    expect(fs.readFileSync(path.join(testLibraryPath, 'notes', 'keep.md'), 'utf8')).toBe('原有笔记正文不可改动')
  })

  test('问题澄清组件：触发澄清卡 → 点击选项 → 会话恢复并完成回答', async ({ window }) => {
    await setupMockModelAndEnterEcho(window, mock.url)
    // 打开主对话空态，查看语录或点建议
    await window.getByTestId('echo-composer-input').fill('触发澄清')
    await window.getByTestId('echo-send-btn').click()
    await expect(window.getByTestId('echo-clarify-card')).toBeVisible({ timeout: 20000 })
    await expect(window.getByText('你想整理成哪一类卡片？')).toBeVisible()
    await window.getByTestId('echo-clarify-option-0').click()
    await expect(window.getByText('已按你选择的方案继续整理完成，这次澄清很有用。')).toBeVisible({ timeout: 20000 })
    await expect(window.getByTestId('echo-clarify-answered')).toBeVisible()
  })

  test('三标签流转、会话管理、配置页与全局设置火山切换', async ({ window }) => {
    await setupMockModelAndEnterEcho(window, mock.url)

    // 会话管理：新建 → 重命名 → 删除
    await window.getByTestId('echo-new-session').click()
    await expect(window.getByTestId('echo-empty-state')).toBeVisible()
        const menus = window.locator('[data-testid^="echo-session-menu-"]')
    const count = await menus.count()
    await expect.poll(async () => await menus.count(), { timeout: 10000 }).toBeGreaterThanOrEqual(2)
    const cnt2 = await menus.count()
    const lastMenu0 = menus.nth(cnt2 - 1)
    const lastMenu = lastMenu0
    await lastMenu.click()
    const menuId = await lastMenu.getAttribute('data-testid')
    const sid = menuId!.replace('echo-session-menu-', '')
    await window.getByTestId(`echo-session-rename-${sid}`).click()
    await window.getByTestId('echo-session-rename-input').fill('E2E 改后的会话名')
    await window.getByTestId('echo-session-rename-input').press('Enter')
    await expect(window.getByText('E2E 改后的会话名')).toBeVisible()

    await window.getByTestId(`echo-session-menu-${sid}`).click()
    await window.getByTestId(`echo-session-delete-${sid}`).click()
    await window.getByTestId(`echo-session-del-${sid}`).click()
    await expect(window.getByText('E2E 改后的会话名')).toHaveCount(0)

    // 配置页两个子 Tab 与域开关
    await window.getByTestId('echo-tab-config').click()
    await expect(window.getByTestId('echo-config-panel')).toBeVisible()
    await window.getByTestId('echo-domain-switch-notes').click()
    await expect.poll(async () => window.evaluate(async () => (await (window as any).api.echoSettingsGet()).disabledDomains)).toContain('notes')
    await window.getByTestId('echo-config-tab-skills').click()
    await expect(window.getByTestId('echo-skill-card-ingest-recording')).toBeVisible()
    await window.getByTestId('echo-skill-card-ingest-recording').click()
    await expect(window.getByTestId('echo-skill-edit-btn')).toBeVisible()

    // 回到对话，从左下角唯一设置入口进 Echo 专属设置外壳并切换火山 ASR
    await window.getByTestId('echo-tab-chat').click()
    await expect(window.getByTestId('echo-top-settings-btn')).toHaveCount(0)
    await window.getByTestId('echo-bottom-settings-btn').click()
    await expect(window.getByTestId('settings-page')).toBeVisible({ timeout: 10000 })
    await expect(window.getByTestId('briefing-source-sidebar')).toHaveCount(0)
    await expect(window.getByTestId('echo-tab-chat')).toBeVisible()
    await expect(window.getByTestId('settings-echo-service')).toBeVisible()
    await window.getByTestId('settings-primary-echo').click()
    await expect(window.getByTestId('echo-asr-card')).toBeVisible()
    await window.getByTestId('echo-asr-choice-local').click()
    await expect(window.getByTestId('echo-local-panel')).toBeVisible()
    await expect(window.getByTestId('echo-asr-key-input')).toHaveCount(0)
    await window.getByTestId('echo-asr-choice-dashscope').click()
    await expect(window.getByTestId('echo-open-bailian-guide')).toBeVisible()
    await expect(window.getByTestId('echo-dashscope-advanced')).not.toHaveAttribute('open')
    await window.getByTestId('echo-dashscope-advanced').locator('summary').click()
    await expect(window.getByTestId('echo-dashscope-advanced')).toHaveAttribute('open', '')
    await expect(window.getByTestId('echo-asr-base-input')).toHaveValue('https://dashscope.aliyuncs.com/api/v1')
    await window.getByTestId('settings-back-button').click()
    await expect(window.getByTestId('settings-page')).toHaveCount(0)
    await expect(window.getByTestId('echo-chat-panel')).toBeVisible()
  })
})
