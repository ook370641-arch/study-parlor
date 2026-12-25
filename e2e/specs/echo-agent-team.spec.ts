import { test, expect } from '../fixtures/electron'
import { enterEcho } from '../helpers/echo-common'
import fs from 'node:fs'
import path from 'node:path'

const fakeCodex = path.resolve(process.cwd(), 'tests/fixtures/fake-codex-app-server.mjs')

test.use({
  extraEnv: async ({ testConfigDir }, use) => {
    const searchCodexHome = path.join(testConfigDir, 'personal-codex-for-search')
    fs.mkdirSync(path.join(searchCodexHome, 'sessions', '2026', '12', '24'), { recursive: true })
    const sessionFile = path.join(searchCodexHome, 'sessions', '2026', '12', '24', 'rollout-e2e-001.jsonl')
    fs.writeFileSync(sessionFile, [
      JSON.stringify({ type: 'session_meta', timestamp: '2026-12-24T03:00:00Z', payload: { id: 'e2e-codex-001', cwd: '/demo/study-parlor', source: 'vscode' } }),
      JSON.stringify({ type: 'response_item', timestamp: '2026-12-24T03:00:10Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '昨晚想到一个灯火回声暗号，值得存进记忆。' }] } }),
      JSON.stringify({ type: 'response_item', timestamp: '2026-12-24T03:00:20Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '好，灯火回声暗号我已经帮你整理成三条线索。' }] } }),
    ].join('\n'))
    await use({
      ECHO_CODEX_COMMAND: fakeCodex,
      ECHO_CODEX_HOME: path.join(testConfigDir, 'echo-codex-home'),
      ECHO_SOURCE_CODEX_HOME: searchCodexHome,
      ECHO_SEARCH_CODEX_HOME: searchCodexHome,
      ECHO_TEAM_RUNTIME_DIR: path.join(testConfigDir, 'echo-team-runtime'),
    })
  },
})

test('1. 方案 1：主群聊委派气泡明确 @ 对应成员、新增 Agent 固定窗口与三空间页签', async ({ window }) => {
  await enterEcho(window)
  await expect(window.getByTestId('echo-team-room-btn')).toBeVisible()
  await expect(window.getByTestId('echo-team-agent-item-agent-lib-starter')).toBeVisible()

  await window.getByTestId('echo-team-add-agent').click()
  await expect(window.getByTestId('echo-agent-editor-modal')).toBeVisible()
  await window.getByTestId('echo-agent-name-input').fill('代码专家')
  await window.getByTestId('echo-agent-specialty-input').fill('编写与验证代码')
  await window.getByTestId('echo-agent-save').click()
  await expect(window.locator('[data-testid^="echo-team-agent-item-"]')).toHaveCount(3)

  await window.getByTestId('echo-team-room-btn').click()
  await window.getByTestId('echo-team-composer-input').fill('请委派资料专家核对注意力')
  await window.getByTestId('echo-team-send').click()

  const card = window.getByTestId('echo-team-delegation-card').first()
  await expect(card).toBeVisible({ timeout: 20000 })
  await expect(card.getByTestId(/^echo-delegation-mention-/)).toHaveText('@资料专家')
  await card.locator('button').first().click()
  await expect(window.getByTestId('echo-side-panel').getByTestId('echo-delegation-answer')).toContainText('注意力是交换来的', { timeout: 20000 })
  await expect(window.locator('[data-testid="echo-inline-mention"]').filter({ hasText: '@资料专家' }).first()).toBeVisible({ timeout: 20000 })

  await window.getByTestId('echo-team-agent-item-agent-lib-starter').click()
  await expect(window.getByTestId('echo-team-agent-main')).toBeVisible()
  await expect(window.getByTestId('echo-team-subtab-work')).toHaveCount(0)
  await expect(window.getByTestId('echo-side-group-work')).toBeVisible()
  await expect(window.getByTestId('echo-side-group-artifacts')).toBeVisible()
  await expect(window.getByTestId('echo-side-group-memory')).toBeVisible()

  await window.getByTestId('echo-side-tool-search').click()
  await expect(window.getByTestId('echo-local-search-input')).toBeVisible()
  await window.getByTestId('echo-local-search-subagent').check()
  await expect(window.getByTestId('echo-local-search-subagent')).toBeChecked()
  await window.getByTestId('echo-side-tab-home').click()
  await expect(window.getByTestId('echo-local-search-input')).toHaveCount(0)

  await window.getByTestId('echo-tab-config').click()
  await window.getByTestId('echo-config-tab-team').click()
  await expect(window.getByTestId('echo-team-config-tab')).toBeVisible()
})

test('2. Codex 审批请求在 Echo 弹卡：允许回 accept、拒绝回 decline', async ({ window }) => {
  await enterEcho(window)
  await window.getByTestId('echo-team-composer-input').fill('触发审批测试')
  await window.getByTestId('echo-team-send').click()
  await expect(window.getByTestId('echo-team-clarify-card').first()).toBeVisible({ timeout: 20000 })
  await window.getByTestId('echo-team-clarify-opt-0').first().click()
  await expect(window.locator('[data-testid="echo-team-room-main"]').getByText(/审批结果：accept/).first()).toBeVisible({ timeout: 20000 })

  await window.getByTestId('echo-team-composer-input').fill('再次触发审批测试')
  await window.getByTestId('echo-team-send').click()
  await expect(window.locator('[data-testid="echo-team-clarify-card"] button:not([disabled])').filter({ hasText: '拒绝' }).first()).toBeVisible({ timeout: 20000 })
  await window.locator('[data-testid="echo-team-clarify-card"] button:not([disabled])').filter({ hasText: '拒绝' }).last().click()
  await expect(window.locator('[data-testid="echo-team-room-main"]').getByText(/审批结果：decline/).first()).toBeVisible({ timeout: 20000 })
})

test('3. 用户直接 @ 只叫被点名成员；左侧私聊窗口独立上下文不污染主群聊', async ({ window }) => {
  await enterEcho(window)
  await window.getByTestId('echo-team-mention-btn').click()
  await window.getByTestId('echo-team-mention-pick-agent-lib-starter').click()
  await expect(window.getByTestId('echo-composer-mention-chip-agent-lib-starter')).toBeVisible()
  await window.getByTestId('echo-team-composer-input').fill('单独回我一句')
  await window.getByTestId('echo-team-send').click()
  await expect(window.locator('[data-testid="echo-team-room-main"]').getByText(/收到：/).first()).toBeVisible({ timeout: 20000 })
  await expect(window.getByTestId('echo-team-delegation-card')).toHaveCount(0)

  await window.getByTestId('echo-team-agent-item-agent-lib-starter').click()
  await window.getByTestId('echo-team-composer-input').fill('私聊秘密标记内容')
  await window.getByTestId('echo-team-send').click()
  await expect(window.locator('[data-testid="echo-private-chat-stream"]').getByText(/【已收到私聊标记】/).first()).toBeVisible({ timeout: 20000 })

  await window.getByTestId('echo-team-room-btn').click()
  await expect(window.getByTestId('echo-team-stream').getByText('私聊秘密标记内容')).toHaveCount(0)
})

test('4. Codex 通过真实 MCP 子进程写入产物与记忆，窗口页签实时可见并可预览', async ({ window }) => {
  await enterEcho(window)
  await window.getByTestId('echo-team-composer-input').fill('触发写产物和记忆')
  await window.getByTestId('echo-team-send').click()
  await expect(window.getByTestId('echo-team-stream').getByText('已保存产物和记忆。')).toBeVisible({ timeout: 20000 })

  // 产物与记忆在右侧「概览」侧栏的标签页中直接预览，不弹中央预览窗
  await window.getByTestId('echo-side-tab-home').click()
  const artifactRow = window.locator('[data-testid^="echo-side-artifact-"]').filter({ hasText: 'E2E测试产物.md' }).first()
  await expect(artifactRow).toBeVisible({ timeout: 10000 })
  await artifactRow.click()
  await expect(window.getByTestId('echo-side-file-content')).toContainText('这是 Codex 通过 MCP 写入的正文。', { timeout: 10000 })

  await window.getByTestId('echo-side-tab-home').click()
  const memoryRow = window.locator('[data-testid^="echo-side-memory-"]').filter({ hasText: 'e2e-pref.md' }).first()
  await expect(memoryRow).toBeVisible({ timeout: 10000 })
  await memoryRow.click()
  await expect(window.getByTestId('echo-side-file-content')).toContainText('MEMORY-E2E-77', { timeout: 10000 })
})

test('5. 本机历史会话搜索：磁盘 Codex JSONL → 检索命中 → 预览 → 引用进输入框（只读不接管）', async ({ window }) => {
  await enterEcho(window)
  await window.getByTestId('echo-side-tool-search').click()
  await window.getByTestId('echo-local-search-input').fill('灯火回声暗号')
  await window.getByTestId('echo-local-search-run').click()
  await expect(window.getByTestId('echo-local-search-result').first()).toBeVisible({ timeout: 15000 })
  await window.getByTestId('echo-local-search-result').first().click()
  await expect(window.getByTestId('echo-side-search-preview')).toContainText('值得存进记忆')
  await window.getByTestId('echo-local-search-quote-side').click()
  await expect(window.getByTestId('echo-quoted-ref-chip-0')).toContainText('灯火回声暗号')
  await expect(window.getByTestId('echo-team-composer-input')).not.toHaveValue(/reference_from_local_history/)
})
