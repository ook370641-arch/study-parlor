import { test, expect } from '../fixtures/electron'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  enterEchoWithMock, startEchoLlmMock, startMockAsrServer, createMockAsrState, configureMockAsr,
  makeTempHome, makeWavBuffer, waitMaterialStatus, allMaterials, dispatchDropOverlay, sendChat, chatRequestsOf,
} from '../helpers/echo-common'

const tempHome = makeTempHome()
test.use({ extraEnv: tempHome.env })

test.describe('Echo 素材页与独立录音引擎链路（按代码 ingest.ts / asr.ts / EchoMaterialsPanel）', () => {
  test.afterAll(() => tempHome.cleanup())

  test('真实 WAV 全局拖放 → 浮层与 toast 不跳页不丢草稿 → 真转码+本地 ASR → 概览 ready 默认不自动整理且原文去噪、原笔记不动', async ({ window, testLibraryPath }) => {
    fs.mkdirSync(path.join(testLibraryPath, 'notes'), { recursive: true })
    fs.writeFileSync(path.join(testLibraryPath, 'notes', 'keep.md'), '原有笔记正文不可改动')
    const wavDir = path.join(testLibraryPath, '_incoming')
    fs.mkdirSync(wavDir, { recursive: true })
    const wavPath = path.join(wavDir, '体验会真实录音.wav')
    fs.writeFileSync(wavPath, makeWavBuffer(2))

    const asrState = createMockAsrState()
    const asr = await startMockAsrServer(asrState)
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: '不应自动收到整理对话。' }), {
      summary: { title: '周日下午体验会排期概览', summary: '确定周日下午开体验会并锁定五万预算。', tags: ['体验会', '预算'] },
    })
    try {
      await enterEchoWithMock(window, mock.url)
      const asrCfg = await configureMockAsr(window, asr.url)
      expect(asrCfg.configured).toBe(true)

      await window.getByTestId('echo-team-composer-input').fill('未发送的草稿必须保留')
      await dispatchDropOverlay(window)
      // 真实文件入队（drop 对应的 echoIngestPaths IPC），后台引擎事件驱动 UI，不自动跳页、不丢草稿
      await window.evaluate(async (p) => { await (window as any).api.echoIngestPaths([p]) }, wavPath)
      await expect(window.getByTestId('echo-chat-panel')).toBeVisible()
      await expect(window.getByTestId('echo-team-composer-input')).toHaveValue('未发送的草稿必须保留')

      await expect.poll(async () => (await allMaterials(window))[0]?.status, { timeout: 45000 }).toBe('ready')
      const m = (await allMaterials(window))[0]
      expect(m.provider).toBe('openai-compatible')
      expect(m.title).toBe('周日下午体验会排期概览')

      // 2A：转写就绪只到素材库，不自动发起 Agent 整理（只有非流式概览请求）
      const llmBodies = mock.requests.filter(r => r.path.endsWith('/chat/completions')).map(r => JSON.parse(r.body))
      expect(llmBodies.some(b => b.stream === false)).toBe(true)
      expect(llmBodies.some(b => b.stream !== false)).toBe(false)
      expect(asrState.calls.length).toBe(1)
      expect(asrState.calls[0].hasModel).toBe(true)
      expect(asrState.calls[0].bytes).toBeGreaterThan(1000)

      await window.getByTestId('echo-tab-materials').click()
      await expect(window.getByTestId('echo-materials-panel')).toBeVisible()
      await expect(window.getByTestId(`echo-material-row-${m.id}`)).toContainText('周日下午体验会排期概览')
      await expect(window.getByTestId(`echo-material-row-${m.id}`)).toContainText('体验会 · 预算')

      await window.getByTestId(`echo-material-open-${m.id}`).click()
      await expect(window.getByTestId(`echo-material-detail-${m.id}`)).toBeVisible()
      await expect(window.getByTestId(`echo-material-detail-${m.id}`)).toContainText('我们决定周日下午召开体验会。')
      await expect(window.getByTestId(`echo-material-detail-${m.id}`)).not.toContainText('[音乐]')
      await window.getByTestId(`echo-material-open-${m.id}`).click()
      await expect(window.getByTestId(`echo-material-detail-${m.id}`)).toHaveCount(0)

      // 行主体点击也可展开逐句原文
      await window.getByTestId(`echo-material-body-${m.id}`).click()
      await expect(window.getByTestId(`echo-material-detail-${m.id}`)).toBeVisible()

      // 磁盘验证：原音频与 16k 转码 mp3 落专属 audio/，transcripts JSON 落盘，原 notes 未动
      const echoDir = path.join(testLibraryPath, '点亮灯火')
      const audioFiles = fs.readdirSync(path.join(echoDir, 'audio'))
      expect(audioFiles.some(f => f.endsWith('.wav'))).toBe(true)
      expect(audioFiles.some(f => f.endsWith('-16k.mp3'))).toBe(true)
      expect(fs.readdirSync(path.join(echoDir, 'transcripts')).filter(f => f.endsWith('.json')).length).toBe(1)
      expect(fs.readFileSync(path.join(testLibraryPath, 'notes', 'keep.md'), 'utf8')).toBe('原有笔记正文不可改动')
    } finally {
      await mock.close()
      await asr.close()
    }
  })

  test('ASR 500 失败 → 行内酒红错误与重试按钮 → 重试成功；慢转写取消 → 中止请求与取消态 → 再次重试成功', async ({ window, testLibraryPath }) => {
    const wav1 = path.join(testLibraryPath, 'fail-first.wav')
    const wav2 = path.join(testLibraryPath, 'cancel-mid.wav')
    fs.writeFileSync(wav1, makeWavBuffer(1.5))
    fs.writeFileSync(wav2, makeWavBuffer(1.5, 550))

    const asrState = createMockAsrState()
    asrState.failCountdown = 1
    const asr = await startMockAsrServer(asrState)
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await configureMockAsr(window, asr.url)

      const id1 = await window.evaluate(async (p) => (await (window as any).api.echoIngestPaths([p])).materialIds[0], wav1)
      await window.getByTestId('echo-tab-materials').click()
      await waitMaterialStatus(window, id1, 'failed')
      await expect(window.getByTestId(`echo-material-row-${id1}`)).toContainText('HTTP 500')
      await expect(window.getByTestId(`echo-material-retry-${id1}`)).toBeVisible()

      await window.getByTestId(`echo-material-retry-${id1}`).click()
      await waitMaterialStatus(window, id1, 'ready')

      asrState.mode = 'slow'
      const id2 = await window.evaluate(async (p) => (await (window as any).api.echoIngestPaths([p])).materialIds[0], wav2)
      await expect.poll(async () => (await allMaterials(window)).find(m => m.id === id2)?.status, { timeout: 20000 }).toBe('transcribing')
      await expect(window.getByTestId(`echo-material-cancel-${id2}`)).toBeVisible()
      await window.getByTestId(`echo-material-cancel-${id2}`).click()
      await waitMaterialStatus(window, id2, 'canceled', 20000)
      expect(await window.getByTestId(`echo-material-retry-${id2}`).isVisible()).toBe(true)

      asrState.mode = 'ok'
      await window.getByTestId(`echo-material-retry-${id2}`).click()
      await waitMaterialStatus(window, id2, 'ready')
      expect(asrState.calls.length).toBeGreaterThanOrEqual(4)
    } finally {
      await mock.close()
      await asr.close()
    }
  })

  test('多段音频同时入队走串行引擎：ASR 并发峰值不超过 1 且全部转写完成', async ({ window, testLibraryPath }) => {
    const files = ['串行甲.wav', '串行乙.wav', '串行丙.wav'].map(n => path.join(testLibraryPath, n))
    files.forEach((p, i) => fs.writeFileSync(p, makeWavBuffer(1.2 + i * 0.2, 400 + i * 80)))
    const asrState = createMockAsrState()
    asrState.delayMs = 500
    const asr = await startMockAsrServer(asrState)
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await configureMockAsr(window, asr.url)
      await window.evaluate(async (ps) => { await (window as any).api.echoIngestPaths(ps) }, files)

      await window.getByTestId('echo-tab-materials').click()
      await expect.poll(async () => (await allMaterials(window)).filter((m: any) => m.status === 'ready').length, { timeout: 60000, intervals: [500, 1000] }).toBe(3)
      expect(asrState.activePeak).toBe(1)
      expect(asrState.calls.length).toBe(3)
      const transcripts = await Promise.all((await allMaterials(window)).map((m: any) => window.evaluate(async (id) => (window as any).api.echoGetTranscript(id), m.id)))
      expect(transcripts.every(t => t && t.segments.length > 0)).toBe(true)
    } finally {
      await mock.close()
      await asr.close()
    }
  })

  test('拖入不支持的 .txt 文件：toast 报不支持格式且不写入素材列表；不存在的路径报错不崩', async ({ window, testLibraryPath }) => {
    const txtPath = path.join(testLibraryPath, '伪音频.txt')
    fs.writeFileSync(txtPath, '这不是音频内容')
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await dispatchDropOverlay(window)
      const badExt = await window.evaluate(async (p) => {
        try { await (window as any).api.echoIngestPaths([p]); return 'no-error' } catch (e) { return (e as Error).message }
      }, txtPath)
      expect(badExt).toContain('不支持的音频格式 .txt')
      expect((await allMaterials(window)).length).toBe(0)

      const badRes = await window.evaluate(async () => {
        try {
          await (window as any).api.echoIngestPaths(['C:\\definitely\\missing\\no-such.wav'])
          return 'no-error'
        } catch (e) {
          return (e as Error).message
        }
      })
      expect(badRes).toContain('文件不存在')
      await expect(window.getByTestId('echo-page')).toBeVisible()
    } finally {
      await mock.close()
    }
  })

  test('素材页导入转写文字与 Composer 粘贴转写双入口、空内容禁用保存、逐句时间戳展开与 Esc 收起表单', async ({ window, testLibraryPath }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }), { summary: { title: '文本概览', summary: '粘贴要点摘要。', tags: ['文本'] } })
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-materials').click()
      await window.getByTestId('echo-materials-import-text-btn').click()
      await expect(window.getByTestId('echo-materials-import-save')).toBeDisabled()
      await window.keyboard.press('Escape')
      await expect(window.getByTestId('echo-materials-import-textarea')).toHaveCount(0)

      await window.getByTestId('echo-materials-import-text-btn').click()
      await window.getByTestId('echo-materials-import-title').fill('素材页手动粘贴纪要')
      await window.getByTestId('echo-materials-import-textarea').fill('第一句确定预算五万元。第二句安排下周验收。第三句通知设计组。')
      await window.getByTestId('echo-materials-import-save').click()
      await expect(window.getByTestId('echo-materials-import-textarea')).toHaveCount(0)

      const list1 = await allMaterials(window)
      const textMat = list1.find(m => m.fileName === '素材页手动粘贴纪要.md')!
      expect(textMat).toBeTruthy()
      await waitMaterialStatus(window, textMat.id, 'ready')
      await window.getByTestId(`echo-material-open-${textMat.id}`).click()
      await expect(window.getByTestId(`echo-material-detail-${textMat.id}`)).toContainText('[0:00]')
      await expect(window.getByTestId(`echo-material-detail-${textMat.id}`)).toContainText('第一句确定预算五万元。')
      expect(textMat.sourceType).toBe('text')

      // Composer 粘贴入口 → 存素材库（不切页）
      await window.getByTestId('echo-tab-chat').click()
      await window.getByTestId('echo-plus-btn').click()
      await window.getByTestId('echo-menu-text').click()
      await expect(window.getByTestId('echo-paste-save')).toBeDisabled()
      await window.getByTestId('echo-paste-textarea').fill('粘贴自输入框菜单的读书讨论转写，决定读 JTBD 第三章。')
      await window.getByTestId('echo-paste-save').click()
      await expect(window.getByTestId('echo-composer-hint')).toContainText('转写文本已存入素材库，可在「素材」页查看')
      await expect(window.getByTestId('echo-chat-panel')).toBeVisible()
      await expect.poll(async () => (await allMaterials(window)).filter(m => m.sourceType === 'text' && m.status === 'ready').length).toBe(2)

      // 持久化 markdown 逐字稿落盘
      expect(fs.readdirSync(path.join(testLibraryPath, '点亮灯火', 'transcripts')).length).toBeGreaterThanOrEqual(4)
    } finally {
      await mock.close()
    }
  })

  test('聊聊这段复用专题会话并挂载素材；整理成卡跑 load_skill+save_event_card+save_todos 落盘并支持勾选待办与来源浮层 Esc/遮罩关闭', async ({ window, testLibraryPath }) => {
    let capturedRid = ''
    const mock = await startEchoLlmMock(({ user, systemText, tools }) => {
      const m = systemText.match(/recording_id[）)：:\s]+([a-zA-Z0-9-]{6,})/)
      if (m) capturedRid = m[1]
      if (user.includes('ingest-recording') && user.includes('整理《')) {
        const rid = capturedRid || 'rid-fallback'
        if (tools.length === 0) return { kind: 'tools', calls: [{ id: 'org-skill', name: 'load_skill', args: { skill_name: 'ingest-recording' } }] }
        if (tools.length === 1) return { kind: 'tools', calls: [{ id: 'org-tr', name: 'get_transcript', args: { recording_id: rid, query_hint: '体验会' } }] }
        if (tools.length === 2) {
          return {
            kind: 'tools',
            calls: [
              { id: 'org-card', name: 'save_event_card', args: { recording_id: rid, title: '种子用户体验会整理卡', summary: '定了周日下午体验会与预算。', category: 'event', quote_refs: [{ startSec: 64, quote: '定周日下午一点半到三点半' }], ignoredSummary: '忽略了点外卖闲聊' } },
              { id: 'org-todos', name: 'save_todos', args: { items: [{ text: '准备30位种子用户名单' }, { text: '预订会议室投影仪' }] } },
            ],
          }
        }
        return { kind: 'text', text: '体验会整理完成，已保存事件卡与待办。' }
      }
      return { kind: 'text', text: '普通追问已回答。' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-materials').click()
      await window.getByTestId('echo-materials-fixture').click()
      const matId = (await allMaterials(window))[0].id
      await waitMaterialStatus(window, matId, 'ready')

      await window.getByTestId(`echo-material-chat-${matId}`).click()
      await expect(window.getByTestId('echo-chat-panel')).toBeVisible()
      await expect(window.getByTestId('echo-mounted-line')).toBeVisible()
      const firstSessionId = await window.evaluate(async () => (await (window as any).api.echoGetSession((await (window as any).api.echoListSessions()).find(s => !s.isMain).id)).id)
      await expect(window.getByTestId(`echo-session-${firstSessionId}`)).toBeVisible()

      // 再次点同一素材「聊聊这段」复用既有专题会话，不重复建会话
      await window.getByTestId('echo-tab-materials').click()
      await window.getByTestId(`echo-material-chat-${matId}`).click()
      await expect(window.getByTestId('echo-chat-panel')).toBeVisible()
      const countForMat = await window.evaluate(async (rid) => (await (window as any).api.echoListSessions()).filter((s: any) => !s.isMain && s.recordingId === rid).length, matId)
      expect(countForMat).toBe(1)

      // 整理成卡：自动发预设指令并触发完整工具链
      await window.getByTestId('echo-tab-materials').click()
      await window.getByTestId(`echo-material-organize-${matId}`).click()
      await expect(window.getByText('体验会整理完成，已保存事件卡与待办。')).toBeVisible({ timeout: 30000 })

      const cards = await window.evaluate(async () => (window as any).api.echoListCards())
      expect(cards.some((c: any) => c.title === '种子用户体验会整理卡')).toBe(true)
      expect(cards[0].recordingId).toBe(matId)
      const todos = await window.evaluate(async () => (window as any).api.echoListTodos())
      expect(todos.map((t: any) => t.text)).toEqual(expect.arrayContaining(['准备30位种子用户名单', '预订会议室投影仪']))
      const toggled = await window.evaluate(async (tid) => (window as any).api.echoToggleTodo(tid, true), todos[0].id)
      expect(toggled.find((t: any) => t.id === todos[0].id).done).toBe(true)

      // 来源浮层：打开后 Esc 关闭，再打开点遮罩关闭
      const turnId = await window.evaluate(async () => {
        const metas = await (window as any).api.echoListSessions()
        const nonMain = metas.find((m: any) => !m.isMain)
        const s = await (window as any).api.echoGetSession(nonMain.id)
        return s.turns[s.turns.length - 1].id
      })
      await window.getByTestId(`echo-source-open-${turnId}`).click()
      await expect(window.getByTestId('echo-source-drawer')).toBeVisible()
      await expect(window.getByTestId('echo-source-drawer').locator('pre')).toContainText(/\[\d+:\d+\]/)
      await window.keyboard.press('Escape')
      await expect(window.getByTestId('echo-source-drawer')).toHaveCount(0)

      await window.getByTestId(`echo-source-open-${turnId}`).click()
      await expect(window.getByTestId('echo-source-drawer')).toBeVisible()
      await window.mouse.click(20, 20)
      await expect(window.getByTestId('echo-source-drawer')).toHaveCount(0)

      expect(fs.readdirSync(path.join(testLibraryPath, '点亮灯火', 'cards')).filter(f => f.endsWith('.json')).length).toBe(1)
    } finally {
      await mock.close()
    }
  })

  test('已就绪素材超过 8 条出现「显示更多」折叠行，点击展开全部并可收起', async ({ window }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.evaluate(async () => {
        const api = (window as any).api
        for (let i = 1; i <= 9; i++) await api.echoImportTranscriptText(`第 ${i} 段要点。补充细节说明。`, `批量素材${i}`)
      })
      await expect.poll(async () => (await allMaterials(window)).filter((m: any) => m.status === 'ready').length, { timeout: 60000, intervals: [500, 1000] }).toBe(9)

      await window.getByTestId('echo-tab-materials').click()
      const rows = window.locator('[data-testid^="echo-material-row-"]')
      await expect(rows).toHaveCount(8)
      await expect(window.getByTestId('echo-materials-show-more')).toHaveText('显示更多 (1)')
      await window.getByTestId('echo-materials-show-more').click()
      await expect(rows).toHaveCount(9)
      await expect(window.getByTestId('echo-materials-show-more')).toHaveText('收起')
      await window.getByTestId('echo-materials-show-more').click()
      await expect(rows).toHaveCount(8)
    } finally {
      await mock.close()
    }
  })

  test('麦克风拒绝权限在素材页与对话页均给人话提示；模拟麦克风录音经真实转码与 ASR 入库 ready', async ({ window, testLibraryPath }) => {
    const wavBytes = Array.from(makeWavBuffer(1.5, 480))
    const asr = await startMockAsrServer(createMockAsrState())
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await configureMockAsr(window, asr.url)

      // 素材页权限拒绝提示
      await window.evaluate(() => {
        Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => { throw new Error('Permission denied') } }, configurable: true })
      })
      await window.getByTestId('echo-tab-materials').click()
      await window.getByTestId('echo-materials-mic-btn').click()
      await expect(window.getByTestId('echo-materials-mic-hint')).toBeVisible()
      await expect(window.getByTestId('echo-materials-mic-hint')).toContainText('无法访问麦克风')

      // 对话页权限拒绝提示
      await window.getByTestId('echo-tab-chat').click()
      await window.getByTestId('echo-plus-btn').click()
      await window.getByTestId('echo-menu-mic').click()
      await expect(window.getByTestId('echo-composer-hint')).toContainText('无法访问麦克风')

      // 模拟 MediaRecorder 返回真实 WAV 字节（扩展 .webm，ffmpeg 按 RIFF 内容探测转码）
      await window.evaluate((bytes) => {
        const fakeStream = { getTracks: () => [{ stop() {} }] }
        Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => fakeStream }, configurable: true })
        class FakeMediaRecorder {
          ondataavailable: ((e: { data: Blob }) => void) | null = null
          onstop: (() => void) | null = null
          stream: any
          state = 'inactive'
          constructor(stream: any) { this.stream = stream }
          start() { this.state = 'recording' }
          stop() {
            this.state = 'inactive'
            this.ondataavailable?.({ data: new Blob([new Uint8Array(bytes)], { type: 'audio/webm' }) })
            setTimeout(() => this.onstop?.(), 0)
          }
        }
        ;(window as any).MediaRecorder = FakeMediaRecorder
      }, wavBytes)

      await window.getByTestId('echo-plus-btn').click()
      await window.getByTestId('echo-menu-mic').click()
      await expect(window.getByRole('button', { name: '■ 结束录音并转写' })).toBeVisible()
      await window.getByRole('button', { name: '■ 结束录音并转写' }).click()
      await expect(window.getByTestId('echo-composer-hint')).toContainText('录音已交给素材引擎转写')

      await expect.poll(async () => {
        const list = await allMaterials(window)
        const mic = list.find((m: any) => m.sourceType === 'mic')
        return mic?.status
      }, { timeout: 45000 }).toBe('ready')
      const micMat = (await allMaterials(window)).find(m => m.sourceType === 'mic')
      expect(micMat.provider).toBe('openai-compatible')
    } finally {
      await mock.close()
      await asr.close()
    }
  })

  // 真 ASR 切换入口：默认跳过。运行方式：
  //   $env:ECHO_E2E_REAL_ASR='1'; $env:ASR_API_KEY='<你的Key>'   （可选 ECHO_E2E_REAL_ASR_BASE_URL / MODEL / AUDIO_PATH）
  // 不传 ASR_API_KEY 时，会把当前 Windows 用户已保存的 ~/.studyparlor/asr-key.enc 密文复制到隔离 HOME（同机 DPAPI 可直接解密，绝不打印明文）。
  test('真 ASR 服务验收（opt-in，默认跳过，标记待真实 Key 启用） @real-asr', async ({ window, testLibraryPath, testConfigDir }) => {
    test.skip(process.env.ECHO_E2E_REAL_ASR !== '1', '默认走本地 mock ASR；设置 ECHO_E2E_REAL_ASR=1 后单独运行真 ASR 验收')
    const realCredDir = path.join(os.homedir(), '.studyparlor')
    const tempCredDir = path.join(testConfigDir, 'e2e-home', '.studyparlor')
    fs.mkdirSync(tempCredDir, { recursive: true })
    if (!process.env.ASR_API_KEY && fs.existsSync(path.join(realCredDir, 'asr-key.enc'))) {
      fs.copyFileSync(path.join(realCredDir, 'asr-key.enc'), path.join(tempCredDir, 'asr-key.enc'))
    }
    const audioPath = process.env.ECHO_E2E_REAL_AUDIO_PATH || path.join(testLibraryPath, 'real-asr-tone.wav')
    if (!fs.existsSync(audioPath)) fs.writeFileSync(audioPath, makeWavBuffer(3))

    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.evaluate(async ({ baseUrl, model }) => {
        await (window as any).api.echoAsrSettingsSave({
          provider: 'openai-compatible',
          baseUrl,
          model,
          ...(process.env.ASR_API_KEY ? { apiKey: process.env.ASR_API_KEY } : {}),
        })
      }, { baseUrl: process.env.ECHO_E2E_REAL_ASR_BASE_URL || 'https://api.siliconflow.cn/v1', model: process.env.ECHO_E2E_REAL_ASR_MODEL || 'FunAudioLLM/SenseVoiceSmall' })

      const id = await window.evaluate(async (p) => (await (window as any).api.echoIngestPaths([p])).materialIds[0], audioPath)
      await window.getByTestId('echo-tab-materials').click()
      await waitMaterialStatus(window, id, 'ready', 120000)
      const tr = await window.evaluate(async (mid) => (window as any).api.echoGetTranscript(mid), id)
      expect(tr.provider).toBe('openai-compatible')
      expect(fs.existsSync(path.join(testLibraryPath, '点亮灯火', 'transcripts', `${id}.json`))).toBe(true)
    } finally {
      await mock.close()
    }
  })

  test('整理卡片与录音待办 UI 出口：落盘后素材页可见、展开详情、勾选持久化并在页面刷新后保持', async ({ window, testLibraryPath }) => {
    let cardId = ''
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('整理出卡片和待办')) {
        if (tools.length === 0) {
          return {
            kind: 'tools',
            calls: [
              {
                id: 'w2c-save-card', name: 'save_event_card',
                args: {
                  title: '体验会排期结论卡', summary: '确定周日下午两点开体验会，预算五万元。', category: 'event',
                  quote_refs: [{ quote: '就定周日下午两点，预算五万。', startSec: 62 }],
                  topics: [{ title: '排期与预算', conclusions: ['周日下午两点开场', '总预算五万元'], pending: ['场地投影待确认'] }],
                  ignoredSummary: '忽略了点外卖闲聊。',
                },
              },
              { id: 'w2c-save-todos', name: 'save_todos', args: { items: ['准备体验会投影设备', '复核五万元预算表'] } },
            ],
          }
        }
        for (const t of tools) {
          try {
            const j = JSON.parse(t.content)
            if (j?.card_id) cardId = j.card_id
          } catch { /* ignore */ }
        }
        return { kind: 'text', text: '卡片和待办都整理好了。' }
      }
      return { kind: 'text', text: 'ok' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await window.evaluate(async () => { await (window as any).api.echoUseFixture('cafe') })
      const matId = (await allMaterials(window))[0].id as string
      await waitMaterialStatus(window, matId, 'ready')

      await sendChat(window, '请帮我整理出卡片和待办')
      await expect(window.getByText('卡片和待办都整理好了。')).toBeVisible({ timeout: 30000 })

      const savedTodos = await window.evaluate(async () => (window as any).api.echoListTodos())
      expect(savedTodos.length).toBe(2)
      const firstId = savedTodos[0].id as string
      const cardsDir = path.join(testLibraryPath, '点亮灯火', 'cards')
      expect(fs.readdirSync(cardsDir).filter(f => f.endsWith('.json')).length).toBe(1)

      await window.getByTestId('echo-tab-materials').click()
      await expect(window.getByTestId('echo-organized-section')).toBeVisible()
      await expect(window.getByTestId('echo-todos-group')).toContainText('剩余 2 条')
      await expect(window.getByText('准备体验会投影设备')).toBeVisible()
      await expect(window.getByText('复核五万元预算表')).toBeVisible()

      await expect(cardId).not.toBe('')
      await window.getByTestId(`echo-card-open-${cardId}`).click()
      const detail = window.getByTestId(`echo-card-detail-${cardId}`)
      await expect(detail).toBeVisible()
      await expect(detail).toContainText('周日下午两点开场')
      await expect(detail).toContainText('场地投影待确认')
      await expect(detail).toContainText('就定周日下午两点，预算五万。')

      await window.getByTestId(`echo-todo-toggle-${firstId}`).click()
      await expect(window.getByTestId('echo-todos-group')).toContainText('剩余 1 条')
      await expect.poll(async () => {
        const list = JSON.parse(fs.readFileSync(path.join(testLibraryPath, '点亮灯火', 'todos.json'), 'utf8'))
        return list.find((t: any) => t.id === firstId)?.done
      }).toBe(true)

      await window.reload()
      await window.waitForLoadState('domcontentloaded')
      const lightBtn = window.getByTestId('cover-light-button')
      await lightBtn.waitFor({ state: 'visible', timeout: 30000 })
      await lightBtn.click()
      await expect(window.getByTestId('echo-page')).toBeVisible({ timeout: 15000 })
      await window.getByTestId('echo-tab-materials').click()
      await expect(window.getByTestId(`echo-todo-toggle-${firstId}`)).toBeChecked({ timeout: 15000 })
      await expect(window.getByTestId('echo-todos-group')).toContainText('剩余 1 条')
    } finally {
      await mock.close()
    }
  })
})

