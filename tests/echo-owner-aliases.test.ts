import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Profile } from '@shared/index'
import {
  cleanProfileAliases, loadProfile, saveProfile,
} from '@electron/lib/library-data'
import { getConfigDir, getStateDir, setConfigDir, setStateDir, type AppConfig } from '@electron/env'
import { registerStateIpc, patchState } from '@electron/ipc/state'
import {
  applyOnboardingUpdate, defaultEchoOnboardingState, readEchoOnboarding,
} from '@electron/lib/echo/onboarding'
import { getEchoDir } from '@electron/lib/echo/storage'
import { buildIdentityTurnContext, buildOnboardingTurnContext } from '@electron/lib/echo/team/team-instructions'
import { buildDashScopeExtraParameters } from '@electron/lib/echo/asr-dashscope'
import { toolsForRole } from '@electron/lib/echo/team/mcp/tools-defs'

const tempDirs: string[] = []
let prevConfigDir: string
let prevStateDir: string
let prevEnvLib: string | undefined

function makeLib(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-owner-alias-'))
  tempDirs.push(d)
  return d
}

beforeEach(() => {
  prevConfigDir = getConfigDir()
  prevStateDir = getStateDir()
  prevEnvLib = process.env.STUDY_LIBRARY_PATH
})

afterEach(() => {
  setConfigDir(prevConfigDir)
  setStateDir(prevStateDir)
  if (prevEnvLib === undefined) delete process.env.STUDY_LIBRARY_PATH
  else process.env.STUDY_LIBRARY_PATH = prevEnvLib
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 30 })
})

describe('Profile.aliases（录音里别人对老板的称呼）存储与覆盖保护', () => {
  it('cleanProfileAliases 清洗 trim/空串/非字符串/超长/去重并最多保留 10 个', () => {
    const out = cleanProfileAliases([
      ' 许总 ', '许总', '', '   ', 123 as unknown as string, null as unknown as string,
      'x'.repeat(21), '老许',
      ...Array.from({ length: 15 }, (_, i) => `称呼${i}`),
    ])
    expect(out[0]).toBe('许总')
    expect(out[1]).toBe('老许')
    expect(out).not.toContain('')
    expect(out.some(x => x.length > 20 || typeof x !== 'string')).toBe(false)
    expect(new Set(out).size).toBe(out.length)
    expect(out).toHaveLength(10)
  })

  it('loadProfile/saveProfile 往返保留 aliases，patchState 只传 name 不丢 aliases 与其他画像字段，显式 [] 可写空', () => {
    const lib = makeLib()
    const cfgDir = makeLib()
    const stDir = makeLib()
    setConfigDir(cfgDir)
    setStateDir(stDir)
    process.env.STUDY_LIBRARY_PATH = lib
    registerStateIpc({ libraryPath: lib } as AppConfig)

    saveProfile(lib, { name: '阿哲', profile_text: '卷宗原文', preferred_topics: ['AI', '历史'], aliases: ['许总', '老许'] })
    expect(loadProfile(lib).aliases).toEqual(['许总', '老许'])

    // 用户在设置页只改 name（或后端收到未带 aliases 的 profile patch）不应抹掉录音称呼
    patchState({ profile: { name: '新称呼' } as Profile })
    expect(loadProfile(lib)).toMatchObject({ name: '新称呼', profile_text: '卷宗原文', preferred_topics: ['AI', '历史'], aliases: ['许总', '老许'] })
    patchState({ lastUsed: { difficulty: 'mid', temperature: 0.7 } })
    expect(loadProfile(lib).aliases).toEqual(['许总', '老许'])
    expect(JSON.parse(fs.readFileSync(path.join(lib, '.profile.json'), 'utf8')).aliases).toEqual(['许总', '老许'])

    saveProfile(lib, { ...loadProfile(lib), aliases: [] })
    expect(loadProfile(lib).aliases).toEqual([])
    patchState({ profile: { ...loadProfile(lib), name: '再改名' } })
    expect(loadProfile(lib).aliases).toEqual([])
  })
})

