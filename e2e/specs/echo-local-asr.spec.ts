import { test, expect } from '../fixtures/electron'
import { execFileSync } from 'node:child_process'
import * as crypto from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { enterEchoWithMock, startEchoLlmMock } from '../helpers/echo-common'

function sha256File(p: string): string | null {
  return fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : null
}

test.describe('点亮灯火语音设置与本地离线 ASR（sherpa-onnx + SenseVoice 内置跨平台）', () => {
  test('语音双选项切换与百炼单 Key：本地隐藏 Key、百炼技术参数默认收起、Key 加密落盘不动真实用户 Key', async ({ window, testLibraryPath, testConfigDir }) => {
    const realKeyFile = path.join(os.homedir(), '.studyparlor', 'asr-key.enc')
    const realHashBefore = sha256File(realKeyFile)
    const secretKey = 'e2e-local-asr-secret-key-123456'
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-bottom-settings-btn').click()
      await expect(window.getByTestId('settings-echo-service')).toBeVisible()
      await expect(window.getByTestId('echo-asr-card')).toBeVisible()

      await window.getByTestId('echo-asr-choice-local').click()
      await expect(window.getByTestId('echo-local-panel')).toBeVisible()
      await expect(window.getByTestId('echo-asr-key-input')).toHaveCount(0)
      await expect(window.getByTestId('echo-local-advanced')).not.toHaveAttribute('open')
      await window.getByTestId('echo-asr-save-btn').click()
      await expect(window.getByTestId('echo-asr-status')).toHaveText('配置已保存')
      expect(await window.evaluate(async () => (window as any).api.echoAsrSettingsGet())).toMatchObject({ provider: 'local' })

      await window.getByTestId('echo-asr-choice-dashscope').click()
      await expect(window.getByTestId('echo-dashscope-advanced')).not.toHaveAttribute('open')
      await expect(window.getByTestId('echo-asr-base-input')).toHaveValue('https://dashscope.aliyuncs.com/api/v1')
      await window.getByTestId('echo-dashscope-advanced').locator('summary').click()
      await window.getByTestId('echo-asr-key-input').fill(secretKey)
      await window.getByTestId('echo-asr-save-btn').click()
      await expect(window.getByTestId('echo-asr-status')).toHaveText('配置已保存')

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

  test('本地离线组件自检免 Key 通过', async ({ window }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-bottom-settings-btn').click()
      await expect(window.getByTestId('settings-echo-service')).toBeVisible()
      await window.getByTestId('echo-asr-choice-local').click()
      await window.getByTestId('echo-asr-test-btn').click()
      await expect(window.getByTestId('echo-asr-status')).toContainText('本地离线语音组件自检通过', { timeout: 30000 })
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
      expect(fs.readFileSync(path.join(notesDir, 'keep.md'), 'utf8')).toBe('不要动我')
      expect(fs.existsSync(path.join(testLibraryPath, '点亮灯火', 'transcripts', `${materialId}.md`))).toBe(true)
    } finally {
      await mock.close()
    }
  })
})
