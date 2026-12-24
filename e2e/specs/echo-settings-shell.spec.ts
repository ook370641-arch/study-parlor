import { test, expect } from '../fixtures/electron'
import { chromium } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import * as crypto from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  enterEchoWithMock, startEchoLlmMock,
  makeTempHome, allMaterials,
} from '../helpers/echo-common'
import { killProcessTree } from '../helpers/process-cleanup'
import { buildE2EElectronEnv, E2E_SAFE_CHROMIUM_ARGS, E2E_SPAWN_DETACHED } from '../helpers/electron-launch'

const tempHome = makeTempHome()
test.use({ extraEnv: tempHome.env })

function sha256File(p: string): string | null {
  return fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : null
}

test.describe('Echo 全局设置与外壳兼容链路（按代码 EchoSettings.tsx / Echo.tsx / Settings.tsx / 持久化）', () => {
  test.afterAll(() => tempHome.cleanup())

  test('独立模型选择不改全局 activeLlmConfigId，请求打到所选服务；恢复跟随全局；Composer 模型菜单同步显示', async ({ window }) => {
    const serverA = await startEchoLlmMock(() => ({ kind: 'text', text: '模型A的回答。' }))
    const serverB = await startEchoLlmMock(() => ({ kind: 'text', text: '模型B的回答。' }))
    try {
      await enterEchoWithMock(window, serverA.url, { model: 'model-alpha' })
      const activeBefore = await window.evaluate(async () => (window as any).api.llmConfigList())
      const cfgB = await window.evaluate(async (baseUrl) => (await (window as any).api.llmConfigSave(null, { apiKey: 'mock-b', baseUrl, model: 'model-beta', models: ['model-beta', 'model-beta-2'] })), `${serverB.url}/v1`)
      expect(cfgB.ok).toBe(true)

      await window.getByTestId('echo-bottom-settings-btn').click()
      await expect(window.getByTestId('settings-page')).toBeVisible()
      await expect(window.getByTestId('settings-echo-service')).toBeVisible()
      await expect(window.getByTestId('briefing-source-sidebar')).toHaveCount(0)

      const follow = window.getByTestId('echo-follow-global')
      if (await follow.isChecked()) await follow.click()
      await expect(follow).not.toBeChecked()
      await window.getByTestId('echo-llm-cfg-select').selectOption(cfgB.id)
      await window.getByTestId('echo-model-select').selectOption('model-beta')
      await window.getByTestId('echo-model-save-btn').click()
      await expect(window.getByTestId('settings-echo-service')).toContainText('模型选择已保存（不影响全局激活模型）')

      expect((await window.evaluate(async () => (window as any).api.llmConfigList())).activeId).toBe(activeBefore.activeId)

      await window.getByTestId('echo-tab-chat').click()
      await expect(window.getByTestId('settings-page')).toHaveCount(0)
      await expect(window.getByTestId('echo-model-btn')).toContainText('model-beta', { timeout: 15000 })

      await window.getByTestId('echo-composer-input').fill('测试独立模型B发消息')
      await window.getByTestId('echo-composer-input').press('Enter')
      await expect(window.getByText('模型B的回答。')).toBeVisible({ timeout: 20000 })
      expect(serverB.requests.some(r => r.method === 'POST' && r.body && JSON.parse(r.body).model === 'model-beta')).toBe(true)
      expect(serverA.requests.filter(r => r.body.includes('"stream":true')).length).toBe(0)

      // 恢复跟随全局（最新模型菜单已移除菜单内跟随项，跟随开关在全局设置页）
      await window.getByTestId('echo-bottom-settings-btn').click()
      await expect(window.getByTestId('settings-echo-service')).toBeVisible()
      const followRestore = window.getByTestId('echo-follow-global')
      if (!(await followRestore.isChecked())) await followRestore.click()
      await window.getByTestId('echo-model-save-btn').click()
      await expect.poll(async () => (await window.evaluate(async () => (window as any).api.echoSettingsGet())).followGlobalModel).toBe(true)
      await window.getByTestId('echo-tab-chat').click()
      await expect(window.getByTestId('echo-composer-input')).toBeVisible()
      await window.getByTestId('echo-composer-input').fill('恢复跟随全局后发消息')
      await window.getByTestId('echo-composer-input').press('Enter')
      await expect(window.getByText('模型A的回答。')).toBeVisible({ timeout: 20000 })
      expect(serverA.requests.some(r => r.body.includes('"model":"model-alpha"') && r.body.includes('恢复跟随全局'))).toBe(true)
    } finally {
      await serverA.close()
      await serverB.close()
    }
  })

  test('语音双选项：本地免 Key 与百炼单 Key 切换、高级说明默认收起、Key 加密落盘且不动真实用户 Key', async ({ window, testLibraryPath, testConfigDir }) => {
    const realKeyFile = path.join(os.homedir(), '.studyparlor', 'asr-key.enc')
    const realHashBefore = sha256File(realKeyFile)
    const secretKey = 'e2e-secret-key-999888'
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-bottom-settings-btn').click()
      await expect(window.getByTestId('settings-echo-service')).toBeVisible()

      await expect(window.getByTestId('echo-asr-card')).toBeVisible()
      await expect(window.getByTestId('echo-asr-provider-select')).toHaveCount(0)
      await expect(window.getByTestId('echo-asr-preset-groq')).toHaveCount(0)

      // 本地模式：无 Key 输入框，技术细节默认收起
      await window.getByTestId('echo-asr-choice-local').click()
      await expect(window.getByTestId('echo-local-panel')).toBeVisible()
      await expect(window.getByTestId('echo-asr-key-input')).toHaveCount(0)
      await expect(window.getByTestId('echo-local-advanced')).not.toHaveAttribute('open')
      await window.getByTestId('echo-asr-save-btn').click()
      await expect(window.getByTestId('echo-asr-status')).toHaveText('配置已保存')
      expect(await window.evaluate(async () => (window as any).api.echoAsrSettingsGet())).toMatchObject({ provider: 'local' })

      // 切到百炼：单 Key + 默认收起的模型参数
      await window.getByTestId('echo-asr-choice-dashscope').click()
      await expect(window.getByTestId('echo-dashscope-advanced')).not.toHaveAttribute('open')
      await expect(window.getByTestId('echo-asr-base-input')).toHaveValue('https://dashscope.aliyuncs.com/api/v1')
      await expect(window.getByTestId('echo-asr-model-input')).toHaveValue('qwen-audio-3.1-asr-flash-filetrans')
      await expect(window.getByTestId('echo-audio-model-input')).toHaveValue('qwen3.8-omni-flash')

      await window.getByTestId('echo-dashscope-advanced').locator('summary').click()
      await expect(window.getByTestId('echo-dashscope-advanced')).toHaveAttribute('open', '')
      await window.getByTestId('echo-dashscope-workspace-input').fill('')
      await window.getByTestId('echo-asr-key-input').fill(secretKey)
      await window.getByTestId('echo-asr-save-btn').click()
      await expect(window.getByTestId('echo-asr-status')).toHaveText('配置已保存')
      await expect(window.getByTestId('echo-asr-key-input')).toHaveValue('')
      await expect(window.getByTestId('echo-asr-key-input')).toHaveAttribute('placeholder', /已保存/)

      await window.getByTestId('echo-asr-toggle-key').click()
      await expect(window.getByTestId('echo-asr-key-input')).toHaveAttribute('type', 'text')

      const tempEncFile = path.join(testConfigDir, 'e2e-home', '.studyparlor', 'asr-key.enc')
      expect(fs.existsSync(tempEncFile)).toBe(true)
      expect(fs.readFileSync(tempEncFile).toString('utf8')).not.toContain(secretKey)
      const settingsRaw = fs.readFileSync(path.join(testLibraryPath, '点亮灯火', 'settings.json'), 'utf8')
      expect(settingsRaw).not.toContain(secretKey)
      expect(JSON.parse(settingsRaw).asrProvider).toBe('dashscope')
      const pubCfg = await window.evaluate(async () => (window as any).api.echoAsrSettingsGet())
      expect(pubCfg.provider).toBe('dashscope')
      expect(pubCfg.configured).toBe(true)
      expect((pubCfg as any).apiKey).toBeUndefined()

      expect(sha256File(realKeyFile)).toBe(realHashBefore)
    } finally {
      expect(sha256File(realKeyFile)).toBe(realHashBefore)
      await mock.close()
    }
  })

  test('本地离线组件自检免 Key 通过；存储与目录统计展示与刷新准确（不点打开文件夹避免弹系统窗口）', async ({ window }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-bottom-settings-btn').click()
      await expect(window.getByTestId('settings-echo-service')).toBeVisible()

      await window.getByTestId('echo-asr-choice-local').click()
      await window.getByTestId('echo-asr-test-btn').click()
      await expect(window.getByTestId('echo-asr-status')).toContainText('本地离线语音组件自检通过', { timeout: 30000 })

      await window.getByTestId('settings-echo-sub-storage').click()
      await expect(window.getByTestId('settings-echo-storage')).toBeVisible()
      await expect(window.getByTestId('settings-echo-storage')).toContainText('强制隔离')
      await expect(window.getByTestId('settings-echo-storage')).toContainText(path.join('点亮灯火'))
      await expect(window.getByTestId('echo-ws-stats')).toContainText('素材 0 段 · 转写文件 0 份 · 整理卡 0 张')
      await expect(window.getByTestId('echo-open-folder-btn')).toBeVisible()

      await window.evaluate(async () => { await (window as any).api.echoUseFixture('meeting') })
      await expect.poll(async () => (await allMaterials(window))[0]?.status, { timeout: 30000 }).toBe('ready')
      await window.getByTestId('echo-ws-refresh-btn').click()
      await expect(window.getByTestId('echo-ws-stats')).toContainText('素材 1 段 · 转写文件 1 份 · 整理卡 0 张')
    } finally {
      await mock.close()
    }
  })

  test('本地离线真实转写全链路（免 Key）：macOS say 合成中文人声 → 选本地模式导入 → SenseVoice 识别出原话', async ({ window, testLibraryPath }) => {
    test.skip(process.platform !== 'darwin', '使用 macOS 系统自带 say 合成中文测试人声')
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: '{"title":"本地语音测试","summary":"本地语音识别测试。","tags":["测试"]}' }))
    const notesDir = path.join(testLibraryPath, 'notes')
    fs.mkdirSync(notesDir, { recursive: true })
    fs.writeFileSync(path.join(notesDir, 'keep.md'), '不要动我')
    try {
      await enterEchoWithMock(window, mock.url)
      // 在隔离测试学习库根目录用 macOS 系统 TTS 生成合成语音（不涉及任何用户真实录音）
      const aiffPath = path.join(testLibraryPath, 'tts-source.aiff')
      const wavPath = path.join(testLibraryPath, 'tts-source.wav')
      execFileSync('say', ['-v', 'Tingting', '-o', aiffPath, '本地语音识别测试成功，今天下午三点开会。'])
      execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiffPath, wavPath])

      await window.getByTestId('echo-bottom-settings-btn').click()
      await expect(window.getByTestId('settings-echo-service')).toBeVisible()
      await window.getByTestId('echo-asr-choice-local').click()
      await window.getByTestId('echo-asr-save-btn').click()
      await expect(window.getByTestId('echo-asr-status')).toHaveText('配置已保存')
      expect(await window.evaluate(async () => (window as any).api.echoAsrSettingsGet())).toMatchObject({ provider: 'local' })

      const materialId = await window.evaluate(async (p) => (await (window as any).api.echoIngestPaths([p])).materialIds[0], wavPath)
      await expect.poll(async () => {
        const list = await window.evaluate(async () => (window as any).api.echoListMaterials())
        const m = list.find((x: { id: string }) => x.id === materialId)
        if (m?.status === 'failed') throw new Error('本地转写失败：' + (m.errorMessage || ''))
        return m?.status
      }, { timeout: 120000, intervals: [500, 1000, 2000] }).toBe('ready')

      const tr = await window.evaluate(async (id) => (window as any).api.echoGetTranscript(id), materialId)
      expect(tr.provider).toBe('local-sherpa')
      expect(tr.estimatedTimestamps).toBe(false)
      expect(tr.durationSec).toBeGreaterThan(2)
      expect(tr.durationSec).toBeLessThan(10)
      expect(tr.segments.length).toBeGreaterThanOrEqual(1)
      const text = tr.segments.map((s: { text: string }) => s.text).join('')
      expect(text.length).toBeGreaterThanOrEqual(8)
      expect(text).toContain('语音')
      expect(text).toContain('识别')
      expect(text).toContain('开会')
      for (let i = 0; i < tr.segments.length; i++) {
        expect(tr.segments[i].endSec).toBeGreaterThan(tr.segments[i].startSec)
        if (i > 0) expect(tr.segments[i].startSec).toBeGreaterThanOrEqual(tr.segments[i - 1].endSec)
      }

      // 红线验证：只写点亮灯火专属目录，原 notes 内容保持不变
      expect(fs.readFileSync(path.join(notesDir, 'keep.md'), 'utf8')).toBe('不要动我')
      expect(fs.existsSync(path.join(testLibraryPath, '点亮灯火', 'transcripts', `${materialId}.md`))).toBe(true)
    } finally {
      await mock.close()
    }
  })

  test('学术磨砂与报纸纯暖白版式切换隐藏画作与换画、字号加减缩放文字、返回封面两入口往返、展品开关切换', async ({ window }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      const wasAcademic = (await window.getByTestId('echo-dark-overlay').count()) === 1
      if (wasAcademic) {
        await expect(window.getByTestId('study-controls-swap-painting')).toBeVisible()
      }
      await window.getByTestId('briefing-theme-toggle').click()
      if (wasAcademic) {
        await expect(window.getByTestId('echo-dark-overlay')).toHaveCount(0)
        await expect(window.getByTestId('study-controls-swap-painting')).toHaveCount(0)
      } else {
        await expect(window.getByTestId('echo-dark-overlay')).toHaveCount(1)
      }
      await window.getByTestId('briefing-theme-toggle').click()
      if (wasAcademic) await expect(window.getByTestId('echo-dark-overlay')).toHaveCount(1)

      const inputFontPx = async () => window.getByTestId('echo-composer-input').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
      const before = await inputFontPx()
      await window.getByTestId('study-controls-font-size-increase').click()
      await expect.poll(inputFontPx).toBeGreaterThan(before)
      await window.getByTestId('study-controls-font-size-decrease').click()
      await expect.poll(inputFontPx).toBe(before)

      const plate = window.getByTestId('painting-plate-toggle')
      if ((await plate.count()) > 0) {
        const beforePressed = await plate.getAttribute('aria-pressed')
        await plate.click()
        await expect(plate).not.toHaveAttribute('aria-pressed', beforePressed!)
      }

      await window.getByTestId('echo-back-cover').click()
      await expect(window.getByTestId('cover-light-button')).toBeVisible({ timeout: 15000 })
      await window.getByTestId('cover-light-button').click()
      await expect(window.getByTestId('echo-page')).toBeVisible({ timeout: 15000 })
      await window.getByTestId('echo-rail-back-cover').click()
      await expect(window.getByTestId('cover-light-button')).toBeVisible({ timeout: 15000 })
    } finally {
      await mock.close()
    }
  })

  test('头像更换与自定义昵称 Enter 保存 / Esc 取消，经 state:patch 持久化并在刷新后保留', async ({ window }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-avatar-btn').click()
      await expect(window.getByTestId('echo-avatar-picker')).toBeVisible()
      const options = window.locator('[data-testid^="echo-avatar-option-"]')
      await expect(options.first()).toBeVisible()
      const targetOption = options.nth(2)
      await targetOption.click()
      await expect(window.getByTestId('echo-avatar-picker')).toHaveCount(0)

      await window.getByTestId('echo-name-btn').click()
      await window.getByTestId('echo-name-input').fill('改错的名字')
      await window.getByTestId('echo-name-input').press('Escape')
      await expect(window.getByTestId('echo-name-btn')).not.toContainText('改错的名字')

      await window.getByTestId('echo-name-btn').click()
      await window.getByTestId('echo-name-input').fill('小灯助手')
      await window.getByTestId('echo-name-input').press('Enter')
      await expect(window.getByTestId('echo-name-btn')).toContainText('小灯助手')
      await expect.poll(async () => (await window.evaluate(async () => (window as any).api.getState())).echoAssistantName).toBe('小灯助手')

      await window.reload()
      await window.waitForLoadState('domcontentloaded')
      const echoAlready = await window.getByTestId('echo-page').isVisible().catch(() => false)
      if (!echoAlready) {
        await window.getByTestId('cover-light-button').waitFor({ state: 'visible', timeout: 20000 })
        await window.getByTestId('cover-light-button').click()
      }
      await expect(window.getByTestId('echo-name-btn')).toContainText('小灯助手', { timeout: 20000 })
    } finally {
      await mock.close()
    }
  })

  test('杀掉 Electron 真重开：会话消息、素材、自定义技能、基础提示词与域开关从磁盘完整恢复', async ({ window, electronProcess, testConfigDir, testLibraryPath }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: '重启验证回复内容正常。' }))
    const electronBin: string = require('electron')
    const appEntry = process.env.E2E_APP_ENTRY || process.cwd()
    let proc2: ReturnType<typeof spawn> | null = null
    let browser2: Awaited<ReturnType<typeof chromium.connectOverCDP>> | null = null
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-composer-input').fill('重启前持久化暗号 REC-7788')
      await window.getByTestId('echo-composer-input').press('Enter')
      await expect(window.getByText('重启验证回复内容正常。')).toBeVisible({ timeout: 20000 })

      await window.evaluate(async () => {
        const api = (window as any).api
        await api.echoUseFixture('meeting')
        await api.echoSkillsCreate({ name: 'persist-skill', title: '重启持久化技能', description: '持久化测试技能', type: 'task' })
        await api.echoPromptSaveBase('持久化基础提示词 PROMPT-KEEP-555')
        await api.echoSettingsSave({ disabledDomains: ['notes'] })
      })
      await expect.poll(async () => (await allMaterials(window))[0]?.status, { timeout: 30000 }).toBe('ready')
      const extraSid = await window.evaluate(async () => (await (window as any).api.echoCreateSession({ title: '重启验证会话' })).id)

      // 杀掉第一个测试 Electron（只按 fixture 记录的 PID 树杀）
      await killProcessTree(electronProcess.process.pid)
      // 必须等第一个 Electron 彻底退出后再启动第二个，保证同一时刻最多只有 1 套 Electron 实例。
      const exitDeadline = Date.now() + 20000
      while (electronProcess.process.exitCode === null && Date.now() < exitDeadline) {
        await new Promise(r => setTimeout(r, 200))
      }
      if (electronProcess.process.exitCode === null) throw new Error('第一个测试 Electron 未能在 20 秒内退出，拒绝启动第二个实例')

      proc2 = spawn(electronBin, [...E2E_SAFE_CHROMIUM_ARGS, appEntry], {
        cwd: process.cwd(),
        env: buildE2EElectronEnv({ testConfigDir, testLibraryPath, extraEnv: tempHome.env }).env,
        detached: E2E_SPAWN_DETACHED,
      })
      const wsUrl = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('重启 Electron CDP 超时')), 60000)
        const onData = (d: Buffer) => {
          const m = d.toString().match(/DevTools listening on (ws:\/\/\S+)/)
          if (m) { clearTimeout(timer); resolve(m[1]) }
        }
        proc2!.stdout?.on('data', onData)
        proc2!.stderr?.on('data', onData)
        proc2!.on('exit', code => { clearTimeout(timer); reject(new Error(`重启 Electron 提前退出 code=${code}`)) })
      })
      const port = new URL(wsUrl).port
      browser2 = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 60000 })
      const ctx = browser2.contexts()[0]
      await expect.poll(() => ctx.pages().some(p => p.url() !== 'about:blank' && p.url() !== '')).toBe(true)
      const page2 = ctx.pages().find(p => p.url() !== 'about:blank' && p.url() !== '')!
      await page2.waitForLoadState('domcontentloaded')

      const light = page2.getByTestId('cover-light-button')
      await light.waitFor({ state: 'visible', timeout: 30000 })
      await light.click()
      await expect(page2.getByTestId('echo-page')).toBeVisible({ timeout: 20000 })

      // 会话与消息恢复
      await expect(page2.getByTestId(`echo-session-${extraSid}`)).toBeVisible()
      await expect(page2.getByTestId(`echo-session-${extraSid}`)).toContainText('重启验证会话')
      await page2.getByTestId('echo-main-session').click()
      await expect(page2.getByText('重启前持久化暗号 REC-7788')).toBeVisible({ timeout: 15000 })
      await expect(page2.getByText('重启验证回复内容正常。')).toBeVisible({ timeout: 15000 })

      // 素材恢复
      await page2.getByTestId('echo-tab-materials').click()
      await expect(page2.locator('[data-testid^="echo-material-row-"]').first()).toBeVisible()

      // 自定义技能与基础提示词恢复
      await page2.getByTestId('echo-tab-config').click()
      await page2.getByTestId('echo-config-tab-skills').click()
      await expect(page2.getByTestId('echo-skill-card-persist-skill')).toBeVisible()
      await page2.getByTestId('echo-config-tab-context').click()
      await page2.getByTestId('echo-prompt-row-base').click()
      await expect(page2.getByTestId('echo-base-prompt-textarea')).toHaveValue(/PROMPT-KEEP-555/)

      // 域开关在 Echo 自身「配置 → 上下文与提示词」中，重启后仍持久关闭
      await page2.getByTestId('echo-tab-config').click()
      await page2.getByTestId('echo-config-tab-context').click()
      await expect(page2.getByTestId('echo-domain-switch-notes')).toHaveAttribute('aria-checked', 'false', { timeout: 15000 })
    } finally {
      if (browser2) await browser2.close().catch(() => {})
      if (proc2?.pid) await killProcessTree(proc2.pid).catch(() => {})
      await mock.close()
    }
  })
})
