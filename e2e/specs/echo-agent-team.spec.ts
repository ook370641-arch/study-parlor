import { test, expect } from '../fixtures/electron'
import path from 'node:path'

const fakeCodex = path.resolve(process.cwd(), 'tests/fixtures/fake-codex-app-server.mjs')

test.use({
  extraEnv: async ({ testConfigDir }, use) => {
    await use({
      ECHO_CODEX_COMMAND: fakeCodex,
      ECHO_CODEX_HOME: path.join(testConfigDir, 'echo-codex-home'),
      ECHO_SOURCE_CODEX_HOME: path.join(testConfigDir, 'no-personal-codex'),
      ECHO_TEAM_RUNTIME_DIR: path.join(testConfigDir, 'echo-team-runtime'),
      ECHO_MCP_SERVER_SCRIPT: path.resolve(process.cwd(), 'out/main/echo-mcp-server.js'),
    })
  },
})

async function enterEcho(window: import('@playwright/test').Page) {
  const nameInput = window.locator('[data-testid="cover-name-input"]')
  if (await nameInput.isVisible({ timeout: 3000 }).catch(() => false)) {
    await nameInput.fill('灯火测试')
    await window.locator('[data-testid="cover-light-button"]').click()
  }
  if (await window.locator('[data-testid="cover-enter-button"]').isVisible({ timeout: 3000 }).catch(() => false)) {
    await window.locator('[data-testid="cover-enter-button"]').click()
  }
  await window.getByTestId('echo-tab-chat').click().catch(() => {})
  await expect(window.getByTestId('echo-page')).toBeVisible({ timeout: 15000 })
  await window.getByTestId('echo-tab-chat').click()
}

test('方案 1：主群聊委派气泡明确 @ 对应成员、新增 Agent 固定窗口与三空间页签', async ({ window }) => {
  await enterEcho(window)
  await expect(window.getByTestId('echo-team-room-btn')).toBeVisible()
  await expect(window.getByTestId('echo-team-agent-item-agent-lib-starter')).toBeVisible()

  // 新增一个 Agent，左侧固定窗口立即出现
  await window.getByTestId('echo-team-add-agent').click()
  await expect(window.getByTestId('echo-agent-editor-modal')).toBeVisible()
  await window.getByTestId('echo-agent-name-input').fill('代码专家')
  await window.getByTestId('echo-agent-specialty-input').fill('编写与验证代码')
  await window.getByTestId('echo-agent-save').click()
  await expect(window.getByTestId('echo-team-agent-item-agent-lib-starter')).toBeVisible()
  await expect(window.locator('[data-testid^="echo-team-agent-item-"]')).toHaveCount(4)

  // 回到主群聊，触发主助理委派资料专家 → 出现醒目的 @资料专家 委派气泡
  await window.getByTestId('echo-team-room-btn').click()
  await window.getByTestId('echo-team-composer-input').fill('请委派资料专家核对注意力')
  await window.getByTestId('echo-team-send').click()

  const card = window.getByTestId('echo-team-delegation-card').first()
  await expect(card).toBeVisible({ timeout: 20000 })
  await expect(card.getByTestId(/^echo-delegation-mention-/)).toHaveText('@资料专家')
  await expect(card.getByTestId('echo-delegation-answer')).toContainText('注意力是交换来的', { timeout: 20000 })
  await expect(window.locator('[data-testid="echo-inline-mention"]').filter({ hasText: '@资料专家' }).first()).toBeVisible({ timeout: 20000 })

  // 切到固定 Agent 窗口，验证私聊、工作记录、产物、记忆四个页签
  await window.getByTestId('echo-team-agent-item-agent-lib-starter').click()
  await expect(window.getByTestId('echo-team-agent-main')).toBeVisible()
  await window.getByTestId('echo-team-subtab-work').click()
  await expect(window.getByTestId('echo-private-work-tab')).toBeVisible()
  await window.getByTestId('echo-team-subtab-artifacts').click()
  await expect(window.getByTestId('echo-private-artifacts-tab')).toBeVisible()
  await window.getByTestId('echo-team-subtab-memory').click()
  await expect(window.getByTestId('echo-private-memory-tab')).toBeVisible()

  // 本机搜索弹窗（四家来源与包含子代理开关）
  await window.getByTestId('echo-team-local-search-btn').click()
  await expect(window.getByTestId('echo-local-search-modal')).toBeVisible()
  await window.getByTestId('echo-local-search-subagent').check()
  await expect(window.getByTestId('echo-local-search-subagent')).toBeChecked()

  // 配置页 Agent 团队子 Tab
  await window.getByTestId('echo-tab-config').click()
  await window.getByTestId('echo-config-tab-team').click()
  await expect(window.getByTestId('echo-team-config-tab')).toBeVisible()
})