describe('ownerAliasesConfirmed 第五里程碑与独立环节', () => {
  const completeOthers = { userName: '阿哲', assistantName: '小灯', avatarId: 'dengdeng', peopleOffered: true }

  it('数组/[userName]/空数组 [] 三种都确认，未传不确认，complete 缺它返回自然中文 missing 且不落 completed', () => {
    const lib = makeLib()
    expect(defaultEchoOnboardingState().ownerAliasesConfirmed).toBe(false)
    expect(readEchoOnboarding(lib).ownerAliasesConfirmed).toBe(false)

    applyOnboardingUpdate(lib, completeOthers)
    expect(readEchoOnboarding(lib).ownerAliasesConfirmed).toBe(false)
    expect(loadProfile(lib).aliases).toBeUndefined()
    const blocked = applyOnboardingUpdate(lib, { complete: true })
    expect(blocked.completed).toBe(false)
    expect(blocked.state.status).toBe('pending')
    expect(blocked.missing.some(m => /录音里/.test(m) && /称呼/.test(m))).toBe(true)
    expect(blocked.missing.join('|')).not.toContain('ownerAliasesConfirmed')
    expect(readEchoOnboarding(lib).status).toBe('pending')

    const same = applyOnboardingUpdate(lib, { ownerAliases: ['阿哲'] })
    expect(same.state.ownerAliasesConfirmed).toBe(true)
    expect(loadProfile(lib).aliases).toEqual(['阿哲'])
    const done = applyOnboardingUpdate(lib, { complete: true })
    expect(done.completed).toBe(true)
    expect(done.state.status).toBe('completed')
    // 已完成后再改称呼保持 completed，清空重走 explicit [] 也合法
    const after = applyOnboardingUpdate(lib, { ownerAliases: [], complete: true })
    expect(after.state.status).toBe('completed')
    expect(loadProfile(lib).aliases).toEqual([])
  })

  it('自定义数组清洗后落盘并置 true；显式空数组 [] 是跳过并落 []，undefined 不写 aliases', () => {
    const lib = makeLib()
    applyOnboardingUpdate(lib, { ownerAliases: [' 许总 ', '老许', '许总', '', 'x'.repeat(21)] })
    expect(readEchoOnboarding(lib).ownerAliasesConfirmed).toBe(true)
    expect(loadProfile(lib).aliases).toEqual(['许总', '老许'])
    expect(JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'onboarding.json'), 'utf8')).ownerAliasesConfirmed).toBe(true)

    const lib2 = makeLib()
    const skip = applyOnboardingUpdate(lib2, { ownerAliases: [] })
    expect(skip.state.ownerAliasesConfirmed).toBe(true)
    expect(loadProfile(lib2).aliases).toEqual([])

    const lib3 = makeLib()
    applyOnboardingUpdate(lib3, { userName: '阿哲' })
    expect(readEchoOnboarding(lib3).ownerAliasesConfirmed).toBe(false)
    expect(loadProfile(lib3).aliases).toBeUndefined()
    expect(applyOnboardingUpdate(lib3, { ownerAliases: '许总' as never }).ok).toBe(false)
  })

  it('老磁盘文件缺 ownerAliasesConfirmed：completed 回填 true；pending 有非空 profile.aliases 回填 true 否则 false', () => {
    const lib = makeLib()
    fs.mkdirSync(getEchoDir(lib), { recursive: true })
    const legacyBase = {
      version: 1, userConfirmed: true, assistantConfirmed: true, avatarConfirmed: true, peopleOffered: true,
      startedAt: '2026-12-31T00:00:00.000Z',
    }
    fs.writeFileSync(path.join(getEchoDir(lib), 'onboarding.json'), JSON.stringify({ ...legacyBase, status: 'completed' }))
    expect(readEchoOnboarding(lib).ownerAliasesConfirmed).toBe(true)

    fs.writeFileSync(path.join(getEchoDir(lib), 'onboarding.json'), JSON.stringify({ ...legacyBase, status: 'pending' }))
    expect(readEchoOnboarding(lib).ownerAliasesConfirmed).toBe(false)
    saveProfile(lib, { name: '阿哲', profile_text: '', preferred_topics: [], aliases: ['许总'] })
    expect(readEchoOnboarding(lib).ownerAliasesConfirmed).toBe(true)
  })

  it('update_onboarding schema 新增 ownerAliases 数组、仍 additionalProperties:false 且共 8 个字段', () => {
    const t = toolsForRole('main').find(x => x.name === 'update_onboarding')!
    expect(t.inputSchema.additionalProperties).toBe(false)
    expect(Object.keys(t.inputSchema.properties as object).sort()).toEqual([
      'assistantName', 'avatarConfirmed', 'avatarId', 'avatarPath', 'complete', 'ownerAliases', 'peopleOffered', 'userName',
    ].sort())
    const p = (t.inputSchema.properties as Record<string, { type?: string; items?: { type?: string } }>).ownerAliases
    expect(p.type).toBe('array')
    expect(p.items?.type).toBe('string')
  })

  it('identity_context 每轮带老板录音称呼，onboarding_state 含定稿话术、三种映射且在头像后熟人前', () => {
    const lib = makeLib()
    applyOnboardingUpdate(lib, { userName: '阿哲', assistantName: '小灯', avatarConfirmed: true })
    const without = buildIdentityTurnContext(lib)
    expect(without).toContain('老板在录音里被他人称呼为：未提供')
    applyOnboardingUpdate(lib, { ownerAliases: ['许总', '老许'] })
    const withAliases = buildIdentityTurnContext(lib)
    expect(withAliases).toContain('你的当前名字：小灯（以此自称）')
    expect(withAliases).toContain('老板希望你称呼 TA 为：阿哲')
    expect(withAliases).toContain('老板在录音里被他人称呼为：许总、老许（录音中别人这么叫指的是老板本人，用来辨认老板的发言与指代；与上面日常称呼是两回事）')
    expect(buildIdentityTurnContext(lib, undefined)).toContain('老板在录音里被他人称呼为：许总、老许')

    const statePrompt = buildOnboardingTurnContext(lib)
    expect(statePrompt).toContain('ownerAliases')
    expect(statePrompt).toContain('到了开会录音里，别人一般怎么喊你')
    expect(statePrompt).toContain('就这个')
    expect(statePrompt).toContain('ownerAliases: []')
    expect(statePrompt.indexOf('ownerAliases')).toBeGreaterThan(statePrompt.indexOf('nailong'))
    expect(statePrompt.indexOf('ownerAliases')).toBeLessThan(statePrompt.indexOf('peopleOffered: true'))
    expect(buildOnboardingTurnContext(lib, { nonInteractive: true })).toBe('')
  })

  it('百炼 vocabulary 优先合并 profile.aliases 再合并 people 词表，去重且最多 50 个权重 4', () => {
    const ownerAliases = Array.from({ length: 10 }, (_, i) => `老板外号${i}`)
    const people = Array.from({ length: 60 }, (_, i) => ({ name: i < 5 ? `老板外号${i}` : `熟人${i}`, updatedAt: '1' }))
    const params = buildDashScopeExtraParameters({ asrProvider: 'dashscope' }, people, ownerAliases)
    const vocab = params.vocabulary as Record<string, number>
    const keys = Object.keys(vocab)
    expect(keys).toHaveLength(50)
    expect(keys.slice(0, 10)).toEqual(ownerAliases)
    expect(keys).not.toContain('熟人50')
    expect(Object.values(vocab).every(w => w === 4)).toBe(true)
    expect(buildDashScopeExtraParameters({ asrProvider: 'local' }, people, ownerAliases)).toEqual({})
    expect(buildDashScopeExtraParameters({ asrProvider: 'dashscope', asrVocabularyId: 'pre-id' }, people, ownerAliases)).toEqual({ vocabulary_id: 'pre-id' })
  })
})
