import { test, expect } from '../fixtures/electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { enterEchoWithMock, startEchoLlmMock, sendChat, chatRequestsOf, makeTempHome } from '../helpers/echo-common'

const tempHome = makeTempHome()
test.use({ extraEnv: tempHome.env })

test.describe('Echo 配置页与技能体系链路（按代码 EchoConfigPanel.tsx / skills.ts / prompt-builder.ts）', () => {
  test.afterAll(() => tempHome.cleanup())

  test('默认打开上下文子 Tab；4 层提示词手风琴展开权限正确，卷宗层只读同步 .profile.json 原文', async ({ window, testLibraryPath }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      fs.writeFileSync(path.join(testLibraryPath, '.profile.json'), JSON.stringify({
        name: '测试者', profile_text: '我偏好结构化结论与反谄媚表达', preferred_topics: ['产品决策', '认知科学'],
      }))
      await window.reload()
      await window.waitForLoadState('domcontentloaded')
      await window.getByTestId('cover-light-button').waitFor({ state: 'visible', timeout: 20000 })
      await window.getByTestId('cover-light-button').click()
      await expect(window.getByTestId('echo-page')).toBeVisible({ timeout: 15000 })
      await window.getByTestId('echo-tab-config').click()
      await expect(window.getByTestId('echo-config-panel')).toBeVisible()
      await expect(window.getByTestId('echo-prompt-row-base')).toBeVisible()

      await window.getByTestId('echo-prompt-row-base').click()
      await expect(window.getByTestId('echo-base-prompt-textarea')).toBeVisible()

      await window.getByTestId('echo-prompt-row-profile').click()
      await expect(window.getByTestId('echo-base-prompt-textarea')).toHaveCount(0)
      const panel = window.getByTestId('echo-config-panel')
      await expect(panel).toContainText('我偏好结构化结论与反谄媚表达')
      await expect(panel).toContainText('产品决策')

      await window.getByTestId('echo-prompt-row-skillIndex').click()
      await expect(panel).not.toContainText('我偏好结构化结论与反谄媚表达')
      await expect(panel).toContainText('ingest-recording')

      await window.getByTestId('echo-prompt-row-safety').click()
      await expect(panel).toContainText('安全与数据边界（不可违反）')
      await expect(panel).not.toContainText('ingest-recording（')
      await window.getByTestId('echo-prompt-row-safety').click()
      await expect(panel).not.toContainText('安全与数据边界（不可违反）')
    } finally {
      await mock.close()
    }
  })

  test('卷宗 .profile.json 实时修改后下一轮真实 LLM 请求的 system 消息包含最新画像与领域', async ({ window, testLibraryPath }) => {
    fs.writeFileSync(path.join(testLibraryPath, '.profile.json'), JSON.stringify({ name: '初始', profile_text: '初始画像', preferred_topics: [] }))
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: '卷宗注入回复完成。' }))
    try {
      await enterEchoWithMock(window, mock.url)
      fs.writeFileSync(path.join(testLibraryPath, '.profile.json'), JSON.stringify({
        name: '测试者', profile_text: '最新卷宗暗号 ZEBRA-PROFILE-987 反谄媚优先', preferred_topics: ['决策分析', '产品战略'],
      }))
      await sendChat(window, '测试卷宗实时注入下一轮请求')
      await expect(window.getByText('卷宗注入回复完成。')).toBeVisible({ timeout: 20000 })
      const sys = String(chatRequestsOf(mock).slice(-1)[0].messages![0].content)
      expect(sys).toContain('ZEBRA-PROFILE-987')
      expect(sys).toContain('决策分析')
    } finally {
      await mock.close()
    }
  })

  test('基础提示词编辑保存落盘并注入下一轮 system，恢复默认删除 prompts/base.md 还原', async ({ window, testLibraryPath }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: '基础提示词验证完成。' }))
    const baseFile = path.join(testLibraryPath, '点亮灯火', 'prompts', 'base.md')
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-prompt-row-base').click()
      const customBase = '# 自定义 Echo 基础规则\n\nCUSTOM-BASE-MARKER-42：所有回答必须先给一句话结论。'
      await window.getByTestId('echo-base-prompt-textarea').fill(customBase)
      await window.getByTestId('echo-base-prompt-save').click()
      await expect.poll(() => fs.existsSync(baseFile)).toBe(true)
      expect(fs.readFileSync(baseFile, 'utf8')).toContain('CUSTOM-BASE-MARKER-42')

      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '验证自定义基础提示词生效')
      await expect(window.getByText('基础提示词验证完成。')).toBeVisible({ timeout: 20000 })
      expect(String(chatRequestsOf(mock).slice(-1)[0].messages![0].content)).toContain('CUSTOM-BASE-MARKER-42')

      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-prompt-row-base').click()
      await expect(window.getByTestId('echo-base-prompt-textarea')).toHaveValue(/CUSTOM-BASE-MARKER-42/)
      await window.getByTestId('echo-base-prompt-reset').click()
      await expect(window.getByTestId('echo-base-prompt-textarea')).not.toHaveValue(/CUSTOM-BASE-MARKER-42/)
      await expect(window.getByTestId('echo-base-prompt-textarea')).toHaveValue(/个人记忆与上下文伙伴/)
      await expect.poll(() => fs.existsSync(baseFile)).toBe(false)
    } finally {
      await mock.close()
    }
  })

  test('预览组装全文弹窗展示估算 token 与安全层全文，打开与点击遮罩关闭全程零 LLM 请求', async ({ window }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      mock.clearRequests()

      await window.getByTestId('echo-prompt-preview-btn').click()
      const modal = window.getByTestId('echo-prompt-preview-modal')
      await expect(modal).toBeVisible()
      await expect(modal).toContainText(/估算 \d+ tokens，未发请求/)
      await expect(modal.locator('pre')).toContainText('安全与数据边界（不可违反）')
      await window.getByTestId('echo-prompt-preview-close').click()
      await expect(modal).toHaveCount(0)

      await window.getByTestId('echo-prompt-preview-btn').click()
      await expect(modal).toBeVisible()
      await window.mouse.click(8, 8)
      await expect(modal).toHaveCount(0)
      expect(mock.requests.length).toBe(0)
    } finally {
      await mock.close()
    }
  })

  test('新建自定义技能 → frontmatter 非法工具名校验报错 → 合法保存落盘 → 启停控制提示词索引 → 去对话里试用预填', async ({ window, testLibraryPath }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    const skillsDir = path.join(testLibraryPath, '点亮灯火', 'skills')
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-config-tab-skills').click()
      await expect(window.getByTestId('echo-skill-card-ingest-recording')).toBeVisible()
      await expect(window.getByTestId('echo-skill-card-weekly-review')).toBeVisible()
      const builtinCount = await window.evaluate(async () => (await (window as any).api.echoSkillsList()).length)
      expect(builtinCount).toBe(8)
      await expect(window.locator('[data-testid^="echo-skill-card-"]')).toHaveCount(8)

      await window.getByTestId('echo-skill-create-toggle').click()
      await window.getByTestId('echo-skill-create-input').fill('我的复盘模板')
      await window.getByTestId('echo-skill-create-submit').click()

      await expect.poll(() => fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).find(d => d.startsWith('custom-')) : undefined).toBeTruthy()
      const skillName = fs.readdirSync(skillsDir).find(d => d.startsWith('custom-'))!
      const skillFile = path.join(skillsDir, skillName, 'SKILL.md')
      await expect(window.locator('[data-testid="echo-config-panel"]')).toContainText('我的复盘模板')
      await expect(window.locator('[data-testid="echo-config-panel"]')).toContainText(`· ${skillName}`)

      await window.getByTestId('echo-skill-edit-btn').click()
      const invalidSkill = ['---', `name: ${skillName}`, 'title: 我的复盘模板', 'description: 复盘用', 'type: task', 'tools: [nonexistent_tool_xyz]', '---', '', '规则正文。'].join('\n')
      await window.getByTestId('echo-skill-textarea').fill(invalidSkill)
      await window.getByTestId('echo-skill-save-btn').click()
      await expect(window.getByTestId('echo-skill-error')).toContainText('技能引用了不存在的工具')
      await expect(window.getByTestId('echo-skill-textarea')).toBeVisible()
      await window.getByTestId('echo-skill-cancel-btn').click()
      await expect(window.getByTestId('echo-skill-textarea')).toHaveCount(0)

      await window.getByTestId('echo-skill-edit-btn').click()
      const validSkill = ['---', `name: ${skillName}`, 'title: 我的复盘模板', 'description: 复盘专用模板描述', 'type: task', 'tools: [search_echo]', '---', '', '# 复盘模板', 'CUSTOM_SKILL_BODY_888：先找事实再下结论。'].join('\n')
      await window.getByTestId('echo-skill-textarea').fill(validSkill)
      await window.getByTestId('echo-skill-save-btn').click()
      await expect(window.getByTestId('echo-skill-textarea')).toHaveCount(0)
      await expect(window.getByText('绑定工具：search_echo')).toBeVisible()
      expect(fs.readFileSync(skillFile, 'utf8')).toContain('CUSTOM_SKILL_BODY_888')

      await window.getByTestId(`echo-skill-toggle-${skillName}`).click()
      await expect(window.getByTestId(`echo-skill-toggle-${skillName}`)).toHaveAttribute('aria-checked', 'false')
      await window.getByTestId('echo-config-tab-context').click()
      await window.getByTestId('echo-prompt-preview-btn').click()
      await expect(window.getByTestId('echo-prompt-preview-modal').locator('pre')).not.toContainText(skillName)
      await window.getByTestId('echo-prompt-preview-close').click()

      await window.getByTestId('echo-config-tab-skills').click()
      await window.getByTestId(`echo-skill-card-${skillName}`).click()
      await window.getByTestId(`echo-skill-toggle-${skillName}`).click()
      await expect(window.getByTestId(`echo-skill-toggle-${skillName}`)).toHaveAttribute('aria-checked', 'true')
      await window.getByTestId('echo-config-tab-context').click()
      await window.getByTestId('echo-prompt-preview-btn').click()
      await expect(window.getByTestId('echo-prompt-preview-modal').locator('pre')).toContainText(`${skillName}（我的复盘模板）`)
      await window.getByTestId('echo-prompt-preview-close').click()

      await window.getByTestId('echo-config-tab-skills').click()
      await window.getByTestId(`echo-skill-card-${skillName}`).click()
      await window.getByTestId('echo-skill-try-btn').click()
      await expect(window.getByTestId('echo-chat-panel')).toBeVisible()
      await expect(window.getByTestId('echo-team-composer-input')).toHaveValue(/请使用「我的复盘模板」技能/)
    } finally {
      await mock.close()
    }
  })

  test('内置技能 ingest-recording 覆盖保存后 load_skill 真实读到自定义规则，恢复默认删覆盖文件并还原内置', async ({ window, testLibraryPath }) => {
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('调用录音技能看规则')) {
        if (tools.length === 0) return { kind: 'tools', calls: [{ id: `ov-${Date.now()}`, name: 'load_skill', args: { skill_name: 'ingest-recording' } }] }
        return { kind: 'text', text: '技能内容读取完成。' }
      }
      return { kind: 'text', text: 'ok' }
    })
    const overrideFile = path.join(testLibraryPath, '点亮灯火', 'skills', 'ingest-recording', 'SKILL.md')
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-config-tab-skills').click()
      await window.getByTestId('echo-skill-card-ingest-recording').click()
      await window.getByTestId('echo-skill-edit-btn').click()
      const original = await window.getByTestId('echo-skill-textarea').inputValue()
      await window.getByTestId('echo-skill-textarea').fill(original + '\n\n自定义追加规则 OVERRIDE-RULE-777。')
      await window.getByTestId('echo-skill-save-btn').click()
      await expect(window.getByTestId('echo-skill-reset-btn')).toBeVisible()
      expect(fs.existsSync(overrideFile)).toBe(true)

      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '第一次调用录音技能看规则')
      await expect(window.getByText('技能内容读取完成。')).toBeVisible({ timeout: 20000 })
      const toolTexts1 = chatRequestsOf(mock).flatMap(r => r.messages!.filter(m => m.role === 'tool').map(m => String(m.content ?? '')))
      expect(toolTexts1.some(t => t.includes('OVERRIDE-RULE-777'))).toBe(true)

      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-config-tab-skills').click()
      await window.getByTestId('echo-skill-card-ingest-recording').click()
      await window.getByTestId('echo-skill-reset-btn').click()
      await expect(window.getByTestId('echo-skill-reset-btn')).toHaveCount(0)
      await expect.poll(() => fs.existsSync(overrideFile)).toBe(false)

      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '第二次调用录音技能看规则')
      await expect(window.getByText('技能内容读取完成。').nth(1)).toBeVisible({ timeout: 20000 })
      const lastLoadTool = chatRequestsOf(mock).slice(-1)[0].messages!.filter(m => m.role === 'tool').slice(-1)[0].content
      expect(String(lastLoadTool)).not.toContain('OVERRIDE-RULE-777')
    } finally {
      await mock.close()
    }
  })

  test('子 Tab 往返保持开关状态并写入 settings.json；工具开关数量与 tools-list 一致', async ({ window, testLibraryPath }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      const expectedToolCount = await window.evaluate(async () => (await (window as any).api.echoToolsList()).length)
      await expect(window.locator('[data-testid^="echo-tool-switch-"]')).toHaveCount(expectedToolCount)
      await expect(window.locator('[data-testid^="echo-domain-switch-"]')).toHaveCount(5)

      await window.getByTestId('echo-domain-switch-books').click()
      await window.getByTestId('echo-tool-switch-web_search').click()
      await window.getByTestId('echo-config-tab-skills').click()
      await expect(window.getByTestId('echo-skill-card-parlor-notes')).toBeVisible()
      await window.getByTestId('echo-config-tab-context').click()

      await expect(window.getByTestId('echo-domain-switch-books')).toHaveAttribute('aria-checked', 'false')
      await expect(window.getByTestId('echo-tool-switch-web_search')).toHaveAttribute('aria-checked', 'false')
      const saved = JSON.parse(fs.readFileSync(path.join(testLibraryPath, '点亮灯火', 'settings.json'), 'utf8'))
      expect(saved.disabledDomains).toContain('books')
      expect(saved.disabledTools).toContain('web_search')

      await window.getByTestId('echo-domain-switch-books').click()
      await window.getByTestId('echo-tool-switch-web_search').click()
      await expect(window.getByTestId('echo-domain-switch-books')).toHaveAttribute('aria-checked', 'true')
      await expect(window.getByTestId('echo-tool-switch-web_search')).toHaveAttribute('aria-checked', 'true')
    } finally {
      await mock.close()
    }
  })

  test('配置页卷宗行内「去 设置 → 卷宗 修改」跳转设置卷宗页并返回 Echo 配置页（PRD §8.1）', async ({ window }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-config-tab-context').click()
      await window.getByTestId('echo-prompt-row-profile').click()
      const btn = window.getByTestId('echo-profile-goto-btn')
      await expect(btn).toBeVisible()
      await expect(btn).toHaveText('去 设置 → 卷宗 修改')
      await btn.click()

      await expect(window.getByTestId('settings-page')).toBeVisible({ timeout: 15000 })
      await expect(window.getByTestId('profile-page')).toBeVisible({ timeout: 15000 })
      await expect(window.getByTestId('profile-name-display').or(window.getByTestId('profile-name-input')).first()).toBeVisible()

      await window.getByTestId('settings-back-button').click()
      await expect(window.getByTestId('echo-config-panel')).toBeVisible({ timeout: 15000 })
    } finally {
      await mock.close()
    }
  })
})
