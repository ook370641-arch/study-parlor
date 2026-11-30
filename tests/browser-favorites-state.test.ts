import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setConfigDir, setStateDir } from '../electron/env'
import type { AppConfig } from '../electron/env'
import { getCurrentState, patchState, registerStateIpc } from '../electron/ipc/state'

let configDir: string
let stateDir: string
let lib: string

beforeEach(() => {
  configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-browser-config-'))
  stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-browser-state-'))
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-browser-lib-'))
  setConfigDir(configDir)
  setStateDir(stateDir)
  registerStateIpc({ libraryPath: lib } as AppConfig)
})

afterEach(() => {
  setConfigDir(null)
  setStateDir(null)
  fs.rmSync(configDir, { recursive: true, force: true })
  fs.rmSync(stateDir, { recursive: true, force: true })
  fs.rmSync(lib, { recursive: true, force: true })
})

describe('浏览器收藏持久化', () => {
  it('默认空列表并写入 state.json 供重启恢复', () => {
    expect(getCurrentState().browserFavorites).toEqual([])
    const browserFavorites = [{ url: 'https://example.com', title: 'Example', addedAt: '2026-12-01T00:00:00Z' }]
    patchState({ browserFavorites })

    expect(getCurrentState().browserFavorites).toEqual(browserFavorites)
    expect(JSON.parse(fs.readFileSync(path.join(stateDir, 'state.json'), 'utf8')).browserFavorites).toEqual(browserFavorites)
  })
})
