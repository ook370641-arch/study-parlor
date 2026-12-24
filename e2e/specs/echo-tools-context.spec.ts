import { test, expect } from '../fixtures/electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { enterEchoWithMock, startEchoLlmMock, sendChat, chatRequestsOf, makeTempHome, allMaterials, waitMaterialStatus } from '../helpers/echo-common'

const tempHome = makeTempHome()
test.use({ extraEnv: tempHome.env })

function toolContentsOfNthToolRequest(mock: any, toolCount: number): string[] {
  const reqs = chatRequestsOf(mock).filter(r => r.messages!.filter(m => m.role === 'tool').length === toolCount)
  const last = reqs[reqs.length - 1]
  return last.messages!.filter(m => m.role === 'tool').map(m => String(m.content ?? ''))
}

test.describe('Echo 工具循环与上下文检索边界（按代码 loop.ts / tools.ts / context-search.ts）', () => {
  test.afterAll(() => tempHome.cleanup())

  test('search_parlor_context 粗筛摘要 → read_parlor_items 读原文闭环，索引不含点亮灯火自身文件且不改动原笔记', async ({ window, testLibraryPath }) => {
    fs.mkdirSync(path.join(testLibraryPath, 'notes'), { recursive: true })
    const notePath = path.join(testLibraryPath, 'notes', 'pm-zebra.md')
    const originalNote = '# 星海灯塔计划\n\n正文独有秘密句：ALPHA-SECRET-5821。'
    fs.writeFileSync(notePath, originalNote)
    fs.mkdirSync(path.join(testLibraryPath, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(testLibraryPath, 'writing', 'draft-beta.md'), '# 写作草稿\n\n也提了一次星海灯塔但不带秘密句。')
    fs.mkdirSync(path.join(testLibraryPath, '点亮灯火'), { recursive: true })
    fs.writeFileSync(path.join(testLibraryPath, '点亮灯火', 'decoy-note.md'), '星海灯塔 ALPHA-SECRET-DECOY 不应被检索')

    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('检索星海灯塔')) {
        if (tools.length === 0) return { kind: 'tools', calls: [{ id: 'ctx-s1', name: 'search_parlor_context', args: { query: '星海灯塔' } }] }
        if (tools.length === 1) return { kind: 'tools', calls: [{ id: 'ctx-r1', name: 'read_parlor_items', args: { item_ids: ['notes/pm-zebra.md'] } }] }
        return { kind: 'text', text: '已查到星海灯塔并读取原文正文。' }
      }
      return { kind: 'text', text: 'ok' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await sendChat(window, '请帮我检索星海灯塔相关资料并读原文')
      await expect(window.getByText('已查到星海灯塔并读取原文正文。')).toBeVisible({ timeout: 25000 })

      const searchToolResults = toolContentsOfNthToolRequest(mock, 1)
      const joined = searchToolResults.join('\n')
      expect(joined).toContain('notes/pm-zebra.md')
      expect(joined).toContain('item_id=notes/pm-zebra.md')
      expect(joined).not.toContain('decoy-note.md')
      expect(joined).not.toContain('点亮灯火/')

      const readToolResults = toolContentsOfNthToolRequest(mock, 2).join('\n')
      expect(readToolResults).toContain('ALPHA-SECRET-5821')
      expect(fs.readFileSync(notePath, 'utf8')).toBe(originalNote)
    } finally {
      await mock.close()
    }
  })

  test('上下文域开关关闭后 search_parlor_context 真实过滤该域，重新开启恢复并持久化 settings.json', async ({ window, testLibraryPath }) => {
    fs.mkdirSync(path.join(testLibraryPath, 'notes'), { recursive: true })
    fs.writeFileSync(path.join(testLibraryPath, 'notes', 'violet.md'), '# 紫罗兰密码XYZ\n\n秘密内容 violet-999。')
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('紫罗兰密码XYZ') && tools.length === 0) {
        return { kind: 'tools', calls: [{ id: `dom-${Date.now()}`, name: 'search_parlor_context', args: { query: '紫罗兰密码XYZ' } }] }
      }
      if (user.includes('紫罗兰密码XYZ')) return { kind: 'text', text: '域检索已完成。' }
      return { kind: 'text', text: 'ok' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      const switchNotes = window.getByTestId('echo-domain-switch-notes')
      await expect(switchNotes).toHaveAttribute('aria-checked', 'true')
      await switchNotes.click()
      await expect(switchNotes).toHaveAttribute('aria-checked', 'false')
      expect((await window.evaluate(async () => (window as any).api.echoSettingsGet())).disabledDomains).toContain('notes')

      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '第一次搜索紫罗兰密码XYZ')
      await expect(window.getByText('域检索已完成。')).toBeVisible({ timeout: 20000 })
      const disabledResult = toolContentsOfNthToolRequest(mock, 1).join('\n')
      expect(disabledResult).not.toContain('pm-zebra')
      expect(disabledResult).not.toContain('violet-999')
      expect(disabledResult).not.toContain('notes/violet.md')

      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-domain-switch-notes').click()
      await expect(window.getByTestId('echo-domain-switch-notes')).toHaveAttribute('aria-checked', 'true')

      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '开启后再次搜索紫罗兰密码XYZ')
      await expect(window.getByText('域检索已完成。').nth(1)).toBeVisible({ timeout: 20000 })
      const allToolTexts = chatRequestsOf(mock).flatMap(r => r.messages!.filter(m => m.role === 'tool').map(m => String(m.content ?? '')))
      expect(allToolTexts.some(t => t.includes('notes/violet.md') && t.includes('紫罗兰密码'))).toBe(true)

      const savedJson = JSON.parse(fs.readFileSync(path.join(testLibraryPath, '点亮灯火', 'settings.json'), 'utf8'))
      expect(savedJson.disabledDomains).not.toContain('notes')
    } finally {
      await mock.close()
    }
  })

  test('read_parlor_items 拒绝读取点亮灯火内部目录、get_transcript 拒绝非法 ID，loop 自纠不崩且原始文件零改动', async ({ window, testLibraryPath }) => {
    fs.writeFileSync(path.join(testLibraryPath, 'outside-canary.md'), '根目录金丝雀文件不可被当简报上下文读取')
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('边界拒绝测试')) {
        if (tools.length === 0) {
          return {
            kind: 'tools',
            calls: [
              { id: 'guard-1', name: 'read_parlor_items', args: { item_ids: ['点亮灯火/materials.json'] } },
              { id: 'guard-2', name: 'get_transcript', args: { recording_id: '../../etc' } },
            ],
          }
        }
        return { kind: 'text', text: '越界请求已全部拦截并处理。' }
      }
      return { kind: 'text', text: 'ok' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await sendChat(window, '触发边界拒绝测试')
      await expect(window.getByText('越界请求已全部拦截并处理。')).toBeVisible({ timeout: 20000 })
      const toolText = toolContentsOfNthToolRequest(mock, 2).join('\n')
      expect(toolText).toContain('点亮灯火目录不属于夜航简报上下文检索范围')
      expect(toolText).toContain('recording_id 格式无效')
      expect(toolText).not.toContain('金丝雀文件不可被当简报上下文读取')
      expect(fs.readFileSync(path.join(testLibraryPath, 'outside-canary.md'), 'utf8')).toContain('金丝雀')
    } finally {
      await mock.close()
    }
  })

  test('search_echo 只搜索点亮灯火自有录音与卡片，不搜 notes/ 同名关键词文件', async ({ window, testLibraryPath }) => {
    fs.mkdirSync(path.join(testLibraryPath, 'notes'), { recursive: true })
    fs.writeFileSync(path.join(testLibraryPath, 'notes', 'banana.md'), '# 量子香蕉\n\n笔记独有句子 NOTE-BANANA-ONLY。')

    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('搜录音工具边界') && tools.length === 0) {
        return { kind: 'tools', calls: [{ id: `se-${Date.now()}`, name: 'search_echo', args: { query: '量子香蕉' } }] }
      }
      if (user.includes('搜录音工具边界')) return { kind: 'text', text: 'search_echo 边界验证完成。' }
      return { kind: 'text', text: 'ok' }
    }, { summary: { title: '量子香蕉讨论会概览', summary: '香蕉包装方案与量子讨论摘要', tags: ['讨论'] } })
    try {
      await enterEchoWithMock(window, mock.url)
      await sendChat(window, '触发搜录音工具边界空库查询')
      await expect(window.getByText('search_echo 边界验证完成。')).toBeVisible({ timeout: 20000 })
      expect(toolContentsOfNthToolRequest(mock, 1).join('\n')).toContain('没有搜到匹配的录音或事件卡')

      await window.evaluate(async () => { await (window as any).api.echoImportTranscriptText('会议讨论了量子香蕉的包装方案。', '量子香蕉讨论会') })
      await expect.poll(async () => (await allMaterials(window)).filter(m => m.status === 'ready').length, { timeout: 20000 }).toBe(1)
      await sendChat(window, '再次触发搜录音工具边界查询')
      await expect(window.getByText('search_echo 边界验证完成。').nth(1)).toBeVisible({ timeout: 20000 })
      const allToolText = chatRequestsOf(mock).flatMap(r => r.messages!.filter(m => m.role === 'tool').map(m => String(m.content ?? ''))).join('\n')
      expect(allToolText).toContain('量子香蕉讨论会')
      expect(allToolText).toContain('录音材料')
      expect(allToolText).not.toContain('NOTE-BANANA-ONLY')
    } finally {
      await mock.close()
    }
  })

  test('web_search 未配置 Tavily Key 时返回降级说明不崩 loop，轨迹展开可见失败人话摘要', async ({ window }) => {
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('无Key联网测试')) {
        if (tools.length === 0) return { kind: 'tools', calls: [{ id: 'ws-nokey', name: 'web_search', args: { query: 'latest AI news' } }] }
        return { kind: 'text', text: '搜索暂不可用，已基于已有资料直接回答。' }
      }
      return { kind: 'text', text: 'ok' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await sendChat(window, '触发无Key联网测试')
      await expect(window.getByText('搜索暂不可用，已基于已有资料直接回答。')).toBeVisible({ timeout: 20000 })
      expect(toolContentsOfNthToolRequest(mock, 1).join('\n')).toContain('未配置 Tavily 搜索 API Key')

      const turnId = await window.evaluate(async () => {
        const metas = await (window as any).api.echoListSessions()
        const s = await (window as any).api.echoGetSession(metas[0].id)
        return s.turns[s.turns.length - 1].id
      })
      await window.getByTestId(`echo-worked-summary-${turnId}`).click()
      await window.locator(`[data-testid="echo-worked-detail-${turnId}"] [data-testid^="echo-trace-status-"]`).first().click()
      await expect(window.getByText('未配置联网搜索 Key')).toBeVisible()
    } finally {
      await mock.close()
    }
  })

  test('技能停用后 load_skill 报错返回模型，重新启用后加载成功并累计 skill-stats.json 调用次数', async ({ window, testLibraryPath }) => {
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('加载录音整理技能测试')) {
        if (tools.length === 0) return { kind: 'tools', calls: [{ id: `sk-${Date.now()}`, name: 'load_skill', args: { skill_name: 'ingest-recording' } }] }
        return { kind: 'text', text: '技能加载流程结束。' }
      }
      return { kind: 'text', text: 'ok' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-config-tab-skills').click()
      await window.getByTestId('echo-skill-card-ingest-recording').click()
      const toggle = window.getByTestId('echo-skill-toggle-ingest-recording')
      await expect(toggle).toHaveAttribute('aria-checked', 'true')
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-checked', 'false')

      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '触发加载录音整理技能测试一')
      await expect(window.getByText('技能加载流程结束。')).toBeVisible({ timeout: 20000 })
      expect(toolContentsOfNthToolRequest(mock, 1).join('\n')).toContain('技能已停用')

      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-config-tab-skills').click()
      await window.getByTestId('echo-skill-card-ingest-recording').click()
      await window.getByTestId('echo-skill-toggle-ingest-recording').click()
      await expect(window.getByTestId('echo-skill-toggle-ingest-recording')).toHaveAttribute('aria-checked', 'true')

      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '再次触发加载录音整理技能测试')
      await expect(window.getByText('技能加载流程结束。').nth(1)).toBeVisible({ timeout: 20000 })
      const allToolTexts = chatRequestsOf(mock).flatMap(r => r.messages!.filter(m => m.role === 'tool').map(m => String(m.content ?? '')))
      expect(allToolTexts.some(t => t.includes('name: ingest-recording') || t.includes('录音整理'))).toBe(true)
      const stats = JSON.parse(fs.readFileSync(path.join(testLibraryPath, '点亮灯火', 'index', 'skill-stats.json'), 'utf8'))
      expect(stats['ingest-recording']).toBeGreaterThanOrEqual(1)
    } finally {
      await mock.close()
    }
  })

  test('配置页工具开关真实从发给 LLM 的 tools 参数中剔除并持久化，恢复开启后重新下发', async ({ window, testLibraryPath }) => {
    const mock = await startEchoLlmMock(() => ({ kind: 'text', text: '工具列表裁剪回复。' }))
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      for (const name of ['get_transcript', 'save_todos']) {
        const sw = window.getByTestId(`echo-tool-switch-${name}`)
        await expect(sw).toHaveAttribute('aria-checked', 'true')
        await sw.click()
        await expect(sw).toHaveAttribute('aria-checked', 'false')
      }

      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '检查工具列表裁剪')
      await expect(window.getByText('工具列表裁剪回复。')).toBeVisible({ timeout: 20000 })
      const sentTools = chatRequestsOf(mock).slice(-1)[0].tools!.map(t => t.function.name)
      expect(sentTools).not.toContain('get_transcript')
      expect(sentTools).not.toContain('save_todos')
      expect(sentTools).toContain('save_event_card')

      const saved = JSON.parse(fs.readFileSync(path.join(testLibraryPath, '点亮灯火', 'settings.json'), 'utf8'))
      expect(saved.disabledTools).toEqual(expect.arrayContaining(['get_transcript', 'save_todos']))

      await window.getByTestId('echo-tab-config').click()
      await window.getByTestId('echo-tool-switch-get_transcript').click()
      await window.getByTestId('echo-tool-switch-save_todos').click()
      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '恢复工具后再次检查')
      await expect(window.getByText('工具列表裁剪回复。').nth(1)).toBeVisible({ timeout: 20000 })
      const restoredTools = chatRequestsOf(mock).slice(-1)[0].tools!.map(t => t.function.name)
      expect(restoredTools).toContain('get_transcript')
      expect(restoredTools).toContain('save_todos')
    } finally {
      await mock.close()
    }
  })

  test('澄清卡自由文本回答恢复会话；澄清挂起中点击停止标已取消并补齐 tool 配对，下一轮正常不 400', async ({ window }) => {
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('自由文本澄清测试')) {
        if (tools.length === 0) {
          return { kind: 'tools', calls: [{ id: 'clarify-free-1', name: 'ask_user_question', args: { question: '你希望按什么粒度整理？', options: [{ label: '粗粒度' }, { label: '细粒度' }] } }] }
        }
        const ans = tools[0]?.content ?? ''
        return { kind: 'text', text: ans.includes('第三条自定义方案') ? '已按你的自定义方案继续完成整理。' : '未拿到自定义答案' }
      }
      if (user.includes('澄清挂起停止测试')) {
        if (tools.length === 0) {
          return { kind: 'tools', calls: [{ id: 'clarify-stop-1', name: 'ask_user_question', args: { question: '要不要继续深入？', options: [{ label: '继续' }, { label: '算了' }] } }] }
        }
        return { kind: 'text', text: '不应该收到这条恢复。' }
      }
      return { kind: 'text', text: '停止后普通对话恢复正常无 400。' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await sendChat(window, '触发自由文本澄清测试')
      await expect(window.getByTestId('echo-clarify-card')).toBeVisible({ timeout: 20000 })
      await window.getByTestId('echo-clarify-input').fill('我自己提出的第三条自定义方案')
      await expect(window.getByTestId('echo-clarify-submit')).toBeEnabled()
      await window.getByTestId('echo-clarify-submit').click()
      await expect(window.getByTestId('echo-clarify-answered')).toContainText('我自己提出的第三条自定义方案')
      await expect(window.getByText('已按你的自定义方案继续完成整理。')).toBeVisible({ timeout: 20000 })

      await sendChat(window, '触发澄清挂起停止测试')
      await expect(window.getByTestId('echo-clarify-card').last()).toBeVisible({ timeout: 20000 })
      await expect(window.getByTestId('echo-stop-btn')).toBeVisible()
      await window.getByTestId('echo-stop-btn').click()
      await expect(window.getByTestId('echo-clarify-canceled')).toBeVisible({ timeout: 15000 })

      const check = await window.evaluate(async () => {
        const metas = await (window as any).api.echoListSessions()
        const s = await (window as any).api.echoGetSession(metas[0].id)
        const lastTurn = s.turns[s.turns.length - 1]
        const answeredIds = new Set(s.history.filter((m: any) => m.role === 'tool').map((m: any) => m.tool_call_id))
        const missing: string[] = []
        for (const m of s.history) {
          for (const tc of (m.tool_calls ?? [])) if (!answeredIds.has(tc.id)) missing.push(tc.id)
        }
        return { turnId: lastTurn.id, status: lastTurn.status, missing }
      })
      expect(check.status).toBe('stopped')
      expect(check.missing).toEqual([])
      await expect(window.getByTestId(`echo-turn-stopped-${check.turnId}`)).toBeVisible()

      await sendChat(window, '停止后恢复普通对话')
      await expect(window.getByText('停止后普通对话恢复正常无 400。')).toBeVisible({ timeout: 20000 })
    } finally {
      await mock.close()
    }
  })

  test('W2a 停用工具执行层拦截：模型幻觉强发 save_todos 被拒且不写盘，恢复普通对话正常', async ({ window, testLibraryPath }) => {
    const seenToolPayloads: string[][] = []
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('幻觉强发停用待办')) {
        if (tools.length === 0) {
          return { kind: 'tools', calls: [{ id: 'hallucinate-save-todos', name: 'save_todos', args: { items: ['不该写入的待办'] } }] }
        }
        seenToolPayloads.push(tools.map(t => t.content))
        return { kind: 'text', text: '收到停用拦截结果，已改为直接说明未写入。' }
      }
      return { kind: 'text', text: '正常对话回复。' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await window.getByTestId('echo-tab-config').click()
      await expect(window.getByTestId('echo-config-panel')).toBeVisible()
      const sw = window.getByTestId('echo-tool-switch-save_todos')
      await expect(sw).toHaveAttribute('aria-checked', 'true')
      await sw.click()
      await expect(sw).toHaveAttribute('aria-checked', 'false')
      await expect(window.getByTestId('echo-tool-switch-get_audio_insights')).toBeVisible()
      await expect(window.getByTestId('echo-tool-switch-listen_audio_segment')).toBeVisible()

      await window.getByTestId('echo-tab-chat').click()
      await sendChat(window, '触发幻觉强发停用待办')
      await expect(window.getByText('收到停用拦截结果，已改为直接说明未写入。')).toBeVisible({ timeout: 20000 })

      const firstReq = chatRequestsOf(mock)[0]
      expect(firstReq.tools!.map(t => t.function.name)).not.toContain('save_todos')
      expect(seenToolPayloads.length).toBe(1)
      expect(seenToolPayloads[0].join('\n')).toContain('停用')
      expect(seenToolPayloads[0].join('\n')).toContain('拒绝执行')

      const viaIpc = await window.evaluate(async () => (window as any).api.echoListTodos())
      expect(viaIpc).toEqual([])
      const todosJson = JSON.parse(fs.readFileSync(path.join(testLibraryPath, '点亮灯火', 'todos.json'), 'utf8'))
      expect(todosJson).toEqual([])

      await sendChat(window, '下一轮正常对话')
      await expect(window.getByText('正常对话回复。')).toBeVisible({ timeout: 20000 })
    } finally {
      await mock.close()
    }
  })

  test('T17 语音工具挂载 loop：get_audio_insights 读本地报告 + listen_audio_segment 非百炼降级返回，模型整合后不崩', async ({ window, testLibraryPath }) => {
    const insDir = path.join(testLibraryPath, '点亮灯火', 'audio-insights')
    let mid = ''
    let gotInsights = ''
    let gotListen = ''
    const mock = await startEchoLlmMock(({ user, tools }) => {
      if (user.includes('问语气情绪')) {
        if (tools.length === 0) {
          return {
            kind: 'tools',
            calls: [
              { id: 'e2e-ga-insights', name: 'get_audio_insights', args: { material_id: mid } },
              { id: 'e2e-listen-seg', name: 'listen_audio_segment', args: { material_id: mid, start_sec: 5, end_sec: 35, question: '他迟疑吗？' } },
            ],
          }
        }
        // wire 协议上 role:'tool' 通常只带 tool_call_id 不带 name，按顺序对应两个并行工具调用结果
        gotInsights = tools[0]?.content || ''
        gotListen = tools[1]?.content || ''
        return { kind: 'text', text: '已读取声学报告；复听原声需切百炼通道，已如实说明。' }
      }
      return { kind: 'text', text: 'ok' }
    })
    try {
      await enterEchoWithMock(window, mock.url)
      await window.evaluate(async () => { await (window as any).api.echoUseFixture('cafe') })
      await expect.poll(async () => (await window.evaluate(async () => (window as any).api.echoListMaterials())).length).toBe(1)
      mid = (await window.evaluate(async () => (window as any).api.echoListMaterials()))[0].id as string
      await waitMaterialStatus(window, mid, 'ready')

      fs.mkdirSync(insDir, { recursive: true })
      fs.writeFileSync(path.join(insDir, `${mid}.json`), JSON.stringify({
        recordingId: mid, model: 'mock-omni', generatedAt: '2026-12-24T02:00:00Z',
        overview: 'E2E_ACOUSTIC_OVERVIEW_7788：整体语气平稳，谈到排期时略有迟疑。',
        speakers: [{ label: '说话人1', traits: '声线偏低，语速适中' }],
        events: [{ startSec: 10, endSec: 14, kind: 'hesitation', detail: '停顿约2秒' }],
      }), 'utf8')

      await sendChat(window, '问语气情绪：这段录音听起来怎么样')
      await expect(window.getByText('已读取声学报告；复听原声需切百炼通道，已如实说明。')).toBeVisible({ timeout: 20000 })
      expect(gotInsights).toContain('E2E_ACOUSTIC_OVERVIEW_7788')
      expect(gotInsights).toContain('说话人1')
      expect(gotInsights).toContain('停顿约2秒')
      expect(gotListen).toContain('阿里云百炼')
      expect(gotListen).toContain('get_transcript')
      expect(chatRequestsOf(mock).filter(r => r.stream === true).length).toBe(2)
    } finally {
      await mock.close()
    }
  })
})
