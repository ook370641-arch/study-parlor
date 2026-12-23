import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  parseEffortToken, parseModelCapability, parseModelsPayload, normalizeEffortForCapability,
} from '@/lib/echo-model-capabilities'
import { getEchoModelCatalog, lookupModelCapability } from '@electron/lib/echo/model-catalog'

// 2026-12-23 真实 GET /models 返回字段截取（不含 Key）
export const REAL_KIMI_MODELS_PAYLOAD = {
  data: [
    { id: 'kimi-for-coding', type: 'model', display_name: 'K2.8 Preview', supports_thinking_type: 'only', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' }, reasoning: { type: 'only', effort: { valid: ['low', 'high', 'max'], default: 'high' } } },
    { id: 'kimi-for-coding-highspeed', type: 'model', display_name: 'K2.7 Code Highspeed', supports_thinking_type: 'only', reasoning: { type: 'only' } },
    { id: 'k3', type: 'model', display_name: 'K3', supports_thinking_type: 'only', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' } },
    { id: 'k3-256k', type: 'model', display_name: 'K3-256k', supports_thinking_type: 'only', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' } },
    { id: 'k3.1-pro', type: 'model', display_name: 'K3.1 Pro', supports_thinking_type: 'only', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' } },
    { id: 'k3.1-pro-highspeed', type: 'model', display_name: 'K3.1 Pro Highspeed 2x Usage Cost', supports_thinking_type: 'only', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' } },
    { id: 'k3.2-flash', type: 'model', display_name: 'K3.2 Flash', supports_thinking_type: 'only', think_efforts: { support: true, valid_efforts: ['low', 'high', 'max'], default_effort: 'high' } },
  ],
}

const REAL_DS_MODELS_PAYLOAD = {
  data: [
    { id: 'deepseek-flash', object: 'model', name: 'DeepSeek-V4.1-Flash', effort: { supported_levels: ['low', 'high', 'max'], default_level: 'high' } },
    { id: 'deepseek-v4-pro', object: 'model', name: 'DeepSeek-V4-Pro', effort: { supported_levels: ['low', 'high', 'max'], default_level: 'high' } },
  ],
}

describe('/models 元数据自动解析思考强度（无需 Agent、无需用户手选规则）', () => {
  it('映射规则兼容 medium/xhigh，并过滤 off/none', () => {
    expect(parseEffortToken('medium')).toBe('high')
    expect(parseEffortToken('xhigh')).toBe('max')
    expect(parseEffortToken('minimum')).toBe('low')
    expect(parseEffortToken('off')).toBeNull()
    expect(parseEffortToken('none')).toBeNull()
  })

  it('Kimi 7 个模型全部保留，按 API 元数据得出档位与默认值，高速版不支持调档', () => {
    const models = parseModelsPayload(REAL_KIMI_MODELS_PAYLOAD)
    expect(models).toHaveLength(7)
    const byId = Object.fromEntries(models.map(m => [m.id, m]))
    expect(byId['k3.2-flash'].efforts).toEqual(['low', 'high', 'max'])
    expect(byId['k3.2-flash'].label).toBe('K3.2 Flash')
    expect(byId['kimi-for-coding'].defaultEffort).toBe('high') // 以 API 实时 default_effort 为准
    expect(byId['k3.1-pro-highspeed'].label).toBe('K3.1 Pro Highspeed')
    expect(byId['kimi-for-coding-highspeed'].efforts).toEqual([])
    expect(byId['kimi-for-coding-highspeed'].defaultEffort).toBeNull()
    expect(byId['kimi-for-coding-highspeed'].thinkingOnly).toBe(true)
  })

  it('DeepSeek 元数据 effort.supported_levels 自动解析，非 chat 类型模型过滤', () => {
    const models = parseModelsPayload({ data: [...REAL_DS_MODELS_PAYLOAD.data, { id: 'text-embedding-x', type: 'embedding' }] })
    expect(models).toHaveLength(2)
    expect(models[0].efforts).toEqual(['low', 'high', 'max'])
    expect(models.map(m => m.label)).toContain('DeepSeek-V4.1-Flash')
    expect(models.find(m => m.id === 'deepseek-flash')?.style).toBe('deepseek-effort')
  })

  it('无元数据的端点回落预置规则，未知模型不误猜档位', () => {
    expect(parseModelCapability({ id: 'k3.2-flash' })?.efforts).toEqual(['low', 'high', 'max'])
    expect(parseModelCapability({ id: 'unknown-model' })?.efforts).toEqual([])
    const twoLevel = { id: 'm2', efforts: ['high', 'max'] as const, defaultEffort: 'high' as const }
    expect(normalizeEffortForCapability('low', { efforts: [...twoLevel.efforts], defaultEffort: twoLevel.defaultEffort })).toBe('high')
  })
})

describe('Echo 模型目录自动拉取与缓存', () => {
  it('首次自动拉 /models 全量模型并回调保存 ID；缓存命中不重复请求；Key 变更自动重拉；断网回落缓存', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-cat-'))
    try {
      let callCount = 0
      const fetchMock = vi.fn(async () => {
        callCount++
        return new Response(JSON.stringify(callCount <= 2 ? REAL_KIMI_MODELS_PAYLOAD : REAL_DS_MODELS_PAYLOAD), { status: 200 })
      }) as unknown as typeof fetch
      const onModelsDiscovered = vi.fn()
      const cfgKimi = { id: 'c1', apiKey: 'k1', baseUrl: 'https://api.kimi.com/coding/v1', model: 'k3.1-pro' }

      const first = await getEchoModelCatalog({
        libraryPath: dir, configs: [cfgKimi], activeConfigId: 'c1', labelOf: () => 'Kimi',
        fetchImpl: fetchMock, onModelsDiscovered,
      })
      expect(first.groups[0].source).toBe('api')
      expect(first.groups[0].models).toHaveLength(7)
      expect(onModelsDiscovered).toHaveBeenCalledWith('c1', expect.arrayContaining(['k3.2-flash', 'k3.1-pro', 'k3'])) 
      expect(callCount).toBe(1)

      // 第二次（非强制刷新、Key 未变）直接用缓存，不再发请求
      await getEchoModelCatalog({
        libraryPath: dir, configs: [cfgKimi], activeConfigId: 'c1', labelOf: () => 'Kimi', fetchImpl: fetchMock,
      })
      expect(callCount).toBe(1)
      expect(lookupModelCapability(dir, 'k3.2-flash').efforts).toEqual(['low', 'high', 'max'])

      // API Key / 服务变更触发自动重拉
      const changedCfg = { ...cfgKimi, apiKey: 'k2' }
      await getEchoModelCatalog({
        libraryPath: dir, configs: [changedCfg], activeConfigId: 'c1', labelOf: () => 'Kimi', fetchImpl: fetchMock,
      })
      expect(callCount).toBe(2)

      // 手动 refresh 时网络失败，仍回落上一份缓存模型
      const offlineFetch = vi.fn(async () => { throw new Error('network down') }) as unknown as typeof fetch
      const offline = await getEchoModelCatalog({
        libraryPath: dir, configs: [changedCfg], activeConfigId: 'c1', labelOf: () => 'Kimi', refresh: true, fetchImpl: offlineFetch,
      })
      expect(offline.groups[0].models).toHaveLength(7)
      expect(offline.groups[0].source).toBe('api')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
