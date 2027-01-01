import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyOnboardingUpdate, onEchoOnboardingChanged, readEchoOnboarding } from '@electron/lib/echo/onboarding'
import { loadProfile, saveProfile } from '@electron/lib/library-data'
import { getAgent, upsertAgent, MAIN_AGENT_ID } from '@electron/lib/echo/team/agent-store'
import { getAgentPaths } from '@electron/lib/echo/team/paths'
import { clearEchoWorkspaceData } from '@electron/lib/echo/reset-data'
import { getEchoDir } from '@electron/lib/echo/storage'

const tempDirs: string[] = []
const makeLib = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-onb-state-'))
  tempDirs.push(dir)
  return dir
}
const fakeAvatarConverter = vi.fn((src: string, dst: string) => {
  const out = Buffer.concat([Buffer.from('WEBP256:'), fs.readFileSync(src)])
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.writeFileSync(dst, out)
})

beforeEach(() => { fakeAvatarConverter.mockClear() })
afterEach(() => {
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 30 })
})

describe('Echo 开灯对话 onboarding.json 状态与身份写入', () => {
  it('默认 pending、损坏 JSON 容错、临时文件原子替换且不残留 tmp', () => {
    const lib = makeLib()
    const s0 = readEchoOnboarding(lib)
    expect(s0.status).toBe('pending')
    expect(s0.userConfirmed).toBe(false)
    expect(s0.version).toBe(1)
    applyOnboardingUpdate(lib, { userName: '阿澈' }, { convertAvatar: fakeAvatarConverter })
    const file = path.join(getEchoDir(lib), 'onboarding.json')
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).userName).toBeUndefined()
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).userConfirmed).toBe(true)
    expect(fs.readdirSync(path.dirname(file)).some(f => f.endsWith('.tmp'))).toBe(false)
    fs.writeFileSync(file, '{broken json', 'utf8')
    expect(readEchoOnboarding(lib).status).toBe('pending')
  })

  it('更新老板称呼复用 saveProfile 保留画像字段，后续 patchState 不冲掉新名字', () => {
    const lib = makeLib()
    saveProfile(lib, { name: '旧名', profile_text: '喜欢夜航与书籍', preferred_topics: ['哲学', 'AI'] })
    const r = applyOnboardingUpdate(lib, { userName: '  阿澈  ' }, { convertAvatar: fakeAvatarConverter })
    expect(r.ok).toBe(true)
    expect(loadProfile(lib)).toEqual({ name: '阿澈', profile_text: '喜欢夜航与书籍', preferred_topics: ['哲学', 'AI'] })
    expect(r.state.userConfirmed).toBe(true)
    expect(r.userName).toBe('阿澈')
  })

  it('非法名字与不支持的参数返回结构化错误而不写盘', () => {
    const lib = makeLib()
    const blank = applyOnboardingUpdate(lib, { userName: '   ' }, { convertAvatar: fakeAvatarConverter })
    expect(blank.ok).toBe(true)
    expect(readEchoOnboarding(lib).userConfirmed).toBe(false)
    const fileAfterBlank = fs.readFileSync(path.join(getEchoDir(lib), 'onboarding.json'), 'utf8')
    const tooLong = applyOnboardingUpdate(lib, { userName: 'x'.repeat(25) }, { convertAvatar: fakeAvatarConverter })
    expect(tooLong.ok).toBe(false)
    expect(tooLong.error).toBeTruthy()
    expect(readEchoOnboarding(lib).userConfirmed).toBe(false)
    const extra = applyOnboardingUpdate(lib, { hacker: '1' } as never, { convertAvatar: fakeAvatarConverter })
    expect(extra.ok).toBe(false)
    expect(fs.readFileSync(path.join(getEchoDir(lib), 'onboarding.json'), 'utf8')).toBe(fileAfterBlank)
  })

  it('改助手名字同步 agent.json、SOUL.md 受管块且保留手写内容、重复改名不堆叠', () => {
    const lib = makeLib()
    upsertAgent(lib, { id: MAIN_AGENT_ID, name: '主助理', soul: '手写人设第一行\n保持我。', specialty: '统筹' })
    const r1 = applyOnboardingUpdate(lib, { assistantName: '灯芯' }, { convertAvatar: fakeAvatarConverter })
    expect(r1.ok).toBe(true)
    const soulPath = getAgentPaths(lib, MAIN_AGENT_ID).soulPath
    const soul1 = fs.readFileSync(soulPath, 'utf8')
    expect(soul1).toContain('<!-- echo-identity:start -->')
    expect(soul1).toContain('- 我的名字：灯芯')
    expect(soul1).toContain('手写人设第一行\n保持我。')
    expect(getAgent(lib, MAIN_AGENT_ID)?.soul).toBe(soul1)
    expect(JSON.parse(fs.readFileSync(getAgentPaths(lib, MAIN_AGENT_ID).metaPath, 'utf8')).name).toBe('灯芯')
    applyOnboardingUpdate(lib, { assistantName: '小灯' }, { convertAvatar: fakeAvatarConverter })
    const soul2 = fs.readFileSync(soulPath, 'utf8')
    expect(soul2).toContain('- 我的名字：小灯')
    expect(soul2).not.toContain('灯芯')
    expect(soul2.match(/<!-- echo-identity:start -->/g)).toHaveLength(1)
    expect(soul2).toContain('手写人设第一行\n保持我。')
    expect(r1.state.assistantConfirmed).toBe(true)
  })

  it('内置头像限制 8 个 ID 并清掉自定义 avatarPath；自定义图片校验与 256 webp 落盘', () => {
    const lib = makeLib()
    const img = path.join(lib, 'portrait.png')
    fs.writeFileSync(img, Buffer.from('fake-png-bytes'))
    const custom = applyOnboardingUpdate(lib, { avatarPath: img }, { convertAvatar: fakeAvatarConverter })
    expect(custom.ok).toBe(true)
    expect(custom.state.avatarConfirmed).toBe(true)
    const expectedAvatar = path.join(getAgentPaths(lib, MAIN_AGENT_ID).dir, 'avatar.webp')
    expect(custom.avatarPath).toBe(expectedAvatar)
    expect(fs.existsSync(expectedAvatar)).toBe(true)
    expect(getAgent(lib, MAIN_AGENT_ID)?.avatarPath).toBe(expectedAvatar)

    const badExt = path.join(lib, 'evil.svg')
    fs.writeFileSync(badExt, '<svg/>')
    expect(applyOnboardingUpdate(lib, { avatarPath: badExt }, { convertAvatar: fakeAvatarConverter }).ok).toBe(false)
    const big = path.join(lib, 'big.png')
    fs.writeFileSync(big, Buffer.alloc(5 * 1024 * 1024 + 1))
    expect(applyOnboardingUpdate(lib, { avatarPath: big }, { convertAvatar: fakeAvatarConverter }).ok).toBe(false)
    expect(applyOnboardingUpdate(lib, { avatarId: 'unknown' }, { convertAvatar: fakeAvatarConverter }).ok).toBe(false)

    const builtin = applyOnboardingUpdate(lib, { avatarId: 'nailong' }, { convertAvatar: fakeAvatarConverter })
    expect(builtin.ok).toBe(true)
    expect(builtin.avatarId).toBe('nailong')
    expect(builtin.avatarPath).toBeUndefined()
    expect(getAgent(lib, MAIN_AGENT_ID)?.avatarPath).toBeUndefined()
  })

  it('complete 硬校验五里程碑 missing 中文名、齐后落盘、重复完成幂等、完成后改名不回退且触发推送', () => {
    const lib = makeLib()
    const seen: string[] = []
    const off = onEchoOnboardingChanged((snap, changedLib) => {
      if (changedLib === lib) seen.push(`${snap.state.status}:${snap.userName}:${snap.assistantName}`)
    })
    try {
      const partial = applyOnboardingUpdate(lib, { userName: '阿澈', complete: true }, { convertAvatar: fakeAvatarConverter })
      expect(partial.completed).toBe(false)
      expect(partial.missing).toEqual(expect.arrayContaining(['助手名字', '头像', '熟人介绍']))
      expect(partial.missing).not.toContain('老板称呼')
      expect(partial.state.status).toBe('pending')
      expect(partial.state.completedAt).toBeUndefined()

      applyOnboardingUpdate(lib, { assistantName: '灯芯', avatarId: 'dengdeng', peopleOffered: true, ownerAliases: [] }, { convertAvatar: fakeAvatarConverter })
      const done = applyOnboardingUpdate(lib, { complete: true }, { convertAvatar: fakeAvatarConverter })
      expect(done.completed).toBe(true)
      expect(done.state.status).toBe('completed')
      expect(done.state.completedAt).toBeTruthy()
      const completedAt = done.state.completedAt
      const doneAgain = applyOnboardingUpdate(lib, { complete: true }, { convertAvatar: fakeAvatarConverter })
      expect(doneAgain.completed).toBe(true)
      expect(doneAgain.state.completedAt).toBe(completedAt)
      const renamed = applyOnboardingUpdate(lib, { assistantName: '新灯名' }, { convertAvatar: fakeAvatarConverter })
      expect(renamed.state.status).toBe('completed')
      expect(renamed.assistantName).toBe('新灯名')
      expect(seen.length).toBeGreaterThanOrEqual(4)
    } finally {
      off()
    }
  })

  it('mode=all 重置清空 openingMessageId 并保留 people.json；analysis-only 不重置 onboarding', () => {
    const lib = makeLib()
    applyOnboardingUpdate(lib, { userName: '阿澈', assistantName: '灯芯', avatarId: 'yier', peopleOffered: true, ownerAliases: ['阿澈'], complete: true }, { convertAvatar: fakeAvatarConverter })
    const file = path.join(getEchoDir(lib), 'onboarding.json')
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    raw.openingMessageId = 'open-1'
    fs.writeFileSync(file, JSON.stringify(raw), 'utf8')
    fs.writeFileSync(path.join(getEchoDir(lib), 'people.json'), JSON.stringify({ people: [{ name: '洛柯', updatedAt: '1' }] }), 'utf8')

    clearEchoWorkspaceData(lib, { mode: 'analysis-only', codexHomeOverride: path.join(lib, 'echo-home'), legacyHomeOverride: path.join(lib, 'legacy-home') })
    expect(readEchoOnboarding(lib).status).toBe('completed')
    expect(readEchoOnboarding(lib).openingMessageId).toBe('open-1')

    clearEchoWorkspaceData(lib, { mode: 'all', codexHomeOverride: path.join(lib, 'echo-home'), legacyHomeOverride: path.join(lib, 'legacy-home') })
    const reset = readEchoOnboarding(lib)
    expect(reset.status).toBe('pending')
    expect(reset.openingMessageId).toBeUndefined()
    expect(reset.userConfirmed).toBe(false)
    expect(fs.existsSync(path.join(getEchoDir(lib), 'people.json'))).toBe(true)
  })

  it('封面演示沙盒激活时 onboarding.json、agent 与 .profile.json 全写沙盒，退出删除沙盒不污染真实库', async () => {
    const lib = makeLib()
    saveProfile(lib, { name: '真实老板', profile_text: '真实画像', preferred_topics: ['A'] })
    const tmpDir = makeLib()
    const { startEchoDemo, stopEchoDemo, getActiveDemoSandboxLibRoot } = await import('@electron/lib/echo/demo-sandbox')
    await startEchoDemo({ realLibraryPath: lib, tmpDir, teardownDemoRuntime: async () => {} })
    try {
      const sandboxRoot = getActiveDemoSandboxLibRoot()
      expect(sandboxRoot).toBeTruthy()
      const r = applyOnboardingUpdate(lib, { userName: '演示称呼', assistantName: '演示灯', avatarId: 'bubu' }, { convertAvatar: fakeAvatarConverter })
      expect(r.ok).toBe(true)
      expect(JSON.parse(fs.readFileSync(path.join(sandboxRoot!, '点亮灯火', 'onboarding.json'), 'utf8')).userConfirmed).toBe(true)
      expect(JSON.parse(fs.readFileSync(path.join(sandboxRoot!, '.profile.json'), 'utf8')).name).toBe('演示称呼')
      expect(getAgent(sandboxRoot!, 'main-assistant')?.name).toBe('演示灯')
      expect(JSON.parse(fs.readFileSync(path.join(lib, '.profile.json'), 'utf8')).name).toBe('真实老板')
      expect(fs.existsSync(path.join(lib, '点亮灯火', 'onboarding.json'))).toBe(false)
    } finally {
      await stopEchoDemo({ tmpDir, teardownRuntime: async () => {} })
    }
    expect(getActiveDemoSandboxLibRoot()).toBeNull()
    expect(loadProfile(lib).name).toBe('真实老板')
    expect(readEchoOnboarding(lib).status).toBe('pending')
  })
})
