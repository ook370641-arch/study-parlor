import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { getEchoCodexHome, prepareEchoCodexHome } from '@electron/lib/echo/team/codex-home'
import { materializeThreadSkills } from '@electron/lib/echo/team/skills-mounter'

describe('Agent 配置/底层会话/技能运行时默认落在学习库', () => {
  let lib: string
  let prevHome: string | undefined
  let prevRt: string | undefined
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-lib-rt-'))
    prevHome = process.env.ECHO_CODEX_HOME
    prevRt = process.env.ECHO_TEAM_RUNTIME_DIR
    delete process.env.ECHO_CODEX_HOME
    delete process.env.ECHO_TEAM_RUNTIME_DIR
  })
  afterEach(() => {
    if (prevHome === undefined) delete process.env.ECHO_CODEX_HOME; else process.env.ECHO_CODEX_HOME = prevHome
    if (prevRt === undefined) delete process.env.ECHO_TEAM_RUNTIME_DIR; else process.env.ECHO_TEAM_RUNTIME_DIR = prevRt
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('默认 CODEX_HOME 在学习库点亮灯火 runtime 下，并从旧库外 CODEX_HOME 一次性迁移认证/配置/rollout 会话', () => {
    const expected = path.join(lib, '点亮灯火', 'runtime', 'codex-home')
    expect(getEchoCodexHome(lib)).toBe(expected)

    const legacy = path.join(lib, 'legacy-home-for-test')
    fs.mkdirSync(path.join(legacy, 'sessions', '2026'), { recursive: true })
    fs.writeFileSync(path.join(legacy, 'auth.json'), '{"token":"echo-own"}')
    fs.writeFileSync(path.join(legacy, 'config.toml'), 'model = "gpt"')
    fs.writeFileSync(path.join(legacy, 'sessions', '2026', 'rollout.jsonl'), '{"id":"s1"}')

    const prepared = prepareEchoCodexHome({ libraryPath: lib, legacyHomeOverride: legacy })
    expect(prepared.codexHome).toBe(expected)
    expect(fs.readFileSync(path.join(expected, 'auth.json'), 'utf8')).toContain('echo-own')
    expect(fs.existsSync(path.join(expected, 'sessions', '2026', 'rollout.jsonl'))).toBe(true)
    // 显式 override / 测试 env 优先
    expect(getEchoCodexHome(lib, path.join(lib, 'explicit'))).toBe(path.join(lib, 'explicit'))
  })

  it('线程技能物化目录默认在库内 runtime/skills，且不在点亮灯火检索上下文里', () => {
    const r = materializeThreadSkills(lib, 'room-main-assistant', ['parlor-notes'])
    expect(r.rootDir.startsWith(path.join(lib, '点亮灯火', 'runtime', 'skills'))).toBe(true)
    expect(fs.existsSync(path.join(r.rootDir, 'parlor-notes', 'SKILL.md'))).toBe(true)
  })
})
