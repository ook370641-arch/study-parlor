import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { LocalSearchService } from '@electron/lib/echo/local-search/service'
import { parseSessionFile } from '@electron/lib/echo/local-search/parsers'

const compress = (zlib as unknown as { zstdCompressSync: (b: Buffer | string) => Buffer }).zstdCompressSync

describe('四家本机历史会话只读搜索（Codex/Claude/DSH/Pi）', () => {
  let home: string
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-lsearch-'))
  })
  afterEach(() => { fs.rmSync(home, { recursive: true, force: true }) })

  it('DSH 多帧 zstd 连续解压全部帧，并过滤非用户 source.kind 与运行时伪消息、排除子代理', () => {
    const dir = path.join(home, 'dsh', 'sessions', '--proj--', 'session-aaa')
    fs.mkdirSync(dir, { recursive: true })
    const header = JSON.stringify({ type: 'session', version: 4, id: 'session-aaa', cwd: '/Users/x/myrepo', createdAt: 1 })
    const f2 = [
      JSON.stringify({ type: 'session/title', time: 10, data: { title: 'Codex 接入讨论', source: { kind: 'user' } } }),
      JSON.stringify({ type: 'user/message', time: 11, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '怎么接入 Codex 的 harness？' }] } }),
    ].join('\n') + '\n'
    const f3 = [
      JSON.stringify({ type: 'user/message', time: 12, data: { source: { kind: 'runtime' }, content: [{ type: 'text', text: 'Current runtime context. 不应出现' }] } }),
      JSON.stringify({ type: 'assistant/message', time: 13, data: { message: { role: 'assistant', content: [{ type: 'text', text: '通过 app-server 接入' }] } } }),
    ].join('\n') + '\n'
    // 三帧独立压缩后字节拼接（模拟 DSH 追加写多帧）
    const multiFrame = Buffer.concat([compress(Buffer.from(header + '\n')), compress(Buffer.from(f2)), compress(Buffer.from(f3))])
    const file = path.join(dir, 'session.v4.jsonl.zstd')
    fs.writeFileSync(file, multiFrame)

    const parsed = parseSessionFile(file, 'dsh')!
    expect(parsed.title).toBe('Codex 接入讨论')
    expect(parsed.cwd).toBe('/Users/x/myrepo')
    expect(parsed.messages.map(m => m.role)).toEqual(['user', 'assistant'])
    expect(parsed.messages[0].text).toBe('怎么接入 Codex 的 harness？')

    // 子代理会话（delegationDepth > 0）
    const subDir = path.join(home, 'dsh', 'sessions', '--proj--', 'session-sub')
    fs.mkdirSync(subDir, { recursive: true })
    const subText = JSON.stringify({ type: 'session', version: 4, id: 'session-sub', cwd: '/Users/x/myrepo', delegationDepth: 1 }) + '\n' +
      JSON.stringify({ type: 'user/message', time: 20, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '隐藏子任务关键词' }] } }) + '\n'
    fs.writeFileSync(path.join(subDir, 'session.v4.jsonl'), subText)

    return (async () => {
      const svc = new LocalSearchService({ roots: { dsh: [path.join(home, 'dsh', 'sessions')] } })
      const r1 = await svc.search({ query: 'app-server', sources: ['dsh'] })
      expect(r1.items).toHaveLength(1)
      const r2 = await svc.search({ query: '隐藏子任务', sources: ['dsh'] })
      expect(r2.items).toHaveLength(0)
      const r3 = await svc.search({ query: '隐藏子任务', sources: ['dsh'], includeSubagents: true })
      expect(r3.items).toHaveLength(1)
      expect(r3.items[0].isSubagent).toBe(true)
    })()
  })

  it('Codex .jsonl 与 .zst 解析：过滤 environment_context 与 guardian 子代理，支持 repo: 过滤与越界拒绝', async () => {
    const dir = path.join(home, 'codex', 'sessions', '2026', '12', '24')
    fs.mkdirSync(dir, { recursive: true })
    const lines = [
      JSON.stringify({ type: 'session_meta', timestamp: '2026-12-24T01:00:00Z', payload: { id: 'cx-1', cwd: '/work/study-parlor', source: 'vscode' } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n# AGENTS.md' }] } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '灯光下聊聊苏格拉底问题' }] } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '关于灵魂转向的回答' }] } }),
    ].join('\n') + '\n'
    const plainFile = path.join(dir, 'rollout-2026-12-24-cx-1.jsonl')
    fs.writeFileSync(plainFile, lines)
    const zstFile = path.join(dir, 'rollout-2026-12-24-cx-z.jsonl.zst')
    fs.writeFileSync(zstFile, compress(Buffer.from(lines.replace('cx-1', 'cx-z').replace('苏格拉底问题', '灯火旧题').replace('灯光下聊聊', '压缩文件里的').replace('灵魂转向', '灯笼隐喻'))))

    const gDir = path.join(dir)
    const guardianFile = path.join(gDir, 'rollout-2026-12-24-guardian.jsonl')
    fs.writeFileSync(guardianFile, [
      JSON.stringify({ type: 'session_meta', timestamp: '2026-12-24T02:00:00Z', payload: { id: 'g-1', cwd: '/work/study-parlor', source: { subagent: { other: 'guardian' } } } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '审查 soul 转向安全策略' }] } }),
    ].join('\n'))

    const svc = new LocalSearchService({ roots: { codex: [path.join(home, 'codex', 'sessions')] } })
    const r = await svc.search({ query: '灵魂转向', sources: ['codex'] })
    expect(r.items).toHaveLength(1)
    expect(r.items[0].sessionId).toBe('cx-1')

    const rz = await svc.search({ query: '压缩文件里的', sources: ['codex'] })
    expect(rz.items).toHaveLength(1)

    const rg = await svc.search({ query: '安全策略', sources: ['codex'] })
    expect(rg.items).toHaveLength(0)
    const rg2 = await svc.search({ query: '安全策略', sources: ['codex'], includeSubagents: true })
    expect(rg2.items[0].subagentLabel).toBe('guardian')

    expect((await svc.search({ query: '灵魂转向', sources: ['codex'], filters: undefined as never })).items.length).toBe(1)
    const repoMiss = await svc.search({ query: '灵魂转向 repo:别的仓库', sources: ['codex'] })
    expect(repoMiss.items).toHaveLength(0)

    expect(() => svc.preview('/etc/passwd', 'codex')).toThrow(/禁止/)
    const pv = svc.preview(plainFile, 'codex')
    expect(pv.messages.some(m => m.text.includes('environment_context'))).toBe(false)
  })

  it('Claude 与 Pi 解析器剔除框架噪音并解析标题', async () => {
    const cDir = path.join(home, 'claude', 'projects', '-x')
    fs.mkdirSync(cDir, { recursive: true })
    fs.writeFileSync(path.join(cDir, 'c1.jsonl'), [
      JSON.stringify({ type: 'user', isMeta: true, cwd: '/x/p', sessionId: 'cs1', timestamp: '2026-12-01', message: { role: 'user', content: 'meta指令' } }),
      JSON.stringify({ type: 'user', cwd: '/x/p', sessionId: 'cs1', timestamp: '2026-12-01T01:00Z', message: { role: 'user', content: '<command-name>/clear</command-name>' } }),
      JSON.stringify({ type: 'user', cwd: '/x/p', sessionId: 'cs1', timestamp: '2026-12-01T01:01Z', message: { role: 'user', content: [{ type: 'tool_result', content: 'tool out' }] } }),
      JSON.stringify({ type: 'user', cwd: '/x/p', sessionId: 'cs1', timestamp: '2026-12-01T01:02Z', message: { role: 'user', content: 'Claude 如何接入工具调用？' } }),
    ].join('\n'))

    const pDir = path.join(home, 'pi', 'sessions', '--cwd--')
    fs.mkdirSync(pDir, { recursive: true })
    fs.writeFileSync(path.join(pDir, 'p1.jsonl'), [
      JSON.stringify({ type: 'session', id: 'ps1', cwd: '/pi/work', timestamp: '2026-12-02' }),
      JSON.stringify({ type: 'session_info', name: 'Pi 会话笔记', timestamp: '2026-12-02' }),
      JSON.stringify({ type: 'message', timestamp: '2026-12-02', message: { role: 'user', content: [{ type: 'text', text: 'Pi 的 jsonl-rpc 模式' }] } }),
    ].join('\n'))

    const svc = new LocalSearchService({ roots: { claude: [path.join(home, 'claude', 'projects')], pi: [path.join(home, 'pi', 'sessions')] } })
    const rc = await svc.search({ query: '工具调用', sources: ['claude'] })
    expect(rc.items).toHaveLength(1)
    expect(rc.items[0].title).toContain('Claude')
    const rm = await svc.search({ query: 'meta指令', sources: ['claude'] })
    expect(rm.items).toHaveLength(0)
    const rp = await svc.search({ query: 'jsonl-rpc', sources: ['pi'] })
    expect(rp.items[0].title).toBe('Pi 会话笔记')
  })
})