test.describe('W1 真实上传与打开目录按钮（E2E 门控模拟系统文件框，绝不弹原生窗口）', () => {
  const dialogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-w1-dialog-'))
  const dialogWav = path.join(dialogDir, '对话框上传体验会.wav')
  fs.writeFileSync(dialogWav, makeWavBuffer(2))

  test.afterAll(() => {
    try { fs.rmSync(dialogDir, { recursive: true, force: true }) } catch { /* ignore */ }
  })

  test.describe('E2E_OPEN_DIALOG_PATHS 指向本地测试 WAV', () => {
    test.use({ extraEnv: { ...tempHome.env, E2E_OPEN_DIALOG_PATHS: JSON.stringify([dialogWav]) } })

    test('Composer + → 上传按钮：不跳页不丢草稿、入队转写 ready、不触发 stream 自动整理', async ({ window }) => {
      const asrState = createMockAsrState()
      const asr = await startMockAsrServer(asrState)
      const mock = await startEchoLlmMock(() => ({ kind: 'text', text: '不应自动整理' }), {
        summary: { title: '按钮上传概览', summary: '通过上传按钮完成转写与概览。', tags: ['上传'] },
      })
      try {
        await enterEchoWithMock(window, mock.url)
        await configureMockAsr(window, asr.url)
        await window.getByTestId('echo-team-composer-input').fill('按钮上传未发送草稿')

        await window.getByTestId('echo-plus-btn').click()
        await window.getByTestId('echo-menu-upload').click()

        await expect(window.getByTestId('echo-chat-panel')).toBeVisible()
        await expect(window.getByTestId('echo-team-composer-input')).toHaveValue('按钮上传未发送草稿')
        await expect(window.getByTestId('echo-composer-hint')).toContainText('已加入转写队列')

        await expect.poll(async () => (await allMaterials(window))[0]?.status, { timeout: 45000 }).toBe('ready')
        const mats = await allMaterials(window)
        expect(mats.length).toBe(1)
        expect(asrState.calls.length).toBeGreaterThanOrEqual(1)
        expect(mats[0].summary).toContain('通过上传按钮')
        expect(chatRequestsOf(mock).filter(r => r.stream === true).length).toBe(0)
      } finally {
        await mock.close()
        await asr.close()
      }
    })

    test('素材页「选择音频文件」按钮：真实点击后素材入队转好并出现在列表', async ({ window }) => {
      const asrState = createMockAsrState()
      const asr = await startMockAsrServer(asrState)
      const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }), {
        summary: { title: '素材页选音频概览', summary: '素材页按钮上传转写完成。', tags: ['上传'] },
      })
      try {
        await enterEchoWithMock(window, mock.url)
        await configureMockAsr(window, asr.url)
        await window.getByTestId('echo-tab-materials').click()

        await window.getByTestId('echo-materials-pick-audio').click()
        await expect.poll(async () => (await allMaterials(window)).length).toBe(1)
        const matId = (await allMaterials(window))[0].id
        await waitMaterialStatus(window, matId, 'ready')
        await expect(window.getByTestId(`echo-material-row-${matId}`)).toBeVisible()
        await expect(window.getByTestId(`echo-material-row-${matId}`)).toContainText('素材页选音频概览')
      } finally {
        await mock.close()
        await asr.close()
      }
    })

    test('空态 echo-idea-0 → 整理弹窗「上传新录音」：notice 出现、弹窗不崩、素材转好后出现在弹窗列表', async ({ window }) => {
      const asrState = createMockAsrState()
      const asr = await startMockAsrServer(asrState)
      const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
      try {
        await enterEchoWithMock(window, mock.url)
        await configureMockAsr(window, asr.url)

        await window.getByTestId('echo-idea-0').click()
        await expect(window.getByTestId('echo-organize-picker')).toBeVisible()
        await window.getByTestId('echo-organize-upload').click()

        await expect(window.getByTestId('echo-organize-notice')).toContainText('录音已加入转写队列')
        await expect(window.getByTestId('echo-organize-picker')).toBeVisible()
        await expect.poll(async () => (await allMaterials(window))[0]?.status, { timeout: 45000 }).toBe('ready')
        const matId = (await allMaterials(window))[0].id
        await expect(window.getByTestId(`echo-organize-material-${matId}`)).toBeVisible({ timeout: 15000 })
      } finally {
        await mock.close()
        await asr.close()
      }
    })

    test('存储页「在文件夹中打开」按钮：真实点击安全返回且不弹系统资源管理器/Finder', async ({ window, testLibraryPath }) => {
      const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
      try {
        await enterEchoWithMock(window, mock.url)
        await window.getByTestId('echo-bottom-settings-btn').click()
        await window.getByTestId('settings-echo-sub-storage').click()
        await expect(window.getByTestId('settings-echo-storage')).toBeVisible()

        await window.getByTestId('echo-open-folder-btn').click()
        await expect(window.getByTestId('settings-echo-storage')).toBeVisible()
        const marker = path.join(testLibraryPath, '.e2e-open-folder-called')
        await expect.poll(() => fs.existsSync(marker)).toBe(true)
        expect(fs.readFileSync(marker, 'utf8')).toContain('点亮灯火')
      } finally {
        await mock.close()
      }
    })
  })

  test.describe('E2E_OPEN_DIALOG_CANCEL 模拟取消选择', () => {
    test.use({ extraEnv: { ...tempHome.env, E2E_OPEN_DIALOG_PATHS: JSON.stringify([dialogWav]), E2E_OPEN_DIALOG_CANCEL: '1' } })

    test('点击「选择音频文件」取消分支：IPC 返回 canceled:true 且素材列表数量不变', async ({ window }) => {
      const mock = await startEchoLlmMock(() => ({ kind: 'text', text: 'ok' }))
      try {
        await enterEchoWithMock(window, mock.url)
        await window.getByTestId('echo-tab-materials').click()
        const direct = await window.evaluate(async () => (window as any).api.echoPickAndIngestAudio())
        expect(direct).toMatchObject({ canceled: true, materialIds: [] })

        await window.getByTestId('echo-materials-pick-audio').click()
        await window.getByTestId('echo-materials-import-text-btn').click()
        await expect(window.getByTestId('echo-materials-import-title')).toBeVisible()
        expect((await allMaterials(window)).length).toBe(0)
      } finally {
        await mock.close()
      }
    })
  })
})
